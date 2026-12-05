"""WHAT EACH STATE GROWS AND MINES (2026-11-28): tonnes a year of the main crops and the main raw materials, for every
state of the map (full/world.topo.json's regions) and every country -- the rankings' "crops" and "mining" lists
(js/ranks.js), like their people.

CROPS: MapSPAM 2010 v2 (IFPRI, doi:10.7910/DVN/PRFF8V; CC BY 4.0) -- FAO's national production of 2009-2011 shared out
over a 5' grid (about 9 km) by where each crop is grown, from the countries' own statistics of their states and
districts, land cover and irrigation. Each cell's tonnes go to the state and the country it lies in (a coast cell's
centre in the sea: the nearest within 0.1 deg). SPAM 2020 is out, but behind a sign-in form.

SMALLER CROPS (2026-11-30): FAOSTAT's production table (FAO, "Crops and livestock products", CC BY 4.0 -- the
countries' own returns, FAO's estimates where none): fruit, nuts, spices and a few vegetables, each country's latest
year to 2024 -- shared out over the states only by a map of that very crop (see SUB below: Brazil's IBGE, Eurostat's
areas, MapSPAM's bananas, plantains and sesame), never by MapSPAM's catch-alls (tropical and temperate fruit, the
rest): those would put the United States' avocados in Florida and Hawaii, not California.
THE COUNTRIES KEPT, AND ONLY WHAT MATTERS (2026-11-30): every list keeps each country's total beside its states';
"shared" names, for each crop and material, the countries shared out over their states (before the pruning); and
each list keeps only what makes MIN_SHARE (1 %) of its first or more -- the states by the first state, the
countries by the first country. "group" names the crops' kinds for the rankings' menu, "year" each country's year.

MINING: a country's output (Our World in Data's minerals table: the USGS's and the BGS's, its latest year) shared out
over its states by what its mines reported (an open database of mine production from the companies' reports,
Jasansky et al. 2023, doi:10.5281/zenodo.7369478; CC BY 4.0: a mine's tonnes of the metal, of coal or of ore, the mean
of its years since 2015 or else its last) -- or, where none of its mines is there, by its mines known to Wikidata
(data/mines.csv: each the same, a second thing yielded half); a country with neither keeps its total, unshared.
The reported mines keep their own tonnes (scaled down where their sum is over the country's), the rest of the
country's output is shared over its mines known to Wikidata (or, none there, over the reported ones) -- but only where
the reported mines make half of it or more, or all the mines known lie in three states or fewer and the country makes
under 5 % of the world's (where a wrong share matters little): Wikidata's mines are
those with an article, no measure of output (China's coal by them: Jiangxi first, Tibet 400 Mt), so a country of many
mining states whose mines are not reported keeps its total, unshared. So a state's
figure is an estimate, its country's a count. "how" says for each country and material which it is: "mines 62%"
(that much of it reported by its mines), "mines wikidata 30%", "wikidata", "country", "country (mines 13%)".

    .venv/bin/python build/stats.py          # -> data/stats.json (raw/spam/prod2010.csv.zip, raw/mineprod/ read)
    .venv/bin/python build/stats.py --mining # (the crops kept from data/stats.json: the mining only, in a minute)
    .venv/bin/python build/stats.py --fao    # (the mining kept: the crops anew -- SPAM read again for its maps of bananas, plantains, sesame)
"""
import os, sys, csv, io, json, math, time, zipfile, struct, collections
import numpy as np
import shapely

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WORLD = os.path.join(ROOT, "full/world.topo.json")
SPAM = os.path.join(ROOT, "raw/spam/prod2010.csv.zip")
MP = os.path.join(ROOT, "raw/mineprod")
MINES = os.path.join(ROOT, "data/mines.csv")
OUT = os.path.join(ROOT, "data/stats.json")
T0 = time.time()
say = lambda *a: print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)

# the crops: name -> SPAM's columns (all farming systems: _a)
CROPS = {"wheat": ["whea"], "rice (paddy)": ["rice"], "maize": ["maiz"], "barley": ["barl"], "sorghum": ["sorg"],
         "millet": ["pmil", "smil"], "potatoes": ["pota"], "sweet potatoes": ["swpo"], "cassava": ["cass"], "yams": ["yams"],
         "beans": ["bean"], "chickpeas": ["chic"], "lentils": ["lent"], "soybeans": ["soyb"], "groundnuts": ["grou"],
         "rapeseed": ["rape"], "sunflower": ["sunf"], "oil palm (fruit)": ["oilp"], "coconuts": ["cnut"],
         "sugarcane": ["sugc"], "sugar beet": ["sugb"], "cotton (seed cotton)": ["cott"], "coffee": ["acof", "rcof"],
         "cocoa": ["coco"], "tea": ["teas"], "tobacco": ["toba"], "bananas and plantains": ["bana", "plnt"],
         "vegetables": ["vege"], "fruit, temperate": ["temf"], "fruit, tropical": ["trof"]}
