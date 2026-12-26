"""Prints the server's garment anchors for each PNG given (alpha > 127 is the garment), as JSON.
Used by e2e/phase7.spec.ts to check the browser port (src/lib/design/anchors.ts) matches."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "api"))
from fitverse_api.measure.garment import anchors  # noqa: E402

out = []
for p in sys.argv[1:]:
    a = np.array(Image.open(p).convert("RGBA"))[:, :, 3] > 127
    out.append(anchors(a))
print(json.dumps(out))
