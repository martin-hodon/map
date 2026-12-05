"""THE MINES' OTHER SOURCES (2026-12-04): what Wikidata (build/mines.py) does not say of a mine -- how much it yields,
whether it still works, where exactly it is -- and the mines it does not know. Each read to one form, a row a mine:

    {"src", "name", "lon", "lat", "types": [map words, main first], "status": in use / idle / planned / closed / None,
     "output": (amount, unit) a year of its main thing -- unit "t" or "ct" -- or None, "opened", "closed", "exact": bool}

  usgs    the USGS's mineral facilities, "Mines and Quarries": Africa (2021), China (2023), the Indo-Pacific (2024),
          Southwest Asia (2022) -- raw/mines_usgs/*/*.gdb, ScienceBase; status, annual capacity, place (LocConfid A:
          checked on imagery, E: estimated) -- and the older tables, Europe, Northern and Central Eurasia, Asia and the
          Pacific (OFR 2010-1257/1255/1254, raw/mines_usgs/{eur,nceura,asia}) and Latin America (2016, lac.csv)
  prod    the open database of mine production (Jasansky, Lieber, Giljum, Maus 2023, CC BY 4.0, raw/mineprod/): a
          mine's tonnes each year 2000-2021 (the latest kept), its first and last year, status
  mincan  Canada's productive mines 1950-2022 (MinCan, figshare 23740071, raw/mines_ca/mincan.xlsx): open and close years
  ga      Geoscience Australia's operating mines 2024 (raw/mines_au/ga2024.xlsx): operating, care and maintenance

    .venv/bin/python build/minesrc.py      # -> work/mines_more.json (build/mines.py reads it)
"""
import os, sys, re, csv, json, math, sqlite3, collections, warnings
import numpy as np, shapely
warnings.filterwarnings("ignore")
import pyogrio

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
U = os.path.join(ROOT, "raw/mines_usgs")
OUT = os.path.join(ROOT, "work/mines_more.json")

# the sources' names of what a mine yields -> the words of build/mines.py's TYPES (lower case; None: not a mine of the map)
MORE = {"iron and steel": "iron", "iron ore": "iron", "lead-zinc": "lead/zinc", "lead and zinc": "lead/zinc", "lead-zinc ore": "lead/zinc",
        "zinc-lead": "zinc/lead", "copper-gold": "copper/gold", "gold-copper": "gold/copper", "copper-cobalt": "copper/cobalt",
        "rare earths": "rare earths", "rare earth": "rare earths", "rare-earth elements": "rare earths", "rees": "rare earths",
        "fluorspar": "fluorite", "barite": "baryte", "ilmenite-rutile": "titanium", "mineral sands": "titanium", "titanium minerals": "titanium",
        "zircon": "titanium", "zirconium": "titanium", "ilmenite": "titanium", "chromite": "chromium", "ferrochromium": None,
        "platinum-group metals": "platinum", "pgm": "platinum", "pgms": "platinum", "platinum group metals": "platinum",
        "aluminum": "bauxite", "alumina": None, "gemstone": "gems", "gemstones": "gems", "precious stones": "gems", "phosphate rock": "phosphate",
        "potassium salts": "potash", "potassium": "potash", "uranium oxide": "uranium", "u3o8": "uranium", "boron": "borate", "borates": "borate",
        "metallurgical coal": "coal", "bituminous coal": "coal", "anthracite": "coal", "coking coal": "coal", "thermal coal": "coal", "steam coal": "coal",
        "sub-bituminous coal": "coal", "subbituminous coal": "coal", "coal mine": "coal", "lignite": "lignite", "brown coal": "lignite",
        "mercury": "mercury", "antimony": "antimony", "tin": "tin", "tungsten": "tungsten", "lithium": "lithium", "nickel": "nickel", "cobalt": "cobalt",
        "tantalum": "tantalum", "niobium": "niobium", "columbium": "niobium", "vanadium": "vanadium", "manganese": "manganese", "magnesite": "magnesite",
        "graphite": "graphite", "diamond": "diamond", "diamonds": "diamond", "salt": "salt", "potash": "potash", "sulfur": "sulfur", "asbestos": "asbestos",
        "molybdenum": "molybdenum", "bismuth": "bismuth", "beryllium": "beryllium", "silver": "silver", "gold": "gold", "copper": "copper",
        "zinc": "zinc", "lead": "lead", "coal": "coal", "phosphate": "phosphate", "uranium": "uranium", "bauxite": "bauxite", "iron": "iron",
        "palladium": "platinum", "platinum": "platinum", "rhodium": "platinum", "fluorite": "fluorite", "baryte": "baryte", "chromium": "chromium",
        "titanium": "titanium", "oil shale": "oil shale", "oil sands": "oil sands", "sapphire": "gems", "ruby": "gems", "emerald": "gems",
        "tanzanite": "gems", "opal": "gems", "jade": "gems", "garnet": None, "nitrates": None, "iodine": None, "soda ash": None}


