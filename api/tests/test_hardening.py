"""Phase 27 hardening: upload checks, file storage on R2, the cache and CDN headers."""

import io
import struct
import zlib

import cv2
import numpy as np
import pytest
from botocore.stub import ANY, Stubber

from conftest import signup
from fitverse_api import cache, storage
from fitverse_api.uploads import kind_of
from test_stores import HDR, add_product, brand_owner, shopper

# ---------------------------------------------------------------- upload checks


def _jpeg() -> bytes:
    ok, buf = cv2.imencode(".jpg", np.full((60, 40, 3), 200, np.uint8))
    return buf.tobytes()


def _bomb_png(w=20000, h=20000) -> bytes:
    """A tiny PNG whose header claims 400 million pixels."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\x00" * 64)) + chunk(b"IEND", b""))


@pytest.mark.parametrize("head,kind", [
    (b"\xff\xd8\xff\xe0rest", "jpeg"), (b"\x89PNG\r\n\x1a\nxxxx", "png"), (b"RIFF\x10\x00\x00\x00WEBPVP8 ", "webp"),
    (b"glTF\x02\x00\x00\x00", "glb"), (b"sku,name,category\nA,B,kurta\n", "text"), ("नाम,साइज़\n".encode(), "text"),
    (b"%PDF-1.4", "text"), (b"MZ\x90\x00\x03\x00", None), (b"\x00\x00\x00\x18ftypheic", None), (b"GIF89a\x01\x00", None),
])
def test_file_kinds_come_from_the_first_bytes(head, kind):
    assert kind_of(head) == kind


def _wardrobe_upload(client, data: bytes, field="photo", name="x.jpg"):
    return client.post("/api/v1/wardrobe/items", data={field: (io.BytesIO(data), name)}, headers=HDR,
                       content_type="multipart/form-data")


@pytest.mark.parametrize("data", [
    b"%PDF-1.4 this is a document",
    b"MZ\x90\x00 an exe renamed to .jpg",
    b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>",
    b"glTF\x02\x00\x00\x00 a model in a photo field",
])
def test_a_photo_field_takes_only_pictures_whatever_the_name_says(client, data):
    signup(client)
    r = _wardrobe_upload(client, data)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "bad_image"
    assert "photo" in r.get_json()["error"]["fields"]


def test_signed_out_uploads_get_401_before_any_file_check(client):
    assert _wardrobe_upload(client, b"%PDF").status_code == 401


def test_unknown_upload_fields_are_refused(client):
    signup(client)
    r = _wardrobe_upload(client, _jpeg(), field="script")
    assert r.status_code == 422 and r.get_json()["error"]["fields"]["script"]


def test_a_decompression_bomb_is_refused_without_decoding(client):
    signup(client)
    r = _wardrobe_upload(client, _bomb_png(), name="small.png")
    assert r.status_code in (413, 422), r.get_json()
    assert client.get("/api/v1/wardrobe/items").get_json()["items"] == []


def test_a_model_field_takes_only_glb(client):
    brand_owner(client)
    r = client.post("/api/v1/brand/place-products", json={"sku": "SOFA-1", "name": "Sofa", "kind": "sofa",
                                                           "widthCm": 210, "depthCm": 90, "heightCm": 85})
    pid = r.get_json()["product"]["id"]
    r = client.post(f"/api/v1/brand/place-products/{pid}/model", data={"model": (io.BytesIO(_jpeg()), "sofa.glb")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "bad_model"


def test_a_csv_field_refuses_binary(client):
    brand_owner(client)
    r = client.post("/api/v1/brand/products/import", data={"file": (io.BytesIO(_jpeg()), "chart.csv")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "bad_csv"


# ---------------------------------------------------------------- R2 storage (botocore's stubber: no network)

@pytest.fixture()
def r2(monkeypatch):
    for k, v in {"R2_ACCOUNT_ID": "acct", "R2_ACCESS_KEY_ID": "id", "R2_SECRET_ACCESS_KEY": "secret",
                 "R2_BUCKET": "fv-test"}.items():
        monkeypatch.setenv(k, v)
    storage._client.cache_clear()
    client = storage._client()
    stub = Stubber(client)
    stub.activate()
    yield stub
    stub.deactivate()
    storage._client.cache_clear()


def test_r2_is_used_only_when_all_its_settings_are_present(monkeypatch):
    for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"):
        monkeypatch.delenv(k, raising=False)
    assert storage.backend() == "disk"
    monkeypatch.setenv("R2_BUCKET", "fv")
    assert storage.backend() == "disk"           # half-configured: stay on disk rather than fail


def test_r2_endpoint_is_the_accounts_own(r2):
    assert storage._client().meta.endpoint_url == "https://acct.r2.cloudflarestorage.com"


def test_r2_put_read_copy_delete(app, r2):
    s = storage.WARDROBE
    r2.add_response("put_object", {}, {"Bucket": "fv-test", "Key": "wardrobe/w1-aa.png", "Body": b"png", "ContentType": "image/png"})
    r2.add_response("get_object", {"Body": io.BytesIO(b"png")}, {"Bucket": "fv-test", "Key": "wardrobe/w1-aa.png"})
    r2.add_client_error("get_object", "NoSuchKey", http_status_code=404)
    r2.add_response("copy_object", {}, {"Bucket": "fv-test", "Key": "wardrobe/w2-bb.png",
                                        "CopySource": {"Bucket": "fv-test", "Key": "wardrobe/w1-aa.png"}})
    r2.add_response("delete_object", {}, {"Bucket": "fv-test", "Key": "wardrobe/w1-aa.png"})
    r2.add_client_error("delete_object", "InternalError", http_status_code=500)
    with app.app_context():
        s.put("w1-aa.png", b"png", "image/png")
        assert s.read("w1-aa.png") == b"png"
        assert s.read("gone.png") is None
        s.copy("w1-aa.png", "w2-bb.png")
        s.delete("w1-aa.png")
        s.delete("w2-bb.png")                     # R2 trouble on delete is logged, never an error for the user
    r2.assert_no_pending_responses()
    assert not (storage.MEDIA_ROOT / "wardrobe" / "w1-aa.png").exists()     # nothing went to the disk


def test_product_photo_on_r2_is_stored_there_and_served_with_cdn_headers(client, r2):
    brand_owner(client)
    p = add_product(client)
    g = np.full((600, 500, 3), 240, np.uint8)
    cv2.fillPoly(g, [np.array([[150, 60], [350, 60], [460, 160], [400, 210], [360, 170], [360, 560], [140, 560],
                               [140, 170], [100, 210], [40, 160]])], (30, 120, 200))
    ok, buf = cv2.imencode(".jpg", g)
    r2.add_response("put_object", {}, {"Bucket": "fv-test", "Key": ANY, "Body": ANY, "ContentType": "image/png"})
    r = client.post(f"/api/v1/brand/products/{p['id']}/photo", data={"photo": (io.BytesIO(buf.tobytes()), "k.jpg")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    url = r.get_json()["product"]["image"]
    name = url.rsplit("/", 1)[-1]
    assert not (storage.MEDIA_ROOT / name).exists()
    r2.add_response("get_object", {"Body": io.BytesIO(b"\x89PNG\r\n\x1a\nfake")}, {"Bucket": "fv-test", "Key": f"products/{name}"})
    img = client.get(url)
    assert img.status_code == 200 and img.data.startswith(b"\x89PNG") and img.mimetype == "image/png"
    assert img.headers["Cache-Control"] == "public, max-age=86400, s-maxage=86400"
    r2.assert_no_pending_responses()


# ---------------------------------------------------------------- cache and cache headers

def test_cache_round_trip_and_expiry(app, monkeypatch):
    with app.app_context():
        cache.put("t:1", {"a": [1, 2]}, ttl=60)
        assert cache.get("t:1") == {"a": [1, 2]}
        clock = [cache.time.monotonic()]
        monkeypatch.setattr(cache.time, "monotonic", lambda: clock[0])
        clock[0] += 61
        assert cache.get("t:1") is None


def test_redis_down_falls_back_to_memory(app, monkeypatch):
    monkeypatch.setitem(app.config, "REDIS_URL", "redis://127.0.0.1:1/0")      # nothing listens on port 1
    monkeypatch.setattr(cache, "_down_until", 0.0)
    cache._clients.clear()
    with app.app_context():
        cache.put("t:2", 5)
        assert cache.get("t:2") == 5
        assert cache.stats()["up"] is False
    cache._clients.clear()


def test_real_redis_when_one_is_running(app, monkeypatch):
    import redis
    try:
        redis.Redis(port=6380, socket_connect_timeout=0.3).ping()
    except Exception:
        pytest.skip("no dev Redis on 6380")
    monkeypatch.setitem(app.config, "REDIS_URL", "redis://127.0.0.1:6380/15")
    monkeypatch.setattr(cache, "_down_until", 0.0)
    cache._clients.clear()
    with app.app_context():
        cache.put("t:3", {"x": 1}, ttl=5)
        assert redis.Redis(port=6380, db=15).ttl("fv:t:3") > 0
        cache.clear_local()
        assert cache.get("t:3") == {"x": 1}                                    # from Redis, not this process
        redis.Redis(port=6380, db=15).flushdb()
    cache._clients.clear()


def test_fit_check_is_cached_and_a_new_measurement_or_chart_is_a_new_answer(client, monkeypatch):
    from fitverse_api import stores
    calls = []
    real = stores.fitlib.recommend
    monkeypatch.setattr(stores.fitlib, "recommend", lambda *a, **k: calls.append(1) or real(*a, **k))
    brand_owner(client)
    p = add_product(client)
    shopper(client)
    url = "/api/v1/p/trichy-threads/KUR-001/fit"
    first = client.post(url, json={}).get_json()
    second = client.post(url, json={}).get_json()
    assert first == second and len(calls) == 1
    # every check still counts in the brand's results, cached or not
    assert first["recommended"]["size"] in ("S", "M", "L")
    client.put("/api/v1/measurements", json={"values": {"height": 172, "chest": 108, "waist": 100, "hip": 110,
                                                        "shoulder": 44, "sleeve": 60}})
    third = client.post(url, json={}).get_json()
    assert len(calls) == 2 and third["recommended"]["size"] != first["recommended"]["size"]
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "Saree2026"})
    client.put(f"/api/v1/brand/products/{p['id']}", json={**{k: v for k, v in add_product.__defaults__[0].items()},
                                                          "sizes": [{"label": "XL", "chest": 120, "waist": 112,
                                                                     "hip": 120, "shoulder": 47, "sleeve": 62}]})
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "shopper@example.com", "password": "Saree2026"})
    assert client.post(url, json={}).get_json()["recommended"]["size"] == "XL" and len(calls) == 3


def test_private_files_never_get_shared_cache_headers(client):
    signup(client)
    import base64
    ok, buf = cv2.imencode(".png", np.full((40, 30, 3), 90, np.uint8))
    r = client.post("/api/v1/looks/saved", json={"name": "Mine", "accessories": [],
                                                 "photo": "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()})
    assert r.status_code == 201, r.get_json()
    lk = r.get_json()["look"]
    ph = client.get(f"/api/v1/looks/saved/{lk['id']}/photo")
    assert ph.status_code == 200 and ph.headers["Cache-Control"].startswith("private")
    assert "s-maxage" not in ph.headers["Cache-Control"]


# ---------------------------------------------------------------- structured logs

def test_request_log_is_one_json_line_without_bodies_queries_or_tokens(app, client, monkeypatch):
    import json as _json
    import logging

    from fitverse_api import logs
    lines = []

    class Grab(logging.Handler):
        def emit(self, record):
            lines.append(logs.JsonFormatter().format(record))
    h = Grab()
    h.addFilter(logs._RequestId())
    access = logging.getLogger("fitverse.access")
    access.addHandler(h)
    try:
        client.post("/api/v1/auth/login?email=leak@example.com", json={"email": "asha@example.com", "password": "Secret2026"},
                    headers={"X-Request-ID": "support-ticket-1234"})
        r = client.get("/api/v1/boards/SECRET-BOARD-TOKEN")
    finally:
        access.removeHandler(h)
    assert r.headers["X-Request-ID"] and len(r.headers["X-Request-ID"]) == 16
    first, second = (_json.loads(x) for x in lines[:2])
    assert first["route"] == "/api/v1/auth/login" and first["method"] == "POST" and first["status"] in (401, 422)
    assert first["rid"] == "support-ticket-1234" and first["ms"] >= 0
    assert second["route"] == "/api/v1/boards/<token>"
    text = "\n".join(lines)
    for secret in ("leak@example.com", "asha@example.com", "Secret2026", "SECRET-BOARD-TOKEN", "127.0.0.1"):
        assert secret not in text


def test_a_strange_request_id_is_replaced(client):
    r = client.get("/api/v1/health", headers={"X-Request-ID": "bad id with spaces/and/slashes"})
    assert r.headers["X-Request-ID"] != "bad id with spaces/and/slashes" and len(r.headers["X-Request-ID"]) == 16


def test_pillow_imagemath_is_never_used():
    """pip-audit lists CVE-2026-137940 (Pillow 13.0.0, no fixed release yet): ImageMath divide/modulo on a
    crafted TIFF can crash the process. FitVerse never uses ImageMath and refuses TIFF uploads; this keeps it so."""
    from pathlib import Path
    src = Path(__file__).resolve().parents[1] / "fitverse_api"
    users = [p.name for p in src.rglob("*.py") if "ImageMath" in p.read_text(encoding="utf-8")]
    assert users == []
    assert kind_of(b"II*\x00\x08\x00\x00\x00") is None and kind_of(b"MM\x00*\x00\x00\x00\x08") is None   # TIFF headers
