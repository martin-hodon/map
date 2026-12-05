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
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citiescsv

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = os.path.join(ROOT, "raw/mines.json")
OUT = os.path.join(ROOT, "data/mines.csv")
MIN_SITELINKS = 1
SAME_KM = 10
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
# (2026-12-03) A MINE WIKIDATA GIVES NO PLACE: placed by hand (lon, lat), as the query's answer would be -- Guleman, the
# chrome mines of Alacakaya (Guleman till 1960), Elazığ
PLACED = [("Q97321089", "Guleman Mine", 39.85, 38.467, "TR", "chromite", 2),
          ("Q16258578", "Cổ Định chromium mine", 105.603, 19.756, "VN", "chromite", 2),     # (viwiki's coordinates)
          ("Q16976315", "Voskhod mine", 58.335, 50.173, "KZ", "chromite", 1)]               # (approximate: ~16 km from Khromtau, the
#  Kempirsai massif's chromite pit there in OSM -- no source gives its own point)
# (one mine under two names, as Wikidata has it: merged as twins -- Buenavista del Cobre is the Cananea mine)
SAME = {frozenset(("Q16255741", "Q16963673")), frozenset(("Q16509158", "Q135497517"))}
# (the words of a name that say nothing of which mine: two near mines one only when a word else is the same)
GENERIC = {"mine", "mines", "mining", "deposit", "deposits", "field", "pit", "open", "underground", "project", "complex", "the", "of", "de", "la", "el",
           "division", "operation", "operations", "longwall", "surface", "colliery", "byproduct", "production", "ore", "and", "quarry", "quarries", "plant",
           "creek", "mount", "mountain", "river", "hill", "hills", "north", "south", "east", "west", "central", "new", "great", "little", "lake",
           "valley", "united", "upper", "lower", "san", "santa", "del", "los", "las", "mina", "mine's", "no", "shaft",
           "limited", "coalfields", "coalfield", "area", "district", "zeche", "grube", "fosse", "puits", "kopalnia", "schacht", "bergwerk",
           "main", "center", "centre", "western", "eastern", "northern", "southern", "block", "opencast", "company"} | set(TYPES)
