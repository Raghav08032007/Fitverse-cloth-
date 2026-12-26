"""FitVerse Realistic Try-On service, engine: FASHN VTON v1.5 (Apache-2.0 code and weights).

Human parsing: FitVerse's SCHP drop-in (schp_parser/, MIT). Pose: DWPose (Apache-2.0).
Same HTTP API as leffa_service.py, so FitVerse switches engines with TRYON_URL only:

Run:  C:\\fitverse-ai\\start-fashn.bat     Listens on 127.0.0.1:5201.
      In the cloud: fashn_modal.py runs the same try-on code on a rented GPU (see README.md).
  POST /jobs  multipart person, garment, category (upper_body|lower_body|dresses), steps (10–50),
              kind (optional: the shop's own word, e.g. "kurta", which is worn over trousers)
  GET  /jobs/<id>  -> status, position, progress, eta
  GET  /jobs/<id>/result -> image/jpeg (kept 10 minutes)
  POST /tryon  synchronous, for scripts and benchmarks
  POST /clean  Old clothes away for the Live Trial Room (old_clothes.py): multipart person (photo),
              keep (PNG, the new garment's shape: white or opaque = cloth), category, points (JSON,
              33 pose landmarks [x, y, visibility], x and y 0..1). -> image/png patch (alpha = where
              to lay it over the photo), or 204 when none of the old clothes shows.
  POST /garment Garment from a model photo (worn_garment.py): multipart photo (a store picture with
              someone wearing the garment). -> image/png the photo's size, alpha = the garment only,
              with the spots hair or hands covered filled in; header X-Garment-Kind top | dress.
              204 when no top or dress is in view.
  GET  /health

Photos live only in memory; GPU memory is released after every job.
"""

import io
import os
import threading
import time
import uuid
from collections import OrderedDict, deque

import cv2
import numpy as np
import torch
from fashn_human_parser import LABELS_TO_IDS as IDS
from flask import Flask, jsonify, request, send_file
from PIL import Image

import fashn_vton.pipeline as fp
from fashn_vton import TryOnPipeline

import old_clothes
import worn_garment

ROOT = os.path.dirname(os.path.abspath(__file__))
WEIGHTS = os.environ.get("FASHN_WEIGHTS", os.path.join(ROOT, "fashn-weights"))
# LaMa inpainting (big-lama, Apache-2.0), TorchScript from simple-lama-inpainting (Apache-2.0)
LAMA = os.environ.get("FASHN_LAMA", os.path.join(ROOT, "lama", "big-lama.pt"))
CATEGORY = {"upper_body": "tops", "lower_body": "bottoms", "dresses": "one-pieces"}
# Long garments worn over trousers. As tops the engine draws them shirt-length; as one-pieces it
# draws the full length but takes the trousers away, so those are put back (_trousers_back).
LONG_TOPS = {"kurta", "kurti", "tunic"}

app = Flask(__name__)
state = {"ready": False, "error": None, "step_s": 1.5}
M = {}
JOBS: "OrderedDict[str, dict]" = OrderedDict()
QUEUE: deque = deque()
cv = threading.Condition()
gpu = threading.Lock()
cpu_lama = threading.Lock()  # Old clothes away on the processor while the GPU is busy
RESULT_TTL = 600


class _Current:
    job = None


def _progress_tqdm(iterable=None, total=None, **_):
    """Stand-in for tqdm in FASHN's sampling loop: reports each step to the running job."""
    total = total or (len(iterable) if hasattr(iterable, "__len__") else 1)
    for i, item in enumerate(iterable):
        yield item
        job = _Current.job
        if job is not None:
            job["progress"] = 0.1 + 0.9 * (i + 1) / total


fp.tqdm = _progress_tqdm


def load():
    t = time.time()
    try:
        M["pipe"] = TryOnPipeline(weights_dir=WEIGHTS)
        state["ready"] = True
        _load_lama()
        print(f"[fashn] ready in {time.time() - t:.0f}s, GPU memory {torch.cuda.memory_allocated() / 1e9:.1f} GB", flush=True)
    except Exception as e:
        state["error"] = f"{type(e).__name__}: {e}"
        print("[fashn] failed to load:", state["error"], flush=True)