# the smaller crops, by kind: name -> FAOSTAT's item (production, tonnes)
FAO = {
    "fruit": {"bananas": "Bananas", "plantains": "Plantains and cooking bananas", "avocados": "Avocados",
              "mangoes and guavas": "Mangoes, guavas and mangosteens", "pineapples": "Pineapples", "papayas": "Papayas",
              "oranges": "Oranges", "tangerines": "Tangerines, mandarins, clementines", "lemons and limes": "Lemons and limes",
              "grapefruit": "Pomelos and grapefruits", "apples": "Apples", "pears": "Pears", "peaches": "Peaches and nectarines",
              "cherries": "Cherries", "apricots": "Apricots", "plums": "Plums and sloes", "grapes": "Grapes", "kiwi": "Kiwi fruit",
              "persimmons": "Persimmons", "figs": "Figs", "dates": "Dates", "olives": "Olives", "strawberries": "Strawberries",
              "raspberries": "Raspberries", "blueberries": "Blueberries", "cranberries": "Cranberries",
              "watermelons": "Watermelons", "melons": "Cantaloupes and other melons"},
    "nuts": {"cashews": "Cashew nuts, in shell", "almonds": "Almonds, in shell", "walnuts": "Walnuts, in shell",
             "hazelnuts": "Hazelnuts, in shell", "pistachios": "Pistachios, in shell", "chestnuts": "Chestnuts, in shell",
             "Brazil nuts": "Brazil nuts, in shell", "areca nuts": "Areca nuts", "kola nuts": "Kola nuts",
             "shea nuts": "Karite nuts (sheanuts)", "sesame": "Sesame seed"},
    "spices and stimulants": {"black pepper": "Pepper (Piper spp.), raw", "chillies (dry)": "Chillies and peppers, dry (Capsicum spp., Pimenta spp.), raw",
             "vanilla": "Vanilla, raw", "cloves": "Cloves (whole stems), raw", "cinnamon": "Cinnamon and cinnamon-tree flowers, raw",
             "nutmeg and cardamom": "Nutmeg, mace, cardamoms, raw", "ginger": "Ginger, raw", "hops": "Hop cones", "maté": "Maté leaves"},
    "vegetables": {"tomatoes": "Tomatoes", "onions": "Onions and shallots, dry (excluding dehydrated)", "garlic": "Green garlic",
                   "cabbages": "Cabbages", "carrots": "Carrots and turnips", "cucumbers": "Cucumbers and gherkins",
                   "aubergines": "Eggplants (aubergines)", "chillies (green)": "Chillies and peppers, green (Capsicum spp. and Pimenta spp.)",
                   "pumpkins": "Pumpkins, squash and gourds", "lettuce": "Lettuce and chicory", "mushrooms": "Mushrooms and truffles"},
}
FAO_ZIP = os.path.join(ROOT, "raw/fao/qcl.zip")
# THE SMALLER CROPS BY STATE (2026-11-30): a country's FAOSTAT total shared out over its states by a source of where it
# grows, the first there is: the country's own statistics (Brazil's IBGE, its states' tonnes), Eurostat's area by
# region (vineyards, olive groves, citrus orchards, hops: the area as the share), MapSPAM's own map of the crop
SUB = os.path.join(ROOT, "raw/subnat")
# IBGE, Produção Agrícola Municipal 2023, by state: (table: 1613 the permanent crops, 1612 the temporary ones) and its
# products (codes) -- raw/subnat/br1613.json, br1612.json (apisidra.ibge.gov.br/values/t/<t>/n3/all/v/214/p/2023/...)
BR_PAM = {"avocados": (1613, ["2717"]), "olives": (1613, ["2719"]), "bananas": (1613, ["2720"]), "persimmons": (1613, ["2724"]),
          "cashews": (1613, ["2725"]), "figs": (1613, ["2730"]), "mangoes and guavas": (1613, ["2737", "2731"]),
          "oranges": (1613, ["2733"]), "lemons and limes": (1613, ["2734"]), "apples": (1613, ["2735"]), "papayas": (1613, ["2736"]),
          "walnuts": (1613, ["2740"]), "pears": (1613, ["2741"]), "peaches": (1613, ["2742"]), "black pepper": (1613, ["2743"]),
          "tangerines": (1613, ["2745"]), "grapes": (1613, ["2748"]), "maté": (1613, ["2729"]),
          "pineapples": (1612, ["2688"]), "garlic": (1612, ["2690"]), "onions": (1612, ["2697"]), "watermelons": (1612, ["2709"]),
          "melons": (1612, ["2710"]), "tomatoes": (1612, ["2715"])}