COMPANY = re.compile(r"\b(Limited|Ltd|Inc|Corp|Corporation|Company|LLC|JSC|PJSC|OJSC|Group|plc|GmbH|S\.A\.)\b|^(Kazzinc|DTEK\b)", re.I)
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
    rows += [{"m": {"value": "http://www.wikidata.org/entity/" + q}, "mLabel": {"value": n}, "c": {"value": f"Point({lon} {lat})"}, "cc": {"value": cc},
              "prodLabel": {"value": prod}, "links": {"value": str(links)}} for q, n, lon, lat, cc, prod, links in PLACED]
    words = lambda n: {w for w in re.findall(r"\w+", n.lower()) if len(w) > 2 and w not in GENERIC}
    M = {}
    for r in rows:
        q = r["m"]["value"].rsplit("/", 1)[1]
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["c"]["value"])
        if not m:
            continue
        name = " ".join(re.sub(r'["„“”«»]', "", r.get("mLabel", {}).get("value", q)).split())   # (no quote marks round a name: "Feliks" coal mine)
        if re.fullmatch(r"Q\d+", name):
            continue
        x = M.setdefault(q, {"name": name, "lon": float(m.group(1)), "lat": float(m.group(2)), "cc": set(), "types": set(), "use": set(), "year": None, "links": int(r["links"]["value"]), "q": q})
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
    # (one mine twice -- Mes Aynak, an item for the deposit and one for the mine: within SAME_KM, of a type in common and
    #  a word of their names -- not Bulqizë and Batra, 1.6 km apart, both chrome: the better known kept, its types the two's)
    keep = sorted((q for q in M if M[q]["types"]), key=lambda q: -M[q]["links"]); kept = []
    for q in keep:
        x = M[q]
        twin = next((y for y in kept if frozenset((y["q"], q)) in SAME or y["types"] & x["types"] and words(y["name"]) & words(x["name"]) and abs(y["lat"] - x["lat"]) < SAME_KM / 111 and
                     abs(y["lon"] - x["lon"]) * max(0.1, math.cos(math.radians(x["lat"]))) < SAME_KM / 111), None)
        if twin:
            twin["types"] |= x["types"]; twin["use"] |= x["use"]; twin["year"] = twin["year"] or x["year"]; M[q]["types"] = set()
        else:
            kept.append(x)
    for x in kept:
        x["status"] = "in use" if any(u in ("in use", "operational") for u in x["use"]) else "closed" if any(re.search(CLOSED, u) for u in x["use"]) else None
        x.update(output=None, opened=x["year"], closed=None, src="wikidata", exact=True)
    kept = more(kept)
    for x in kept:
        x["name"] = short_name(x["name"])
    names = citiescsv.names()
    groups = collections.defaultdict(list)
    for x in kept:
        cc = sorted(x["cc"])[0]
        groups[cc].append(x)
    sets = districts(groups)
    out = io.StringIO(); w = csv.writer(out, lineterminator="\n")
    out.write("# data/mines.csv -- the mines of the raw materials (metals, coal, diamonds and gems, uranium, salt, potash, phosphate...), not\n"
              "# the quarries: Wikidata's with an article in a Wikipedia, and the USGS's, Geoscience Australia's, MinCan's and the open mine\n"
              "# production database's (build/mines.py, build/minesrc.py). <gold>: what they yield first (the most mines first), then\n"
              "# [XX] Name: a country, its mines of that under it, the best known first\n"
              "# <districts> [XX] Name {Witwatersrand} Mine; Mine; ...: a country's mining districts, its mines (DISTRICTS)\n"
              "# type: what it yields, the main thing first; status: in use / idle / planned / closed / (unknown); opened, closed: the years;\n"
              "# output: a year's of its main thing, 2 digits (t, kt, Mt; ct carats) -- the latest reported, else the capacity\n")
    w.writerow(["name", "lon", "lat", "type", "status", "opened", "closed", "output", "wikidata"])
    n = 0
    order = lambda cs: sorted(cs, key=lambda c: names.get(c, c).lower())
    if sets:
        out.write("\n<districts>\n")
        for cc in order(c for c in groups if sets.get(c)):
            out.write(f"[{cc}] {names.get(cc, cc)}\n")
            for name, members in sets[cc]:
                out.write("{" + name + "} " + "; ".join(members) + "\n")
    by_type = collections.defaultdict(lambda: collections.defaultdict(list))
    for cc, xs in groups.items():
        for x in xs:
            by_type[x["types"][0]][cc].append(x)
    for t in sorted(by_type, key=lambda t: (-sum(map(len, by_type[t].values())), t)):
        out.write(f"\n<{t}>\n")
        for cc in order(by_type[t]):
            out.write(f"[{cc}] {names.get(cc, cc)}\n")
            for x in by_type[t][cc]:
                w.writerow([x["name"], round(x["lon"], 3), round(x["lat"], 3), "/".join(x["types"]), x["status"] or "", x["opened"] or "", x["closed"] or "",
                            two(x["output"]), x["q"] or ""]); n += 1
    tmp = OUT + ".new"
    open(tmp, "w", encoding="utf-8").write(out.getvalue())
    os.replace(tmp, OUT)
    by = collections.Counter(x["types"][0] for gs in groups.values() for x in gs)
    print(f"{OUT}: {n} mines in {len(groups)} countries, {sum(len(v) for v in sets.values())} districts, {os.path.getsize(OUT) / 1024:.0f} kB;",
          ", ".join(f"{k} {v}" for k, v in by.most_common(20)))
    st = collections.Counter(x["status"] for gs in groups.values() for x in gs)
    print("status:", dict(st), "; with output:", sum(x["output"] is not None for gs in groups.values() for x in gs))


CLOSED = r"closed|abandoned|disused|out of use|inactive|ruin|decommission"


