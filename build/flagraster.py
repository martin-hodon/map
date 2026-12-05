"""flagraster.py -- a flag's emblem traced colour by colour from its drawing, as `poly` layers of data/flags/*.txt
(a figure not made of parts: Andalusia's Hercules). Where build/flagtrace.py takes an SVG's own paths (plain ones
only), this renders the drawing (rsvg-convert), gives each pixel its nearest colour, and traces each colour's pixels
(potrace), simplified to fit.

  .venv/bin/python build/flagraster.py FLAG.svg X0,Y0,X1,Y1 BG COLOURS [options] > layers.txt
    X0..Y1     the emblem's box, in the drawing's own units (its viewBox)
    BG         the field round it (hex, comma-separated): what is near these and joined to the box's edge is not traced
    COLOURS    the colours traced (hex), bottom first
    --own N    the first colour the whole silhouette, each other only its own pixels, N pixels wider (no seams);
               without it each layer covers its colour and every one above it
    --fold C,C thin colours (the linework: black) folded into the colour nearest them -- a hairline is a hole in
               every layer over it; so is a pixel no colour fits (--fit 40: an antialiased edge)
    --open N   each colour's pixels opened by N first (specks, slivers gone)
    --min S    pieces and holes under S of the box's height across left out
    --per N    each layer simplified (from --tol 0.002 of the height up) to N characters at most
    --px N     the box rendered N pixels tall (900)
Prints the box's ratio ("[h:w]"), then a "+ #hex poly ..." line per layer: group them into motifs of under 5,000
characters (data/flags/*.txt es-an-*) and stack those in the arms (ES-AN-arms). Build of parts where the emblem has them
(a shield, castles, rings, an eagle shared by others): smaller and better than any trace.
"""
import sys, os, json, subprocess, tempfile
import numpy as np
from scipy import ndimage
import shapely
from shapely.geometry import shape, Polygon, MultiPolygon

args = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(zip([a[2:] for a in sys.argv[1:] if a.startswith("--")], [sys.argv[i + 1] for i, a in enumerate(sys.argv[1:], 1) if a.startswith("--")]))
svg, box, bg, cols = args[0], [float(v) for v in args[1].split(",")], args[2].split(","), args[3].split(",")
PX, MAX, SPECK = int(opt.get("px", 900)), int(opt.get("max", 4800)), float(opt.get("speck", 0.004))
hexrgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)] if len(h) == 7 else [int(c * 2, 16) for c in h[1:]], float)

# the drawing rendered so that the box is PX tall, cropped to it
x0, y0, x1, y1 = box
tmp = tempfile.mkdtemp()
import re
head = open(svg).read(2000)
m = re.search(r'viewBox="([\d.\s-]+)"', head)
if m: VW, VH = [float(v) for v in m.group(1).split()[2:]]
else: VW, VH = float(re.search(r'width="([\d.]+)', head).group(1)), float(re.search(r'height="([\d.]+)', head).group(1))
k = PX / (y1 - y0)
W = int(round(VW * k))
subprocess.run(["rsvg-convert", "-w", str(W), svg, "-o", f"{tmp}/full.png"], check=True)
cx0, cy0, cw, ch = int(x0 * k), int(y0 * k), int((x1 - x0) * k), int((y1 - y0) * k)
subprocess.run(["magick", f"{tmp}/full.png", "-background", "white", "-flatten", "-crop", f"{cw}x{ch}+{cx0}+{cy0}", "+repage", "-compress", "none", f"{tmp}/c.ppm"], check=True)
tok = open(f"{tmp}/c.ppm").read().split()
w, h = int(tok[1]), int(tok[2])
img = np.array(tok[4:], dtype=float).reshape(h, w, 3)

# each pixel to its nearest colour; the field round the emblem left out
idx = np.stack([((img - hexrgb(c)) ** 2).sum(-1) for c in cols]).argmin(0)
near = np.stack([((img - hexrgb(c)) ** 2).sum(-1) for c in bg]).min(0) < 40 ** 2   # (the field: near one of its colours
lab, n = ndimage.label(near)                                                        #  and joined to the box's edge)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
out_ = np.isin(lab, list(edge))
# thin colours (the linework) folded into the colour nearest them: a hairline is a hole in every layer above it
FOLD = [c for c in opt.get("fold", "").split(",") if c]
dist = np.stack([((img - hexrgb(c)) ** 2).sum(-1) for c in cols]).min(0)
fold = (np.isin(idx, [cols.index(c) for c in FOLD if c in cols]) | (dist > float(opt.get("fit", 40)) ** 2)) & ~out_   # (and a blend of two at an edge)
if fold.any():
    _, (ri, ci) = ndimage.distance_transform_edt(fold | out_, return_indices=True)
    idx = np.where(fold, idx[ri, ci], idx)
    # (a pixel next to the field only: the emblem's edge, its nearest emblem colour)
    still = np.isin(idx, [cols.index(c) for c in FOLD if c in cols]) & ~out_
    if still.any():
        _, (ri, ci) = ndimage.distance_transform_edt(still | out_ | fold, return_indices=True); idx = np.where(still, idx[ri, ci], idx)
MIN = float(opt.get("min", 0.0))

def trace(mask):
    """a mask -> shapely (multi)polygon in pixels, y down"""
    pbm = f"{tmp}/m.pbm"
    with open(pbm, "wb") as f:
        f.write(f"P4\n{w} {h}\n".encode()); f.write(np.packbits(mask[::-1].astype(np.uint8), axis=1).tobytes())
    t = int((SPECK * h) ** 2)
    subprocess.run(["potrace", "-b", "geojson", "-t", str(t), "-a", "0", "-o", f"{tmp}/m.json", pbm], check=True)
    G = json.load(open(f"{tmp}/m.json"))
    polys = []
    for f in G["features"]:
        g = shape(f["geometry"])
        polys += list(g.geoms) if isinstance(g, MultiPolygon) else [g]
    return polys

layers = []
for i, c in enumerate(cols):
    if c in FOLD: continue
    if "own" in opt and i > 0:            # (--own 1: the first colour the whole silhouette, each other its own pixels, a pixel wider)
        mask = ndimage.binary_dilation(ndimage.binary_opening(idx == i, iterations=int(opt.get("open", 1))), iterations=int(opt["own"])) & ~out_
    elif "own" in opt:
        mask = ~out_
    else:
        mask = (idx >= i) & ~out_
    if not mask.any(): continue
    layers.append((c, trace(mask)))

def rings_of(polys, tol):
    rings = []
    for p in polys:
        if p.area < (MIN * h) ** 2: continue
        q = p.simplify(tol * h, preserve_topology=True)
        if q.is_empty: continue
        for r in [q.exterior, *[r for r in q.interiors if Polygon(r).area >= (MIN * h) ** 2]]:
            pts = list(r.coords)[:-1]
            if len(pts) < 3: continue
            rings.append(" ".join(f"{x / w:.3f},{y / h:.3f}".replace("0.", ".").replace("-.", "-0.") for x, y in pts))
    return " / ".join(rings)

# each layer fitted to its own budget (--per characters): the layers grouped into motifs afterwards
PER = int(opt.get("per", 2400))
print(f"[{(y1 - y0) / (x1 - x0):.3f}:1]")
for c, polys in layers:
    tol = float(opt.get("tol", 0.002))
    while True:
        t = rings_of(polys, tol)
        if len(t) <= PER or tol > 0.05: break
        tol *= 1.15
    print(f"# {c} tol {tol:.4f}, {len(t)} chars", file=sys.stderr)
    if t: print(f"+ {c} poly {t}")