def _load_lama():
    """Old clothes away is optional: without LaMa the try-on still works and /clean says 503."""
    if not os.path.exists(LAMA):
        print("[fashn] no LaMa at", LAMA, "- Old clothes away is off", flush=True)
        return
    try:
        lama = torch.jit.load(LAMA, map_location="cuda").eval()
        # TorchScript compiles on its first runs (3-6 s each); do that now, not on a shopper's photo
        x, k = torch.rand(1, 3, 512, 512, device="cuda"), torch.zeros(1, 1, 512, 512, device="cuda")
        k[..., 200:300, 150:350] = 1
        with torch.inference_mode():
            for _ in range(3):
                lama(x, k)
        M["lama"] = lama
        torch.cuda.empty_cache()
        print(f"[fashn] Old clothes away ready, GPU memory {torch.cuda.memory_allocated() / 1e9:.1f} GB", flush=True)
    except Exception as e:
        print("[fashn] LaMa failed to load:", e, flush=True)


def _hem_line(garment):
    """Row of the garment's hem in every column: from the bottom edge of its largest piece, carried
    flat past its sides (so sleeves never count as a hem), across side slits by interpolation."""
    n, lab, stats, _ = cv2.connectedComponentsWithStats(garment.astype(np.uint8), connectivity=8)
    if n < 2:
        return None
    piece = lab == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    h, w = piece.shape
    low = np.where(piece.any(0), h - 1 - np.argmax(piece[::-1], axis=0), -1)
    edge = np.nonzero(low >= low.max() - 0.08 * h)[0]
    if edge.size < 3:
        return None
    hem = np.interp(np.arange(w), edge, low[edge])
    return cv2.medianBlur(hem.astype(np.float32).reshape(1, -1), 5).ravel()


def _trousers_back(person: Image.Image, out: Image.Image) -> Image.Image:
    """Below a kurta's hem the shopper's own photo goes back in, so the kurta sits over their trousers
    instead of bare legs. The engine keeps the pose, so legs and shoes line up. The old shirt is
    never brought back, even if the new hem ends above it."""
    hp = M["pipe"].hp_model
    o = np.array(out.convert("RGB"))
    p = np.array(person.convert("RGB").resize(out.size, Image.LANCZOS))
    so, sp = hp.predict(o), hp.predict(p)
    hem = _hem_line(np.isin(so, [IDS["top"], IDS["dress"], IDS["skirt"]]))
    if hem is None:
        return out
    h = o.shape[0]
    rows = np.arange(h, dtype=np.float32)[:, None]
    take = np.clip((rows - hem[None, :] - 1) / max(2.0, 0.006 * h), 0, 1)
    take[np.isin(sp, [IDS["top"], IDS["dress"], IDS["torso"]])] = 0
    take = take[..., None]
    return Image.fromarray((o * (1 - take) + p * take).round().astype(np.uint8))


@torch.inference_mode()
def tryon(person: Image.Image, garment: Image.Image, category: str, steps: int, kind: str = "") -> Image.Image:
    try:
        out = M["pipe"](person.convert("RGB"), garment.convert("RGB"), category=CATEGORY[category],
                        garment_photo_type="flat-lay", num_timesteps=steps, segmentation_free=True, seed=42)
        img = out.images[0]
        return _trousers_back(person, img) if category == "dresses" and kind in LONG_TOPS else img
    finally:
        torch.cuda.empty_cache()


def _parse(req):
    category = req.form.get("category", "upper_body")
    if category not in CATEGORY:
        raise ValueError("bad category")
    steps = max(10, min(50, int(req.form.get("steps", 20))))
    kind = req.form.get("kind", "")[:20]
    person = Image.open(io.BytesIO(req.files["person"].read()))
    garment = Image.open(io.BytesIO(req.files["garment"].read()))
    person.load(); garment.load()
    return person, garment, category, steps, kind


def _jpeg(img):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=92)
    return buf.getvalue()


