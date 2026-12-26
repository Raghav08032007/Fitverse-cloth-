"""FitVerse Realistic Try-On on a rented cloud GPU (Modal), engine FASHN VTON v1.5.

The same try-on code as the laptop service (fashn_service.py, including the kurta-over-trousers
step), in two parts:

  web     A small front door without a GPU, with the laptop service's HTTP API (POST /jobs,
          GET /jobs/<id>, GET /jobs/<id>/result, POST /tryon, POST /clean, POST /garment, GET /health), so the FitVerse API
          only changes TRYON_URL and TRYON_TOKEN. Every call except /health needs
          "Authorization: Bearer <TRYON_TOKEN>"; strangers never start a GPU.
  Engine  The GPU worker. It starts for a job, keeps the model loaded for SCALEDOWN seconds after
          the last one, then shuts down, so an idle hour costs nothing.

Photos are held in memory only: the front door keeps a finished picture for 10 minutes so the
API can collect it, then forgets it. Nothing is written to disk or to Modal storage.

Deploy:   .venv\\Scripts\\modal deploy fashn_modal.py         (see README.md)
Measure:  .venv\\Scripts\\modal run fashn_modal.py::bench --gpu L40S --person p.jpg --garment g.jpg
"""

import os

import modal

GPU = os.environ.get("FITVERSE_GPU", "L40S")           # chosen from the measured cost per picture
SCALEDOWN = int(os.environ.get("FITVERSE_SCALEDOWN", "120"))
MAX_GPUS = int(os.environ.get("FITVERSE_MAX_GPUS", "3"))  # also caps the worst-case spend per hour
WEIGHTS = "/opt/fashn-weights"
PARSER_ONNX = "/opt/leffa/humanparsing/parsing_atr.onnx"
LAMA = "/opt/lama/big-lama.pt"  # Old clothes away: big-lama (Apache-2.0) as TorchScript (simple-lama-inpainting, Apache-2.0)
LAMA_URL = "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt"
FASHN_COMMIT = "7c0f10af3f91ad4048fe9729c470a13ef905d25a"  # the version tested on the laptop
HERE = os.path.dirname(os.path.abspath(__file__))

app = modal.App("fitverse-tryon")


def _download_weights():
    """Model weights baked into the image, from the same sources as the laptop setup:
    FASHN VTON v1.5 and DWPose (Apache-2.0), SCHP ATR parser from Leffa's checkpoints (MIT)."""
    import sys

    from huggingface_hub import hf_hub_download

    sys.path.insert(0, "/opt/fashn-vton/scripts")
    from download_weights import download_dwpose_models, download_tryon_model

    download_tryon_model(WEIGHTS)
    download_dwpose_models(WEIGHTS)
    hf_hub_download("franciszzj/Leffa", "humanparsing/parsing_atr.onnx", local_dir="/opt/leffa")


gpu_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git")
    .pip_install("torch==2.6.0", "torchvision==0.21.0", index_url="https://download.pytorch.org/whl/cu124")
    # Installed without their own dependency lists: FASHN's would pull the original parser package,
    # whose weights are non-commercial. Ours (schp_parser, MIT) replaces it.
    .pip_install("safetensors==0.8.0", "huggingface_hub", "pillow==13.0.0", "numpy==2.4.6", "opencv-python-headless",
                 "tqdm", "einops==0.8.2", "onnxruntime-gpu==1.32.0", "matplotlib", "flask==3.1.3")
    .run_commands(f"git clone https://github.com/fashn-AI/fashn-vton-1.5.git /opt/fashn-vton && "
                  f"cd /opt/fashn-vton && git checkout {FASHN_COMMIT}",
                  "pip install --no-deps -e /opt/fashn-vton")
    .run_function(_download_weights)
    .add_local_dir(os.path.join(HERE, "schp_parser"), "/opt/schp_parser", copy=True)
    .run_commands("pip install --no-deps /opt/schp_parser")
    .run_commands(f"mkdir -p /opt/lama && python -c \"import urllib.request; urllib.request.urlretrieve('{LAMA_URL}', '{LAMA}')\"")
    .env({"FASHN_WEIGHTS": WEIGHTS, "SCHP_ATR_ONNX": PARSER_ONNX, "FASHN_LAMA": LAMA, "PYTHONIOENCODING": "utf-8"})
    .add_local_file(os.path.join(HERE, "old_clothes.py"), "/root/old_clothes.py")
    .add_local_file(os.path.join(HERE, "worn_garment.py"), "/root/worn_garment.py")
    .add_local_file(os.path.join(HERE, "fashn_service.py"), "/root/fashn_service.py")
)