def kind(s):
    """a source's name of what is mined -> [map words] (empty: not a mine of the map -- stone, cement, clay...)"""
    s = re.sub(r"\s+", " ", str(s or "").lower().split(":")[0].split(" (")[0].strip())
    if s in MORE:
        return [w for w in (MORE[s] or "").split("/") if w]
    out = []
    for part in re.split(r",|;| and |/|-", s):                  # ("Copper, gold", "Lead-zinc-silver")
        w = MORE.get(part.strip())
        out += [x for x in (w or "").split("/") if x and x not in out]
    return out


UNITS = {"metric tons": 1, "mt": 1, "t": 1, "metric tons per year": 1, "tonnes": 1,
         "thousand metric tons": 1e3, "kmt": 1e3, "tmt": 1e3, "thousand metric tons per year": 1e3,
         "million metric tons": 1e6, "million mt": 1e6, "million metric tons per year": 1e6,
         "kilograms": 1e-3, "kg": 1e-3, "kilograms per year": 1e-3}
CARATS = {"carats": 1, "carats per year": 1, "thousand carats": 1e3, "thousand carats per year": 1e3, "million carats": 1e6}


def amount(v, unit):
    """a capacity and its unit -> (amount, "t" | "ct") or None"""
    try:
        v = float(str(v).replace(",", ""))
    except ValueError:
        return None
    if not v or v <= 0 or v == 999 or not math.isfinite(v):
        return None
    u = str(unit or "").strip().lower()
    if u in UNITS:
        return (v * UNITS[u], "t")
    if u in CARATS:
        return (v * CARATS[u], "ct")
    return None


STATUS = {"assumed active": "in use", "active": "in use", "operating": "in use", "operating mine": "in use", "producing": "in use",
          "c&m": "idle", "care and maintenance": "idle", "suspended": "idle", "inactive": "idle", "s": "idle", "cm": "idle",
          "development": "planned", "under development": "planned", "construction": "planned", "under construction": "planned", "uc": "planned",
          "in development": "planned", "project": "planned", "closed": "closed", "c": "closed", "a": "in use"}


def status(s):
    return STATUS.get(str(s or "").strip().lower())


def name_of(n):
    """a source's name, cleaned: no "(byproduct of copper production)", "Mine at Bulqizë" -> "Bulqizë mine"""
    n = " ".join(re.sub(r"\s*\([^)]*\)", "", str(n or "").replace("\x96", "-")).split()).strip(" ,;")
    m = re.match(r"^(Mines?|Surface mines|Underground mines|Mining|Mines and quarries|Quarries|Deposits?)\s+(?:at|near|in|of)\s+(.+)$", n, re.I)
    if m:
        n = m.group(2) + (" mines" if m.group(1).lower().endswith("s") or m.group(1).lower() == "mining" else " mine")
    return n or None


