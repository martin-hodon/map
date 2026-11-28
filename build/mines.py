"""LAYER 20 -- THE MINES (2026-11-28): the mines of the raw materials -- metals, coal, diamonds and gems, uranium, salt
and potash, phosphate, lithium... -- not the quarries of stone, sand and clay. From Wikidata: an item that is a mine
(Q820477, or a kind of one), with a place (P625), a country (P17) and what it yields (P1056), and an article in at
least one Wikipedia (MIN_SITELINKS: a mine somebody wrote about, not one of thousands of old pits imported from a list).

    .venv/bin/python build/mines.py           # -> raw/mines.json (the answer, cached: --fetch asks again), data/mines.csv

data/mines.csv: grouped by country like data/cities.csv (build/citiescsv.py), the best known first in each:
    # ...                     comments
    name,lon,lat,type,status,opened,wikidata
    [ZA] South Africa         a country
    Cullinan,28.52,-25.67,diamond,in use,1902,Q1144040
type: what it yields, the main thing first ("gold/silver/copper"), each a word of TYPES' values; status: in use, closed,
or empty (unknown); opened: the year.
"""
import os, sys, json, csv, io, re, math, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citiescsv

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = os.path.join(ROOT, "raw/mines.json")
OUT = os.path.join(ROOT, "data/mines.csv")
MIN_SITELINKS = 1
SAME_KM = 3
# what Wikidata says a mine yields -> the word the map uses (None: a quarry's or nothing to show); the order of the
# words is the order of a mine's types (the main thing first: a gold mine with some silver is "gold/silver")
TYPES = {
    "diamond": "diamond", "emerald": "gems", "ruby": "gems", "sapphire": "gems", "opal": "gems", "jade": "gems", "tanzanite": "gems", "gemstone": "gems", "amber": "gems", "turquoise": "gems", "garnet": "gems",
    "gold": "gold", "gold ore": "gold", "platinum": "platinum", "platinum ore": "platinum", "palladium": "platinum", "platinum group": "platinum",
    "silver": "silver", "silver ore": "silver",
    "uranium": "uranium", "uranium ore": "uranium", "uraninite": "uranium",
    "copper": "copper", "copper ore": "copper", "chalcopyrite": "copper", "malachite": "copper", "bornite": "copper", "chalcocite": "copper",
    "nickel": "nickel", "nickel ore": "nickel", "cobalt": "cobalt", "cobalt ore": "cobalt",
    "lithium": "lithium", "lithium ore": "lithium", "spodumene": "lithium", "lepidolite": "lithium", "rubidium": "lithium", "caesium": "lithium",
    "rare-earth element": "rare earths", "rare earth element": "rare earths", "neodymium": "rare earths", "monazite": "rare earths", "bastnäsite": "rare earths",
    "tin": "tin", "tin ore": "tin", "cassiterite": "tin", "tungsten": "tungsten", "tungsten ore": "tungsten", "wolframite": "tungsten", "scheelite": "tungsten",
    "molybdenum": "molybdenum", "molybdenum ore": "molybdenum", "molybdenite": "molybdenum",
    "tantalum": "tantalum", "coltan": "tantalum", "niobium": "niobium", "vanadium": "vanadium", "titanium": "titanium", "ilmenite": "titanium", "rutile": "titanium",
    "chromium": "chromium", "chromite": "chromium", "manganese": "manganese", "manganese ores": "manganese", "manganese ore": "manganese",
    "zinc": "zinc", "zinc ore": "zinc", "sphalerite": "zinc", "lead": "lead", "lead ore": "lead", "galena": "lead",
    "mercury": "mercury", "cinnabar": "mercury", "antimony": "antimony", "stibnite": "antimony", "bismuth": "bismuth", "arsenic ore": "arsenic", "beryllium": "beryllium", "beryl": "beryllium",
    "aluminium": "bauxite", "bauxite": "bauxite", "iron": "iron", "iron ore": "iron", "hematite": "iron", "magnetite": "iron", "ironstone": "iron", "siderite": "iron", "limonite": "iron", "taconite": "iron",
    "coal": "coal", "bituminous coal": "coal", "metallurgical coal": "coal", "anthracite": "coal", "hard coal": "coal", "coke": "coal", "thermal coal": "coal", "coking coal": "coal",
    "lignite": "lignite", "brown coal": "lignite", "oil shale": "oil shale", "oil sands": "oil sands", "bitumen": "oil sands", "peat": None,
    "salt": "salt", "rock salt": "salt", "halite": "salt", "hard salt": "salt", "sodium chloride": "salt",
    "potash": "potash", "carnallite": "potash", "sylvite": "potash", "potassium chloride": "potash", "kainite": "potash", "potassium": "potash",
    "phosphate": "phosphate", "phosphates": "phosphate", "phosphorite": "phosphate", "apatite": "phosphate", "phosphate rock": "phosphate",
    "sulfur": "sulfur", "fluorite": "fluorite", "baryte": "baryte", "graphite": "graphite", "borax": "borate", "borate": "borate", "boron": "borate", "magnesite": "magnesite",
    "asbestos": "asbestos", "gypsum": None, "talc": None, "kaolinite": None, "feldspar": None, "mica": None, "quartz": None,
}
ORDER = list(dict.fromkeys(v for v in TYPES.values() if v))
Q = """SELECT ?m ?mLabel ?c ?cc ?prodLabel ?useLabel ?inc ?links WHERE {
  ?m wdt:P31/wdt:P279* wd:Q820477; wdt:P625 ?c; wdt:P17 ?country; wdt:P1056 ?prod; wikibase:sitelinks ?links .
  FILTER(?links >= %d)
  ?country wdt:P297 ?cc .
  OPTIONAL { ?m wdt:P5817 ?use . }
  OPTIONAL { ?m wdt:P571 ?inc . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}"""


