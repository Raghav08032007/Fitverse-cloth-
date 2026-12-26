"""Where picture and 3D files live: the server's disk, or Cloudflare R2 (S3-compatible), chosen by settings.

Development and a single Render server use the disk (media/<area>/<name>). With R2_BUCKET,
R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY set, files go to one *private* R2 bucket
and are always served through the API, which checks who may see them (a draft 3D model, a shopper's
wardrobe). Files anyone may see (shop product photos, live 3D models) are sent with CDN cache
headers, so the edge in front of the API (Vercel) keeps a copy near the shopper. A public bucket
isn't used on purpose: it would make every file in it public, shoppers' wardrobe photos included.

Photos of people are never stored here at all (see test_no_photos_kept.py).
"""

from __future__ import annotations

import os
import shutil
from functools import lru_cache
from pathlib import Path

from flask import Response, current_app, g, send_from_directory

MEDIA_ROOT = Path(__file__).resolve().parents[1] / "media"


def r2_settings() -> dict | None:
    keys = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")
    vals = {k: os.environ.get(k, "") for k in keys}
    if not all(vals.values()):
        return None
    vals["R2_ENDPOINT"] = os.environ.get("R2_ENDPOINT") or f"https://{vals['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com"
    return vals


@lru_cache(maxsize=1)
def _client():
    import boto3
    from botocore.config import Config as BotoConfig

    s = r2_settings()
    return boto3.client("s3", endpoint_url=s["R2_ENDPOINT"], aws_access_key_id=s["R2_ACCESS_KEY_ID"],
                        aws_secret_access_key=s["R2_SECRET_ACCESS_KEY"], region_name="auto",
                        config=BotoConfig(retries={"max_attempts": 4, "mode": "standard"}, connect_timeout=5, read_timeout=30))


def backend() -> str:
    return "r2" if r2_settings() else "disk"


class Store:
    """One kind of file (designs, looks, wardrobe, place, products): put, read, delete, serve."""

    def __init__(self, area: str):
        self.area = area
        self.dir = MEDIA_ROOT / area if area else MEDIA_ROOT
        self.dir.mkdir(parents=True, exist_ok=True)

    def _key(self, name: str) -> str:
        return f"{self.area}/{name}" if self.area else f"products/{name}"

    def path(self, name: str) -> Path:
        return self.dir / name

    def put(self, name: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        if backend() == "r2":
            _client().put_object(Bucket=r2_settings()["R2_BUCKET"], Key=self._key(name), Body=data, ContentType=content_type)
        else:
            self.path(name).write_bytes(data)

    def read(self, name: str) -> bytes | None:
        if backend() == "r2":
            try:
                return _client().get_object(Bucket=r2_settings()["R2_BUCKET"], Key=self._key(name))["Body"].read()
            except _client().exceptions.NoSuchKey:
                return None
        p = self.path(name)
        return p.read_bytes() if p.exists() else None

    def exists(self, name: str) -> bool:
        if backend() == "r2":
            try:
                _client().head_object(Bucket=r2_settings()["R2_BUCKET"], Key=self._key(name))
                return True
            except Exception:
                return False
        return self.path(name).exists()

    def copy(self, src: str, dst: str) -> None:
        if backend() == "r2":
            b = r2_settings()["R2_BUCKET"]
            _client().copy_object(Bucket=b, Key=self._key(dst), CopySource={"Bucket": b, "Key": self._key(src)})
        else:
            shutil.copyfile(self.path(src), self.path(dst))

    def delete(self, name: str | None) -> None:
        """Remove a file; never fails (a file still open on Windows, or already gone, is left)."""
        if not name:
            return
        try:
            if backend() == "r2":
                _client().delete_object(Bucket=r2_settings()["R2_BUCKET"], Key=self._key(name))
            else:
                self.path(name).unlink(missing_ok=True)
        except Exception:
            current_app.logger.warning("could not delete %s/%s", self.area or "products", name)

    def names(self) -> list[tuple[str, float]]:
        """Every file in this area with its last-change time (seconds since 1970), for the clean-up job."""
        if backend() == "r2":
            out, prefix = [], self._key("")
            for page in _client().get_paginator("list_objects_v2").paginate(Bucket=r2_settings()["R2_BUCKET"], Prefix=prefix):
                for o in page.get("Contents", []):
                    out.append((o["Key"][len(prefix):], o["LastModified"].timestamp()))
            return out
        return [(p.name, p.stat().st_mtime) for p in self.dir.iterdir() if p.is_file()]

    def serve(self, name: str, mimetype: str | None = None, max_age: int = 0, cdn: bool = False) -> Response:
        """Send a file. cdn=True only for files anyone may see: the edge may then keep a copy."""
        if cdn:
            g.cdn_cache = max_age or 86400
        if backend() == "r2":
            data = self.read(name)
            if data is None:
                from .errors import ApiError
                raise ApiError(404, "not_found", "Not found.")
            resp = Response(data, mimetype=mimetype or _guess(name))
            resp.headers["Cache-Control"] = f"private, max-age={max_age}" if max_age else "no-store"
            return resp
        return send_from_directory(self.dir, name, mimetype=mimetype, max_age=max_age)


def _guess(name: str) -> str:
    return {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "glb": "model/gltf-binary", "webp": "image/webp"}.get(
        name.rsplit(".", 1)[-1].lower(), "application/octet-stream")


DESIGNS = Store("designs")
LOOKS = Store("looks")
WARDROBE = Store("wardrobe")
PRODUCTS = Store("")          # shop product cut-outs (media/ itself, as before)
PLACE = Store("")             # Place photos and 3D models share media/ with products (names never clash: p… / pl…)
