"""THE MOUNTAIN RANGES NATURAL EARTH LACKS (2026-12-04): from the GMBA Mountain Inventory v2 (Snethlage et al. 2022,
Global Mountain Biodiversity Assessment, CC-BY 4.0; raw/gmba/, earthenv.org/mountains -- "standard", 8,327 polygons).
Natural Earth's regions have some 300 ranges, few below a continent's scale: no Rhodope, Julian Alps, Pennines, Rhön.
GMBA has a range for every name, each with its Wikidata item and its place in a hierarchy (Eurasia > Europe > Central
European Highlands > Central Uplands > Rhenish Massif > Eifel).

    .venv/bin/python build/gmba.py      # raw/gmba/*.shp (+ Wikidata, cached in raw/gmba/wd.json) -> work/gmba.pkl

Which: a named range with a Wikidata item that Wikipedia knows well (MIN_LINKS languages, or fewer for a big one).
build/areas.py takes it as the range's outline -- Natural Earth's own ranges too (theirs drawn at a continent's scale:
the Harz, the Pyrenees roughly) -- and adds those Natural Earth lacks. Its name Wikidata's English label (GMBA's own
where that item is a park).

ITS OUTLINE, BY THE GROUND (2026-12-04): GMBA comes in two. "standard" is the RUGGED ground only (by slope and relief):
a range ragged and small, a low one in pieces (the Eifel 190 km², ~5,300 in fact; the Westerwald 3). "broad" is the
hand-drawn outline round all of it (the Eifel 8,300, the Thuringian Forest 8,400 of ~1,000) -- nested as the
hierarchy is: a part within its whole, two parts of one whole side by side, never one over the other. So the outline
is the HIGH ground within the broad one (raw/dem, build/dem.py): higher than LIFT of the way from the lowland round it
(the land just outside, its LOW_PCT percentile) up to the range's own middle height (the standard's median), and at
least MIN_LIFT above that lowland -- the Harz to its foot, the Eifel without the Moselle; its holes filled, specks
dropped, smoothed. Within the broad outline still, so it keeps the hierarchy's order. No heights there (or across 180°):
the standard closed by CLOSE_DEG as before. `anc`: its ancestors' Wikidata items, nearest first (the Julian Alps:
the Southeastern Alps, the Eastern Alps, the Alps ...): build/areas.py makes it `part_of` the nearest on the map, and
ranks it below that (its rank: the zoom its name shows from, by its fame, a big one sooner; labels.js names a range's
parts instead of it once they show).
"""
import os, re, sys, json, pickle, time, urllib.request, urllib.parse
import numpy as np, shapely, pyogrio, pyproj
from scipy import ndimage
from ground import heights, window, within, outline as outline_of

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SHP = os.path.join(ROOT, "raw/gmba/GMBA_Inventory_v2.0_standard.shp")
BROAD = os.path.join(ROOT, "raw/gmba_broad/GMBA_Inventory_v2.0_broad.shp")
WD = os.path.join(ROOT, "raw/gmba/wd.json")
OUT = os.path.join(ROOT, "work/gmba.pkl")
KINDS = {"Mountain range with well-recognized name": "mountains", "Geographically-defined sub-range": "mountains"}   # (the Western Alps, the Eastern)
MIN_LINKS = 10              # Wikipedias (sitelinks) a range needs ...
BIG = [(30000, 4), (8000, 6)]   # ... or fewer, as big as this (km², GMBA's): (km², links)
CLOSE_DEG = 0.04            # the closing: out and back in by this (~3-4 km)
SPECK = 0.03                # a part under this share of the whole: dropped
LIFT, MIN_LIFT = 0.45, 50.0 # the high ground: this share of the way from the lowland up to the range's middle height, and at least this (m)
LOW_PCT = 30                # the lowland: this percentile of the land just outside the broad outline ...
RING_DEG = 0.2              # ... this wide
PARK = re.compile(r"\b(National|Natural|Regional) Park\b|\bReserve\b|\bBiosphere\b|\bProtected\b")
UNIT = {"Q712226": 1, "Q35852": 0.01, "Q25343": 1e-6, "Q232291": 2.58999}   # (km², hectare, m², square mile)
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:6.0f}s]", *a, flush=True)