# (2026-12-04) MINING DISTRICTS, as the cities' conurbations: a field, a basin, a belt of many mines -- its mines those of
# its country within its radius (km) of its middle, of its things (None: any); written when 3 or more. A district over a
# border is one a country: the Copperbelt (ZM) and the Katanga Copperbelt (CD), the Donbas in Ukraine and in Russia
ORE = ["silver", "tin", "uranium", "tungsten", "lead", "zinc", "copper", "cobalt", "bismuth", "lithium", "iron"]
DISTRICTS = [
    ("Witwatersrand", "ZA", 27.6, -26.3, 110, ["gold", "uranium"]), ("Bushveld Complex", "ZA", 27.6, -24.9, 190, ["platinum", "chromium", "vanadium"]),
    ("Mpumalanga Highveld", "ZA", 29.3, -26.1, 110, ["coal"]), ("Northern Cape Manganese Field", "ZA", 22.9, -27.3, 60, ["manganese", "iron"]),
    ("Copperbelt", "ZM", 27.9, -12.8, 110, ["copper", "cobalt"]), ("Katanga Copperbelt", "CD", 26.6, -10.9, 220, ["copper", "cobalt"]),
    ("Ashanti Gold Belt", "GH", -1.9, 6.1, 110, ["gold"]), ("Lake Victoria Goldfields", "TZ", 32.4, -3.2, 170, ["gold"]),
    ("Boké Bauxite Belt", "GN", -14.0, 10.9, 110, ["bauxite"]), ("Khouribga Phosphate Basin", "MA", -6.9, 32.9, 60, ["phosphate"]),
    ("Kuzbass", "RU", 86.9, 54.3, 210, ["coal", "lignite"]), ("Donbas", "UA", 38.0, 48.1, 140, ["coal"]), ("Donbas", "RU", 39.9, 47.9, 90, ["coal"]),
    ("Kryvbas", "UA", 33.4, 47.9, 45, ["iron", "manganese"]), ("Kursk Magnetic Anomaly", "RU", 37.6, 51.1, 160, ["iron"]),
    ("Norilsk", "RU", 88.2, 69.4, 70, None), ("Karaganda Coal Basin", "KZ", 73.1, 49.8, 110, ["coal"]), ("Ekibastuz", "KZ", 75.3, 51.7, 45, ["coal"]),
    ("Kempirsai", "KZ", 58.4, 50.2, 45, ["chromium", "nickel"]),
    ("Upper Silesian Coal Basin", "PL", 19.0, 50.2, 65, ["coal"]), ("Ostrava-Karviná Coalfield", "CZ", 18.4, 49.8, 35, ["coal"]),
    ("North Bohemian Basin", "CZ", 13.5, 50.5, 45, ["lignite", "coal"]), ("Ore Mountains", "DE", 12.9, 50.6, 55, ORE), ("Ore Mountains", "CZ", 13.0, 50.4, 45, ORE),
    ("Ruhr", "DE", 7.2, 51.5, 50, ["coal"]), ("Saar Coalfield", "DE", 6.9, 49.35, 30, ["coal"]), ("Rhenish Lignite Area", "DE", 6.5, 50.95, 35, ["lignite"]),
    ("Lusatian Lignite Area", "DE", 14.3, 51.5, 50, ["lignite"]), ("Central German Lignite Area", "DE", 12.3, 51.2, 45, ["lignite"]),
    ("Harz", "DE", 10.6, 51.75, 45, None),
    ("Nord-Pas-de-Calais Coalfield", "FR", 3.0, 50.45, 50, ["coal"]), ("Lorraine Iron Basin", "FR", 6.0, 49.3, 40, ["iron"]),
    ("Campine Coalfield", "BE", 5.4, 51.0, 35, ["coal"]), ("Asturian Coalfield", "ES", -5.7, 43.25, 40, ["coal"]), ("Iberian Pyrite Belt", "ES", -6.6, 37.65, 110, None),
    ("Iberian Pyrite Belt", "PT", -7.8, 37.8, 70, None),
    ("Cornwall and West Devon Mining Landscape", "GB", -5.0, 50.3, 75, ["tin", "copper", "arsenic", "lead"]), ("South Wales Coalfield", "GB", -3.5, 51.7, 50, ["coal"]),
    ("Yorkshire Coalfield", "GB", -1.35, 53.6, 45, ["coal"]), ("Durham Coalfield", "GB", -1.6, 54.8, 40, ["coal"]),
    ("Bergslagen", "SE", 15.0, 60.0, 130, None), ("Norrbotten Iron Ore Field", "SE", 20.6, 67.6, 80, ["iron"]), ("Skellefte Field", "SE", 20.4, 64.9, 70, None),
    ("Pilbara", "AU", 118.5, -22.6, 320, ["iron", "manganese"]), ("Bowen Basin", "AU", 148.4, -22.6, 330, ["coal"]), ("Hunter Valley Coalfield", "AU", 151.0, -32.4, 90, ["coal"]),
    ("Eastern Goldfields", "AU", 121.5, -30.4, 200, ["gold", "nickel"]), ("Mount Isa Inlier", "AU", 139.9, -20.9, 160, None),
    ("Sudbury Basin", "CA", -81.0, 46.6, 40, None), ("Abitibi Gold Belt", "CA", -79.2, 48.3, 190, ["gold", "copper", "zinc"]),
    ("Athabasca Basin", "CA", -105.0, 57.6, 230, ["uranium"]), ("Labrador Trough", "CA", -67.0, 53.6, 280, ["iron"]), ("Elk Valley Coalfield", "CA", -114.8, 49.9, 80, ["coal"]),
    ("Powder River Basin", "US", -105.6, 44.0, 170, ["coal"]), ("Mesabi Range", "US", -92.5, 47.5, 70, ["iron"]), ("Carlin Trend", "US", -116.3, 40.9, 90, ["gold", "silver"]),
    ("Illinois Basin Coalfield", "US", -88.0, 38.2, 230, ["coal"]), ("Central Appalachian Coalfield", "US", -81.9, 37.6, 190, ["coal"]),
    ("Iron Quadrangle", "BR", -43.6, -20.1, 70, ["iron", "gold", "manganese"]), ("Carajás", "BR", -50.3, -6.1, 90, None),
    ("Bangka-Belitung Tin Belt", "ID", 106.6, -2.4, 160, ["tin"]), ("Kinta Valley", "MY", 101.1, 4.5, 40, ["tin"]),
    ("Jharia Coalfield", "IN", 86.4, 23.75, 30, ["coal"]), ("Raniganj Coalfield", "IN", 87.1, 23.6, 40, ["coal"]),
    ("Bellary-Hospet Iron Ore Belt", "IN", 76.6, 15.1, 60, ["iron", "manganese"]), ("Keonjhar-Barbil Iron Ore Belt", "IN", 85.4, 21.9, 70, ["iron", "manganese", "chromium"]),
    ("Atacama Copper Belt", "CL", -69.0, -23.5, 330, ["copper", "molybdenum", "lithium"]), ("Potosí-Oruro Tin Belt", "BO", -66.3, -18.8, 230, ["tin", "silver", "zinc", "lead"]),
]