BR_UF = {"11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE",
         "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP",
         "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF"}
# Eurostat apro_cpshr (crops by NUTS 2 region): the main area of a permanent crop, each region's latest year since 2019
# -- raw/subnat/eu_<code>.json; the regions placed by their label points (GISCO NUTS 2021, nuts2_lb.geojson). Only in a
# country whose NUTS 2 regions are about as many as its states or more (Spain, Italy, France, Greece, Germany...):
# where the states are finer (Portugal's districts) a region's area would go all to one of them
EU_AREA = {"grapes": "W1000", "olives": "O1000", "hops": "I4000", "oranges": "T0000", "tangerines": "T0000",
           "lemons and limes": "T0000", "grapefruit": "T0000"}
# MapSPAM 2010's own crops among the smaller ones (its map of where each grows, for every country)
SPAM_SHARE = {"bananas": ["bana"], "plantains": ["plnt"], "sesame": ["sesa"]}
MIN_SHARE = 0.01            # (a list keeps what makes 1 % of its first or more: the states by the first state, the countries by the first country)
# FAOSTAT's names that are not the map's (China: the mainland, its whole a sum)
FAO_NAME = {"United States of America": "US", "China, mainland": "CN", "China, Taiwan Province of": "TW", "China, Hong Kong SAR": "HK",
            "China, Macao SAR": "MO", "Türkiye": "TR", "Iran (Islamic Republic of)": "IR", "Viet Nam": "VN", "Russian Federation": "RU",
            "United Republic of Tanzania": "TZ", "Bolivia (Plurinational State of)": "BO", "Venezuela (Bolivarian Republic of)": "VE",
            "Republic of Korea": "KR", "Democratic People's Republic of Korea": "KP", "Lao People's Democratic Republic": "LA",
            "Republic of Moldova": "MD", "Syrian Arab Republic": "SY", "Côte d'Ivoire": "CI", "Democratic Republic of the Congo": "CD",
            "Congo": "CG", "United Kingdom of Great Britain and Northern Ireland": "GB", "Netherlands (Kingdom of the)": "NL",
            "Micronesia (Federated States of)": "FM", "Czechia": "CZ", "Cabo Verde": "CV", "Eswatini": "SZ",
            "Timor-Leste": "TL", "Brunei Darussalam": "BN", "North Macedonia": "MK", "Gambia": "GM", "Bahamas": "BS", "Sao Tome and Principe": "ST", "Réunion": "RE"}