def worker():
    while True:
        with cv:
            while not QUEUE or not state["ready"]:
                cv.wait(timeout=5)
                now = time.time()
                for jid in [j for j, v in JOBS.items() if v.get("done_at") and now - v["done_at"] > RESULT_TTL]:
                    JOBS.pop(jid, None)
            jid = QUEUE.popleft()
        job = JOBS.get(jid)
        if not job:
            continue
        job.update(status="running", progress=0.05, started=time.time())
        _Current.job = job
        try:
            with gpu:
                img = tryon(job.pop("person"), job.pop("garment"), job["category"], job["steps"], job.get("kind", ""))
            job["result"], job["status"] = _jpeg(img), "done"
            secs = time.time() - job["started"]
            state["step_s"] = 0.7 * state["step_s"] + 0.3 * max(0.2, (secs - 4) / job["steps"])
            print(f"[fashn] job {jid[:8]} {job['category']} {job.get('kind') or '-'} {job['steps']} steps in {secs:.1f}s", flush=True)
        except Exception as e:
            job["status"], job["error"] = "failed", type(e).__name__
            job.pop("person", None); job.pop("garment", None)
            print("[fashn] job failed:", e, flush=True)
        finally:
            _Current.job = None
            job["progress"], job["done_at"] = 1.0, time.time()


def _eta(job):
    per = 4 + state["step_s"] * job["steps"]
    if job["status"] == "running":
        return max(1.0, per * (1 - job.get("progress", 0)))
    ahead = list(QUEUE).index(job["id"]) if job["id"] in QUEUE else 0
    return per * (ahead + 1)


