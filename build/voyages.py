"""THE VOYAGES OF DISCOVERY, CHECKED (2026-11-28): data/voyages.csv is written by hand -- each voyage's route as its
places in order -- and read as it is by the page (js/voyages.js). This reads it the same way and says what is wrong:
a line it cannot read, a date out of order or outside the voyage's own, and a leg at sea that crosses land (sampled every
STEP_KM on the great circle, the land the countries of full/world.topo.json, a place's own coast -- PORT_KM round each
named or dated place -- allowed). A leg marked `by` (river, fjord, land) is not looked at.

    .venv/bin/python build/voyages.py        # prints each voyage, its legs over land; exits 1 when anything is wrong
    .venv/bin/python build/voyages.py --currents   # the same for data/currents.csv (js/currents.js): a current over land
    .venv/bin/python build/voyages.py --route      # each leg over land given the way round it by sea (written into the file)

--route: the shortest way over the sea on a grid of GRID_DEG (within MARGIN_DEG of the leg, more if there is none), cut
to the fewest points whose great circles stay off the land (the ends' own coast allowed, as in the check): those put
into data/voyages.csv after the leg's first place, as unnamed undated places.
"""
import os, sys, csv, json, re
import numpy as np, shapely

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PATH = os.path.join(ROOT, "data/voyages.csv")
STEP_KM = 5
MIN_LEG_KM = 8
PORT_KM = 25
R_KM = 6371.0
DATE = re.compile(r"^-?\d{1,4}(-\d\d){0,2}$")


def read(path=PATH):
    """-> [{id, name, who, for, from, to, note, route: [(date, lon, lat, place, by)]}], [problems]"""
    out, bad, cols = [], [], None
    for n, line in enumerate(open(path, encoding="utf-8"), 1):
        line = line.rstrip("\n")
        if not line or line.startswith("#"):
            continue
        if cols is None:
            cols = next(csv.reader([line])); continue
        if line.startswith("["):
            m = re.match(r"^\[([\w-]+)\] (.*)$", line)
            parts = [p.strip() for p in m.group(2).split(";")] if m else []
            if len(parts) != 6:
                bad.append(f"line {n}: a voyage wants [id] name; who; for; from; to; what (6 parts): {line[:60]}"); continue
            out.append(dict(zip(("name", "who", "for", "from", "to", "note"), parts), id=m.group(1), route=[]))
            continue
        r = dict(zip(cols, next(csv.reader([line]))))
        try:
            lon, lat = float(r["lon"]), float(r["lat"])
        except ValueError:
            bad.append(f"line {n}: no lon, lat"); continue
        if not out or (r["date"] and not DATE.match(r["date"])) or r.get("by", "") not in ("", "river", "land", "fjord"):
            bad.append(f"line {n}: {line[:60]}"); continue
        out[-1]["route"].append((r["date"], lon, lat, r["place"], r.get("by", ""), n))
    return out, bad


def key(d):
    """a date to compare: 1497-07 -> (1497, 7, 0)"""
    y, rest = (-int(d[1:].split("-")[0]) if d.startswith("-") else int(d.split("-")[0])), d.lstrip("-").split("-")[1:]
    return (y, *(int(x) for x in rest), *([0] * (2 - len(rest))))


def land():
    T = json.load(open(os.path.join(ROOT, "full/world.topo.json")))
    sc, tr = T["transform"]["scale"], T["transform"]["translate"]
    A = [np.cumsum(np.array(a, dtype=float), axis=0) * sc + tr for a in T["arcs"]]
    arc = lambda i: A[i] if i >= 0 else A[~i][::-1]
    ring = lambda r: np.concatenate([arc(i) for i in r])
    polys = []
    for g in T["objects"]["countries"]["geometries"]:
        if not g.get("arcs"):
            continue
        for p in ([g["arcs"]] if g["type"] == "Polygon" else g["arcs"]):
            polys.append(shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]))
    return shapely.STRtree(polys), polys


def gc(a, b, n):
    """n+1 points on the great circle a -> b"""
    to = lambda p: np.array([np.cos(np.radians(p[1])) * np.cos(np.radians(p[0])), np.cos(np.radians(p[1])) * np.sin(np.radians(p[0])), np.sin(np.radians(p[1]))])
    A, B = to(a), to(b); w = np.arccos(np.clip(A @ B, -1, 1))
    t = np.linspace(0, 1, n + 1)
    P = np.outer(np.ones_like(t), A) if w < 1e-9 else (np.outer(np.sin((1 - t) * w), A) + np.outer(np.sin(t * w), B)) / np.sin(w)
    return np.degrees(np.arctan2(P[:, 1], P[:, 0])), np.degrees(np.arcsin(np.clip(P[:, 2], -1, 1))), w * R_KM