FAO_NOT = {"China", "Palestine", "Belgium-Luxembourg", "Czechoslovakia", "Ethiopia PDR", "Serbia and Montenegro", "Sudan (former)", "USSR", "Yugoslav SFR"}   # (China: the sum of the mainland, Taiwan, Hong Kong and Macau; Palestine: the map's Gaza Strip and West Bank, not split; the others gone)
# the materials: name -> (OWID's column, the mine database's (table, code), Wikidata's words in data/mines.csv)
MINED = {
    "coal": ("production_coal_mine_tonnes", ("coal", None), ["coal", "lignite"]),
    "iron ore": ("production_iron_ore_mine__crude_ore_tonnes", ("ore", "O.Fe"), ["iron"]),
    "copper": ("production_copper_mine_tonnes", ("metal", "Me.Cu"), ["copper"]),
    "gold": ("production_gold_mine_tonnes", ("metal", "Me.Au"), ["gold"]),
    "silver": ("production_silver_mine_tonnes", ("metal", "Me.Ag"), ["silver"]),
    "zinc": ("production_zinc_mine_tonnes", ("metal", "Me.Zn"), ["zinc"]),
    "lead": ("production_lead_mine_tonnes", ("metal", "Me.Pb"), ["lead"]),
    "nickel": ("production_nickel_mine_tonnes", ("metal", "Me.Ni"), ["nickel"]),
    "bauxite": ("production_bauxite_mine_tonnes", ("ore", "O.Al"), ["bauxite"]),
    "lithium": ("production_lithium_mine_tonnes", ("metal", "Me.Li2O"), ["lithium"]),
    "cobalt": ("production_cobalt_mine_tonnes", ("metal", "Me.Co"), ["cobalt"]),
    "manganese": ("production_manganese_mine_tonnes", ("ore", "O.Mn"), ["manganese"]),
    "chromium": ("production_chromium_mine_tonnes", None, ["chromium"]),
    "tin": ("production_tin_mine_tonnes", ("metal", "Me.Sn"), ["tin"]),
    "molybdenum": ("production_molybdenum_mine_tonnes", ("metal", "Me.Mo"), ["molybdenum"]),
    "tungsten": ("production_tungsten_mine_tonnes", None, ["tungsten"]),
    "platinum": ("production_platinum_group_metals_mine__platinum_tonnes", ("metal", "Me.Pt"), ["platinum"]),
    "uranium": ("production_uranium_mine_tonnes", ("metal", "Me.U3O8"), ["uranium"]),
    "rare earths": ("production_rare_earths_mine_tonnes", None, ["rare earths"]),
    "graphite": ("production_graphite_mine_tonnes", None, ["graphite"]),
    "phosphate rock": ("production_phosphate_rock_mine_tonnes", None, ["phosphate"]),
    "potash": ("production_potash_mine_tonnes", None, ["potash"]),
    "salt": ("production_salt_mine_tonnes", None, ["salt"]),
}
LAST_YEAR = 2024             # (the latest year a country's figure is taken from: 2025's are estimates, for a few)
# OWID's names that are not the map's
OWID_NAME = {"Democratic Republic of Congo": "CD", "Congo": "CG", "Cote d'Ivoire": "CI", "Czechia": "CZ", "Laos": "LA",
             "Micronesia (country)": "FM", "East Timor": "TL", "Cape Verde": "CV", "Eswatini": "SZ", "North Korea": "KP",
             "South Korea": "KR", "Russia": "RU", "Vietnam": "VN", "Iran": "IR", "Syria": "SY", "Bolivia": "BO",
             "Venezuela": "VE", "Tanzania": "TZ", "Moldova": "MD", "Brunei": "BN", "United States": "US",
             "United Kingdom": "GB", "Bosnia and Herzegovina": "BA", "North Macedonia": "MK", "Kyrgyzstan": "KG",
             "Myanmar": "MM", "Taiwan": "TW", "Turkey": "TR", "Gambia": "GM", "Bahamas": "BS",
             "Sao Tome and Principe": "ST", "Saint Kitts and Nevis": "KN", "Saint Lucia": "LC", "Kosovo": "XK"}


def topo_polys(T, name):
    """an object's polygons -> [(properties, shapely geometry)]"""
    sc, tr = T["transform"]["scale"], T["transform"]["translate"]
    A = [np.cumsum(np.array(a, dtype=float), axis=0) * sc + tr for a in T["arcs"]]
    ring = lambda r: np.concatenate([A[i] if i >= 0 else A[~i][::-1] for i in r])
    out = []
    for g in T["objects"][name]["geometries"]:
        if not g.get("arcs"): continue
        P = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
        polys = [shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in P]
        out.append((g["properties"], shapely.make_valid(shapely.MultiPolygon(polys) if len(polys) > 1 else polys[0])))
    return out


key = lambda p: p.get("iso") or p["overture"]           # (a state: its ISO code, or -- 52 have none -- Overture's id; ranks.js the same)


class Places:
    """the states and the countries: which a point lies in (or is nearest to, within 0.1 deg)"""
    def __init__(self):
        T = json.load(open(WORLD))
        self.states = [(key(p), g) for p, g in topo_polys(T, "regions")]
        self.countries = [(p["iso"], g) for p, g in topo_polys(T, "countries")]
        self.names = {p["name"]: p["iso"] for g in T["objects"]["countries"]["geometries"] for p in [g["properties"]]}
        self.parent = {key(g["properties"]): g["properties"]["country"] for g in T["objects"]["regions"]["geometries"]}
        for _, g in self.states + self.countries: shapely.prepare(g)
        self.ts = shapely.STRtree([g for _, g in self.states]); self.tc = shapely.STRtree([g for _, g in self.countries])

    def locate(self, x, y):
        """points -> (state index or -1, country index or -1) each"""
        pts = shapely.points(x, y)
        def one(tree, n):
            out = np.full(len(pts), -1, np.int64)
            i, j = tree.query(pts, predicate="intersects")
            out[i] = j                                       # (on a border: either)
            miss = np.nonzero(out < 0)[0]
            if len(miss):
                i, j = tree.query_nearest(pts[miss], max_distance=0.1, all_matches=False)
                out[miss[i]] = j
            return out
        return one(self.ts, len(self.states)), one(self.tc, len(self.countries))


