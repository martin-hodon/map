"""LAYER 18 -- THE TIME ZONES (2026-11-28): which zone each country keeps -- and each state that keeps another than its
country (the United States', Russia's, Brazil's, Australia's...) -- with the zone's offsets from UTC. The map needs no
shapes of its own for it: the sea is cut into the hours' slices of longitude, and the land is the countries' and the
states' own shapes, each in its zone's colour (js/zones.js).

    .venv/bin/python build/timezones.py      # raw/timezones/timezones-with-oceans.geojson.zip + full/world.topo.json
                                             #   -> data/timezones.csv

A UNIT'S ZONE: the IANA zone (timezone-boundary-builder, E. Siroky and contributors, ODbL) that holds most of it -- its
area sampled on a grid of points inside it (SAMPLES of them, at least one: an islet's own point), weighed by the
cosine of their latitude; zones of the same offsets counted together (America/New_York with America/Detroit), the one
of them most of it is in named. A state is written only where its zone's offsets differ from its country's.

data/timezones.csv:
    # ...                     a comment
    code,name,tzid,utc,dst,abbr,dst_abbr
    US,United States,America/New_York,-5,-4,EST,EDT     a country (ISO 3166-1): its zone, the offset without daylight
    US-CA,California,America/Los_Angeles,-8,-7,PST,PDT  saving (utc: +5:30 India's) and with it (dst: none where it has
                                                         none; Morocco's an hour back in Ramadan), tzdata's letters
The offsets are Python's zoneinfo (the system's tzdata) over the year YEAR: utc the one in force when no daylight saving
is (the smaller of two; but a shift back for under DST_MIN_DAYS -- Morocco's Ramadan -- is the exception), dst the other.
"""
import os, sys, csv, json, zipfile, datetime, zoneinfo, collections, time
import numpy as np, ijson, shapely

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "raw/timezones/timezones-with-oceans.geojson.zip")   # (release 2026f: github.com/evansiroky/timezone-boundary-builder)
WORLD = os.path.join(ROOT, "full/world.topo.json")
OUT = os.path.join(ROOT, "data/timezones.csv")
SIMPLIFY_DEG = 0.01        # (the zones' outlines for the test: 1 km)
SAMPLES = 400              # points inside a unit
YEAR = 2026
DST_MIN_DAYS = 60          # (an offset in force for fewer days than this a year is the exception, not the zone's own)
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


def read_zones():
    """the land zones (not the sea's Etc/GMT+5) -> [(tzid, shape)]"""
    out = []
    with zipfile.ZipFile(SRC) as z:
        with z.open(z.namelist()[0]) as f:
            for feat in ijson.items(f, "features.item", use_float=True):
                tz = feat["properties"]["tzid"]
                if tz.startswith("Etc/"):
                    continue
                g = shapely.make_valid(shapely.simplify(shapely.geometry.shape(feat["geometry"]), SIMPLIFY_DEG))
                out.append((tz, g))
    return out


def units():
    """the countries and the states of full/world.topo.json -> [(code, name, country, shape)]"""
    T = json.load(open(WORLD))
    sc, tr = T["transform"]["scale"], T["transform"]["translate"]
    A = [np.cumsum(np.array(a, dtype=float), axis=0) * sc + tr for a in T["arcs"]]
    arc = lambda i: A[i] if i >= 0 else A[~i][::-1]
    ring = lambda r: np.concatenate([arc(i) for i in r])
    def shape(g):
        ps = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
        return shapely.make_valid(shapely.MultiPolygon([shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in ps]))
    out = []
    for k in ("countries", "regions"):
        for g in T["objects"][k]["geometries"]:
            p = g.get("properties") or {}
            if p.get("iso") and g.get("arcs"):
                out.append((p["iso"], p.get("name_en") or p.get("name"), p.get("country") if k == "regions" else None, shape(g)))
    return out


# the seat of a territory with no capital on the map whose islands keep more than one time (French Polynesia's Papeete:
# not the Marquesas, most of its land); a land of no one time left without a row (Antarctica: each base its own)
SEATS = {"PF": (-149.57, -17.54)}
NO_ZONE = {"AQ"}


def offsets(tzid):
    """the zone's offsets over YEAR -> (utc, dst or None, abbr, dst_abbr) in minutes"""
    tz = zoneinfo.ZoneInfo(tzid)
    seen = collections.Counter(); names = {}
    for d in range(0, 366):
        t = (datetime.datetime(YEAR, 1, 1, 12, tzinfo=datetime.timezone.utc) + datetime.timedelta(days=d)).astimezone(tz)
        m = round(t.utcoffset().total_seconds() / 60)
        seen[m] += 1; names.setdefault(m, t.tzname())
    if len(seen) == 1:
        utc, dst = next(iter(seen)), None
    else:
        lo, hi = sorted(seen)[0], sorted(seen)[-1]
        utc, dst = (hi, lo) if seen[lo] < DST_MIN_DAYS else (lo, hi)
    letters = lambda s: s if s and s[0].isalpha() and not s.startswith(("GMT", "UTC")) else None
    return utc, dst, letters(names[utc]), letters(names[dst]) if dst is not None else None


