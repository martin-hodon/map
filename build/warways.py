"""THE WAYS OF THE WARS' MOVES (2026-11-28): each move of data/campaigns.json (from one battle to the next its army is
taken to have fought, build/campaigns.py) given a way over the ground instead of a straight line across half a
continent -- the cheapest way over a grid of the world (GRID_DEG), where the main roads (full/roads.topo.json, most
of them on the old ways: the valleys, the passes, the towns) are cheapest, the river valleys (full/rivers.topo.json)
cheap, open land dearer, and the sea dearest but crossable (an army shipped over a strait, from island to island).
It is the likely shape of a march, not a record of it: no stop is made on the way.

    .venv/bin/python build/warways.py     # -> "ways" in each group of data/campaigns.json (work/warcost.npy kept)

A group's "ways" lie beside its "moves": for each move the points between its two battles ([] for a straight one).
"""
import os, sys, json, math, time
import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from voyages import land

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data/campaigns.json")
EVENTS = os.path.join(ROOT, "data/events.csv")
CACHE = os.path.join(ROOT, "work/warcost.npy")
GRID_DEG = 0.1
COST = {"road1": 0.45, "road": 0.55, "river": 0.7, "land": 1.0, "sea": 2.2}   # (a km over each)
SIMPLIFY_DEG = 0.05          # (what is left nearly in line)
SLACK = 1.04
T0 = time.time()
say = lambda *a: print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


def topo_lines(path, keep=lambda p: True):
    T = json.load(open(path)); sc, tr = T["transform"]["scale"], T["transform"]["translate"]
    A = [np.cumsum(np.array(a, dtype=float), axis=0) * sc + tr for a in T["arcs"]]
    for g in next(iter(T["objects"].values()))["geometries"]:
        if not g.get("arcs") or not keep(g.get("properties") or {}): continue
        for line in ([g["arcs"]] if g["type"] == "LineString" else g["arcs"]):
            yield np.concatenate([A[i] if i >= 0 else A[~i][::-1] for i in line]), g.get("properties") or {}


def burn(grid, pts, value):
    """the cells a line passes, set to `value` where it is cheaper"""
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) / (GRID_DEG / 3)))
        t = np.linspace(0, 1, n + 1)
        c = ((a[0] + (b[0] - a[0]) * t + 180) / GRID_DEG).astype(int) % grid.shape[1]
        r = np.clip(((a[1] + (b[1] - a[1]) * t + 90) / GRID_DEG).astype(int), 0, grid.shape[0] - 1)
        grid[r, c] = np.minimum(grid[r, c], value)


def cost_grid():
    if os.path.exists(CACHE):
        return np.load(CACHE)
    ny, nx = int(180 / GRID_DEG), int(360 / GRID_DEG)
    grid = np.full((ny, nx), COST["sea"], np.float32)
    tree, polys = land()
    xs, ys = -180 + (np.arange(nx) + .5) * GRID_DEG, -90 + (np.arange(ny) + .5) * GRID_DEG
    for g in polys:
        x0, y0, x1, y1 = g.bounds
        c0, c1 = max(0, int((x0 + 180) / GRID_DEG)), min(nx, int((x1 + 180) / GRID_DEG) + 1)
        r0, r1 = max(0, int((y0 + 90) / GRID_DEG)), min(ny, int((y1 + 90) / GRID_DEG) + 1)
        if c0 >= c1 or r0 >= r1: continue
        X, Y = np.meshgrid(xs[c0:c1], ys[r0:r1])
        inside = shapely.contains_xy(g, X, Y)
        grid[r0:r1, c0:c1][inside] = COST["land"]
    say(f"land: {(grid == COST['land']).mean() * 100:.1f} % of the cells")
    for pts, p in topo_lines(os.path.join(ROOT, "full/rivers.topo.json"), lambda p: (p.get("lvl") or 9) <= 4):
        burn(grid, pts, COST["river"])
    for pts, p in topo_lines(os.path.join(ROOT, "full/roads.topo.json")):
        burn(grid, pts, COST["road1"] if p.get("tier", 3) <= 2 else COST["road"])
    say("rivers and roads burnt in")
    np.save(CACHE, grid)
    return grid