def crops(P):
    """SPAM -> ({crop: {iso: tonnes}} for CROPS, {smaller crop: {state: tonnes}} for SPAM_SHARE: its map, to share by)"""
    ALL = {**CROPS, **SPAM_SHARE}
    names = list(ALL)
    st = collections.defaultdict(lambda: np.zeros(len(names))); co = collections.defaultdict(lambda: np.zeros(len(names)))
    with zipfile.ZipFile(SPAM) as z, z.open("spam2010V2r0_global_P_TA.csv") as f:
        rd = csv.reader(io.TextIOWrapper(f, encoding="latin-1"))
        head = next(rd); col = {c: k for k, c in enumerate(head)}
        cols = [[col[c + "_a"] for c in ALL[n]] for n in names]
        flat = [k for cs in cols for k in cs]; spans = np.cumsum([0] + [len(cs) for cs in cols])
        XY, V, buf = [], [], []
        def flush():
            a = np.array(buf, dtype=np.float64); buf.clear()
            XY.append(a[:, :2].astype(np.float32)); V.append(np.add.reduceat(a[:, 2:], spans[:-1], axis=1).astype(np.float32))
        for r in rd:
            buf.append([r[col["x"]], r[col["y"]]] + [r[k] or 0 for k in flat])
            if len(buf) == 50000: flush()
        if buf: flush()
    XY, V = np.vstack(XY), np.vstack(V).astype(np.float64); X, Y = XY[:, 0].astype(np.float64), XY[:, 1].astype(np.float64)
    say(f"SPAM: {len(X):,} cells, {V.sum() / 1e9:.2f} Gt in all")
    si, ci = P.locate(X, Y)
    for idx, d, names_ in ((si, st, P.states), (ci, co, P.countries)):
        acc = np.zeros((len(names_), V.shape[1])); ok = idx >= 0
        np.add.at(acc, idx[ok], V[ok])
        for j in np.nonzero(acc.sum(axis=1))[0]: d[names_[j][0]] = acc[j]
    lost = V[ci < 0].sum(axis=0)
    say(f"crops: {len(st)} states, {len(co)} countries; in no country {lost.sum() / V.sum() * 100:.2f} %")
    out, shares = {}, {}
    for j, n in enumerate(names):
        if n in CROPS: out[n] = {iso: sig(v[j]) for d in (co, st) for iso, v in sorted(d.items()) if v[j] >= 1}
        else: shares[n] = {iso: float(v[j]) for iso, v in st.items() if v[j] > 0}
    return out, shares


def br_shares():
    """IBGE's tonnes by state -> {crop: {"BR-XX": tonnes}}"""
    T = {t: json.load(open(os.path.join(SUB, f"br{t}.json")))[1:] for t in (1612, 1613)}
    out = {}
    for n, (t, codes) in BR_PAM.items():
        d = collections.defaultdict(float)
        for r in T[t]:
            if r["D4C"] in codes and r["V"].isdigit(): d["BR-" + BR_UF[r["D1C"]]] += int(r["V"])
        if d: out[n] = dict(d)
    return out