web_image = modal.Image.debian_slim(python_version="3.11").pip_install("flask==3.1.3")


@app.cls(image=gpu_image, gpu=GPU, cpu=4, memory=16384, scaledown_window=SCALEDOWN, max_containers=MAX_GPUS, timeout=300)
class Engine:
    @modal.enter()
    def load(self):
        import onnxruntime as ort

        if hasattr(ort, "preload_dlls"):  # the CUDA/cuDNN libraries that came with torch
            ort.preload_dlls()
        import fashn_service as fs

        fs.load()
        if not fs.state["ready"]:
            raise RuntimeError(fs.state["error"])
        self.fs = fs

    @modal.method()
    def tryon(self, person: bytes, garment: bytes, category: str, steps: int, kind: str = "") -> bytes:
        import io

        from PIL import Image

        p, g = Image.open(io.BytesIO(person)), Image.open(io.BytesIO(garment))
        p.load(); g.load()
        return self.fs._jpeg(self.fs.tryon(p, g, category, steps, kind))

    @modal.method()
    def clean(self, person: bytes, keep: bytes, category: str, points: str | None) -> tuple:
        return self.fs.clean_bytes(person, keep, category, points)

    @modal.method()
    def garment(self, photo: bytes) -> tuple:
        return self.fs.garment_bytes(photo)