def wikidata(qs):
    """Q -> [sitelinks, English label, area km² or None] (QLever; cached, those not asked yet asked: delete
    raw/gmba/wd.json to ask all again)"""
    out = json.load(open(WD)) if os.path.exists(WD) else {}
    qs = sorted(set(qs) - set(out))
    if not qs:
        return out
    for k in range(0, len(qs), 400):
        vals = " ".join("wd:" + q for q in qs[k:k + 400])
        Q = f"""PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX p: <http://www.wikidata.org/prop/> PREFIX psv: <http://www.wikidata.org/prop/statement/value/>
SELECT ?r ?n ?l ?a ?u WHERE {{ VALUES ?r {{ {vals} }} ?r wikibase:sitelinks ?n . OPTIONAL {{ ?r rdfs:label ?l FILTER(LANG(?l) = "en") }}
 OPTIONAL {{ ?r p:P2046/psv:P2046 ?v . ?v wikibase:quantityAmount ?a ; wikibase:quantityUnit ?u }} }}"""
        req = urllib.request.Request("https://qlever.dev/api/wikidata", data=urllib.parse.urlencode({"query": Q}).encode(),
                                     headers={"Accept": "application/sparql-results+json", "User-Agent": "mapbuild/1.0"})
        for b in json.load(urllib.request.urlopen(req, timeout=180))["results"]["bindings"]:
            q, u = b["r"]["value"].rsplit("/", 1)[-1], b.get("u", {}).get("value", "").rsplit("/", 1)[-1]
            km2 = float(b["a"]["value"]) * UNIT[u] if u in UNIT else None
            if q not in out or (out[q][2] is None and km2):
                out[q] = [int(b["n"]["value"]), b.get("l", {}).get("value"), km2]
        log(f"  wikidata {min(k + 400, len(qs))}/{len(qs)}")
    json.dump(out, open(WD + ".new", "w")); os.replace(WD + ".new", WD)
    return out


def rank(links, km2):
    r = 4 if links >= 50 else 5 if links >= 25 else 6 if links >= 15 else 7
    return min(r, 4 if km2 >= 30000 else 5 if km2 >= 8000 else 9)


def outline(g, close=None):
    """GMBA's rugged ground -> a range's outline: closed, no holes, no specks, simplified"""
    close = close or CLOSE_DEG
    g = shapely.make_valid(g)
    g = shapely.buffer(shapely.buffer(g, close, quad_segs=4), -close, quad_segs=4)
    parts = [shapely.Polygon(q.exterior) for q in shapely.get_parts(g) if q.geom_type == "Polygon"]
    if not parts:
        return None
    big = max(q.area for q in parts)
    g = shapely.union_all([q for q in parts if q.area >= SPECK * big])
    return shapely.simplify(g, 0.01)


def by_ground(core, env, D):
    """the high ground within the broad outline (see above) -> outline, or None (no heights there)"""
    w = window(D, env.bounds, RING_DEG + 0.05) if D is not None else None
    if w is None:
        return None
    E, X, Y, s = w
    inside = within(env, X, Y)
    if inside.sum() < 4:
        return None
    ring = within(shapely.difference(shapely.buffer(env, RING_DEG, quad_segs=4), env), X, Y)
    land = E[ring & (E > 0)]
    low = float(np.percentile(land, LOW_PCT)) if land.size >= 20 else 0.0
    inc = within(core, X, Y) & inside
    mid = float(np.median(E[inc] if inc.sum() >= 5 else E[inside]))
    th = low + max(MIN_LIFT, LIFT * (mid - low))
    k = inside & (E >= th)
    k = ndimage.binary_fill_holes(ndimage.binary_closing(k, iterations=2) & inside)
    lab, n = ndimage.label(k)
    if n == 0:
        return None
    size = ndimage.sum(k, lab, range(1, n + 1))
    g = shapely.intersection(outline_of(np.isin(lab, 1 + np.flatnonzero(size >= SPECK * size.max())), X, Y, s), env)
    parts = [shapely.Polygon(q.exterior) for q in shapely.get_parts(shapely.make_valid(g)) if q.geom_type == "Polygon" and q.area > 0]
    if not parts:
        return None
    big = max(q.area for q in parts)
    return shapely.make_valid(shapely.intersection(shapely.union_all([q for q in parts if q.area >= SPECK * big]), env))


