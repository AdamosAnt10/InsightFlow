"""Limits for a public demo (PUBLIC_DEMO=1). Without it, nothing here has any effect."""
import asyncio
import ipaddress
import math
import threading
import time
from collections import deque

from fastapi import HTTPException, Request

from insightflow_db.language import t

MAX_DATASETS = 10
MAX_REPORTS = 30
MAX_DATABASE = 700 * 1024 * 1024  # the free Neon plan stops at 1 GB
SLOT_WAIT = 120
HOUR = 3600


class Limits:
    """Counts in memory, so it needs a single server process. A restart clears the counts."""

    def __init__(self, enabled, clock=time.monotonic):
        self.enabled = enabled
        self._clock = clock
        self._hits = {}
        self._lock = threading.Lock()
        self._slot = asyncio.Semaphore(1)

    def hit(self, *rules):
        """Each rule is (name, key, times, seconds). Refused requests are not counted."""
        if not self.enabled:
            return
        now = self._clock()
        with self._lock:
            if len(self._hits) > 5000:
                self._hits = {k: h for k, h in self._hits.items() if h[0] and h[0][-1] + h[1] > now}
            wait, queues = 0, []
            for name, key, times, seconds in rules:
                queue = self._hits.setdefault((name, key), (deque(), seconds))[0]
                while queue and queue[0] + seconds <= now:
                    queue.popleft()
                if len(queue) >= times:
                    wait = max(wait, queue[0] + seconds - now)
                queues.append(queue)
            if not wait:
                for queue in queues:
                    queue.append(now)
        if wait:
            minutes = math.ceil(wait / 60)
            raise HTTPException(429, t(
                f"Too many attempts. Try again in {minutes} minute{'' if minutes == 1 else 's'}",
                f"Πολλές προσπάθειες. Δοκίμασε ξανά σε {minutes} {'λεπτό' if minutes == 1 else 'λεπτά'}"),
                                {"Retry-After": str(math.ceil(wait))})

    def room(self, db, user_id):
        """Called before a new dataset is stored."""
        if not self.enabled:
            return
        if len(db.list_datasets(user_id)) >= MAX_DATASETS:
            raise HTTPException(409, t(f"In the demo each account can have up to {MAX_DATASETS} datasets. Delete one first", f"Στο demo κάθε λογαριασμός έχει έως {MAX_DATASETS} datasets. Διάγραψε κάποιο πρώτα"))
        if db.size() > MAX_DATABASE:
            raise HTTPException(507, t("The demo is out of space. New uploads are not possible for now", "Ο χώρος του demo γέμισε. Δεν γίνονται νέα ανεβάσματα προς το παρόν"))

    def report_room(self, db, user_id):
        if self.enabled and len(db.list_reports(user_id)) >= MAX_REPORTS:
            raise HTTPException(409, t(f"In the demo each account can have up to {MAX_REPORTS} reports. Delete one first", f"Στο demo κάθε λογαριασμός έχει έως {MAX_REPORTS} reports. Διάγραψε κάποιο πρώτα"))


def client_ip(request: Request):
    """Render is behind Cloudflare, which sets this header itself. X-Forwarded-For can be forged."""
    text = request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "")
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return "unknown"
    # One home connection owns a whole /64 of IPv6 addresses.
    return str(ipaddress.ip_network(f"{address}/64", strict=False)) if address.version == 6 else str(address)


async def heavy(request: Request):
    """Work that needs much memory runs one at a time, or 512 MB would not be enough."""
    limits = request.app.state.limits
    if not limits.enabled:
        yield
        return
    try:
        await asyncio.wait_for(limits._slot.acquire(), SLOT_WAIT)
    except TimeoutError:
        raise HTTPException(503, t("The server is busy. Try again shortly", "Ο server είναι απασχολημένος. Δοκίμασε ξανά σε λίγο")) from None
    try:
        yield
    finally:
        limits._slot.release()