def usgs_new():
    """the geodatabases of 2021-2024 -- capacity in DsgAttr06/07 (China, Indo-Pacific) or 07/08 (Africa, SW Asia)"""
    out = []
    for gdb, layer, com, cap, unit in [("chn/CHN_GIS.gdb", "CHN_Mineral_Facilities", "DsgAttr01", "DsgAttr06", "DsgAttr07"),
                                        ("indopac/INDOPAC_GIS.gdb", "INDOPAC_Mineral_Facilities", "DsgAttr01", "DsgAttr06", "DsgAttr07"),
                                        ("africa/Africa_GIS.gdb", "AFR_Mineral_Facilities", "DsgAttr02", "DsgAttr07", "DsgAttr08"),
                                        ("swasia/SWAsia_GIS.gdb", "SWA_Mineral_Facilties", "DsgAttr02", "DsgAttr07", "DsgAttr08")]:
        f = os.path.join(U, gdb)
        n = list(pyogrio.read_info(f, layer=layer)["fields"])
        d = pyogrio.raw.read(f, layer=layer, read_geometry=False)[3]
        col = lambda c, k: d[n.index(c)][k] if c in n else None
        conf = "LocConfid" if "LocConfid" in n else "LocConf"
        for k in range(len(d[0])):
            if str(col("FeatureTyp", k)).strip() != "Mines and Quarries":
                continue
            t = kind(col(com, k))
            lat, lon = col("Latitude", k), col("Longitude", k)
            if not t or lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
                continue
            out.append({"src": "usgs", "name": name_of(col("FeatureNam", k)), "lon": float(lon), "lat": float(lat), "types": t,
                        "status": status(col("LocOpStat", k)), "output": amount(col(cap, k), col(unit, k)), "opened": None, "closed": None,
                        "exact": str(col(conf, k)).strip() == "A"})
    return out


def usgs_old():
    """the tables of 2010 (Europe, N. and C. Eurasia, Asia and the Pacific) and of Latin America (2016)"""
    out = []
    for shp in ("eur/EUROPE_DATA.shp", "nceura/NCEURA_DATA.shp", "asia/ASIA_DATA.shp"):
        f = os.path.join(U, shp)
        n = list(pyogrio.read_info(f)["fields"])
        d = pyogrio.raw.read(f, read_geometry=False)[3]
        col = lambda c, k: d[n.index(c)][k]
        for k in range(len(d[0])):
            if col("FAC_TYPE", k) != "Mine":
                continue
            t = kind(col("COMMODITY", k))
            if not t:
                continue
            out.append({"src": "usgs", "name": name_of(col("FAC_NAME", k)), "lon": float(col("DDLONG", k)), "lat": float(col("DDLAT", k)), "types": t,
                        "status": status(col("STATUS", k)), "output": amount(col("CAPACITY", k), col("UNITS", k)), "opened": None, "closed": None,
                        "exact": False})                     # (PRECISION A or F: to the minute at best -- 1.8 km -- many a town's)
    for x in csv.DictReader(open(os.path.join(U, "lac.csv"), encoding="latin-1")):
        if x["FACTYPE"].strip() != "M":
            continue
        t = kind(x["COMMODITY"])
        try:
            lat, lon = float(x["DDLAT"]), float(x["DDLONG"])
        except ValueError:
            continue
        if t:
            out.append({"src": "usgs", "name": name_of(x["LOCNAME"]), "lon": lon, "lat": lat, "types": t, "status": status(x["STATUS"]),
                        "output": amount(x["ANNCAP"], x["UNITS"]), "opened": None, "closed": None, "exact": x["LOCACC"].strip() == "A"})
    return out


ELEMENT = {"Au": "gold", "Ag": "silver", "Cu": "copper", "Zn": "zinc", "Pb": "lead", "Ni": "nickel", "Co": "cobalt", "Mo": "molybdenum",
           "Pt": "platinum", "Pd": "platinum", "U": "uranium", "Sn": "tin", "W": "tungsten", "Li": "lithium", "Mn": "manganese", "Cr": "chromium",
           "Fe": "iron", "Al": "bauxite", "V": "vanadium", "Nb": "niobium", "Ta": "tantalum", "Sb": "antimony", "Ti": "titanium"}
