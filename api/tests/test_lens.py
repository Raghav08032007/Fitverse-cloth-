import io
import socket

import cv2
import numpy as np
import pytest

from conftest import signup
from fitverse_api import lens

HDR = {"X-FitVerse": "1"}


def _dns(monkeypatch, mapping):
    real = socket.getaddrinfo

    def fake(host, port, *a, **kw):
        if host in mapping:
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (mapping[host], port))]
        return real(host, port, *a, **kw)

    monkeypatch.setattr(socket, "getaddrinfo", fake)


@pytest.mark.parametrize("url", [
    "ftp://shop.example.in/x.jpg", "file:///etc/passwd", "javascript:alert(1)", "http://", "https://shop.example.in:8080/a.jpg",
])
def test_bad_links_are_refused(url):
    with pytest.raises(lens.LensError):
        lens.check_url(url)


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.10", "172.16.0.1", "169.254.169.254", "0.0.0.0", "::1", "fc00::1"])
def test_private_addresses_are_blocked(monkeypatch, ip):
    _dns(monkeypatch, {"sneaky.example": ip})
    with pytest.raises(lens.LensError) as e:
        lens.check_url("http://sneaky.example/shirt.jpg")
    assert e.value.code == "blocked"


def test_public_address_is_allowed(monkeypatch):
    _dns(monkeypatch, {"shop.example.in": "93.184.216.34"})
    assert lens.check_url("https://shop.example.in/p/kurta") == "https://shop.example.in/p/kurta"


def test_redirect_to_private_address_is_blocked(monkeypatch):
    _dns(monkeypatch, {"shop.example.in": "93.184.216.34", "internal.example": "10.1.2.3"})

    class R:
        status_code = 302
        headers = {"Location": "http://internal.example/admin"}

        def close(self):
            pass

    monkeypatch.setattr(lens.requests, "get", lambda *a, **kw: R())
    with pytest.raises(lens.LensError) as e:
        lens.fetch("https://shop.example.in/p", lens.MAX_PAGE)
    assert e.value.code == "blocked"


@pytest.mark.parametrize("html,expected", [
    ('<meta property="og:image" content="/img/kurta.jpg"><meta property="og:title" content="Blue kurta">',
     ("https://shop.example.in/img/kurta.jpg", "Blue kurta")),
    ('<meta name="twitter:image" content="https://cdn.example.in/t.png"><title>Tee</title>', ("https://cdn.example.in/t.png", "Tee")),
    ('<link rel="image_src" href="a.webp">', ("https://shop.example.in/p/a.webp", "")),
    ('<img src="small.jpg" width="20" height="20"><img src="big.jpg" width="800" height="1000">', ("https://shop.example.in/p/big.jpg", "")),
    ("<p>no images here</p>", (None, "")),
])
def test_product_image_is_found_like_link_previews(html, expected):
    assert lens.product_image_from_html(html, "https://shop.example.in/p/") == expected


class _R:
    def __init__(self, body, ctype):
        self.status_code, self.headers, self._b = 200, {"Content-Type": ctype}, body

    def iter_content(self, n):
        yield self._b

    def close(self):
        pass


def test_product_page_link_becomes_a_garment(client, monkeypatch):
    _dns(monkeypatch, {"shop.example.in": "93.184.216.34"})
    g = np.full((600, 500, 3), 245, np.uint8)
    cv2.fillPoly(g, [np.array([[150, 60], [350, 60], [460, 160], [400, 210], [360, 170], [360, 560], [140, 560], [140, 170], [100, 210], [40, 160]])], (30, 120, 200))
    jpg = cv2.imencode(".jpg", g)[1].tobytes()
    page = b'<html><head><meta property="og:title" content="Teal tee"><meta property="og:image" content="/media/tee.jpg"></head></html>'
    monkeypatch.setattr(lens.requests, "get", lambda url, **kw: _R(jpg, "image/jpeg") if url.endswith(".jpg") else _R(page, "text/html; charset=utf-8"))
    r = client.post("/api/v1/lens", json={"url": "https://shop.example.in/products/teal-tee"})
    body = r.get_json()
    assert r.status_code == 200, body
    assert body["title"] == "Teal tee" and body["source"] == "shop.example.in" and body["image"].startswith("data:image/png")


def test_page_without_photo_is_explained(client, monkeypatch):
    _dns(monkeypatch, {"shop.example.in": "93.184.216.34"})
    monkeypatch.setattr(lens.requests, "get", lambda url, **kw: _R(b"<html><p>hi</p></html>", "text/html"))
    r = client.post("/api/v1/lens", json={"url": "https://shop.example.in/p"})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "no_image"


def test_oversized_download_is_stopped(monkeypatch):
    _dns(monkeypatch, {"shop.example.in": "93.184.216.34"})

    class Big(_R):
        def iter_content(self, n):
            for _ in range(200):
                yield b"x" * 65536

    monkeypatch.setattr(lens.requests, "get", lambda url, **kw: Big(b"", "image/jpeg"))
    with pytest.raises(lens.LensError) as e:
        lens.fetch("https://shop.example.in/huge.jpg", lens.MAX_IMAGE)
    assert e.value.code == "too_large"


def test_lens_endpoint_explains_blocked_links(client, monkeypatch):
    _dns(monkeypatch, {"sneaky.example": "127.0.0.1"})
    r = client.post("/api/v1/lens", json={"url": "http://sneaky.example/a.jpg"})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "blocked"