def fetch():
    from points import sparql
    rows = sparql(Q % MIN_SITELINKS)
    json.dump(rows, open(RAW, "w"))
    return rows


def main():
    rows = fetch() if "--fetch" in sys.argv or not os.path.exists(RAW) else json.load(open(RAW))
    M = {}
    for r in rows:
        q = r["m"]["value"].rsplit("/", 1)[1]
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["c"]["value"])
        if not m:
            continue
        name = r.get("mLabel", {}).get("value", q)
        if re.fullmatch(r"Q\d+", name):
            continue
        x = M.setdefault(q, {"name": name, "lon": float(m.group(1)), "lat": float(m.group(2)), "cc": set(), "types": set(), "use": set(), "year": None, "links": int(r["links"]["value"])})
        x["cc"].add(r["cc"]["value"])
        t = TYPES.get(r.get("prodLabel", {}).get("value", "").lower())
        if t:
            x["types"].add(t)
        u = r.get("useLabel", {}).get("value", "")
        if u:
            x["use"].add(u)
        if "inc" in r and re.match(r"^-?\d{4}", r["inc"]["value"]):
            y = int(r["inc"]["value"][:5].rstrip("-")) if r["inc"]["value"].startswith("-") else int(r["inc"]["value"][:4])
            x["year"] = min(x["year"] or y, y)
    # (one mine twice -- Mes Aynak, an item for the deposit and one for the mine: within SAME_KM and of a type in common,
    #  the better known kept, its types the two's)
    keep = sorted((q for q in M if M[q]["types"]), key=lambda q: -M[q]["links"]); kept = []
    for q in keep:
        x = M[q]
        twin = next((y for y in kept if y["types"] & x["types"] and abs(y["lat"] - x["lat"]) < SAME_KM / 111 and
                     abs(y["lon"] - x["lon"]) * max(0.1, math.cos(math.radians(x["lat"]))) < SAME_KM / 111), None)
        if twin:
            twin["types"] |= x["types"]; twin["use"] |= x["use"]; twin["year"] = twin["year"] or x["year"]; M[q]["types"] = set()
        else:
            kept.append(x)
    names = citiescsv.names()
    groups = collections.defaultdict(list)
    for q, x in M.items():
        if not x["types"]:
            continue
        cc = sorted(x["cc"])[0]
        status = "in use" if any(u in ("in use", "operational") for u in x["use"]) else "closed" if any(re.search(r"closed|abandoned|disused|out of use|inactive|ruin|decommission", u) for u in x["use"]) else ""
        groups[cc].append((x["links"], x["name"], x["lon"], x["lat"], "/".join(sorted(x["types"], key=ORDER.index)), status, x["year"], q))
    out = io.StringIO(); w = csv.writer(out, lineterminator="\n")
    out.write("# data/mines.csv -- the mines of the raw materials (metals, coal, diamonds and gems, uranium, salt, potash, phosphate...), not\n"
              "# the quarries; Wikidata's with an article in a Wikipedia (build/mines.py). [XX] Name: a country, its mines under it, the best known first\n"
              "# type: what it yields, the main thing first; status: in use / closed / (unknown); opened: the year\n")
    w.writerow(["name", "lon", "lat", "type", "status", "opened", "wikidata"])
    n = 0
    for cc in sorted(groups, key=lambda c: names.get(c, c).lower()):
        out.write(f"[{cc}] {names.get(cc, cc)}\n")
        for links, name, lon, lat, t, st, y, q in sorted(groups[cc], key=lambda g: (-g[0], g[1])):
            w.writerow([name, round(lon, 3), round(lat, 3), t, st, "" if y is None else y, q]); n += 1
    open(OUT, "w", encoding="utf-8").write(out.getvalue())
    by = collections.Counter(g[4].split("/")[0] for gs in groups.values() for g in gs)
    print(f"{OUT}: {n} mines in {len(groups)} countries, {os.path.getsize(OUT) / 1024:.0f} kB;", ", ".join(f"{k} {v}" for k, v in by.most_common(20)))


if __name__ == "__main__":
    main()
