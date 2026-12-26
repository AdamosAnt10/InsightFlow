import json
from types import SimpleNamespace

import anthropic
import httpx2
import pandas as pd
import pytest

from app.ai import Answer, Assistant, GeminiAssistant, build_context, create_assistant
from app.config import Settings
from app.errors import AIError


class FakeClient:
    """Stands in for the Claude API: no request leaves the machine."""

    def __init__(self, reply=None, error=None, stop_reason="end_turn"):
        self.reply, self.error, self.stop_reason, self.calls = reply, error, stop_reason, []
        self.beta = SimpleNamespace(messages=self)

    def parse(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(stop_reason=self.stop_reason, parsed_output=self.reply)


def api_error(kind, status):
    response = httpx2.Response(status, request=httpx2.Request("POST", "https://example.invalid"))
    return kind("x", response=response, body=None)


def test_disabled_without_key():
    assistant = Assistant(None, "m")
    assert not assistant.enabled
    with pytest.raises(AIError) as error:
        assistant.ask({}, "?")
    assert error.value.status == 503


@pytest.mark.parametrize("client,status", [
    (FakeClient(error=api_error(anthropic.AuthenticationError, 401)), 503),
    (FakeClient(error=api_error(anthropic.RateLimitError, 429)), 503),
    (FakeClient(error=api_error(anthropic.InternalServerError, 500)), 502),
    (FakeClient(error=anthropic.APIConnectionError(request=None)), 502),
    (FakeClient(stop_reason="refusal"), 422),
    (FakeClient(stop_reason="max_tokens"), 502),
    (FakeClient(stop_reason="schema_enforcement_failed"), 502),
])
def test_failures(client, status):
    with pytest.raises(AIError) as error:
        Assistant(None, "m", client).ask({}, "?")
    assert error.value.status == status


def test_context_has_aggregates_but_no_personal_values():
    frame = pd.DataFrame({
        "email": [f"person{i}@example.com" for i in range(100)],
        "πόλη": ["Αθήνα", "Πάτρα"] * 50,
        "ποσό": [1.0, 3.0] * 50,
        "ημ": pd.to_datetime(["2026-01-05", "2026-02-05"] * 50),
    })
    columns = [{"name": "email", "type": "category"}, {"name": "πόλη", "type": "category"},
               {"name": "ποσό", "type": "number"}, {"name": "ημ", "type": "date"}]
    client = FakeClient(Answer(answer="ok"))
    context = build_context("Δ", frame, columns, "ημ", [])
    assert Assistant(None, "m", client).ask(context, "Ποια πόλη;") == {"answer": "ok"}
    sent = client.calls[0]["messages"][0]["content"]
    assert "@example.com" not in sent and "Ποια πόλη;" in sent
    assert context["by_category"]["πόλη"][0]["value"] == "Πάτρα"
    assert context["by_category"]["πόλη"][0]["sum: ποσό"] == 150
    assert [m["value"] for m in context["by_month"]] == ["2026-01", "2026-02"]
    json.dumps(context, allow_nan=False)


def gemini(status=200, body=None, error=None, seen=None):
    def handle(request):
        if seen is not None:
            seen.append(request)
        if error:
            raise error
        return httpx2.Response(status, json=body)
    return GeminiAssistant("test-key", "gemini-test", httpx2.MockTransport(handle))


def candidate(text, reason="STOP"):
    return {"candidates": [{"finishReason": reason, "content": {"parts": [{"text": text}]}}]}


def test_gemini_answers():
    seen = []
    assert gemini(body=candidate('{"answer": "ok"}'), seen=seen).ask({"a": "<x>"}, "Ποια πόλη;") == {"answer": "ok"}
    assert seen[0].url.path.endswith("/models/gemini-test:generateContent")
    assert seen[0].headers["x-goog-api-key"] == "test-key" and "test-key" not in str(seen[0].url)
    body = json.loads(seen[0].content)
    text = body["contents"][0]["parts"][0]["text"]
    assert "Ποια πόλη;" in text and "<x>" not in text
    assert body["generationConfig"]["responseJsonSchema"]["required"] == ["answer"]


@pytest.mark.parametrize("assistant,status", [
    (gemini(400, {"error": {"status": "INVALID_ARGUMENT", "message": "API key not valid."}}), 503),
    (gemini(403, {"error": {"status": "PERMISSION_DENIED", "message": "x"}}), 503),
    (gemini(404, {"error": {"status": "NOT_FOUND", "message": "x"}}), 503),
    (gemini(429, {"error": {"status": "RESOURCE_EXHAUSTED", "message": "x"}}), 503),
    (gemini(500, []), 502),
    (gemini(503, {"error": {"status": "UNAVAILABLE", "message": "x"}}), 503),
    (gemini(error=httpx2.ReadTimeout("x")), 503),
    (gemini(error=httpx2.ConnectError("x")), 502),
    (gemini(body={"promptFeedback": {"blockReason": "SAFETY"}}), 422),
    (gemini(body=candidate("", "SAFETY")), 422),
    (gemini(body=candidate('{"answer": "o', "MAX_TOKENS")), 502),
    (gemini(body=candidate("not json")), 502),
    (gemini(body={}), 502),
    (gemini(body=[]), 502),
])
def test_gemini_failures(assistant, status):
    with pytest.raises(AIError) as error:
        assistant.ask({}, "?")
    assert error.value.status == status


@pytest.mark.parametrize("busy", [429, 503, "timeout"])
def test_gemini_busy_model_falls_back(busy):
    paths = []

    def handle(request):
        paths.append(request.url.path)
        if "gemini-test" in request.url.path:
            if busy == "timeout":
                raise httpx2.ReadTimeout("x")
            return httpx2.Response(busy, json={})
        return httpx2.Response(200, json=candidate('{"answer": "ok"}'))

    assistant = GeminiAssistant("k", "gemini-test", httpx2.MockTransport(handle))
    assert assistant.ask({}, "?") == {"answer": "ok"} and len(paths) == 2


def test_provider_choice():
    def choose(**keys):
        return create_assistant(Settings(dsn="", jwt_secret="", **keys))
    assert not choose().enabled
    assert isinstance(choose(gemini_api_key="g"), GeminiAssistant) and choose(gemini_api_key="g").enabled
    assert not isinstance(choose(gemini_api_key="g", anthropic_api_key="a"), GeminiAssistant)