def eu_shares(P):
    """Eurostat's area by NUTS 2 region -> {crop: {state: hectares}}, in the countries whose states are no finer"""
    lb = json.load(open(os.path.join(SUB, "nuts2_lb.geojson")))["features"]
    ids = [f["properties"]["NUTS_ID"] for f in lb]
    si, _ = P.locate(np.array([f["properties"]["LON"] for f in lb]), np.array([f["properties"]["LAT"] for f in lb]))
    state = {i: P.states[s][0] for i, s in zip(ids, si) if s >= 0}
    n2 = collections.Counter(P.parent.get(st) for st in state.values())
    nst = collections.Counter(c for c in P.parent.values())
    ok = {c for c in n2 if c and n2[c] >= 0.9 * nst[c] and len({st for st in state.values() if P.parent.get(st) == c}) > 1}
    area = {}
    for code in set(EU_AREA.values()):
        d = json.load(open(os.path.join(SUB, f"eu_{code}.json")))
        dims = d["id"]; size = d["size"]; inv = {k: {i: c for c, i in d["dimension"][k]["category"]["index"].items()} for k in dims}
        best = {}
        for k, v in d["value"].items():
            k = int(k); at = {}
            for dim, n in zip(reversed(dims), reversed(size)): at[dim] = inv[dim][k % n]; k //= n
            g, y, sp = at["geo"], int(at["time"]), at["strucpro"]
            if len(g) != 4 or g not in state or P.parent.get(state[g]) not in ok or not v: continue
            rank = (sp == "MAR_THS_HA", y)                  # (the main area first, then the latest year)
            if g not in best or rank > best[g][0]: best[g] = (rank, v)
        a = collections.defaultdict(float)
        for g, (_, v) in best.items(): a[state[g]] += v * 1000
        area[code] = dict(a)
    say(f"Eurostat: regional areas in {', '.join(sorted(ok))}")
    return {n: area[c] for n, c in EU_AREA.items() if area.get(c)}


def share_out(F, P, spam):
    """the smaller crops' country totals shared out over the states -> (F with the states, {crop: {country: source}})"""
    srcs = [("IBGE 2023", br_shares()), ("Eurostat area", eu_shares(P)), ("MapSPAM 2010", spam)]
    how = {}
    for n, d in F.items():
        hw = {}
        for cc, t in list(d.items()):
            if P.parent.get(cc): continue                    # (a state already)
            for name, S in srcs:
                w = {s: v for s, v in S.get(n, {}).items() if P.parent.get(s) == cc}
                tot = sum(w.values())
                if len(w) < 2 or not tot: continue
                for s, v in w.items():
                    if t * v / tot >= 1: d[s] = sig(t * v / tot)
                hw[cc] = name; break
        how[n] = hw
    say("smaller crops shared out by state: " + ", ".join(f"{n} {len(h)}" for n, h in how.items() if h))
    return F, how


def prune(D, P):
    """each list's numbers: only what makes MIN_SHARE of its first or more (the states by the first state, the
    countries by the first country) -> (D pruned, {item: [the countries shared out over their states]})"""
    shared = {}
    for n, d in D.items():
        shared[n] = sorted({P.parent[k] for k in d if P.parent.get(k)})
        top_s = max((v for k, v in d.items() if P.parent.get(k)), default=0)
        top_c = max((v for k, v in d.items() if not P.parent.get(k)), default=0)
        D[n] = {k: v for k, v in d.items() if v >= MIN_SHARE * (top_s if P.parent.get(k) else top_c)}
    return D, shared


def fao(P):
    """FAOSTAT's production -> ({crop: {iso: tonnes}}, {crop: {iso: year}}): each country's latest year to LAST_YEAR"""
    item = {it: n for kind in FAO.values() for n, it in kind.items()}
    best, unknown = {}, collections.Counter()
    by_name = {**P.names, **FAO_NAME}
    with zipfile.ZipFile(FAO_ZIP) as z, z.open("Production_Crops_Livestock_E_All_Data_(Normalized).csv") as f:
        for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig")):
            if r["Element"] != "Production" or r["Item"] not in item or not r["Value"]: continue
            y, v = int(r["Year"]), float(r["Value"])
            if y > LAST_YEAR or v <= 0 or int(r["Area Code"]) >= 5000 or r["Area"] in FAO_NOT: continue
            iso = by_name.get(r["Area"])
            if not iso:
                unknown[r["Area"]] += 1; continue
            k = (item[r["Item"]], iso)
            if k not in best or y > best[k][1]: best[k] = (v, y)
    seen = {r for r in item.values()} - {n for n, _ in best}
    if seen: say("FAOSTAT items not found:", ", ".join(sorted(seen)))
    if unknown: say("FAOSTAT names not on the map:", ", ".join(sorted(unknown)))
    out = {n: {} for kind in FAO.values() for n in kind}; years = {n: {} for n in out}
    for (n, iso), (v, y) in sorted(best.items()):
        if v >= 1: out[n][iso] = sig(v); years[n][iso] = y
    return out, years


def sig(v, n=3):
    """a number to n figures (an int)"""
    if v <= 0: return 0
    k = max(0, int(math.floor(math.log10(v))) - n + 1)
    return int(round(v / 10 ** k) * 10 ** k)


