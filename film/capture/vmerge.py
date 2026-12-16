"""Merge two overlapping vertical captures: python3 vmerge.py out.png a.png b.png approx_offset_px
b's top sits approx_offset_px below a's top; the exact offset is found by matching rows (+-12 px)."""
import sys
import numpy as np
from PIL import Image
out, a, b, off = sys.argv[1], Image.open(sys.argv[2]).convert("RGB"), Image.open(sys.argv[3]).convert("RGB"), int(sys.argv[4])
A, B = np.asarray(a, float), np.asarray(b, float)
best = None
for d in range(off - 12, off + 13):
    n = min(A.shape[0] - d, B.shape[0], 400)
    err = np.abs(A[d:d + n] - B[:n]).mean()
    if best is None or err < best[0]: best = (err, d)
d = best[1]; print("offset", d, "err", round(best[0], 3))
img = Image.new("RGB", (a.width, d + b.height), "white"); img.paste(a, (0, 0)); img.paste(b, (0, d)); img.save(out); print(out, img.size)
