"""data/cities.csv, ITS LAYOUT (2026-11-27): the cities grouped by country -- and in the five big federations or
unions, GB, US, DE, IN, CN, by state too --, the biggest first in each group, the counts short (1.2M, 65k). Written by
build/points.py; read by build/popcheck.py, build/citymaps.py, ../sky/build/sky.py, ../welle/build/links.py, and the
page (js/data.js citiesRows, the same rules).

    # ...                       a comment (the lines at the top: what the file is)
    name,lon,lat,...            the header: the columns of a city -- without `country` (its group says it)
    [CZ] Czechia                a country: its ISO code in brackets, then its name (only for the reader's eyes)
    [US-CA] California          a state of GB, US, DE, IN, CN: its code has the country's before a dash; the rows under
                                it leave `region` empty (the header says it)
    Prague,14.42,50.088,1.4M,…  a city: population 1.4M = 1,400,000, 65k = 65,000, 4.2k = 4,200, 950 = 950
    Al Ahsa/Hofuf,…             its other names after a slash (2026-11-28): the first one is its name
    {Ruhr} Moers; Duisburg; …   a CONURBATION (2026-11-30): a super-city of the cities of its group named after it (";"
                                between them), its other names after a slash as a city's ({Ruhr/Ruhrgebiet}). Right
                                under a country's line ("[CN] China", before its states) it is the country's: its names
                                are of the whole country's cities, and a city of another country or state has its code
                                after it -- "{Pearl River Delta} Guangzhou; …; Hong Kong [HK]; Macau [MO]". The map
                                shows it as one city -- its members' people, at their middle -- from afar, until the
                                first of them shows on its own. Written by hand: build/points.py writes the cities anew
                                and keeps these lines (write() carries them over, their members checked)

read() gives every city as before the layout (the conurbations left out: sets() gives them) -- a dict of all of COLUMNS, strings, the population in digits -- the
biggest first (of the same count, as the file has them: by country and state) -- and `aka`, its other names (" / ")."""
import collections, csv, io, json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PATH = os.path.join(ROOT, "data", "cities.csv")
COLUMNS = ["name", "lon", "lat", "population", "place", "capital", "country", "region", "name_local", "wikidata", "osm"]
STATES = ("GB", "US", "DE", "IN", "CN")          # (grouped by state too)
HEAD = """# data/cities.csv -- the map's cities: 100,000 people or more (70,000 in Europe), every capital, and the exceptions
# (build/points.py writes it; build/citiescsv.py says how it reads)
# [XX] Name: a country, its cities under it, the biggest first; in GB, US, DE, IN and CN [XX-YY] Name: a state of it
# population: 1.4M = 1,400,000; 65k = 65,000; 4.2k = 4,200; name: Al Ahsa/Hofuf -- its other names after a slash
# {Ruhr} Moers; Duisburg; ...: a conurbation, written by hand -- a super-city of those cities of its group, one from afar;
#   under a country's line, of the whole country's cities, another's with its code after it: Hong Kong [HK]
"""


def short(n):
    """a count as written: 1400000 -> 1.4M, 65000 -> 65k, 4200 -> 4.2k, 950 -> 950 (exact: no digit lost)"""
    n = int(n)
    for div, unit in ((1_000_000, "M"), (1000, "k")):
        if n >= div and (n * 100) % div == 0:
            return f"{n / div:.2f}".rstrip("0").rstrip(".") + unit
    return str(n)


def long(s):
    """back: '1.4M' -> 1400000"""
    s = s.strip()
    mult = {"M": 1_000_000, "k": 1000}.get(s[-1:], 1)
    return round(float(s[:-1] if mult > 1 else s) * mult) if s else 0


AIRPORTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "airports.csv")
AIRPORT_COLUMNS = ["name", "lon", "lat", "iata", "icao", "city", "level", "passengers", "region"]


def two(n):
    """a count to two digits, as written: 108,067,766 -> 110M, 4,236,000 -> 4.2M, 857,300 -> 860k"""
    n = int(n)
    step = 10 ** max(0, len(str(n)) - 2)
    return short(round(n / step) * step)


def write_airports(rows, path=AIRPORTS):
    """data/airports.csv (2026-12-04): "[XX] Name" a country, its airports under it, the busiest first; passengers a
    year to two digits (k, M), each airport's latest known"""
    nm, by = names(), collections.defaultdict(list)
    for r in rows:
        by[r["country"]].append(r)
    with open(path + ".new", "w", newline="", encoding="utf-8") as f:
        f.write("# data/airports.csv -- the international airports (build/points.py): [XX] Name a country, its airports under it, the\n"
                "# busiest first; passengers a year, each airport's latest known (Wikidata P3872), to two digits (k, M); level 1-3 by them\n")
        w = csv.writer(f, lineterminator="\n")
        w.writerow(AIRPORT_COLUMNS)
        for cc in sorted(by, key=lambda c: nm.get(c, c).lower()):
            f.write(f"[{cc}] {nm.get(cc, cc)}\n")
            for r in sorted(by[cc], key=lambda r: -(int(r["passengers"] or 0))):
                w.writerow(["" if r.get(c) in (None, "") else two(r[c]) if c == "passengers" else r[c] for c in AIRPORT_COLUMNS])
    os.replace(path + ".new", path)


