"""One check for every uploaded file, the first time a route reads it (Phase 27, OWASP file upload).

Each upload form field carries one kind of file. We look at the file's first bytes (its "magic
number"), never at its name or the browser's stated type, which anyone can fake. A file whose
first bytes don't match its field is refused with 422 before it is decoded. A field we don't
know is refused too, so a new upload route has to be added here on purpose.

Pictures are also capped in pixels (a tiny file can claim to be a 50,000 x 50,000 picture and
use gigabytes of memory when decoded: a "decompression bomb").
"""

from __future__ import annotations

import warnings

from PIL import Image

from .errors import ApiError

# A 64-megapixel photo is bigger than any phone camera makes at our 8 MB size limit.
MAX_PIXELS = 64_000_000

IMAGE_FIELDS = {"photo", "thumb", "front", "side", "frame", "person", "garment", "keep"}  # keep: the garment's drawn shape (Old clothes away)
MODEL_FIELDS = {"model", "ar"}
TEXT_FIELDS = {"file"}                     # CSV uploads (size charts, sales)


def kind_of(head: bytes) -> str | None:
    """'jpeg' | 'png' | 'webp' | 'glb' | 'text' | None, from a file's first bytes."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head.startswith(b"glTF"):
        return "glb"
    if head and b"\x00" not in head:
        try:
            head.decode("utf-8")
            return "text"
        except UnicodeDecodeError:
            # a cut in the middle of a multi-byte letter at the end of the sample is fine
            try:
                head[:-3].decode("utf-8")
                return "text"
            except UnicodeDecodeError:
                return None
    return None


def check_files(files) -> None:
    if not files:
        return
    for field, f in files.items(multi=True):
        if field in IMAGE_FIELDS:
            want, code, words = {"jpeg", "png", "webp"}, "bad_image", "a JPEG, PNG or WebP picture"
        elif field in MODEL_FIELDS:
            want, code, words = {"glb"}, "bad_model", "a .glb 3D model"
        elif field in TEXT_FIELDS:
            want, code, words = {"text"}, "bad_csv", "a CSV text file"
        else:
            raise ApiError(422, "invalid_input", "That upload isn't expected here.", {field: "Unexpected file."})
        stream = f.stream
        pos = stream.tell()
        head = stream.read(512)
        stream.seek(pos)
        if not head:
            continue                       # empty: each route says "that photo is empty" in its own words
        if kind_of(head) not in want:
            # photos keep the long-standing wording, which is translated into every app language
            msg = "That file isn't a photo we can read. Use a JPEG or PNG." if code == "bad_image" else f"That file isn't {words}."
            raise ApiError(422, code, msg, {field: f"This must be {words}."})


def init(app) -> None:
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    # Pillow only warns between 1x and 2x the limit; we refuse.
    warnings.simplefilter("error", Image.DecompressionBombWarning)