def samples(g):
    """points inside the shape, part by part (an archipelago's bounds span an ocean): a grid of about SAMPLES over all
    of it, at least one a part (its own point) -> (x, y, weight)"""
    parts = list(g.geoms) if hasattr(g, "geoms") else [g]
    step = max(np.sqrt(max(g.area, 1e-9) / SAMPLES), 0.005)
    X, Y, W = [], [], []
    for q in parts:
        if q.is_empty or q.geom_type != "Polygon":
            continue
        x0, y0, x1, y1 = q.bounds
        s = max(step, np.sqrt((x1 - x0) * (y1 - y0) / 4e5))     # (never more than 400,000 points over one part's bounds)
        gx, gy = np.meshgrid(np.arange(x0 + s / 2, x1, s), np.arange(y0 + s / 2, y1, s))
        gx, gy = gx.ravel(), gy.ravel()
        shapely.prepare(q); ok = shapely.contains_xy(q, gx, gy)
        if ok.any():
            X.append(gx[ok]); Y.append(gy[ok]); W.append(np.cos(np.radians(gy[ok])) * s * s)
        else:
            p = q.representative_point(); X.append([p.x]); Y.append([p.y]); W.append([q.area * np.cos(np.radians(p.y))])
    if not X:
        p = g.representative_point(); return np.array([p.x]), np.array([p.y]), np.array([1.0])
    return np.concatenate(X), np.concatenate(Y), np.concatenate(W)


def hm(m):
    """minutes -> "+5:30", "-3", "+0" """
    return None if m is None else f"{'-' if m < 0 else '+'}{abs(m) // 60}" + (f":{abs(m) % 60:02d}" if m % 60 else "")


def main():
    zones = read_zones()
    log(len(zones), "land zones")
    tree = shapely.STRtree([g for _, g in zones])
    off = {}
    def offs(tz):
        if tz not in off:
            off[tz] = offsets(tz)
        return off[tz]
    U = units()
    log(len(U), "countries and states")
    # every unit's samples at once, then each zone (prepared) asked which of them it holds: 418 big polygons tested
    # against a million points by their bounds first, not each point against the tree's candidates one by one
    S = [samples(g) for _, _, _, g in U]
    X = np.concatenate([s[0] for s in S]); Y = np.concatenate([s[1] for s in S]); W = np.concatenate([s[2] for s in S])
    owner = np.repeat(np.arange(len(U)), [len(s[0]) for s in S])
    log(len(X), "sample points")
    hit = -np.ones(len(X), int)
    for z, (tz, g) in enumerate(zones):
        x0, y0, x1, y1 = g.bounds
        m = np.nonzero((hit < 0) & (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1))[0]
        if len(m):
            shapely.prepare(g); hit[m[shapely.contains_xy(g, X[m], Y[m])]] = z
    log((hit >= 0).sum(), "in a land zone")
    per = collections.defaultdict(list)
    for i in np.nonzero(hit >= 0)[0].tolist():
        per[owner[i]].append(i)
    def zone_of(u):
        by, of = collections.Counter(), collections.defaultdict(collections.Counter)
        for i in per.get(u, ()):
            tz = zones[hit[i]][0]
            o = offs(tz)
            by[o[:2]] += W[i]; of[o[:2]][tz] += W[i]
        if not by:                                          # (all of it off every land zone: the nearest one)
            z = int(tree.query_nearest(U[u][3].representative_point())[0]); tz = zones[z][0]
            return tz, offs(tz)
        key = by.most_common(1)[0][0]
        tz = of[key].most_common(1)[0][0]
        return tz, off[tz]
    rows, cz = [], {}
    # a country keeps its capital's time (Russia Moscow's, not Siberia's that is most of it; Australia Canberra's), the
    # zone most of it is in only without a capital on the map; its states of another time each a row of their own
    import citiescsv
    cap = {}
    for r in citiescsv.read():                      # (biggest first: Bolivia's La Paz, South Africa's Pretoria...)
        if r["capital"] == "country" and r["country"] not in cap:
            cap[r["country"]] = (float(r["lon"]), float(r["lat"]))
    def zone_at(p):
        z = tree.query(shapely.Point(p), predicate="within")       # (on the coast, off the zone's land: the nearest)
        z = int(z[0]) if len(z) else int(tree.query_nearest(shapely.Point(p), max_distance=0.3)[0]) if len(tree.query_nearest(shapely.Point(p), max_distance=0.3)) else None
        if z is None:
            return None
        tz = zones[z][0]; return tz, offs(tz)
    cap.update(SEATS)
    for u, (code, name, cc, g) in enumerate(U):
        if code in NO_ZONE:
            continue
        if cc is None:
            cz[code] = (code in cap and zone_at(cap[code])) or zone_of(u)
            rows.append((code, name, *cz[code]))
    n_states = 0
    for u, (code, name, cc, g) in enumerate(U):
        if cc is not None and cc in cz:
            z = zone_of(u)
            if z[1][:2] != cz[cc][1][:2]:
                rows.append((code, name, *z)); n_states += 1
    rows.sort(key=lambda r: r[0])
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        f.write("# data/timezones.csv -- the time zone of each country, and of each state that keeps another than its country\n"
                "# (build/timezones.py: timezone-boundary-builder's zones, tzdata's offsets for 2026; utc: without daylight saving, dst: with it)\n")
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["code", "name", "tzid", "utc", "dst", "abbr", "dst_abbr"])
        for code, name, tz, (utc, dst, ab, dab) in rows:
            w.writerow([code, name, tz, hm(utc), hm(dst) or "", ab or "", dab or ""])
    log(f"{OUT}: {len(rows) - n_states} countries, {n_states} states of another zone, {os.path.getsize(OUT) / 1024:.0f} kB")


if __name__ == "__main__":
    main()
