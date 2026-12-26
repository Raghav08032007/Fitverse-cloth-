"""Gunicorn settings for production.

One process with threads: the ML models are loaded once (they are big), rate limits and the
try-on job list live in that one process, and photo work releases the GIL in NumPy/ONNX/OpenCV.
Scale up with a bigger instance (more threads, more RAM), not more workers. See the load test in
docs/phase-10-report.md."""

import os

bind = f"0.0.0.0:{os.environ.get('PORT', '10000')}"
workers = 1
threads = int(os.environ.get("THREADS", "8"))
timeout = 180                 # a 360-degree scan or a fine cut-out can take a while on CPU
graceful_timeout = 30
keepalive = 5
max_requests = 20000          # recycle now and then, against slow memory growth (reloading the models takes ~10 s)
max_requests_jitter = 2000
preload_app = False
# Access log without query strings: they can carry one-time codes (Fit ID) and reset tokens.
# With JSON logs on (the production default, Phase 27) the app writes one line per request itself,
# without IP addresses, so gunicorn's own line (which has the visitor's address) is switched off.
_json_logs = os.environ.get("LOG_JSON", "1" if os.environ.get("FLASK_ENV") == "production" else "") == "1"
accesslog = None if _json_logs else "-"
access_log_format = '%({x-forwarded-for}i)s "%(m)s %(U)s" %(s)s %(b)s %(M)sms'
errorlog = "-"
loglevel = os.environ.get("LOG_LEVEL", "info")


def post_worker_init(worker):
    """Load the photo models in the background as soon as the server starts, so the first
    visitor after a deploy (or a worker recycle) doesn't wait for them."""
    import threading

    def warm():
        try:
            import numpy as np
            from PIL import Image

            from fitverse_api import wardrobe_tagger as wt
            from fitverse_api.measure import garment
            img = Image.new("RGB", (64, 64), (200, 120, 40))
            garment.cutout_alpha(img, "fast")
            wt.image_embedding(img)
            wt.find_person(np.asarray(img))
            worker.log.info("Photo models loaded")
        except Exception as e:          # never stop the server over a warm-up
            worker.log.warning("Model warm-up skipped: %s", type(e).__name__)

    threading.Thread(target=warm, daemon=True).start()