PRIMARY = {"Coal": "coal", "Gold": "gold", "Iron": "iron", "Copper": "copper", "Zinc": "zinc", "Aluminium": "bauxite", "Nickel": "nickel", "Silver": "silver",
           "Lead": "lead", "Uranium": "uranium", "Platinum": "platinum", "Manganese": "manganese", "Diamonds": "diamond", "Tin": "tin", "Molybdenum": "molybdenum",
           "Cobalt": "cobalt", "Lithium": "lithium", "Chromium": "chromium"}


def prod():
    """the open database of mine production: its mines (not smelters), their latest year's tonnes"""
    D = os.path.join(ROOT, "raw/mineprod/data")
    c = sqlite3.connect(os.path.join(D, "facilities.gpkg"))
    rows = c.execute("select facility_id, facility_name, facility_type, primary_commodity, commodities_products, production_start, production_end, "
                     "activity_status, geom from facilities").fetchall()
    latest = collections.defaultdict(dict)                    # facility -> {word: (year, tonnes)}
    def put(fid, w, y, v):
        try:
            y, v = int(y), float(v)
        except (TypeError, ValueError):
            return
        if v > 0 and (w not in latest[fid] or y > latest[fid][w][0] or y == latest[fid][w][0] and v > latest[fid][w][1]):
            latest[fid][w] = (y, v)
    for r in csv.DictReader(open(os.path.join(D, "coal.csv"))):
        if r["type"] in ("Coal mined", "Clean coal"):
            put(r["facility_id"], "lignite" if r["material"] in ("F.lig", "F.brc") else "coal", r["year"], r["value_tonnes"])
    for r in csv.DictReader(open(os.path.join(D, "commodities.csv"))):
        w = ELEMENT.get(r["commodity"].split(".")[-1]) if r["commodity"].startswith("Me.") else None
        if w and w not in ("iron", "bauxite"):
            put(r["facility_id"], w, r["year"], r["value_tonnes"])
    for r in csv.DictReader(open(os.path.join(D, "minerals.csv"))):
        el = r["material"].split(".")[-1]
        if r["material"].startswith("O.") and el in ("Fe", "Al") and r["type"] in ("Ore mined", "Ore processed", "Saleable ore", "Ore sold"):
            put(r["facility_id"], ELEMENT[el], r["year"], r["value_tonnes"])
    out = []
    for fid, name, ftype, prim, prods, start, end, st, geom in rows:
        if not ftype or not ftype.startswith("Mine") or geom is None:
            continue
        flags = geom[3]; env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 7]
        g = shapely.from_wkb(bytes(geom[8 + env:]))
        if g.is_empty:
            continue
        p = g if g.geom_type == "Point" else g.representative_point()
        t = [PRIMARY[prim]] if prim in PRIMARY else []
        for w in kind(prods):
            if w not in t:
                t.append(w)
        if not t:
            continue
        L = latest.get(fid, {})
        out_t = L.get(t[0]) or (L.get("lignite") if t[0] == "coal" else None)
        y0 = int(start) if start and str(start)[:4].isdigit() else None
        y1 = int(end) if end and str(end)[:4].isdigit() else None
        out.append({"src": "prod", "name": name_of(name), "lon": p.x, "lat": p.y, "types": t,
                    "status": status(st) or ("closed" if y1 and y1 < 2022 else None), "output": (out_t[1], "t") if out_t else None,
                    "year": out_t[0] if out_t else None, "opened": y0, "closed": y1, "exact": True})
    return out