def currents(tree):
    """data/currents.csv: [id] name; warm|cold; what -- then lon,lat -> the problems"""
    bad, cur = [], None
    for n, line in enumerate(open(os.path.join(ROOT, "data/currents.csv"), encoding="utf-8"), 1):
        line = line.strip()
        if not line or line.startswith("#") or line == "lon,lat":
            continue
        if line.startswith("["):
            parts = [p.strip() for p in line.split("]", 1)[1].split(";")]
            if len(parts) != 3 or parts[1] not in ("warm", "cold"):
                bad.append(f"line {n}: [id] name; warm or cold; what -- {line[:50]}")
            cur = [line[1:line.index("]")], []]; continue
        x, y = map(float, line.split(","))
        if cur[1]:
            X, Y, d = gc(cur[1][-1], (x, y), 2)
            X, Y, d = gc(cur[1][-1], (x, y), max(2, int(d / STEP_KM)))
            pi, _ = tree.query(shapely.points(X, Y), predicate="within")
            if len(pi):
                bad.append(f"{cur[0]}: {len(set(pi.tolist()))} points on land from {cur[1][-1]} to {(x, y)}, the first at {X[pi.min()]:.2f}, {Y[pi.min()]:.2f}")
        cur[1].append((x, y))
    return bad


GRID_DEG = 0.05
MARGIN_DEG = 3


def wet_leg(tree, polys, a, b, ports):
    """is the great circle a -> b off the land (but within PORT_KM of `ports`)?"""
    x, y, d = gc(a, b, 2)
    x, y, d = gc(a, b, max(2, int(d / STEP_KM)))
    pi, _ = tree.query(shapely.points(x, y), predicate="within")
    return not any(not any(_dist(x[i], y[i], r[0], r[1]) < PORT_KM for r in ports) for i in set(pi.tolist()))