def districts(groups):
    """{cc: [(district, [its mines' names])]} -- DISTRICTS' of 3 mines or more"""
    out = collections.defaultdict(list)
    for name, cc, lon, lat, r, types in DISTRICTS:
        k = math.cos(math.radians(lat))
        m = [x["name"] for x in groups.get(cc, []) if (types is None or set(x["types"]) & set(types)) and
             math.hypot((x["lon"] - lon) * k, x["lat"] - lat) * 111.2 <= r]
        m = list(dict.fromkeys(n for n in m if ";" not in n))
        if len(m) >= 3:
            out[cc].append((name, m))
    return out


# (2026-12-04, user: most names end in "mine": dropped) "Peak Downs Mine" -> Peak Downs, "Curragh open pit coal mine" ->
# Curragh, "Cannington underground silver-lead-zinc mine" -> Cannington: the last word mine(s), the words of how and what
# before it too (how only in small letters: Super Pit gold mine -> Super Pit); a name of nothing else kept whole ("Gold Mine")
HOW = {"open", "pit", "cut", "opencast", "open-pit", "open-cut", "underground", "undergound", "longwall", "surface", "strip",
       "ore", "and", "mineral", "sands", "metal", "metals", "deposit"}


def short_name(name):
    if "," in name:                                   # ("Nkana Mine, southwest of Kitwe": the part before the comma)
        a, b = name.split(",", 1)
        return short_name(a) + "," + b
    w = name.split(" ")
    if len(w) < 2 or w[-1].lower() not in ("mine", "mines"):
        return name
    what = HOW | {t.lower() for t in ORDER} | {"coal", "gold", "silver", "iron", "copper", "diamond", "diamonds", "chrome",
                                              "chromite", "lignite", "potash", "lithium", "rare", "earth", "earths"}
    k = len(w) - 1
    while k > 0 and all(p.lower() in what and (p.islower() or p.lower() not in HOW) for p in w[k - 1].replace("/", "-").split("-") if p):
        k -= 1
    return " ".join(w[:k]).rstrip(",") if k > 0 else name


