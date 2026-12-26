"""A stand-in for the GPU try-on service, for load tests only (Python standard library, no GPU).

It speaks the same job API as the real one (FASHN VTON / Leffa behind TRYON_URL):
  POST /jobs              multipart person + garment  -> 202 {"id", "position"}
  GET  /jobs/<id>         -> {"status": queued|running|done, "position", "progress", "eta"}
  GET  /jobs/<id>/result  -> a JPEG
One job at a time, like one GPU, taking --seconds each. Photos are read and thrown away.

  python ops/mock_gpu.py --port 5299 --seconds 0.15
"""

from __future__ import annotations

import argparse
import json
import secrets
import threading
import time
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

JPEG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffd9")     # a tiny valid-enough JPEG

jobs: "OrderedDict[str, dict]" = OrderedDict()
lock = threading.Lock()
SECONDS = 0.15
stats = {"accepted": 0, "done": 0, "max_queue": 0}


def worker():
    while True:
        with lock:
            nxt = next((j for j in jobs.values() if j["status"] == "queued"), None)
            if nxt:
                nxt["status"], nxt["started"] = "running", time.time()
        if not nxt:
            time.sleep(0.02)
            continue
        time.sleep(SECONDS)
        with lock:
            nxt["status"] = "done"
            stats["done"] += 1


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body: bytes, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        self.rfile.read(n)                                   # the photos: read, never kept
        if self.path != "/jobs":
            return self._send(404, b"{}")
        jid = secrets.token_hex(8)
        with lock:
            queued = sum(j["status"] in ("queued", "running") for j in jobs.values())
            jobs[jid] = {"status": "queued", "created": time.time()}
            stats["accepted"] += 1
            stats["max_queue"] = max(stats["max_queue"], queued + 1)
            while len(jobs) > 5000:
                jobs.popitem(last=False)
        self._send(202, json.dumps({"id": jid, "position": queued}).encode())

    def do_GET(self):
        if self.path == "/stats":
            return self._send(200, json.dumps(stats).encode())
        parts = self.path.strip("/").split("/")
        if len(parts) >= 2 and parts[0] == "jobs":
            with lock:
                j = jobs.get(parts[1])
                if j is None:
                    return self._send(404, b"{}")
                ahead = [k for k, v in jobs.items() if v["status"] in ("queued", "running")]
                pos = ahead.index(parts[1]) if parts[1] in ahead else 0
                status = j["status"]
            if len(parts) == 3 and parts[2] == "result":
                return self._send(200, JPEG, "image/jpeg") if status == "done" else self._send(409, b"{}")
            prog = 1.0 if status == "done" else 0.5 if status == "running" else 0.0
            return self._send(200, json.dumps({"status": status, "position": pos, "progress": prog,
                                               "eta": round(pos * SECONDS, 1)}).encode())
        self._send(404, b"{}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=5299)
    ap.add_argument("--seconds", type=float, default=0.15)
    a = ap.parse_args()
    SECONDS = a.seconds
    threading.Thread(target=worker, daemon=True).start()
    srv = ThreadingHTTPServer(("0.0.0.0", a.port), H)
    srv.daemon_threads = True
    print(f"mock GPU on :{a.port}, {SECONDS}s per job", flush=True)
    srv.serve_forever()