def sea_way(tree, polys, a, b, ports):
    """the way a -> b round the land -> [points between] or None"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    if abs(a[0] - b[0]) > 180:
        return None
    for margin in (MARGIN_DEG, MARGIN_DEG * 3):
        x0, x1 = min(a[0], b[0]) - margin, max(a[0], b[0]) + margin
        y0, y1 = max(-85, min(a[1], b[1]) - margin), min(85, max(a[1], b[1]) + margin)
        nx, ny = int((x1 - x0) / GRID_DEG) + 1, int((y1 - y0) / GRID_DEG) + 1
        X, Y = np.meshgrid(x0 + np.arange(nx) * GRID_DEG, y0 + np.arange(ny) * GRID_DEG)
        near = tree.query(shapely.box(x0, y0, x1, y1))
        wet = np.ones(X.shape, bool)
        for k in near:
            g = polys[k]; gx0, gy0, gx1, gy1 = g.bounds
            c0, c1 = max(0, int((gx0 - x0) / GRID_DEG)), min(nx, int((gx1 - x0) / GRID_DEG) + 2)
            r0, r1 = max(0, int((gy0 - y0) / GRID_DEG)), min(ny, int((gy1 - y0) / GRID_DEG) + 2)
            if c0 < c1 and r0 < r1:
                wet[r0:r1, c0:c1] &= ~shapely.contains_xy(g, X[r0:r1, c0:c1], Y[r0:r1, c0:c1])
        idx = -np.ones(X.shape, int); idx[wet] = np.arange(wet.sum())
        def snap(p):
            r, c = int(round((p[1] - y0) / GRID_DEG)), int(round((p[0] - x0) / GRID_DEG))
            R = 12
            sub = wet[max(0, r - R):r + R + 1, max(0, c - R):c + R + 1]
            if not sub.any():
                return None
            rr, cc = np.nonzero(sub); k = np.argmin((rr + max(0, r - R) - r) ** 2 + (cc + max(0, c - R) - c) ** 2)
            return idx[rr[k] + max(0, r - R), cc[k] + max(0, c - R)]
        s, t = snap(a), snap(b)
        if s is None or t is None:
            continue
        rows, cols, w = [], [], []
        kx = np.cos(np.radians(Y))
        for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            r_a, r_b = slice(0, ny - dr), slice(dr, ny)
            c_a, c_b = slice(max(0, -dc), nx - max(0, dc)), slice(max(0, dc), nx + min(0, dc))
            both = wet[r_a, c_a] & wet[r_b, c_b]
            ia, ib = idx[r_a, c_a][both], idx[r_b, c_b][both]
            cost = np.hypot(dc * kx[r_a, c_a][both], dr * np.ones(both.sum()))
            rows += [ia, ib]; cols += [ib, ia]; w += [cost, cost]
        n = int(wet.sum())
        G = coo_matrix((np.concatenate(w), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()
        D, P = dijkstra(G, indices=s, return_predecessors=True)
        if not np.isfinite(D[t]):
            continue
        path, u = [], t
        while u != s and u >= 0:
            path.append(u); u = P[u]
        path.append(s); path.reverse()
        rr, cc = np.nonzero(wet); pts = [(float(X[rr[i], cc[i]]), float(Y[rr[i], cc[i]])) for i in path]
        pts = [tuple(a)] + pts + [tuple(b)]
        # (cut to the fewest points: from each, the farthest one it sees over the sea)
        out, i = [], 0
        while i < len(pts) - 1:
            j = len(pts) - 1
            while j > i + 1 and not wet_leg(tree, polys, pts[i], pts[j], ports):
                j -= 1
            out.append(pts[j]); i = j
        return [(round(x, 2), round(y, 2)) for x, y in out[:-1]]
    return None


def off_land(tree, polys, p):
    """a point on land -> the nearest point at sea (a grid of 0.01 deg within half a degree), or None"""
    if not len(tree.query(shapely.points(*p), predicate="within")):
        return None
    X, Y = np.meshgrid(np.arange(-0.5, 0.501, 0.01) + p[0], np.arange(-0.5, 0.501, 0.01) + p[1])
    X, Y = X.ravel(), Y.ravel()
    pi, _ = tree.query(shapely.points(X, Y), predicate="within")
    sea = np.ones(len(X), bool); sea[pi] = False
    if not sea.any():
        return None
    d = np.hypot((X - p[0]) * np.cos(np.radians(p[1])), Y - p[1]); d[~sea] = 1e9
    k = int(np.argmin(d)); return (round(float(X[k]), 2), round(float(Y[k]), 2))


def route(tree, polys):
    """--route: each leg over land in data/voyages.csv given its way by sea (an unnamed, undated point on land first moved
    off it, to the sea nearest)"""
    V, bad = read()
    lines = open(PATH, encoding="utf-8").read().split("\n")
    for v in V:
        for k, r in enumerate(v["route"]):
            if r[0] or r[3] or (k and v["route"][k - 1][4]):
                continue
            q = off_land(tree, polys, r[1:3])
            if q:
                lines[r[5] - 1] = f",{q[0]},{q[1]},,{r[4]}"; print(f"{v['id']}: {r[1:3]} on land -> {q}")
    open(PATH, "w", encoding="utf-8").write("\n".join(lines))
    V, bad = read()
    adds = {}
    for v in V:
        R = v["route"]
        for k, (p, q) in enumerate(zip(R, R[1:])):
            if p[4]:
                continue
            ports = [r[1:3] for r in (p, q) if r[0] or r[3]]
            if gc(p[1:3], q[1:3], 1)[2] < MIN_LEG_KM or wet_leg(tree, polys, p[1:3], q[1:3], ports):
                continue
            way = sea_way(tree, polys, p[1:3], q[1:3], ports)
            print(f"{v['id']} leg {k + 1} ({p[3] or p[1:3]} -> {q[3] or q[1:3]}):", way if way is not None else "NO WAY", flush=True)
            if way:
                adds[p[5]] = way
    for n in sorted(adds, reverse=True):
        lines[n:n] = [f",{x},{y},," for x, y in adds[n]]
    open(PATH, "w", encoding="utf-8").write("\n".join(lines))
    print(len(adds), "legs routed round the land")


def main():
    tree, polys = land()
    if "--route" in sys.argv:
        return route(tree, polys)
    if "--currents" in sys.argv:
        bad = currents(tree)
        for b in bad:
            print("!", b)
        print("PASS" if not bad else f"{len(bad)} problems"); sys.exit(1 if bad else 0)
    V, bad = read()
    for v in V:
        R, legs = v["route"], []
        if len(R) < 2:
            bad.append(f"{v['id']}: fewer than two places")
        dated = [r[0] for r in R if r[0]]
        if dated and (dated[0] != v["from"] or dated[-1] != v["to"]):
            bad.append(f"{v['id']}: the route's first and last dates ({dated[0]}, {dated[-1]}) are not the voyage's ({v['from']}, {v['to']})")
        for a, b in zip(dated, dated[1:]):
            if key(b) < key(a):
                bad.append(f"{v['id']}: {b} after {a}")
        km = 0
        for k, (p, q) in enumerate(zip(R, R[1:])):
            x, y, d = gc(p[1:3], q[1:3], 2)
            km += d
            if p[4] or d < MIN_LEG_KM:                    # (a jog of a few km round an islet's corner: not to be seen)
                continue
            x, y, d = gc(p[1:3], q[1:3], max(2, int(d / STEP_KM)))
            pts = shapely.points(x, y)
            pi, li = tree.query(pts, predicate="within")
            hit = sorted(set(pi.tolist()))
            ports = [r for r in (p, q) if r[0] or r[3]]
            hit = [i for i in hit if not any(_dist(x[i], y[i], r[1], r[2]) < PORT_KM for r in ports)]
            if hit:
                legs.append(f"leg {k + 1} ({p[3] or p[1:3]} -> {q[3] or q[1:3]}): {len(hit)} of {len(x)} points on land, the first at {x[hit[0]]:.2f}, {y[hit[0]]:.2f}")
        print(f"{v['id']}: {v['name']} ({v['from']} – {v['to']}), {len(R)} places, {km:,.0f} km")
        for l in legs:
            print("   ", l)
        bad += [f"{v['id']} {l}" for l in legs]
    for b in bad:
        print("!", b)
    print("PASS" if not bad else f"{len(bad)} problems")
    sys.exit(1 if bad else 0)


def _dist(lon1, lat1, lon2, lat2):
    p1, p2, dl = np.radians(lat1), np.radians(lat2), np.radians(lon2 - lon1)
    return R_KM * np.arccos(np.clip(np.sin(p1) * np.sin(p2) + np.cos(p1) * np.cos(p2) * np.cos(dl), -1, 1))


if __name__ == "__main__":
    main()
