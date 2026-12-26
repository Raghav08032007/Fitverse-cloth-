"""Structured logs (Phase 27): one JSON line per request and per log message, for Render's log
search and any log drain.

A request line has: time, level, request id, method, route *pattern* (/api/v1/boards/<token>, never
the real path, which can hold share tokens), status, duration in ms, and the response size. Never
request bodies, query strings, cookies, headers, emails or IP addresses.

LOG_JSON=1 turns it on (on by default in production); development keeps readable text lines.
Each response carries X-Request-ID (the caller's, if it sent a sane one), so a shopper's support
message can be matched to the log line.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import time
import uuid

from flask import Flask, g, request

_RID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {"t": self.formatTime(record, "%Y-%m-%dT%H:%M:%S") + f".{int(record.msecs):03d}Z",
               "level": record.levelname.lower(), "logger": record.name}
        if isinstance(record.msg, dict):
            out.update(record.msg)
        else:
            out["msg"] = record.getMessage()
        rid = getattr(record, "request_id", None)
        if rid:
            out["rid"] = rid
        if record.exc_info:
            out["error"] = self.formatException(record.exc_info)[-2000:]
        return json.dumps(out, ensure_ascii=False, default=str)


class _RequestId(logging.Filter):
    def filter(self, record):
        try:
            record.request_id = g.get("request_id")
        except RuntimeError:                 # outside a request
            record.request_id = None
        return True


def init(app: Flask) -> None:
    json_logs = bool(app.config.get("LOG_JSON"))
    if json_logs:
        h = logging.StreamHandler(sys.stdout)
        h.setFormatter(JsonFormatter())
        h.addFilter(_RequestId())
        app.logger.handlers[:] = [h]
        app.logger.setLevel(logging.INFO)
        app.logger.propagate = False
        logging.getLogger("werkzeug").setLevel(logging.WARNING)     # its access line has paths and IPs
    access = logging.getLogger("fitverse.access")
    access.handlers[:] = app.logger.handlers if json_logs else []
    access.setLevel(logging.INFO)
    access.propagate = not json_logs and not app.config.get("TESTING")

    @app.before_request
    def _start():
        g.t0 = time.perf_counter()
        rid = request.headers.get("X-Request-ID", "")
        g.request_id = rid if _RID.match(rid) else uuid.uuid4().hex[:16]

    @app.after_request
    def _line(resp):
        resp.headers["X-Request-ID"] = g.get("request_id", "")
        if request.path.startswith("/api/") or json_logs:
            access.info({"rid": g.get("request_id"), "method": request.method,
                         "route": request.url_rule.rule if request.url_rule else "<no route>",
                         "status": resp.status_code, "ms": round((time.perf_counter() - g.get("t0", time.perf_counter())) * 1000, 1),
                         "bytes": resp.calculate_content_length()})
        return resp