def two(o):
    """(amount, unit) -> "12 Mt", "4.5 t", "1.2M ct" (2 digits)"""
    if not o:
        return ""
    v, u = o
    v = float(f"{v:.2g}")
    if u == "ct":
        return f"{v / 1e6:g}M ct" if v >= 1e6 else f"{v / 1e3:g}k ct" if v >= 1e3 else f"{v:g} ct"
    return f"{v / 1e6:g} Mt" if v >= 1e6 else f"{v / 1e3:g} kt" if v >= 1e3 else f"{v:g} t"


# (2026-12-04) THE OTHER SOURCES (build/minesrc.py -> work/mines_more.json), the better placed first: a mine of theirs
# already kept (within MATCH_KM -- MATCH_FAR_KM for one placed roughly, at a town -- yielding a thing in common, and a
# word of the names in common, or within NEAR_KM if placed exactly) gives what it lacks -- its status, output, years;
# the others are added, each in the country its point lies in (the map's borders: build/stats.py Places)
MORE_SRC = os.path.join(ROOT, "work/mines_more.json")
MATCH_KM, MATCH_FAR_KM, NEAR_KM = 20, 25, 1.5
LATEST = {"ga": 3, "usgs": 2, "prod": 1, "mincan": 1, "wikidata": 0}     # (whose status wins: the latest survey)


def more(kept):
    import stats
    from scipy.spatial import cKDTree
    S = json.load(open(MORE_SRC))
    P = stats.Places()
    words = lambda n: {w for w in re.findall(r"\w+", (n or "").lower()) if len(w) > 2 and w not in GENERIC}
    for x in kept:
        x["types"] = sorted(x["types"], key=ORDER.index); x["words"] = words(x["name"])
    xyz = lambda lon, lat: np.array([np.cos(np.radians(lat)) * np.cos(np.radians(lon)), np.cos(np.radians(lat)) * np.sin(np.radians(lon)), np.sin(np.radians(lat))]).T
    added = collections.Counter(); filled = collections.Counter()
    order = [("ga", True), ("mincan", True), ("prod", True), ("usgs", True), ("usgs", False)]
    seen = {}                                                # (a name added: one mine within 25 km -- a source's rows a thing each, its sub-sites)
    for src, exact in order:
        recs = [r for r in S[src] if bool(r["exact"]) == exact and r["name"] and not COMPANY.search(r["name"])]
        tree = cKDTree(xyz(np.array([x["lon"] for x in kept]), np.array([x["lat"] for x in kept])))
        new = []
        for r in recs:
            R = (MATCH_KM if exact else MATCH_FAR_KM) / 6371
            cand = [kept[i] for i in tree.query_ball_point(xyz(np.array([r["lon"]]), np.array([r["lat"]]))[0], R)]
            rw = words(r["name"]); t = set(r["types"])
            d = lambda x: 6371 * math.dist(xyz(np.array([x["lon"]]), np.array([x["lat"]]))[0], xyz(np.array([r["lon"]]), np.array([r["lat"]]))[0])
            hit = [x for x in cand if t & set(x["types"]) and (rw & x["words"] or exact and x["exact"] and d(x) < NEAR_KM)]
            if hit:
                x = min(hit, key=d)
                if r["status"] and (not x["status"] or LATEST[src] > LATEST[x["src"]] and x["status"] != "closed"):
                    x["status"] = r["status"]; x["src"] = src; filled["status"] += 1
                if r["output"] and not x["output"]:
                    x["output"] = tuple(r["output"]) if r["types"][0] == x["types"][0] else None; filled["output"] += bool(x["output"])
                x["opened"] = x["opened"] or r["opened"]; x["closed"] = x["closed"] or r["closed"]
                if exact and not x["exact"]:
                    x["lon"], x["lat"], x["exact"] = r["lon"], r["lat"], True; filled["place"] += 1
                for w in r["types"]:
                    if w not in x["types"]:
                        x["types"].append(w)
                continue
            new.append(r)
        if new:
            _, ci = P.locate(np.array([r["lon"] for r in new]), np.array([r["lat"] for r in new]))
            for r, c in zip(new, ci):
                if c < 0:
                    continue
                twin = next((y for y in seen.get(r["name"].lower(), []) if set(y["types"]) & set(r["types"]) and
                             abs(y["lat"] - r["lat"]) * 111 < 25 and abs(y["lon"] - r["lon"]) * 111 * math.cos(math.radians(r["lat"])) < 25), None)
                if twin:                                     # (one mine a row each thing it yields: one)
                    twin["types"] += [w for w in r["types"] if w not in twin["types"]]
                    twin["output"] = twin["output"] or (tuple(r["output"]) if r["output"] else None); continue
                kept.append({"name": r["name"], "lon": r["lon"], "lat": r["lat"], "cc": {P.countries[c][0]}, "types": list(r["types"]),
                             "status": r["status"], "output": tuple(r["output"]) if r["output"] else None, "opened": r["opened"], "closed": r["closed"],
                             "links": 0, "q": None, "src": src, "exact": r["exact"], "words": words(r["name"])})
                seen.setdefault(r["name"].lower(), []).append(kept[-1]); added[src] += 1
    print("more:", dict(added), "added;", dict(filled), "filled in")
    dedupe(kept)
    tons = lambda x: x["output"][0] * (1e-3 if x["output"][1] == "ct" else 1) if x["output"] else 0
    kept.sort(key=lambda x: (-x["links"], -tons(x), x["name"]))
    return kept