def gpkg_points():
    """the mine database's facilities -> {facility_id: (lon, lat)}"""
    import sqlite3
    c = sqlite3.connect(os.path.join(MP, "data/facilities.gpkg")); out = {}
    for fid, blob in c.execute("select facility_id, geom from facilities"):
        if not blob: continue
        flags = blob[3]; env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 7]
        g = shapely.from_wkb(bytes(blob[8 + env:]))
        if not g.is_empty: p = g.representative_point(); out[fid] = (p.x, p.y)
    return out


def mine_output():
    """the database's tonnes a year by facility: {(table, code): {facility: t}}"""
    years = collections.defaultdict(lambda: collections.defaultdict(dict))
    num = lambda s: float(s) if s not in ("", None) else None
    for r in csv.DictReader(open(os.path.join(MP, "data/commodities.csv"))):
        v = num(r["value_tonnes"])
        if v is not None: years["metal", r["commodity"]][r["facility_id"]][int(r["year"])] = years["metal", r["commodity"]][r["facility_id"]].get(int(r["year"]), 0) + v
    for r in csv.DictReader(open(os.path.join(MP, "data/minerals.csv"))):
        v = num(r["value_tonnes"])
        if v is not None and r["type"] == "Ore mined": years["ore", r["material"]][r["facility_id"]][int(r["year"])] = v
    for r in csv.DictReader(open(os.path.join(MP, "data/coal.csv"))):
        v = num(r["value_tonnes"])
        if v is not None and r["type"] == "Coal mined":
            d = years["coal", None][r["facility_id"]]; d[int(r["year"])] = d.get(int(r["year"]), 0) + v
    out = {}
    for key, fac in years.items():
        out[key] = {}
        for f, ys in fac.items():
            late = [v for y, v in ys.items() if y >= 2015]
            out[key][f] = sum(late) / len(late) if late else ys[max(ys)]
    return out


def national():
    """OWID's minerals table -> {material: {country name: (tonnes, year)}}"""
    import duckdb
    c = duckdb.connect(); f = os.path.join(MP, "owid_minerals.parquet").replace("'", "''")
    out = {}
    for n, (column, _, _) in MINED.items():
        q = f"""select country, year, "{column}" from '{f}' where "{column}" is not null and "{column}" > 0 and year <= {LAST_YEAR}
                qualify row_number() over (partition by country order by year desc) = 1"""
        out[n] = {k: (v, y) for k, y, v in c.execute(q).fetchall()}
    return out


def wikidata_mines():
    """data/mines.csv -> [(lon, lat, [what it yields])]"""
    out = []
    for line in open(MINES, encoding="utf-8"):
        if line.startswith(("#", "[", "{", "<", "name,")) or not line.strip(): continue   # ({District}: build/mines.py DISTRICTS)
        r = next(csv.reader([line]))
        if not r[-1].startswith("Q"): continue   # (Wikidata's alone: the rest came from the mine database and the surveys, counted there)
        out.append((float(r[1]), float(r[2]), [t.strip() for t in r[3].split("/")]))
    return out