def mincan():
    f = os.path.join(ROOT, "raw/mines_ca/mincan.xlsx")
    n = list(pyogrio.read_info(f, layer="Data")["fields"])
    d = pyogrio.raw.read(f, layer="Data", read_geometry=False)[3]
    col = lambda c, k: d[n.index(c)][k]
    out = []
    for k in range(len(d[0])):
        t = []
        for j in range(1, 9):
            for w in kind(col(f"commodity{j}", k)):
                if w not in t:
                    t.append(w)
        lat, lon = col("latitude", k), col("longitude", k)
        if not t or lat is None or lon is None:
            continue
        years = lambda a: [int(str(col(f"{a}{j}", k))[:4]) for j in (1, 2, 3) if col(f"{a}{j}", k) not in (None, "") and str(col(f"{a}{j}", k))[:4].isdigit()]
        o, c = years("open"), years("close")
        still = any(str(col(f"close{j}", k) or "").strip().lower() in ("open", "active", "ongoing", "present") for j in (1, 2, 3))
        n_open = sum(col(f"open{j}", k) not in (None, "") for j in (1, 2, 3))
        n_close = sum(col(f"close{j}", k) not in (None, "") for j in (1, 2, 3))
        st = "in use" if still or n_open > n_close else "closed" if c else None
        out.append({"src": "mincan", "name": name_of(col("namemine", k)), "lon": float(lon), "lat": float(lat), "types": t, "status": st,
                    "output": None, "opened": min(o) if o else None, "closed": None if st == "in use" else (max(c) if c else None), "exact": True})
    return out


def ga():
    f = os.path.join(ROOT, "raw/mines_au/ga2024.xlsx")
    layer = "Australian Operating Mines 2024"
    d = pyogrio.raw.read(f, layer=layer, read_geometry=False)[3]
    rows = [[d[j][k] for j in range(len(d))] for k in range(len(d[0]))]
    h = next(i for i, r in enumerate(rows) if r[0] == "Name")
    out = []
    GROUP = {"precious metals": "gold", "base metals": "copper", "iron ore": "iron", "black coal": "coal", "brown coal": "lignite", "coal": "coal",
             "mineral sands": "titanium", "bauxite": "bauxite", "uranium": "uranium", "diamonds": "diamond", "manganese": "manganese",
             "nickel": "nickel", "lithium": "lithium", "rare earths": "rare earths", "tin": "tin", "tungsten": "tungsten", "salt": "salt",
             "phosphate": "phosphate", "gemstones": "gems", "opal": "gems", "graphite": "graphite", "vanadium": "vanadium", "cobalt": "cobalt"}
    SYM = {"Au": "gold", "Ag": "silver", "Cu": "copper", "Zn": "zinc", "Pb": "lead", "Ni": "nickel", "Co": "cobalt", "Sn": "tin", "W": "tungsten",
           "Mo": "molybdenum", "U": "uranium", "Fe": "iron", "Mn": "manganese", "Li": "lithium", "PGE": "platinum", "V": "vanadium", "REE": "rare earths",
           "Ta": "tantalum", "Sb": "antimony", "Bi": "bismuth"}
    for r in rows[h + 1:]:
        if not r[0] or r[2] in (None, ""):
            continue
        g = str(r[5] or "")
        head, _, syms = g.partition(" - ")
        t = [SYM[s.strip()] for s in syms.split(",") if s.strip() in SYM]
        w = GROUP.get(head.strip().lower())
        if w and w not in t and not (head.strip().lower() in ("precious metals", "base metals") and t):
            t.insert(0, w)
        t = list(dict.fromkeys(t))
        if not t:
            continue
        st = str(r[4] or "").lower()
        out.append({"src": "ga", "name": name_of(r[0]), "lon": float(r[3]), "lat": float(r[2]), "types": t,
                    "status": "in use" if "operating" in st else "idle" if "care" in st else "planned" if "develop" in st else None,
                    "output": None, "opened": None, "closed": None, "exact": True})
    return out


def main():
    S = {"ga": ga(), "mincan": mincan(), "prod": prod(), "usgs": usgs_new() + usgs_old()}
    for k, v in S.items():
        print(f"{k}: {len(v):,} mines, {sum(x['output'] is not None for x in v):,} with output, {sum(x['status'] is not None for x in v):,} with status")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".new"
    json.dump(S, open(tmp, "w"), ensure_ascii=False)
    os.replace(tmp, OUT)
    print(OUT, f"{os.path.getsize(OUT) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