@pytest.mark.parametrize("status,code", [(403, "store_blocked"), (401, "store_blocked"), (429, "store_blocked"), (404, "unreachable"), (500, "unreachable")])
def test_stores_that_refuse_us_are_named(client, monkeypatch, status, code):
    """H&M and others answer 403 to anything that isn't a person's browser: say so and offer the way
    round (copy the picture, or the Lens extension), without pretending to be a browser."""
    _dns(monkeypatch, {"www2.hm.example": "93.184.216.34"})
    seen = {}

    class Refused(_R):
        def __init__(self):
            super().__init__(b"Access Denied", "text/html")
            self.status_code = status

    def get(url, **kw):
        seen.update(kw.get("headers") or {})
        return Refused()
    monkeypatch.setattr(lens.requests, "get", get)
    r = client.post("/api/v1/lens", json={"url": "https://www2.hm.example/en_in/productpage.123.html"})
    err = r.get_json()["error"]
    assert r.status_code == 422 and err["code"] == code
    assert seen["User-Agent"].startswith("FitVerseLens/")          # we say who we are
    if code == "store_blocked":
        assert "Copy the product picture" in err["message"]


# ---------------------------------------------------------------- realistic try-on jobs

def test_realistic_jobs_are_private_to_their_owner(client, monkeypatch):
    import requests

    class R:
        def __init__(self, status, body=None, content=b""):
            self.status_code, self._b, self.content = status, body, content

        def json(self):
            return self._b

    calls = {"n": 0}

    # Leffa uses 16 steps for "fast"; FASHN (port 5201) uses 20.
    monkeypatch.setitem(client.application.config, "TRYON_URL", "http://127.0.0.1:5200")   # read from config (Phase 10)

    def fake_post(url, files=None, data=None, headers=None, timeout=None):
        assert url.endswith("/jobs") and data["fast"] == "0" and data["steps"] == "16"
        assert headers == {}  # the laptop services take no key
        return R(202, {"id": "job123", "position": 1})

    def fake_get(url, headers=None, timeout=None):
        if url.endswith("/result"):
            return R(200, content=b"\xff\xd8img")
        calls["n"] += 1
        return R(200, {"status": "running" if calls["n"] == 1 else "done", "position": 0, "progress": 0.5, "eta": 30})

    monkeypatch.setattr(requests, "post", fake_post)
    monkeypatch.setattr(requests, "get", fake_get)
    signup(client)
    photo = cv2.imencode(".jpg", np.full((200, 150, 3), 200, np.uint8))[1].tobytes()
    r = client.post("/api/v1/trial/realistic/jobs", headers=HDR, content_type="multipart/form-data",
                    data={"person": (io.BytesIO(photo), "p.jpg"), "garment": (io.BytesIO(photo), "g.jpg")})
    assert r.status_code == 202 and r.get_json()["id"] == "job123"
    first = client.get("/api/v1/trial/realistic/jobs/job123").get_json()
    assert first["status"] == "running" and first["progress"] == 0.5
    done = client.get("/api/v1/trial/realistic/jobs/job123").get_json()
    assert done["status"] == "done" and done["image"].startswith("data:image/jpeg;base64,")
    client.post("/api/v1/auth/logout")
    signup(client, email="other@example.com")
    assert client.get("/api/v1/trial/realistic/jobs/job123").status_code == 404


def test_cloud_tryon_gets_its_key_on_every_call(client, monkeypatch):
    """A cloud GPU service (ai-cloud/fashn_modal.py): the key goes with every call, FASHN's 20
    steps are used though the address has no port, and a refused key reads as 'not running'."""
    import requests

    class R:
        def __init__(self, status, body=None, content=b""):
            self.status_code, self._b, self.content = status, body, content

        def json(self):
            return self._b

    cfg = client.application.config
    monkeypatch.setitem(cfg, "TRYON_URL", "https://studio--fitverse-tryon.modal.run")
    monkeypatch.setitem(cfg, "TRYON_TOKEN", "test-key")
    monkeypatch.setitem(cfg, "TRYON_ENGINE", "")
    seen, answer = [], {"post": 202}
    key = {"Authorization": "Bearer test-key"}

    def fake_post(url, files=None, data=None, headers=None, timeout=None):
        seen.append(headers)
        assert data["steps"] == "20" and data["kind"] == "kurta"
        return R(answer["post"], {"id": "c1", "position": 1})

    def fake_get(url, headers=None, timeout=None):
        seen.append(headers)
        return R(200, content=b"\xff\xd8img") if url.endswith("/result") else R(200, {"status": "done", "position": 0, "progress": 1, "eta": 0})

    monkeypatch.setattr(requests, "post", fake_post)
    monkeypatch.setattr(requests, "get", fake_get)
    signup(client)
    photo = cv2.imencode(".jpg", np.full((200, 150, 3), 200, np.uint8))[1].tobytes()
    send = lambda: client.post("/api/v1/trial/realistic/jobs", headers=HDR, content_type="multipart/form-data",
                               data={"person": (io.BytesIO(photo), "p.jpg"), "garment": (io.BytesIO(photo), "g.jpg"), "category": "kurta"})
    assert send().status_code == 202
    assert client.get("/api/v1/trial/realistic/jobs/c1").get_json()["status"] == "done"
    assert seen == [key, key, key]  # start, status, picture
    answer["post"] = 401
    r = send()
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "tryon_offline"
