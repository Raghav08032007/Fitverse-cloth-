"""A small cache for things that are slow-ish to work out and read far more often than they change:
fit check results and public product pages.

Redis (REDIS_URL, Render Key Value in production) when set, so every server process shares it;
otherwise a little in-memory store for this process. The cache is never the source of truth: if
Redis is down, values are simply worked out again. Keys carry everything a value depends on
(product edit time, measurement profile id, language, what returns taught), so an edit makes a new
key instead of needing a purge; entries also expire after a short time.

Never put photos, tokens or anything secret in here.
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any, Callable

from flask import current_app

_local: dict[str, tuple[float, str]] = {}
_lock = threading.Lock()
_clients: dict[str, Any] = {}
_stats = {"hits": 0, "misses": 0, "errors": 0}
_down_until = 0.0


def _redis():
    global _down_until
    url = current_app.config.get("REDIS_URL", "")
    if not url or time.monotonic() < _down_until:
        return None
    c = _clients.get(url)
    if c is None:
        import redis
        c = _clients[url] = redis.Redis.from_url(url, socket_timeout=0.5, socket_connect_timeout=0.5)
    return c


def _redis_failed():
    """Redis didn't answer: stop asking it for 30 s (one slow call, not one per request)."""
    global _down_until
    _stats["errors"] += 1
    _down_until = time.monotonic() + 30


def get(key: str) -> Any | None:
    k = "fv:" + key
    r = _redis()
    if r is not None:
        try:
            v = r.get(k)
            if v is not None:
                _stats["hits"] += 1
                return json.loads(v)
            _stats["misses"] += 1
            return None
        except Exception:
            _redis_failed()
    with _lock:
        hit = _local.get(k)
        if hit and hit[0] > time.monotonic():
            _stats["hits"] += 1
            return json.loads(hit[1])
        _local.pop(k, None)
    _stats["misses"] += 1
    return None


def put(key: str, value: Any, ttl: int = 600) -> None:
    k, v = "fv:" + key, json.dumps(value, separators=(",", ":"), default=str)
    r = _redis()
    if r is not None:
        try:
            r.set(k, v, ex=ttl)
            return
        except Exception:
            _redis_failed()
    with _lock:
        if len(_local) > 5000:                      # keep memory bounded: drop the oldest-expiring half
            for old in sorted(_local, key=lambda x: _local[x][0])[:2500]:
                _local.pop(old, None)
        _local[k] = (time.monotonic() + ttl, v)


def cached(key: str, ttl: int, work: Callable[[], Any]) -> Any:
    v = get(key)
    if v is None:
        v = work()
        put(key, v, ttl)
    return v


def stats() -> dict:
    """For the admin console's health card."""
    backend = "redis" if current_app.config.get("REDIS_URL") else "memory"
    up = None
    if backend == "redis":
        try:
            up = bool(_redis() and _redis().ping())
        except Exception:
            up = False
    return {"backend": backend, "up": up, **_stats}


def clear_local() -> None:
    with _lock:
        _local.clear()