def _front():
    """The laptop service's HTTP API, running jobs on Engine."""
    import hmac
    import threading
    import time
    import uuid
    from collections import OrderedDict

    from flask import Flask, Response, jsonify, request

    token = os.environ.get("TRYON_TOKEN", "")
    engine = Engine()
    web = Flask("fitverse-tryon")
    web.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024
    jobs: "OrderedDict[str, dict]" = OrderedDict()
    state = {"secs": 30.0}   # running estimate of a job's time, start-up included
    ttl = 600

    @web.before_request
    def gate():
        if request.path == "/health":
            return None
        given = request.headers.get("Authorization", "")
        if not token or not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
            return jsonify({"error": "unauthorised"}), 401
        return None

    def prune():
        now = time.time()
        for k in [k for k, v in jobs.items() if v.get("done_at") and now - v["done_at"] > ttl]:
            jobs.pop(k, None)

    def parse():
        category = request.form.get("category", "upper_body")
        if category not in ("upper_body", "lower_body", "dresses"):
            raise ValueError("bad category")
        steps = max(10, min(50, int(request.form.get("steps", 20))))
        person, garment = request.files["person"].read(), request.files["garment"].read()
        if not person or not garment:
            raise ValueError("empty photo")
        return person, garment, category, steps, request.form.get("kind", "")[:20]

    def run(job, person, garment):
        t = time.time()
        try:
            job["result"] = engine.tryon.remote(person, garment, job["category"], job["steps"], job["kind"])
            job["status"] = "done"
            state["secs"] = 0.7 * state["secs"] + 0.3 * (time.time() - t)
            print(f"[fitverse] job {job['id'][:8]} {job['category']} {job['kind'] or '-'} {time.time() - t:.1f}s", flush=True)
        except Exception as e:
            job["status"], job["error"] = "failed", type(e).__name__
            print(f"[fitverse] job {job['id'][:8]} failed: {type(e).__name__}", flush=True)
        finally:
            job["done_at"] = time.time()

    @web.get("/health")
    def health():
        busy = sum(1 for j in jobs.values() if j["status"] == "running")
        return jsonify({"ready": True, "error": None, "engine": "fashn-vton-1.5", "gpu": GPU, "queue": busy})

    @web.post("/jobs")
    def create_job():
        prune()
        try:
            person, garment, category, steps, kind = parse()
        except Exception:
            return jsonify({"error": "bad input"}), 400
        jid = uuid.uuid4().hex
        job = {"id": jid, "status": "running", "category": category, "steps": steps, "kind": kind, "started": time.time()}
        jobs[jid] = job
        threading.Thread(target=run, args=(job, person, garment), daemon=True).start()
        return jsonify({"id": jid, "position": 1}), 202

    @web.get("/jobs/<jid>")
    def job_status(jid):
        job = jobs.get(jid)
        if not job:
            return jsonify({"error": "not found"}), 404
        running = job["status"] == "running"
        took = time.time() - job["started"]
        return jsonify({"id": jid, "status": job["status"], "position": 0,
                        "progress": round(min(0.95, took / state["secs"]), 3) if running else 1.0,
                        "eta": round(max(1.0, state["secs"] - took)) if running else 0, "error": job.get("error")})

    @web.get("/jobs/<jid>/result")
    def job_result(jid):
        job = jobs.get(jid)
        if not job or job["status"] != "done":
            return jsonify({"error": "not ready"}), 404
        return Response(job["result"], mimetype="image/jpeg")

    @web.post("/tryon")
    def tryon_route():
        try:
            person, garment, category, steps, kind = parse()
        except Exception:
            return jsonify({"error": "bad input"}), 400
        try:
            return Response(engine.tryon.remote(person, garment, category, steps, kind), mimetype="image/jpeg")
        except Exception as e:
            return jsonify({"error": type(e).__name__}), 500

    @web.post("/clean")
    def clean_route():
        try:
            person, keep = request.files["person"].read(), request.files["keep"].read()
            code, body = engine.clean.remote(person, keep, request.form.get("category", "upper_body"), request.form.get("points"))
        except Exception as e:
            return jsonify({"error": type(e).__name__}), 500
        if code == 200:
            return Response(body, mimetype="image/png")
        if code == 204:
            return Response(status=204)
        return jsonify(body), code

    @web.post("/garment")
    def garment_route():
        try:
            code, body, kind = engine.garment.remote(request.files["photo"].read())
        except Exception as e:
            return jsonify({"error": type(e).__name__}), 500
        if code == 200:
            return Response(body, mimetype="image/png", headers={"X-Garment-Kind": kind})
        if code == 204:
            return Response(status=204)
        return jsonify(body), code

    return web


@app.function(image=web_image, secrets=[modal.Secret.from_name("fitverse-tryon", required_keys=["TRYON_TOKEN"])],
              max_containers=1, scaledown_window=300, timeout=900)
@modal.concurrent(max_inputs=64)
@modal.wsgi_app(label="fitverse-tryon")
def web():
    return _front()


@app.local_entrypoint()
def bench(person: str, garment: str, gpu: str = GPU, category: str = "upper_body", kind: str = "", n: int = 3,
          out: str = ""):
    """Time n pictures on one GPU type (the first includes start-up). Use stock test photos."""
    import time

    p, g = open(person, "rb").read(), open(garment, "rb").read()
    eng = Engine.with_options(gpu=gpu)()
    for i in range(n):
        t = time.time()
        img = eng.tryon.remote(p, g, category, 20, kind)
        print(f"BENCH gpu={gpu} run={i + 1} seconds={time.time() - t:.1f} bytes={len(img)}")
        if out and i == n - 1:
            open(out, "wb").write(img)