# (2026-12-04, user-reported) ONE MINE ONE ROW: two within DUP_KM by names the same once spelt plain (accents, case,
# "mine", "colliery", "project"..., the stops) -- a source's row a thing each (Jiama gold, Jiama silver...), or a
# spelling (Carajás, Carajas; Greenhill, Greenhills) -- or one name the other's within DUP_IN_KM (Bachelor, Bachelor
# Lake): one, the better known kept, the things both's, what it lacks from the other. Numbered sites stay apart.
DUP_KM, DUP_IN_KM, DUP_SIM, DUP_SIM_IN = 3.0, 1.0, 0.85, 0.8
DUP_WORDS = re.compile(r"\b(mine|mines|mina|minas|mine de|pozo|colliery|collieries|project|the|of|deposit|open pit|underground|mining cent(?:er|re)|mining complex|complex|concentrator|operations?)\b")


def dedupe(kept):
    import difflib, unicodedata
    def plain(n):
        n = unicodedata.normalize("NFKD", short_name(n)).encode("ascii", "ignore").decode().lower()
        n = re.sub(r"\bmt\b\.?", "mount", n)
        return re.sub(r"[^a-z0-9]+", "", DUP_WORDS.sub(" ", n))
    nums = lambda n: tuple(re.findall(r"\b(?:\d+|[ivx]+)\b", n.lower()))
    tons = lambda x: x["output"][0] * (1e-3 if x["output"][1] == "ct" else 1) if x["output"] else 0
    cell = collections.defaultdict(list)
    for i, x in enumerate(kept):
        x["plain"] = plain(x["name"]); cell[(int(x["lon"] * 20), int(x["lat"] * 20))].append(i)
    gone, n = set(), 0
    for i, x in sorted(enumerate(kept), key=lambda e: (-e[1]["links"], -tons(e[1]))):
        if i in gone or not x["plain"]:
            continue
        cx, cy = int(x["lon"] * 20), int(x["lat"] * 20)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in cell[(cx + dx, cy + dy)]:
                    y = kept[j]
                    if j == i or j in gone or not y["plain"] or (x["q"] and y["q"] and x["q"] != y["q"]) or nums(x["name"]) != nums(y["name"]):
                        continue
                    d = 111.2 * math.hypot((x["lon"] - y["lon"]) * math.cos(math.radians(x["lat"])), x["lat"] - y["lat"])
                    a, b = x["plain"], y["plain"]
                    sim = difflib.SequenceMatcher(None, a, b).ratio()
                    if d > DUP_KM or not (a == b or sim >= DUP_SIM or d <= DUP_IN_KM and sim >= DUP_SIM_IN or
                                          d <= DUP_IN_KM and min(len(a), len(b)) >= 4 and (a in b or b in a)):
                        continue
                    x["types"] += [w for w in y["types"] if w not in x["types"]]
                    for k in ("status", "output", "opened", "closed"):
                        x[k] = x[k] or y[k]
                    gone.add(j); n += 1
    kept[:] = [x for i, x in enumerate(kept) if i not in gone]
    print("dedupe:", n, "rows one with another")


if __name__ == "__main__":
    main()
