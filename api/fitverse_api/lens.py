"""FitVerse Lens: bring a garment from any store into the Trial Room by its link.

A shopper pastes a product page link or an image link (or the Chrome extension sends the image
the shopper right-clicked). The server fetches it, finds the product image (og:image and
friends on product pages), cuts the garment out and returns it, without storing anything.

Fetching URLs for users is a classic SSRF risk, so every hop is checked:
- only http/https on ports 80/443;
- every address the host resolves to must be public (no loopback, private, link-local,
  reserved or multicast ranges, which also blocks cloud metadata at 169.254.169.254);
- redirects are followed by hand (at most 3), and each one is checked again;
- 10 s timeout, 8 MB limit for images, 2 MB for pages.
"""

from __future__ import annotations

import ipaddress
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import requests
from flask import Blueprint, jsonify, request

from .errors import ApiError
from .extensions import limiter
from .measure.geometry import MeasureError

bp = Blueprint("lens", __name__)
UA = "FitVerseLens/1.0 (+garment preview)"
MAX_IMAGE = 8 * 1024 * 1024
MAX_PAGE = 2 * 1024 * 1024


class LensError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def check_url(url: str) -> str:
    p = urlparse(url.strip())
    if p.scheme not in ("http", "https") or not p.hostname:
        raise LensError("bad_link", "Paste a link that starts with http:// or https://.")
    if p.port not in (None, 80, 443):
        raise LensError("bad_link", "That link uses an unusual port, so we can't open it.")
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise LensError("unreachable", "We couldn't find that website.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if not ip.is_global or ip.is_multicast:
            raise LensError("blocked", "That link points to a private network address, so we can't open it.")
    return url.strip()


def fetch(url: str, limit: int) -> tuple[bytes, str, str]:
    """GET with per-hop safety checks. Returns (body, content type, final url)."""
    for _ in range(4):
        check_url(url)
        try:
            r = requests.get(url, headers={"User-Agent": UA, "Accept": "text/html,image/*;q=0.9,*/*;q=0.5"},
                             timeout=10, stream=True, allow_redirects=False)
        except requests.RequestException:
            raise LensError("unreachable", "We couldn't open that link.")
        if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("Location"):
            url = urljoin(url, r.headers["Location"])
            r.close()
            continue
        if r.status_code in (401, 403, 429):
            # The store refuses requests that don't come from a person's browser (H&M, Zara and others
            # do this). We don't disguise ourselves to get round that; the shopper copies the picture from
            # the store page instead, which comes from their own browser. (The Lens extension sends us the
            # picture's address, which such stores may refuse too, so it isn't offered here.)
            r.close()
            raise LensError("store_blocked", "That store doesn't let other websites open its pages. Copy the product picture "
                            "from the store page and paste it here.")
        if r.status_code != 200:
            raise LensError("unreachable", f"That website answered with an error ({r.status_code}).")
        body = b""
        for chunk in r.iter_content(64 * 1024):
            body += chunk
            if len(body) > limit:
                r.close()
                raise LensError("too_large", "That file is too large.")
        return body, (r.headers.get("Content-Type") or "").split(";")[0].strip().lower(), url
    raise LensError("unreachable", "That link redirects too many times.")


class _ProductImage(HTMLParser):
    """Finds the product image and title the way link previews do."""

    def __init__(self):
        super().__init__()
        self.meta: dict[str, str] = {}
        self.imgs: list[tuple[str, int]] = []
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if key in ("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src", "image", "og:title"):
                self.meta.setdefault(key, a.get("content", ""))
        elif tag == "link" and a.get("rel", "").lower() == "image_src":
            self.meta.setdefault("image_src", a.get("href", ""))
        elif tag == "img" and a.get("src"):
            size = 0
            for d in ("width", "height"):
                try:
                    size += int(a.get(d, "0"))
                except ValueError:
                    pass
            self.imgs.append((a["src"], size))
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title and len(self.title) < 200:
            self.title += data


def product_image_from_html(html: str, base: str) -> tuple[str | None, str]:
    p = _ProductImage()
    try:
        p.feed(html)
    except Exception:
        pass
    for key in ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src", "image", "image_src"):
        if p.meta.get(key):
            return urljoin(base, p.meta[key]), (p.meta.get("og:title") or p.title).strip()
    big = sorted((s for s in p.imgs if not s[0].startswith("data:")), key=lambda x: -x[1])
    return (urljoin(base, big[0][0]) if big else None), (p.meta.get("og:title") or p.title).strip()


def garment_from_link(url: str, as_accessory: bool = False) -> dict:
    from .measure import garment

    body, ctype, final = fetch(url, MAX_PAGE if not url.lower().split("?")[0].endswith((".jpg", ".jpeg", ".png", ".webp")) else MAX_IMAGE)
    title = ""
    if ctype.startswith("text/html") or body[:200].lstrip().lower().startswith((b"<!doctype", b"<html")):
        img_url, title = product_image_from_html(body[:MAX_PAGE].decode("utf-8", errors="replace"), final)
        if not img_url:
            raise LensError("no_image", "We couldn't find a product photo on that page. Try right-clicking the photo and copying the image link.")
        body, ctype, final = fetch(img_url, MAX_IMAGE)
    try:
        if as_accessory:
            from . import accessory
            result = accessory.process(body)
        else:
            result = garment.process(body, quality="best")
    except MeasureError as e:
        raise LensError(e.code, e.message)
    result.update(title=title[:120], source=urlparse(final).hostname)
    return result


@bp.post("/lens")
@limiter.limit("20 per minute")
def lens():
    data = request.get_json(silent=True) or {}
    url = str(data.get("url", ""))
    if not url or len(url) > 2000:
        raise ApiError(422, "invalid_input", "Paste a product link.", {"url": "Paste a product link."})
    try:
        return jsonify(garment_from_link(url, as_accessory=data.get("as") == "accessory"))
    except LensError as e:
        raise ApiError(422, e.code, e.message, {"url": e.message})
