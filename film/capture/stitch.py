"""Stitch zoom tiles (row-major) into one PNG: python3 stitch.py out.png cols tile1 tile2 ... [--crop l,t,r,b]
Tiles come from the Chrome zoom tool at device resolution; each row takes the height of its first tile."""
import sys
from PIL import Image
args = sys.argv[1:]; crop = None
if "--crop" in args:
    i = args.index("--crop"); crop = tuple(int(x) for x in args[i + 1].split(",")); args = args[:i] + args[i + 2:]
out, cols, tiles = args[0], int(args[1]), [Image.open(p).convert("RGB") for p in args[2:]]
rows = [tiles[r:r + cols] for r in range(0, len(tiles), cols)]
W = sum(t.size[0] for t in rows[0]); H = sum(r[0].size[1] for r in rows)
img = Image.new("RGB", (W, H), "white"); y = 0
for r in rows:
    x = 0
    for t in r: img.paste(t, (x, y)); x += t.size[0]
    y += r[0].size[1]
if crop: img = img.crop(crop)
img.save(out); print(out, img.size)