@app.get("/health")
def health():
    return jsonify({"ready": state["ready"], "error": state["error"], "engine": "fashn-vton-1.5", "queue": len(QUEUE),
                    "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None})


@app.post("/jobs")
def create_job():
    if not state["ready"]:
        return jsonify({"error": state["error"] or "loading"}), 503
    try:
        person, garment, category, steps, kind = _parse(request)
    except Exception:
        return jsonify({"error": "bad input"}), 400
    jid = uuid.uuid4().hex
    with cv:
        JOBS[jid] = {"id": jid, "status": "queued", "progress": 0.0, "category": category, "steps": steps,
                     "kind": kind, "person": person, "garment": garment}
        QUEUE.append(jid)
        position = len(QUEUE)
        cv.notify()
    return jsonify({"id": jid, "position": position}), 202


@app.get("/jobs/<jid>")
def job_status(jid):
    job = JOBS.get(jid)
    if not job:
        return jsonify({"error": "not found"}), 404
    position = list(QUEUE).index(jid) + 1 if jid in QUEUE else 0
    return jsonify({"id": jid, "status": job["status"], "position": position, "progress": round(job.get("progress", 0), 3),
                    "eta": round(_eta(job)) if job["status"] in ("queued", "running") else 0, "error": job.get("error")})


@app.get("/jobs/<jid>/result")
def job_result(jid):
    job = JOBS.get(jid)
    if not job or job["status"] != "done":
        return jsonify({"error": "not ready"}), 404
    return send_file(io.BytesIO(job["result"]), mimetype="image/jpeg")


@app.post("/tryon")
def tryon_route():
    if not state["ready"]:
        return jsonify({"error": state["error"] or "loading"}), 503
    try:
        person, garment, category, steps, kind = _parse(request)
    except Exception:
        return jsonify({"error": "bad input"}), 400
    t = time.time()
    with gpu:
        img = tryon(person, garment, category, steps, kind)
    print(f"[fashn] sync {category} {kind or '-'} {steps} steps in {time.time() - t:.1f}s", flush=True)
    return send_file(io.BytesIO(_jpeg(img)), mimetype="image/jpeg")


class BusyError(Exception):
    pass


def _with_lama(run):
    """Runs run(model, device) with LaMa. The GPU may be making a try-on picture (a minute or more):
    then LaMa runs on the processor instead (~10 s rather than ~3 s), one at a time, so the picture
    isn't held up. -> run's result tuple + ("GPU" | "CPU")."""
    on_gpu = gpu.acquire(timeout=1)
    if not on_gpu and not cpu_lama.acquire(timeout=20):
        raise BusyError()
    try:
        if on_gpu:
            return (*run(M["lama"], "cuda"), "GPU")
        if "lama_cpu" not in M:
            M["lama_cpu"] = torch.jit.load(LAMA, map_location="cpu").eval()
        return (*run(M["lama_cpu"], "cpu"), "CPU")
    finally:
        if on_gpu:
            torch.cuda.empty_cache()
            gpu.release()
        else:
            cpu_lama.release()


def garment_bytes(photo_b: bytes) -> tuple[int, object, str]:
    """Garment from a model photo (worn_garment.py), shared by /garment here and the cloud version.
    -> (200, PNG bytes the photo's size, "top" | "dress") | (204, b"", "") | (4xx/5xx, error dict, "")."""
    if "lama" not in M:
        return 503, {"error": "loading" if not state["ready"] else "no inpainting model"}, ""
    try:
        photo = Image.open(io.BytesIO(photo_b))
        photo.load()
        if max(photo.size) > 2048:
            raise ValueError("size")
        rgb = np.array(photo.convert("RGB"))
    except Exception:
        return 400, {"error": "bad input"}, ""
    t = time.time()
    try:
        rgba, kind, cov, where = _with_lama(lambda model, device: worn_garment.extract(model, M["pipe"].hp_model, rgb, device))
    except BusyError:
        return 409, {"error": "busy"}, ""
    except Exception as e:
        print("[fashn] garment failed:", e, flush=True)
        return 500, {"error": "failed"}, ""
    print(f"[fashn] garment {rgb.shape[1]}x{rgb.shape[0]} on {where}: {kind or 'none'}, {cov:.1%} filled, {time.time() - t:.1f}s", flush=True)
    if rgba is None:
        return 204, b"", ""
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, "PNG", compress_level=3)
    return 200, buf.getvalue(), kind


@app.post("/garment")
def garment_route():
    try:
        photo = request.files["photo"].read()
    except Exception:
        return jsonify({"error": "bad input"}), 400
    code, body, kind = garment_bytes(photo)
    if code == 200:
        r = send_file(io.BytesIO(body), mimetype="image/png")
        r.headers["X-Garment-Kind"] = kind
        return r
    if code == 204:
        return "", 204
    return jsonify(body), code


def clean_bytes(person_b: bytes, keep_b: bytes, category: str, raw_points: str | None) -> tuple[int, object]:
    """Old clothes away (old_clothes.py), shared by /clean here and the cloud version.
    -> (200, PNG bytes) | (204, b"") | (4xx/5xx, error dict)."""
    import json

    if "lama" not in M:
        return 503, {"error": "loading" if not state["ready"] else "no inpainting model"}
    try:
        if category not in CATEGORY:
            raise ValueError("bad category")
        person = Image.open(io.BytesIO(person_b))
        keep = Image.open(io.BytesIO(keep_b))
        person.load(); keep.load()
        if max(person.size) > 2048 or keep.size != person.size:
            raise ValueError("size")
        rgb = np.array(person.convert("RGB"))
        k = np.array(keep.getchannel("A") if keep.mode in ("RGBA", "LA") else keep.convert("L"))
        pts = None
        if raw_points:
            pts = np.array(json.loads(raw_points), dtype=np.float32)
            if pts.ndim != 2 or pts.shape[0] < 25 or pts.shape[1] < 3 or not np.isfinite(pts).all():
                raise ValueError("points")
            pts = pts[:, :3].copy()
            pts[:, 0] *= rgb.shape[1]
            pts[:, 1] *= rgb.shape[0]
    except Exception:
        return 400, {"error": "bad input"}
    t = time.time()
    try:
        patch, share, arms, where = _with_lama(lambda model, device: old_clothes.clean(model, M["pipe"].hp_model, rgb, k, category, device, pts))
    except BusyError:
        return 409, {"error": "busy"}
    except Exception as e:
        print("[fashn] clean failed:", e, flush=True)
        return 500, {"error": "failed"}
    print(f"[fashn] clean {category} {rgb.shape[1]}x{rgb.shape[0]} on {where}: {share:.1%} cleared, "
          f"{arms:.1%} skin, {time.time() - t:.1f}s", flush=True)
    if patch is None:
        return 204, b""
    buf = io.BytesIO()
    Image.fromarray(patch, "RGBA").save(buf, "PNG", compress_level=3)
    return 200, buf.getvalue()


@app.post("/clean")
def clean_route():
    try:
        person, keep = request.files["person"].read(), request.files["keep"].read()
    except Exception:
        return jsonify({"error": "bad input"}), 400
    code, body = clean_bytes(person, keep, request.form.get("category", "upper_body"), request.form.get("points"))
    if code == 200:
        return send_file(io.BytesIO(body), mimetype="image/png")
    if code == 204:
        return "", 204
    return jsonify(body), code


if __name__ == "__main__":
    threading.Thread(target=load, daemon=True).start()
    threading.Thread(target=worker, daemon=True).start()
    app.run(host="127.0.0.1", port=5201, threaded=True)