def read_airports(path=AIRPORTS):
    """back: dicts, country filled, passengers an int (0: none known)"""
    out, cols, cc = [], None, ""
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if not line or line[0] == "#": continue
        if cols is None: cols = next(csv.reader([line])); continue
        if line[0] == "[": cc = line[1:line.index("]")]; continue
        r = dict(zip(cols, next(csv.reader([line])))); r["country"] = cc; r["passengers"] = long(r["passengers"]); out.append(r)
    return out


def names():
    """the countries' and states' names, by code (full/world.topo.json)"""
    T = json.load(open(os.path.join(ROOT, "full", "world.topo.json")))["objects"]
    return {g["properties"]["iso"]: g["properties"]["name"] for k in ("countries", "regions") for g in T[k]["geometries"] if g["properties"].get("iso")}


def write(rows, path=PATH, coord=lambda v: v):
    """rows: dicts of COLUMNS (population an int); coord rounds lon and lat. The file's conurbations are kept, each
    after its group's cities (a member no longer among them is left out, and said)"""
    N, cols = names(), [c for c in COLUMNS if c != "country"]
    kept = sets(path) if os.path.exists(path) else []
    groups = {}
    for r in rows:   # (in the order given: the biggest first)
        key = (r["country"], r["region"] if r["country"] in STATES else None)
        groups.setdefault(key, []).append(r)
    order = sorted(groups, key=lambda k: (N.get(k[0], k[0]).lower(), k[0], "" if k[1] is None else N.get(k[1], k[1]).lower()))
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    def put(t):                                           # (a conurbation's line, its members still there)
        ok = [m for m in t["members"] if member(rows, t, m)]
        two = [m for m in ok if member(rows, t, m, every=True)[1:]]
        if two:
            print(f"conurbation {t['name']}: {', '.join(two)} name more than one city -- give the state: Suzhou [CN-JS]")
        gone = [m for m in t["members"] if m not in ok]
        if gone:
            print(f"conurbation {t['name']}: {', '.join(gone)} no longer among the cities, left out")
        out.write("{" + "/".join([t["name"]] + ([t["aka"]] if t["aka"] else [])) + "} " + "; ".join(ok) + "\n")
        t["done"] = True
    out.write(HEAD)
    w.writerow(cols)
    last = None
    for c, g in order:
        if c != last:
            out.write(f"[{c}] {N.get(c, c)}\n"); last = c
            for t in kept:                                # (the country's own conurbations: right under it)
                if t["country"] == c and not t["region"]:
                    put(t)
        if g is not None:
            out.write(f"[{g}] {N.get(g, g)}\n")
        for r in groups[(c, g)]:
            w.writerow(["" if g is not None and k == "region" else short(r[k]) if k == "population" else
                        "" if r.get(k) is None else coord(r[k]) if k in ("lon", "lat") else r[k] for k in cols])
        for t in kept:
            if g is not None and (t["country"], t["region"]) == (c, g):
                put(t)
    for t in kept:
        if not t.get("done"):
            print(f"conurbation {t['name']}: its group {t['region'] or t['country']} is gone, the line dropped")
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(out.getvalue())


def read(path=PATH):
    rows, cols, country, state = [], None, None, None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            if cols is None:
                cols = next(csv.reader([line])); continue
            if line.startswith("["):
                code = line[1:line.index("]")]
                if "-" in code: state = code
                else: country, state = code, None
                continue
            if line.startswith("{"):                      # (a conurbation: sets())
                continue
            r = dict(zip(cols, next(csv.reader([line]))))
            r["country"] = country
            if state: r["region"] = state
            r["population"] = str(long(r["population"]))
            r["name"], *aka = r["name"].split("/")
            rows.append({**{k: r.get(k, "") for k in COLUMNS}, "aka": " / ".join(aka)})
    rows.sort(key=lambda r: -int(r["population"]))
    return rows


def sets(path=PATH):
    """the conurbations: [{name, aka, country, region, members: [their cities' names]}], in the file's order"""
    out, country, state = [], None, None
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if line.startswith("["):
                code = line[1:line.index("]")]
                if "-" in code: state = code
                else: country, state = code, None
            elif line.startswith("{"):
                name, *aka = line[1:line.index("}")].split("/")
                members = [m.strip() for m in line[line.index("}") + 1:].split(";") if m.strip()]
                out.append({"name": name, "aka": " / ".join(aka), "country": country, "region": state or "", "members": members})
    return out


def member(rows, t, m, every=False):
    """the city a conurbation t's member m names ("Hong Kong [HK]": of that country or state), or None (every: all
    it may name)"""
    name, code = (m[:m.index("[")].strip(), m[m.index("[") + 1:m.index("]")]) if "[" in m else (m, None)
    country = code.split("-")[0] if code else t["country"]
    region = code if code and "-" in code else None if code else t["region"] or None
    found = [r for r in rows if r["name"].split("/")[0] == name and r["country"] == country
             and (region is None or r.get("region") == region)]
    return found if every else found[0] if found else None
