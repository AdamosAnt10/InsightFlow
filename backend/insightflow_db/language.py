"""The language of the current request. English unless the client asks for Greek."""
from contextvars import ContextVar

LANGUAGES = ("en", "el")
_current = ContextVar("language", default="en")


def language():
    return _current.get()


def set_language(value):
    """Accepts a header such as 'el-GR,el;q=0.9'. Anything unknown means English."""
    code = (value or "").split(",")[0].split(";")[0].strip().lower().split("-")[0]
    _current.set(code if code in LANGUAGES else "en")


def t(en, el):
    """Call it when the text is needed, never at import time."""
    return el if language() == "el" else en