def way(grid, a, b):
    """the cheapest way a -> b over the grid -> [points between] (simplified)"""
    if abs(a[0] - b[0]) > 180: return []
    span = max(abs(a[0] - b[0]), abs(a[1] - b[1]))
    m = max(1.5, span * 0.35)
    c0, c1 = int((min(a[0], b[0]) - m + 180) / GRID_DEG), int((max(a[0], b[0]) + m + 180) / GRID_DEG) + 1
    r0, r1 = max(0, int((min(a[1], b[1]) - m + 90) / GRID_DEG)), min(grid.shape[0], int((max(a[1], b[1]) + m + 90) / GRID_DEG) + 1)
    cols = np.arange(c0, c1) % grid.shape[1]
    sub = grid[r0:r1][:, cols]; ny, nx = sub.shape
    lat = -90 + (np.arange(r0, r1) + .5) * GRID_DEG
    kx = np.repeat(np.cos(np.radians(lat))[:, None], nx, axis=1)
    idx = np.arange(ny * nx).reshape(ny, nx)
    R, C, W = [], [], []
    for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
        ra, rb = slice(0, ny - dr), slice(dr, ny)
        ca, cb = slice(max(0, -dc), nx - max(0, dc)), slice(max(0, dc), nx + min(0, dc))
        d = np.hypot(dc * kx[ra, ca], dr)
        w = (d * (sub[ra, ca] + sub[rb, cb]) / 2).ravel()
        ia, ib = idx[ra, ca].ravel(), idx[rb, cb].ravel()
        R += [ia, ib]; C += [ib, ia]; W += [w, w]
    G = coo_matrix((np.concatenate(W), (np.concatenate(R), np.concatenate(C))), shape=(ny * nx,) * 2).tocsr()
    cell = lambda p: idx[min(ny - 1, max(0, int((p[1] + 90) / GRID_DEG) - r0)), min(nx - 1, max(0, int((p[0] - (c0 * GRID_DEG - 180)) / GRID_DEG)))]
    s, t = cell(a), cell(b)
    if s == t: return []
    D, P = dijkstra(G, indices=s, return_predecessors=True)
    if not np.isfinite(D[t]): return []
    path, u = [], t
    while u != s and u >= 0: path.append(u); u = P[u]
    path.append(s); path.reverse()
    # string pulling: from each point the farthest one ahead whose straight line over the grid costs no more than
    # SLACK times the grid's way there -- the stairs and the 45-degree bends go, the turns at a pass or a road stay
    rc = [(i // nx, i % nx) for i in path]
    cum = np.concatenate([[0], np.cumsum([D_ for D_ in np.diff(D[path])])])
    def straight(i, j):
        (ra, ca), (rb, cb) = rc[i], rc[j]
        n = max(abs(rb - ra), abs(cb - ca)) * 3 + 1
        t = np.linspace(0, 1, n + 1); r = np.rint(ra + (rb - ra) * t).astype(int); c = np.rint(ca + (cb - ca) * t).astype(int)
        L = math.hypot((cb - ca) * kx[(ra + rb) // 2, 0], rb - ra)
        return L * sub[r, c].mean()
    keep, i = [0], 0
    while i < len(path) - 1:
        j, best, miss = i + 1, i + 1, 0
        while j < len(path) - 1 and miss < 6:
            j += 1
            if straight(i, j) <= (cum[j] - cum[i]) * SLACK + 0.3: best, miss = j, 0
            else: miss += 1
        keep.append(best); i = best
    x0 = c0 * GRID_DEG - 180
    xy = lambda k: (x0 + (rc[k][1] + .5) * GRID_DEG, -90 + (r0 + rc[k][0] + .5) * GRID_DEG)
    pts = [tuple(a)] + [xy(k) for k in keep[1:-1]] + [tuple(b)]
    mid = list(shapely.LineString(pts).simplify(SIMPLIFY_DEG).coords)[1:-1]
    return [[round(x, 2), round(y, 2)] for x, y in mid]

def main():
    import csv
    grid = cost_grid()
    rows = list(csv.DictReader(open(EVENTS)))
    pt = lambda i: (float(rows[i]["lon"]), float(rows[i]["lat"]))
    G = json.load(open(OUT))["groups"]
    n = bent = 0
    for g in G:
        g["ways"] = []
        for a, b in g["moves"]:
            w = way(grid, pt(a), pt(b)); g["ways"].append(w); n += 1; bent += bool(w)
        if n and n % 200 < len(g["moves"]): say(f"{n} moves")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write('{"groups": [\n' + ",\n".join(json.dumps(g, ensure_ascii=False, separators=(",", ":")) for g in G) + "\n]}\n")
    say(f"campaigns.json: {n} moves, {bent} given a way ({sum(len(w) for g in G for w in g['ways'])} points between), "
        f"{os.path.getsize(OUT) // 1024} kB")


if __name__ == "__main__":
    main()