def main():
    meta, fids, geom, f = pyogrio.raw.read(SHP, columns=["GMBA_V2_ID", "MapName", "WikiDataUR", "Feature", "Area", "Path_ID", "CountryISO"])
    c = dict(zip(meta["fields"].tolist(), f))              # (in the file's order, not the one asked)
    gid, mapname, wdu, feat, area, path = (c[k] for k in ("GMBA_V2_ID", "MapName", "WikiDataUR", "Feature", "Area", "Path_ID"))
    q = [u.rsplit("/", 1)[-1].strip() if u else None for u in wdu]
    q = [x if x and re.fullmatch(r"Q\d+", x) else None for x in q]
    qof = {str(g): x for g, x in zip(gid, q)}
    W = wikidata({x for x, ft in zip(q, feat) if x and ft in KINDS})
    take = {}
    for i in range(len(gid)):
        if not q[i] or feat[i] not in KINDS or q[i] not in W:
            continue
        links, label, km2 = W[q[i]]
        if links >= MIN_LINKS or any(area[i] >= a and links >= n for a, n in BIG):
            take[str(gid[i])] = i
    log(len(take), "ranges taken of", len(gid))
    G, geod = shapely.from_wkb(geom), pyproj.Geod(ellps="WGS84")
    bm, _, bgeom, bf = pyogrio.raw.read(BROAD, columns=["GMBA_V2_ID"])
    broad = dict(zip(map(str, dict(zip(bm["fields"].tolist(), bf))["GMBA_V2_ID"]), shapely.from_wkb(bgeom)))
    D = heights()
    if D is None:
        log("  (no raw/dem: build/dem.py first -- the ranges as GMBA's rugged ground)")
    out, odd, n_ground = {}, [], 0
    for n, (g, i) in enumerate(take.items()):
        env = shapely.make_valid(broad[g]) if g in broad else None
        o = by_ground(shapely.make_valid(G[i]), env, D) if env is not None else None
        n_ground += o is not None
        o = o if o is not None and not o.is_empty else outline(G[i])
        if o is None or o.is_empty:
            continue
        links, label, wkm2 = W[q[i]]
        km2 = abs(geod.geometry_area_perimeter(o)[0]) / 1e6
        if wkm2 and not (1 / 3 < km2 / wkm2 < 3):
            odd.append((links, label or mapname[i], round(km2), round(wkm2)))
        if n % 200 == 0:
            log(f"  {n}/{len(take)} outlined")
        park = bool(label and PARK.search(label))
        A = {"name": mapname[i] if park or not label else label, "wikidata": None if park else q[i], "links": links,
             "km2": km2, "rank": rank(links, area[i]), "wkb": shapely.to_wkb(o),
             "anc": [qof.get(a) for a in reversed(str(path[i] or "").split(" > ")[:-1]) if qof.get(a)]}
        key = A["wikidata"] or A["name"]
        if key not in out or out[key]["km2"] < km2:           # (two polygons of one item: the bigger)
            out[key] = A
    out = sorted(out.values(), key=lambda A: -A["links"])
    pickle.dump(out, open(OUT + ".new", "wb")); os.replace(OUT + ".new", OUT)
    log(f"{OUT}: {len(out)} ranges, {n_ground} by the ground; over 3x off Wikidata's area ({len(odd)}; the best known: links, name, km² drawn, Wikidata's):")
    for r in sorted(odd, reverse=True)[:40]:
        log("   ", r)


if __name__ == "__main__":
    main()