def mining(P):
    nat, prod, fac, wd = national(), mine_output(), gpkg_points(), wikidata_mines()
    say(f"national figures for {len(MINED)} materials; mine database: {len(fac)} sites; Wikidata: {len(wd)} mines")
    unknown = collections.Counter()
    by_name = {**P.names, **OWID_NAME}
    ids = sorted(fac); fsi, fci = P.locate(np.array([fac[i][0] for i in ids]), np.array([fac[i][1] for i in ids]))
    where = {i: (P.states[s][0] if s >= 0 else None, P.countries[c][0] if c >= 0 else None) for i, s, c in zip(ids, fsi, fci)}
    wsi, wci = P.locate(np.array([m[0] for m in wd]), np.array([m[1] for m in wd]))
    out, how, years = {}, {}, {}
    for n, (_, src, words) in MINED.items():
        d, hw, yr = {}, {}, {}
        # the weights within each country: the database's tonnes, or Wikidata's mines
        w_db, w_wd = collections.defaultdict(lambda: collections.defaultdict(float)), collections.defaultdict(lambda: collections.defaultdict(float))
        if src:
            for f, t in prod.get(src, {}).items():
                s, c = where.get(f, (None, None))
                if c and t > 0: w_db[c][s] += t
        for (x, y, what), s, c in zip(wd, wsi, wci):
            k = next((j for j, t in enumerate(what) if t in words), None)
            if k is None or c < 0: continue
            w_wd[P.countries[c][0]][P.states[s][0] if s >= 0 else None] += 1 if k == 0 else 0.5
        for name, (t, y) in nat[n].items():
            iso = by_name.get(name)
            if not iso:
                unknown[name] += 1; continue
            d[iso] = sig(t); yr[iso] = y
            own = lambda w: {s: v for s, v in (w or {}).items() if s and P.parent.get(s) == iso}
            db, wk = own(w_db.get(iso)), own(w_wd.get(iso))
            if not db and not wk:
                hw[iso] = "country"; continue
            # the reported mines their own tonnes (a few years older: scaled down if more than the country's), the rest
            # of the country's output over its mines known to Wikidata (or, none, over the reported ones)
            got = sum(db.values()); k = min(1.0, t / got) if got else 0
            world = nat[n].get("World", (0, 0))[0]
            if got * k < 0.5 * t and (len(set(db) | set(wk)) > 3 or not world or t > 0.05 * world):
                hw[iso] = "country" + (f" (mines {round(100 * got * k / t)}%)" if db else ""); continue
            share = collections.defaultdict(float)
            for s, v in db.items(): share[s] += v * k
            rest, by = t - got * k, (wk or db) if got * k >= 0.5 * t else {s: db.get(s, 0) + wk.get(s, 0) for s in set(db) | set(wk)}
            if rest > 0 and by:
                tot = sum(by.values())
                for s, v in by.items(): share[s] += rest * v / tot
            hw[iso] = ("mines " if db else "") + ("wikidata" if wk and rest > 0 else "") if db or wk else "country"
            hw[iso] = hw[iso].strip() + (f" {round(100 * got * k / t)}%" if db else "")
            for s, v in share.items():
                if v >= 1: d[s] = sig(v)
        out[n], how[n], years[n] = d, hw, yr
    real = {k for k in unknown if k not in ("World",) and not any(w in k for w in ("(", "Africa", "America", "Asia", "Europe", "Oceania", "Other", "USSR", "Yugoslavia", "Czechoslovakia", "income", "Union", "Serbia and Montenegro", "Middle East"))}
    if real: say("OWID names not on the map:", ", ".join(sorted(real)))
    return out, how, years


def main():
    P = Places()
    say(f"{len(P.states)} states, {len(P.countries)} countries")
    old = json.load(open(OUT)) if os.path.exists(OUT) else {}
    keep = "--mining" in sys.argv and old
    C, spam = ({n: v for n, v in old["crops"].items() if n in CROPS}, None) if keep else crops(P)
    F, fy = fao(P)
    if keep: F = {n: v for n, v in old["crops"].items() if n not in CROPS}; chow = old.get("how_crops", {})
    else: F, chow = share_out(F, P, spam)
    M, how, years = (old["mining"], old["how"], {n: old["year"][n] for n in MINED}) if "--fao" in sys.argv and old else mining(P)
    C = {**C, **F}
    C, cs = prune(C, P); M, ms = prune(M, P)
    res = {"crops": C, "mining": M, "how": how, "how_crops": chow, "shared": {**cs, **ms}, "year": {**years, **fy},
           "group": {"crops": {"field crops (about 2010)": list(CROPS), **{k: list(v) for k, v in FAO.items()}}},
           "about": {"crops": "MapSPAM 2010 v2 (IFPRI): FAO's national production of 2009-2011 shared out over the land where each crop grows; fruit, nuts, spices and vegetables: FAOSTAT, each country's latest year to 2024, shared out over the states by Brazil's IBGE (2023), Eurostat's areas by region (vineyards, olive groves, citrus, hops) or MapSPAM's map (bananas, plantains, sesame) where there is one; each list only what makes 1 % of its first or more",
                     "mining": "the country's output (USGS, BGS via Our World in Data; its latest year to 2024), shared out over its states by the reported output of its mines (Jasansky et al. 2023) or else by its mines known to Wikidata"}}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    for k in ("crops", "mining"):
        for n, d in list(res[k].items())[:6]:
            top = sorted(((v, i) for i, v in d.items() if len(i) > 2), reverse=True)[:4]
            say(f"  {n}: " + ", ".join(f"{i} {v / 1e6:.3g} Mt" for v, i in top))
    hc = collections.Counter(h.split(" ")[0] if not h.startswith("mines w") else "mines+wikidata" for d in how.values() for h in d.values())
    say(f"{OUT}: {os.path.getsize(OUT) // 1024} kB; mining shared out by {dict(hc)}")


if __name__ == "__main__":
    main()
