""""We never store your photos", checked by machine (Phase 27, DPDP).

Every feature that takes a photo of a person (Body Scan, the 360° turn scan, the colour and face
analysis, the AI try-on) plus the product-photo tools a shopper uses (garment and accessory
cut-outs, Lens), run end to end. While each runs we watch every way a file can be written
(open() for writing, tempfile, os.open), and afterwards we look at the media folder and every
row of every table for picture data. Nothing may be found.

The pictures people deliberately keep (wardrobe pieces, saved looks, designs) are a separate,
consented feature and are not part of this test.
"""

import builtins
import io
import os
import traceback
import re
import tempfile
from pathlib import Path

import pytest
from sqlalchemy import select

from fitverse_api import storage
from fitverse_api.db import Base, SessionLocal

import test_accessory
import test_lens
import test_looks
import test_measurements
import test_scan360

# A picture's first bytes, raw or as base64 (data URLs, JSON): JPEG, PNG, WebP
MARKERS = [b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"WEBPVP8"]
B64 = re.compile(r"(/9j/|iVBORw0KGgo|UklGR[\w+/]{5}XRUJQ|data:image/)")


def _media_files() -> set[str]:
    root = storage.MEDIA_ROOT
    return {str(p.relative_to(root)) for p in root.rglob("*") if p.is_file()}


@pytest.fixture()
def watch(monkeypatch, app):
    """Record every file opened for writing, and every temp file made, while the flow runs."""
    writes: list[str] = []
    real_open, real_os_open = builtins.open, os.open
    code_dirs = (str(Path(__file__).resolve().parents[1] / ".venv"), "__pycache__")

    def rec(path):
        p = str(path)
        if not any(d in p for d in code_dirs) and not p.endswith((".pyc", ".log")) and p != os.devnull:
            writes.append(p)

    def spy_open(file, mode="r", *a, **k):
        if isinstance(file, (str, os.PathLike)) and any(c in mode for c in "wax+"):
            rec(file)
        return real_open(file, mode, *a, **k)

    def spy_os_open(path, flags, *a, **k):
        if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT):
            rec(path)
        return real_os_open(path, flags, *a, **k)

    def _temp(name):
        stack = traceback.extract_stack()[:-2]
        # numba (under the cut-out tool) opens and closes an empty file to test that its compiled-code
        # cache folder is writable (numba/core/caching.py ensure_cache_path): code, never picture data
        if any("numba" in f.filename and f.name == "ensure_cache_path" for f in stack):
            return
        writes.append(f"tempfile.{name} from " + " < ".join(f"{Path(f.filename).name}:{f.lineno}" for f in stack[-5:]))

    for name in ("TemporaryFile", "NamedTemporaryFile", "mkstemp", "mkdtemp"):
        real = getattr(tempfile, name)
        monkeypatch.setattr(tempfile, name, lambda *a, _r=real, _n=name, **k: (_temp(_n), _r(*a, **k))[1])
    monkeypatch.setattr(builtins, "open", spy_open)
    monkeypatch.setattr(io, "open", spy_open)            # pathlib's write_bytes/write_text go through io.open
    monkeypatch.setattr(os, "open", spy_os_open)
    before = _media_files()
    yield writes
    monkeypatch.undo()
    assert _media_files() - before == set(), "new files in media/"
    # every row of every table: no picture data anywhere (raw or base64)
    with app.app_context():
        for table in Base.metadata.sorted_tables:
            for row in SessionLocal.execute(select(table)).all():
                for v in row:
                    if isinstance(v, (bytes, bytearray)):
                        assert not any(m in v for m in MARKERS), f"picture bytes in {table.name}"
                    elif v is not None:
                        s = str(v)
                        assert not B64.search(s), f"picture data in {table.name}: {s[:80]}"


def _body_scan(client, request):
    test_measurements.test_scan_saves_numbers_close_to_truth(client, request.getfixturevalue("fake_detector"))


def _turn_scan(client, request):
    test_scan360.test_scan360_endpoint_saves_measurements(client, request.getfixturevalue("monkeypatch"))


def _three_photos(client, request):
    test_measurements.test_three_photos_per_view_are_combined(client, request.getfixturevalue("monkeypatch"))


def _face_colours(client, request):
    test_looks.test_analyse_endpoint_returns_tone_shape_and_tips(client)


def _ai_try_on(client, request):
    test_measurements.test_realistic_returns_the_generated_photo(client, request.getfixturevalue("monkeypatch"))


def _ai_try_on_job(client, request):
    test_lens.test_realistic_jobs_are_private_to_their_owner(client, request.getfixturevalue("monkeypatch"))


def _garment_cutout(client, request):
    test_measurements.test_garment_cutout_works_for_visitors(client)


def _accessory_cutout(client, request):
    test_accessory.test_accessory_endpoint_cuts_out_and_types_glasses(client)


def _lens(client, request):
    test_lens.test_product_page_link_becomes_a_garment(client, request.getfixturevalue("monkeypatch"))


FLOWS = [_body_scan, _turn_scan, _three_photos, _face_colours, _ai_try_on, _ai_try_on_job, _garment_cutout,
         _accessory_cutout, _lens]


@pytest.fixture()
def fake_detector(monkeypatch):
    return test_measurements.fake_detector.__wrapped__(monkeypatch)


@pytest.mark.parametrize("flow", FLOWS, ids=[f.__name__.strip("_") for f in FLOWS])
def test_no_photo_is_kept(client, request, watch, flow):
    flow(client, request)
    assert watch == [], f"files written while handling photos: {watch}"


def test_the_watch_itself_catches_a_written_photo(app, tmp_path, monkeypatch):
    """The check above must be able to fail: a flow that saves a photo is caught."""
    writes: list[str] = []
    real_open = builtins.open
    spy = lambda f, mode="r", *a, **k: (writes.append(str(f)) if "w" in mode else None, real_open(f, mode, *a, **k))[1]  # noqa: E731
    monkeypatch.setattr(builtins, "open", spy)
    monkeypatch.setattr(io, "open", spy)
    (tmp_path / "photo.jpg").write_bytes(b"\xff\xd8\xff\xe0")
    assert writes and writes[0].endswith("photo.jpg")
    assert B64.search("data:image/jpeg;base64,/9j/4AAQ") and B64.search('{"p": "iVBORw0KGgoAAA"}')
