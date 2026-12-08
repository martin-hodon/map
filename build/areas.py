"""STAGE 6 -- THE AREAS: the named parts of the world that have no border of their own in OSM -- oceans, seas, gulfs,
bays, straits; mountain ranges, deserts, plateaus, plains, basins, peninsulas, islands and island groups, continents --
made of the map's own lines. Also their named points: peaks, capes, waterfalls, passes.

    .venv/bin/python build/areas.py     # work/topology.pkl -> work/areas.pkl (for build/write.py), data/natural_points.csv
    .venv/bin/python build/areas.py islands   # + every other landmass Wikidata knows as an island, named (into work/areas.pkl)

The areas are Natural Earth's (public domain, 1:10m, raw/ne/): its marine polygons and its geographic regions. An area
is two kinds of line: the COAST, which is natural and already the map's, and the lines ACROSS -- from cape to cape
where a gulf opens into its sea, over the neck of a peninsula, round a range. Every line is drawn once, and the areas
(and the land, and the countries) share it:
  * an island, or a group of them, is the landmasses it covers (most of each inside Natural Earth's outline): only
    coast -- Iceland the island and Iceland the country are the same line;
  * any other area is cut out of the world by the coast and its outline: the part of Natural Earth's outline that
    is on its side of the coast (in the water for a sea, on the land for a range) becomes lines, ending exactly where
    they meet the coast (the point goes into the coast arc, which is split there). All areas' lines are joined into
    one set (a line two seas share is one line) and simplified to AREA_KM where that does not take them over the
    coast. Then the coast and those lines cut the world into faces; an area is the faces on its side of the coast
    that lie mostly inside Natural Earth's outline -- a sea is water only (build/write.py leaves it no holes for its
    islands: they are drawn over it), a range land only --
    and the SLIVERS: where Natural Earth's coast runs a little off the map's, the thin faces between the two go to
    the area they border most. (Lines left inside an area are dropped from the file: build/write.py.)
  * a sea that has no water of the map's own (the Caspian: OSM's coast leaves it to the lakes) is its lakes.
`mask` in the properties says which side it is on: "water" or "land".
"""
import os, sys, re, json, time, pickle, collections, heapq, urllib.request, urllib.parse
import numpy as np, shapely, pyproj
from shapely import STRtree
import shapely.ops
from shapely.ops import polylabel
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo, config, topology, wdnames, ground
from topology import Arc

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
NE = os.path.join(ROOT, "raw/ne")
AREA_KM = 2.0               # the lines across: their detail
T0 = time.time()

# Natural Earth's classes -> kind; not listed: left out
MARINE = {"ocean": "ocean", "sea": "sea", "gulf": "gulf", "bay": "bay", "strait": "strait", "sound": "sound", "channel": "channel",
          "lagoon": "lagoon", "fjord": "fjord", "inlet": "inlet", "river": "estuary", "reef": "reef"}
REGIONS = {"Range/mtn": "mountains", "Pen/cape": "peninsula", "Peninsula": "peninsula", "Island": "island", "Island group": "islands",
           "Plateau": "plateau", "Desert": "desert", "Geoarea": "region", "Coast": "coast", "Plain": "plain", "Delta": "delta",
           "Basin": "basin", "Continent": "continent", "Valley": "valley", "Lowland": "lowland", "Tundra": "tundra",
           "Isthmus": "isthmus", "Wetlands": "wetlands", "Gorge": "gorge", "Foothills": "foothills", "Depression": "depression",
           "Lake": "lake"}
POINTS = {"mountain": "peak", "spot elevation": "peak", "depression": "depression", "plateau": "plateau", "pass": "pass",
          "cape": "cape", "waterfall": "waterfall", "pole": "pole", "island": "island", "plain": "plain", "island group": "islands"}
WHOLE = ("island", "islands")   # (made of whole landmasses)


def log(*a):
    print(f"[{time.time() - T0:6.0f}s]", *a, flush=True)


def name_of(name, name_en):
    """Natural Earth writes the big ones in capitals (ALPS): those by their English name"""
    if name and name.isupper():
        return name_en or name.title()
    return name or name_en


def share(f, G):
    """how much of f lies in G (a face polygonize made can touch itself: then as made valid)"""
    try:
        return shapely.intersection(f, G).area / f.area
    except shapely.errors.GEOSException:
        return shapely.intersection(shapely.make_valid(f), G).area / f.area


def ne_areas():
    out = []
    src = [(f, "marine") for f in json.load(open(os.path.join(NE, "ne_10m_geography_marine_polys.geojson")))["features"]] + \
          [(f, "regions") for f in json.load(open(os.path.join(NE, "ne_10m_geography_regions_polys.geojson")))["features"]]
    for f, layer in src:
        p = {k.lower(): v for k, v in f["properties"].items()}
        kind = (MARINE if layer == "marine" else REGIONS).get(p["featurecla"])
        name = name_of(p.get("name"), p.get("name_en"))
        if not kind or not name:
            continue
        g = shapely.make_valid(shapely.from_geojson(json.dumps(f["geometry"])))
        g = shapely.union_all([q for q in shapely.get_parts(g) if q.geom_type in ("Polygon", "MultiPolygon")])
        if g.is_empty:
            continue
        # where its name goes: the point deepest inside its biggest part (as Natural Earth drew it)
        big = max(shapely.get_parts(g), key=lambda q: q.area)
        lab = polylabel(big, tolerance=max(0.01, (big.area ** 0.5) / 100))
        out.append({"G": g, "mask": "water" if layer == "marine" or kind == "lake" else "land",
                    "props": {"name": name, "name_en": p.get("name_en") if p.get("name_en") != name else None, "kind": kind,
                              "mask": "water" if layer == "marine" or kind == "lake" else "land", "rank": p.get("scalerank"),
                              "wikidata": p.get("wikidataid") or None, "label": [round(lab.x, 3), round(lab.y, 3)]}})
    return hand_areas(out)


# (2026-12-03) THE RANGES IN THEIR PARTS, AND PLAINS NATURAL EARTH LACKS. A part is its range's outline cut by a rough
# hand-drawn polygon ([lon, lat] corners, wide of the range: only the line across it matters) -> an area of its own,
# `part_of` the range (labels.js: its name from closer in, and then the range's own gone). A plain is a rough outline
# less the ranges round it (NOT_IN) -- the Po Valley, the Pannonian Basin; a plain within another is `part_of` it.
RENAME = {"Appennino Ligure": ("Apennines", "Q1285"), "Kyzyl Kum": ("Kyzylkum", None)}          # (Natural Earth's English name for APPENNINI is one part's)
KIND = {"Iberian Peninsula": "peninsula", "Skagerrak": "strait"}                                # (Natural Earth's "Plateau": the Meseta Central is, below)
# (Natural Earth's own outline is a sliver -- the Scotia Sea 0.1 deg by 1 off Elephant Island, Drake Passage two specks:
#  drawn here round the sea as it is, the Scotia Arc's islands its rim, its land cut away below as any sea's)
SHAPES = {
    "Scotia Sea": [[-63.0, -54.6], [-58.0, -54.2], [-52.0, -53.6], [-45.0, -53.2], [-38.5, -53.3], [-33.0, -54.2], [-28.5, -55.6],
                   [-26.0, -57.0], [-26.0, -59.6], [-28.5, -60.6], [-35.0, -61.0], [-44.0, -61.0], [-50.0, -61.4], [-54.5, -61.8],
                   [-58.0, -62.2], [-61.0, -62.6], [-63.0, -62.8]],
    "Drake Passage": [[-67.3, -56.0], [-65.0, -55.3], [-63.0, -54.6], [-63.0, -62.8], [-64.5, -63.6], [-67.5, -64.6],
                      [-69.0, -64.0], [-69.0, -56.6]],
}
# (one area under two names, Natural Earth's cut at a border: the Nubian Desert is the Eastern Desert in Sudan -- the
#  Eastern Desert kept, the Nubian's ground and a hand-drawn stretch on south to the Ethiopian border added to it)
MERGE = {"Eastern Desert": (["Nubian Desert"], [[33.5, 17.9], [37.5, 17.9], [38.6, 17.0], [38.3, 16.0], [37.5, 15.2], [36.6, 14.6],
                                                [36.0, 15.3], [35.2, 16.3], [34.0, 17.2]])}
# (2026-12-03) AN AREA AS ITS ECOREGIONS (RESOLVE Ecoregions 2017, full/bio.topo.json -- build/bio.py, the map's own
# coast): where Natural Earth's outline is rough and an ecoregion is the thing itself, or a few of them together are.
# The Sahara: its deserts, not the North Saharan steppe (so not Libya's coast) nor the montane woodlands (the Ahaggar,
# the Tibesti: mountains); the Sahel its savanna; the Arabian and the Great Australian Desert their deserts together.
# The rest is checked against them (`areas.py ecocheck`: each desert's and range's best ecoregion and how well they agree).
ECO = {
    "Sahara": ["West Sahara desert", "East Sahara Desert", "South Sahara desert", "Saharan Atlantic coastal desert", "Red Sea coastal desert", "Saharan halophytics"],
    "Sahel": ["Sahelian Acacia savanna"],
    "Caatinga": ["Caatinga"],
    "Kalahari Desert": ["Kalahari xeric savanna"],
    "Namib": ["Namib Desert", "Kaokoveld desert"],
    "Atacama Desert": ["Atacama desert"],
    "Thar Desert": ["Thar desert"],
    "Gobi Desert": ["Eastern Gobi desert steppe", "Gobi Lakes Valley desert steppe", "Alashan Plateau semi-desert"],
    "Mojave Desert": ["Mojave desert"], "Sonoran Desert": ["Sonoran desert"], "Chihuahuan Desert": ["Chihuahuan desert"],
    "Great Basin Desert": ["Great Basin shrub steppe"], "Patagonian Desert": ["Patagonian steppe"],
    "Arabian Desert": ["Arabian desert", "Arabian sand desert", "North Arabian desert", "South Arabian plains and plateau desert",
                       "Arabian-Persian Gulf coastal plain desert"],
    "Rub' al Khali": ["Arabian sand desert"], "An Nafud Desert": ["Arabian sand desert"], "ad-Dahna Desert": ["Arabian sand desert"],
    "Great Australian Desert": ["Great Sandy-Tanami desert", "Gibson desert", "Great Victoria desert", "Simpson desert", "Tirari-Sturt stony desert"],
    "Gibson Desert": ["Gibson desert"], "Great Victoria Desert": ["Great Victoria desert"], "Simpson Desert": ["Simpson desert"],
    "Alps": ["Alps conifer and mixed forests"],
}
# (2026-12-08, the user's) ONE ECOREGION, SEVERAL DESERTS: the Arabian sand desert is the Nafud, the ad-Dahna arc and
# the Empty Quarter together -- each cut out of it by hand (ECO_IN: within; ECO_OUT: not within, its biggest piece kept:
# the Rub' al Khali without the Jafurah to its north)
NAFUD = [[37.5, 26.8], [42.35, 26.8], [42.35, 30.5], [37.5, 30.5]]
DAHNA = [[42.35, 27.0], [42.35, 29.2], [44.0, 29.0], [45.3, 28.3], [46.5, 27.4], [47.6, 26.3], [48.5, 25.2], [48.75, 24.0], [48.6, 22.8],
         [48.1, 21.8], [47.8, 21.2], [46.9, 21.2], [47.3, 21.8], [47.6, 22.8], [47.75, 23.8], [47.6, 24.8], [47.0, 25.8], [46.0, 26.6],
         [44.8, 27.2], [43.3, 27.05]]
ECO_IN = {"An Nafud Desert": NAFUD, "ad-Dahna Desert": DAHNA}
ECO_OUT = {"Rub' al Khali": [NAFUD, DAHNA, [[48.3, 23.45], [51.2, 23.45], [51.2, 27.0], [48.3, 27.0]]]}
_ECO = None


def ecoregions():
    """full/bio.topo.json's ecoregions -> {name: its shape}"""
    global _ECO
    if _ECO is None:
        t = json.load(open(os.path.join(ROOT, "full/bio.topo.json")))
        sc, tr = np.array(t["transform"]["scale"]), np.array(t["transform"]["translate"])
        arcs = [np.cumsum(np.array(a, dtype=np.int64), axis=0) * sc + tr for a in t["arcs"]]
        ring = lambda r: np.vstack([(arcs[a] if a >= 0 else arcs[~a][::-1])[(1 if k else 0):] for k, a in enumerate(r)])
        _ECO = {}
        for g in t["objects"]["ecoregions"]["geometries"]:
            ps = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"] if g["type"] == "MultiPolygon" else []
            G = shapely.make_valid(shapely.MultiPolygon([shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in ps if len(ring(p[0])) >= 4]))
            n = g["properties"]["name"]
            _ECO[n] = shapely.union(_ECO[n], G) if n in _ECO else G
    return _ECO


def eco(A):
    n = A["props"]["name"]
    G = shapely.union_all([ecoregions()[e] for e in ECO[n]])
    if n in ECO_IN:
        G = shapely.intersection(G, shapely.Polygon(ECO_IN[n]))
    if n in ECO_OUT:
        G = max(shapely.get_parts(shapely.difference(G, shapely.union_all([shapely.Polygon(p) for p in ECO_OUT[n]]))), key=lambda g: g.area)
    A["G"] = polys(G); A["hand"] = True
    lab = polylabel(max(shapely.get_parts(A["G"]), key=lambda q: q.area), tolerance=0.05)
    A["props"]["label"] = [round(lab.x, 3), round(lab.y, 3)]


def ecocheck():
    """each desert's and range's ecoregion of most overlap: how much of the area it covers, and of itself lies in it"""
    E = ecoregions(); names = list(E); tree = shapely.STRtree([E[n] for n in names])
    for A in sorted(ne_areas(), key=lambda A: (A["props"]["kind"], -A["G"].area)):
        if A["props"]["kind"] not in ("desert", "mountains") or A["mask"] != "land":
            continue
        G = shapely.make_valid(A["G"]); best = (0, None, 0)
        for i in tree.query(G, predicate="intersects"):
            o = shapely.intersection(G, E[names[i]]).area
            if o > best[0]:
                best = (o, names[i], o / E[names[i]].area)
        o, n, of_eco = best
        print(f"{A['props']['kind']:9} {A['props']['name'][:28]:28} {round(100 * o / G.area) if G.area else 0:3d} % of it in  {round(100 * of_eco):3d} % of  {n}")


DROP = {"Transylvanian Alps", "Punjab", "North European Plain"}       # (Natural Earth's "Punjab" desert: a farmed river plain; the desert there is the Thar)                                              # (the Southern Carpathians: a part below)
PARTS = {
    "Alps": [("Western Alps", 3, "Q74259", [[0, 40], [9.55, 40], [9.3, 45.0], [9.25, 46.0], [9.35, 46.5], [9.5, 47.0], [9.55, 47.55], [9.7, 50], [0, 50]]),
             ("Eastern Alps", 3, "Q63817", [[9.55, 40], [20, 40], [20, 50], [9.7, 50], [9.55, 47.55], [9.5, 47.0], [9.35, 46.5], [9.25, 46.0], [9.3, 45.0]])],
    "Carpathian Mountains": [
        ("Western Carpathians", 4, "Q927233", [[15, 47.0], [21.5, 47.0], [21.5, 47.2], [22.6, 47.9], [22.4, 48.6], [22.15, 49.9], [15, 51]]),
        ("Eastern Carpathians", 4, "Q776842", [[22.15, 49.9], [28, 49.9], [28, 44.3], [25.65, 44.3], [25.65, 45.75], [23.6, 45.95], [23.6, 47.2], [22.6, 47.9], [22.4, 48.6]]),
        ("Southern Carpathians", 4, "Q217202", [[21.3, 44.3], [25.65, 44.3], [25.65, 45.75], [23.6, 45.95], [21.3, 45.95]]),
        ("Apuseni Mountains", 5, "Q285425", [[21.3, 45.95], [23.6, 45.95], [23.6, 47.2], [22.6, 47.9], [21.5, 47.2], [21.3, 47.0]])],
    "Apennines": [
        ("Northern Apennines", 4, "Q1069571", [[6, 46], [6, 43.5], [10.6, 42.0], [11.6, 42.9], [13.2, 44.3], [12, 46]]),
        ("Central Apennines", 4, "Q3620874", [[10.6, 42.0], [12.8, 39.8], [13.5, 40.8], [15.0, 42.3], [13.2, 44.3], [11.6, 42.9]]),
        ("Southern Apennines", 4, None, [[12.8, 39.8], [16, 37], [20, 40], [15.0, 42.3], [13.5, 40.8]])],
    "Ural Mountains": [
        ("Polar Urals", 3, None, [[40, 65.7], [80, 65.7], [80, 72], [40, 72]]),
        ("Subpolar Urals", 4, None, [[40, 64.0], [80, 64.0], [80, 65.7], [40, 65.7]]),
        ("Northern Urals", 3, None, [[40, 59.5], [80, 59.5], [80, 64.0], [40, 64.0]]),
        ("Middle Urals", 3, None, [[40, 55.8], [80, 55.8], [80, 59.5], [40, 59.5]]),
        ("Southern Urals", 3, None, [[40, 45], [80, 45], [80, 55.8], [40, 55.8]])],
    "Rocky Mountains": [
        ("Canadian Rockies", 3, "Q1353201", [[-140, 49.0], [-100, 49.0], [-100, 65], [-140, 65]]),
        ("Northern Rocky Mountains", 3, "Q7058940", [[-125, 44.5], [-100, 44.5], [-100, 49.0], [-125, 49.0]]),
        ("Middle Rocky Mountains", 3, None, [[-125, 41.0], [-100, 41.0], [-100, 44.5], [-125, 44.5]]),
        ("Southern Rocky Mountains", 3, "Q7570444", [[-125, 30], [-100, 30], [-100, 41.0], [-125, 41.0]])],
    "Andes": [
        ("Northern Andes", 3, None, [[-90, -4.0], [-55, -4.0], [-55, 15], [-90, 15]]),
        ("Central Andes", 3, None, [[-90, -27.0], [-55, -27.0], [-55, -4.0], [-90, -4.0]]),
        ("Southern Andes", 3, None, [[-90, -57], [-55, -57], [-55, -27.0], [-90, -27.0]])],
}
PLAINS = [   # (name, kind, rank, wikidata, part_of, corners; a peninsula: its land whole, its ranges in it)
    ("Pannonian Basin", "basin", 3, "Q185032", None,
     [[15.7, 45.6], [16.0, 46.6], [16.3, 47.6], [16.6, 48.3], [17.2, 48.7], [18.2, 48.6], [19.0, 48.4], [20.5, 48.7], [21.5, 48.9], [22.6, 48.5],
      [23.2, 47.9], [22.8, 47.2], [22.2, 46.6], [22.0, 46.0], [21.4, 45.2], [22.0, 44.6], [21.0, 44.4], [19.8, 44.6], [18.8, 44.8], [17.5, 45.0], [16.5, 45.2]]),
    ("Little Hungarian Plain", "plain", 5, "Q665570", "Pannonian Basin",
     [[16.6, 47.4], [16.9, 47.95], [17.1, 48.2], [17.6, 48.45], [18.2, 48.4], [18.6, 47.9], [18.3, 47.7], [17.9, 47.55], [17.4, 47.3], [17.1, 47.1], [16.7, 47.1]]),
    # (its east end at Monfalcone, then out in the Gulf of Trieste: not over Istria's tip, which it cut in specks -- 2026-12-06, user)
    ("Po Valley", "plain", 3, "Q202207", None,
     [[7.5, 44.4], [7.4, 44.6], [7.6, 45.1], [7.7, 45.35], [8.5, 45.75], [9.3, 45.82], [10.3, 45.62], [11.0, 45.62], [11.7, 45.88], [12.4, 45.98],
      [13.1, 45.88], [13.55, 45.85], [13.55, 45.75], [13.45, 45.68], [12.6, 44.9], [12.35, 44.2], [11.6, 44.4], [10.8, 44.6], [10.0, 44.8], [9.2, 44.85], [8.6, 44.78], [8.0, 44.5]]),
    ("Meseta Central", "plateau", 3, "Q821626", None,
     [[-7.0, 42.6], [-4.5, 42.9], [-3.0, 42.7], [-2.2, 41.9], [-1.8, 40.8], [-2.0, 39.5], [-2.3, 38.6], [-3.5, 38.3], [-5.5, 38.4], [-6.9, 38.7],
      [-7.3, 39.5], [-6.9, 40.5], [-6.9, 41.5]]),
    # (south of the Po Valley's edge, La Spezia to Rimini; past Piombino, not Elba; through the Strait of Messina, not Sicily)
    ("Apennine Peninsula", "peninsula", 2, "Q145694", None,
     [[9.6, 44.35], [11.0, 44.45], [12.35, 44.2], [14.0, 44.0], [19.0, 40.5], [18.6, 39.5], [17.0, 38.5], [16.2, 37.7], [15.63, 37.85],
      [15.63, 38.15], [15.6, 38.3], [15.3, 38.6], [13.0, 40.0], [11.5, 41.8], [10.9, 42.55], [10.47, 42.95], [10.2, 43.6], [9.6, 43.95]]),
    # (2026-12-04) THE BLACK FOREST (Schwarzwald), which Natural Earth lacks: from Ettlingen and Pforzheim in the north
    # to the Hochrhein (Waldshut, Bad Säckingen) in the south; its west edge the Upper Rhine plain's (Lörrach, Müllheim,
    # Freiburg, Lahr, Offenburg, Achern, Baden-Baden), its east the Gäu and the Baar (Calw, Nagold, Horb, Villingen; not
    # Donaueschingen). Feldberg 1,493 m.
    ("Black Forest", "mountains", 5, "Q4204", None,
     [[8.38, 48.95], [8.62, 48.93], [8.78, 48.86], [8.80, 48.70], [8.73, 48.55], [8.62, 48.42], [8.52, 48.25], [8.48, 48.08],
      [8.40, 47.95], [8.42, 47.80], [8.30, 47.65], [8.10, 47.60], [7.90, 47.57], [7.68, 47.60], [7.64, 47.72], [7.66, 47.85],
      [7.80, 47.98], [7.86, 48.12], [7.90, 48.32], [7.98, 48.47], [8.10, 48.64], [8.22, 48.76], [8.32, 48.88]]),
    # ...and THE EIFEL: north to the Voreifel's edge (Monschau, Hürtgenwald, Euskirchen, Rheinbach -- not the Zülpich
    # Börde), east to the Rhine (Remagen, Andernach), south to the Moselle (Koblenz, Cochem, the Wittlich depression,
    # Trier), west along the Sauer and the Our (Luxembourg's border) and the Belgian Eifel (St. Vith). Hohe Acht 747 m.
    ("Eifel", "mountains", 5, "Q152356", None,
     [[6.25, 50.62], [6.40, 50.72], [6.62, 50.64], [6.80, 50.62], [7.02, 50.60], [7.22, 50.56], [7.38, 50.45], [7.55, 50.36],
      [7.30, 50.20], [7.15, 50.12], [6.95, 50.02], [6.80, 49.92], [6.65, 49.78], [6.48, 49.80], [6.28, 49.88], [6.15, 50.02],
      [6.12, 50.20], [6.02, 50.32], [6.05, 50.45], [6.18, 50.53]]),
    # ...THE HUNSRÜCK, between the Moselle (Koblenz, Cochem, Bernkastel, Trier: south of the Eifel's line), the Rhine
    # (Boppard, St. Goar, Bacharach, Bingen), the Nahe (Bad Kreuznach, Kirn, Idar-Oberstein) and the Saar (Merzig,
    # Saarburg, Konz). Erbeskopf 816 m.
    ("Hunsrück", "mountains", 5, "Q311234", None,
     [[7.57, 50.33], [7.59, 50.22], [7.69, 50.14], [7.75, 50.05], [7.87, 49.96], [7.80, 49.84], [7.50, 49.78], [7.30, 49.70],
      [7.10, 49.58], [6.85, 49.50], [6.62, 49.45], [6.55, 49.58], [6.60, 49.70], [6.68, 49.74], [6.82, 49.87], [7.00, 49.97],
      [7.18, 50.08], [7.32, 50.17]]),
    # ...and THE TAUNUS across the Rhine from it: the Rhine (Lahnstein to Rüdesheim) to the Lahn (Bad Ems, Diez, Limburg,
    # Weilburg, Wetzlar), the Wetterau's edge (Butzbach, Bad Homburg) and the Main plain's (Oberursel, Königstein,
    # Hofheim, Wiesbaden, the Rheingau). Großer Feldberg 879 m.
    ("Taunus", "mountains", 5, "Q158884", None,
     [[7.63, 50.30], [7.72, 50.33], [7.82, 50.31], [8.02, 50.37], [8.08, 50.39], [8.26, 50.48], [8.48, 50.55], [8.62, 50.50],
      [8.66, 50.42], [8.64, 50.28], [8.58, 50.21], [8.44, 50.12], [8.25, 50.10], [8.12, 50.05], [7.93, 50.00], [7.79, 50.04],
      [7.73, 50.13], [7.66, 50.25]]),
    # ...and the other low ranges GMBA (build/gmba.py) draws too small, its rugged ground only: THE ODENWALD between the
    # Bergstraße (Darmstadt, Bensheim, Weinheim outside), the Neckar (Heidelberg, Eberbach, Mosbach) and the Main
    # (Miltenberg, Obernburg), Dieburg to its north; Katzenbuckel 626 m
    ("Odenwald", "mountains", 5, "Q8359", None,
     [[8.66, 49.84], [8.80, 49.88], [8.95, 49.86], [9.08, 49.84], [9.17, 49.80], [9.24, 49.72], [9.30, 49.62], [9.30, 49.50],
      [9.20, 49.40], [9.05, 49.36], [8.90, 49.39], [8.75, 49.40], [8.70, 49.45], [8.67, 49.55], [8.66, 49.68], [8.65, 49.78]]),
    # ...THE VOGELSBERG, one round volcano: Grünberg and Nidda on its west foot, Alsfeld and Lauterbach on its north and
    # east, Büdingen south (outside); Taufstein 773 m
    ("Vogelsberg", "mountains", 5, "Q317074", None,
     [[8.93, 50.55], [9.02, 50.68], [9.18, 50.75], [9.35, 50.75], [9.50, 50.68], [9.56, 50.55], [9.50, 50.40], [9.37, 50.30],
      [9.20, 50.27], [9.04, 50.32], [8.94, 50.43]]),
    # ...THE WESTERWALD, the Taunus's north across the Lahn (Bad Ems, Diez, Limburg): the Rhine (Neuwied, Linz) to the Sieg
    # (Betzdorf, Siegen outside) and the Dill (Herborn, Dillenburg); Fuchskaute 657 m
    ("Westerwald", "mountains", 5, "Q640966", None,
     [[7.25, 50.62], [7.45, 50.48], [7.62, 50.37], [7.75, 50.38], [7.90, 50.41], [8.05, 50.44], [8.22, 50.53], [8.38, 50.60],
      [8.32, 50.72], [8.22, 50.80], [8.02, 50.83], [7.85, 50.78], [7.65, 50.77], [7.45, 50.75], [7.30, 50.70]]),
    # ...and THE PALATINATE FOREST (Pfälzerwald): Kaiserslautern its north, the Haardt over the Rhine plain its east (Bad
    # Dürkheim, Neustadt, Landau outside), Pirmasens its west, on south to the border (the Northern Vosges beyond); Kalmit 673 m
    ("Palatinate Forest", "mountains", 5, "Q707004", None,
     [[7.62, 49.40], [7.80, 49.42], [7.95, 49.47], [8.12, 49.50], [8.16, 49.42], [8.13, 49.32], [8.08, 49.20], [8.02, 49.07],
      [7.85, 49.05], [7.65, 49.06], [7.55, 49.15], [7.58, 49.28]]),
    # (2026-12-03) THE GREAT DESERTS NATURAL EARTH LACKS: the Arabian Desert -- the peninsula's inland, not the Hejaz and
    # Asir, Yemen's or Oman's mountains; Natural Earth's Rub' al Khali and An Nafud then its parts (DESERT_IN) -- and in it
    # ad-Dahna, the sand crescent from the Nafud to the Empty Quarter; the Patagonian, the Great Basin and the Mojave
    ("Arabian Desert", "desert", 1, "Q208299", None,
     [[38.0, 32.0], [40.0, 32.0], [42.5, 31.0], [45.0, 30.0], [47.5, 29.5], [48.0, 28.0], [49.5, 26.5], [51.0, 25.0], [52.5, 24.0], [55.5, 24.0],
      [56.0, 23.0], [57.0, 21.5], [58.5, 20.5], [57.0, 18.8], [55.0, 17.8], [52.0, 17.5], [50.0, 17.2], [48.0, 16.5], [46.0, 16.8], [45.0, 17.5],
      [44.0, 18.5], [43.5, 20.0], [42.5, 22.0], [41.0, 24.0], [39.5, 26.0], [38.0, 28.0], [37.0, 30.0]]),
    ("ad-Dahna Desert", "desert", 4, "Q1973934", None,
     [[43.2, 28.4], [44.9, 27.3], [45.9, 26.3], [46.6, 25.3], [47.1, 24.2], [47.6, 23.2], [48.4, 22.2], [49.6, 21.2], [50.0, 20.8],
      [50.1, 21.2], [48.9, 22.3], [48.1, 23.3], [47.6, 24.3], [47.1, 25.4], [46.4, 26.4], [45.4, 27.4], [43.6, 28.6]]),
    # (the Great Australian Desert: the arid inland, Wikidata's "Deserts of Australia" -- the Great Sandy, Gibson, Great
    #  Victoria, Tanami, Simpson, Strzelecki... its parts)
    ("Great Australian Desert", "desert", 1, "Q783129", None,
     [[121.0, -18.5], [124.5, -17.8], [129.0, -18.0], [132.0, -19.5], [135.5, -21.0], [139.0, -22.5], [141.5, -25.0], [143.3, -28.0],
      [143.0, -31.5], [140.0, -32.0], [137.5, -31.0], [134.0, -31.0], [129.0, -31.5], [124.5, -31.5], [121.5, -30.0], [119.5, -27.5], [118.5, -24.5], [119.5, -21.0]]),
    ("Patagonian Desert", "desert", 2, "Q1061324", None,
     [[-70.5, -38.0], [-66.0, -38.5], [-63.5, -40.5], [-65.0, -42.5], [-67.5, -46.0], [-68.0, -50.0], [-69.0, -52.0], [-71.5, -51.5],
      [-71.5, -47.0], [-71.0, -43.0], [-71.0, -39.5]]),
    ("Great Basin Desert", "desert", 3, "Q273446", None,
     [[-120.0, 42.0], [-117.0, 43.0], [-113.5, 42.3], [-112.5, 41.5], [-113.0, 39.5], [-114.0, 38.0], [-115.5, 37.2], [-117.5, 37.0],
      [-119.0, 38.0], [-120.0, 40.0]]),
    ("Mojave Desert", "desert", 3, "Q184355", None,
     [[-118.5, 35.2], [-117.5, 35.8], [-116.0, 36.5], [-114.5, 36.3], [-113.8, 35.5], [-114.5, 34.2], [-115.8, 33.8], [-117.0, 34.1], [-118.3, 34.6]]),
]
# (2026-12-04, user-reported) LOWLANDS: a plain drawn by its low ground -- the cells of the heights (build/dem.py) at
# most `top` metres high inside rough corners, rounded off (opened, closed), the small bits out. NATURAL EARTH'S "North
# European Plain" was the whole European Plain, roughly drawn out to 43°E: it is dropped (DROP) for the European Plain
# (Pyrenees-Urals, Q877091) whole, its parts the North European Plain (Flanders, the Low Countries, northern Germany,
# Denmark, Poland: east to Poland's eastern border, south to the Central European uplands' foot) and the East European
# Plain (the Baltic states to the Urals: north to the Baltic Shield -- not Finland, Karelia, Kola -- south to the
# Carpathians, the Black Sea, the Caucasus's foot). The European Plain: its parts' union, closed across their seam.
# The Upper Rhine Plain between the Vosges, the Haardt and the Black Forest, the Odenwald (Basel to Mainz, Frankfurt);
# The Wallachian Plain north of the lower Danube (Drobeta to Galați, the Subcarpathians' and the Getic Plateau's foot)
# and the Danubian Plain south of it (Bulgaria, the Timok to Silistra, the Balkan Mountains' foot): one Danube between.
# the Guadalquivir Valley (Wikidata's Baetic Depression) between the Sierra Morena and the Baetic ranges, the Atlantic
# (Huelva, Cádiz) up past Seville and Córdoba to Andújar and Úbeda; the Ebro Valley between the Pyrenees, the Iberian System and the Catalan ranges (Haro, Logroño to Mequinenza: La Rioja at
# ~450 m, so to 550 m).
# (name, kind, rank, wikidata, part_of, top metres, corners)
LOWLANDS = [
    ("North European Plain", "plain", 2, "Q560549", "European Plain", 200,
     [[1.6, 51.2], [1.6, 50.4], [2.6, 50.0], [3.5, 49.9], [4.5, 50.1], [5.5, 50.2], [6.3, 50.3], [7.1, 50.4], [7.6, 50.9], [8.3, 51.2],
      [9.2, 51.5], [10.0, 51.6], [11.0, 51.4], [11.6, 51.0], [12.4, 50.6], [13.4, 50.6], [14.5, 50.7], [15.3, 50.6], [16.3, 50.4],
      [17.3, 50.0], [18.4, 50.1], [19.3, 50.4], [20.5, 50.7], [21.6, 50.8], [22.6, 50.8], [23.6, 50.8], [24.1, 50.8], [23.6, 51.6],
      [23.2, 52.3], [23.9, 53.0], [23.5, 54.0], [22.8, 54.4], [22.0, 55.05], [21.0, 55.4],
      [19.0, 55.0], [14.0, 55.3], [12.65, 56.05], [11.4, 56.8], [10.8, 57.9], [8.0, 57.3], [7.5, 55.5], [4.5, 53.4], [3.2, 51.6]]),
    ("East European Plain", "plain", 2, "Q191862", "European Plain", 400,
     [[24.1, 50.8], [23.6, 51.6], [23.2, 52.3], [23.9, 53.0], [23.5, 54.0], [22.8, 54.4], [22.0, 55.05], [21.0, 55.4], [20.9, 56.5],
      [21.5, 57.7], [22.5, 59.2], [25.0, 59.8], [28.0, 60.0], [30.0, 60.3], [32.5, 61.0], [35.0, 62.5], [37.0, 63.9], [40.0, 64.6],
      [44.0, 66.5], [43.8, 68.6], [53.0, 68.9], [59.5, 68.6], [59.0, 67.0], [58.0, 62.0], [57.0, 58.0], [56.5, 55.0], [57.5, 52.0],
      [53.0, 51.0], [51.5, 47.0], [47.5, 45.5], [44.0, 44.8], [40.0, 45.3], [37.5, 45.2], [36.0, 45.3], [34.0, 44.9], [33.0, 46.0],
      [30.5, 46.0], [28.5, 45.3], [27.2, 47.5], [26.5, 48.0], [25.5, 48.4], [24.0, 49.3], [22.7, 49.5]]),
    ("Upper Rhine Plain", "plain", 4, "Q22964", None, 260,
     [[7.55, 47.52], [7.3, 47.8], [7.4, 48.4], [7.7, 48.8], [8.0, 49.2], [8.1, 49.5], [7.9, 49.95], [8.3, 50.05], [8.6, 50.15],
      [8.75, 50.1], [8.7, 49.7], [8.72, 49.4], [8.62, 49.2], [8.6, 49.1], [8.45, 49.0], [8.2, 48.75], [8.0, 48.5], [7.9, 48.1],
      [7.68, 47.6]]),
    ("Wallachian Plain", "plain", 3, "Q1854529", None, 250,
     [[22.66, 44.63], [22.7, 44.27], [22.93, 43.99], [23.95, 43.77], [24.5, 43.77], [24.87, 43.75], [25.37, 43.65], [25.97, 43.88], [26.64, 44.08], [27.3, 44.15], [27.95, 44.3], [27.95, 44.69], [27.97, 45.27], [28.05, 45.43], [28.0, 45.5], [27.5, 45.75], [27.1, 45.6],
      [26.8, 45.25], [26.4, 45.05], [25.9, 45.0], [25.3, 44.85], [24.8, 44.65], [24.3, 44.5], [23.6, 44.45], [23.0, 44.65]]),
    ("Danubian Plain", "plain", 3, "Q1241026", None, 500,
     [[22.66, 44.63], [22.7, 44.27], [22.93, 43.99], [23.95, 43.77], [24.5, 43.77], [24.87, 43.75], [25.37, 43.65], [25.97, 43.88], [26.64, 44.08], [27.3, 44.15], [27.6, 43.9], [27.2, 43.5], [26.9, 43.3], [26.0, 43.2], [25.2, 43.1], [24.7, 43.1], [24.0, 43.15], [23.55, 43.2],
      [23.0, 43.45], [22.7, 43.6], [22.5, 44.0]]),
    ("Guadalquivir Valley", "valley", 4, "Q523854", None, 500,
     [[-7.05, 37.25], [-6.6, 37.6], [-6.0, 37.75], [-5.4, 37.85], [-4.9, 37.95], [-4.4, 38.05], [-3.9, 38.15], [-3.4, 38.25], [-2.9, 38.2],
      [-2.9, 37.95], [-3.4, 37.85], [-3.8, 37.7], [-4.2, 37.55], [-4.7, 37.35], [-5.1, 37.15], [-5.6, 36.95], [-6.0, 36.7],
      [-6.3, 36.45], [-6.5, 36.8], [-6.9, 37.05]]),
    ("Ebro Valley", "valley", 5, "Q337410", None, 550,
     [[-3.2, 42.75], [-2.9, 42.7], [-1.8, 42.7], [-1.0, 42.3], [0.0, 42.1], [0.8, 41.95], [1.4, 41.8], [1.6, 41.6], [1.2, 41.3], [0.6, 41.2],
      [0.3, 41.0], [-0.5, 41.2], [-1.2, 41.5], [-1.8, 41.75], [-2.3, 42.0], [-2.9, 42.3], [-3.2, 42.5]]),
]
LOW_PARENT = {"European Plain": ("plain", 1, "Q877091")}    # (a whole of the LOWLANDS above: its parts' union)
LOW_OPEN, LOW_MIN_KM2 = 0.08, 400.0                          # (opened by 0.08° -- a river's valley into the uplands off -- and closed; bits under 400 km² out)
LOW_HOLE_KM2 = 3000.0                                        # (a hill in it smaller: filled -- the moraines' heights of the North European Plain)


def low_ground(poly, top):
    """the cells at most top metres high inside poly (the sea's shallows too: the land mask clips it; the polders under
    the sea's level in), as an outline"""
    P = shapely.Polygon(poly)
    D = ground.heights()
    w = D is not None and ground.window(D, P.bounds, 0.05)
    if not w:
        return P
    E, X, Y, s = w
    g = ground.outline((E <= top) & (E > -8) & ground.within(P, X, Y), X, Y, s)
    g = shapely.buffer(shapely.buffer(g, -LOW_OPEN, quad_segs=3), 2 * LOW_OPEN, quad_segs=3)
    g = shapely.intersection(shapely.buffer(g, -LOW_OPEN, quad_segs=3), P)
    lat = (P.bounds[1] + P.bounds[3]) / 2
    km2 = 111.32 ** 2 * np.cos(np.radians(lat))
    fill = lambda q: shapely.Polygon(q.exterior, [h for h in q.interiors if shapely.Polygon(h).area * km2 >= LOW_HOLE_KM2])
    return shapely.union_all([fill(q) for q in shapely.get_parts(shapely.make_valid(g)) if q.geom_type == "Polygon" and q.area * km2 >= LOW_MIN_KM2])


NOT_IN = ["Alps", "Western Alps", "Eastern Alps", "Carpathian Mountains", "Western Carpathians", "Eastern Carpathians", "Southern Carpathians",
          "Apuseni Mountains", "Apennines", "Northern Apennines", "Dinaric Alps", "Tatra Mts.", "Cord. Cantábrica", "Sierra Morena", "S. Nevada"]
IN_PLAIN = {"Alföld": "Pannonian Basin",                                   # (Natural Earth's own: part of an area above --
            "Libyan Desert": "Sahara", "Eastern Desert": "Sahara",           #  the Sahara's eastern deserts, whatever their overlap)
            **{n: "Sahara" for n in ("Grand Erg Occidental", "Hamada du Drâa", "Hamada de Tinrhert", "Tassili-n-Ajjer", "Akchâr")},
            "Syrian Desert": "Arabian Desert"}
GROW = {"Grand Erg Occidental", "Hamada du Drâa", "Hamada de Tinrhert", "Tassili-n-Ajjer", "Akchâr", "Syrian Desert"}   # (its whole grown by it: the
# Sahara's northern ergs and hamadas lie in the North Saharan steppe ecoregion, left out as it runs on to the coast)


def gmba_areas(out):
    """GMBA's ranges (build/gmba.py -> work/gmba.pkl) the map's: one Natural Earth has (its Wikidata item, its name, or the
    same ground: half of the smaller in the other, neither 3x the other) keeps its name and rank and takes GMBA's
    outline; the others added. Each `part_of` its nearest ancestor on the map and ranked below it"""
    path = os.path.join(ROOT, "work/gmba.pkl")
    if not os.path.exists(path):
        log("  (no work/gmba.pkl: build/gmba.py first)"); return
    R = pickle.load(open(path, "rb"))
    HILLS = ("mountains", "foothills")
    named = {A["props"]["wikidata"]: A for A in out if A["props"].get("wikidata")}
    names = {A["props"]["name"].lower(): A for A in out}
    hills = [A for A in out if A["mask"] == "land" and A["props"]["kind"] in HILLS]
    tree = STRtree([shapely.make_valid(A["G"]) for A in hills])
    added, flipped, other = [], 0, 0
    for r in R:
        g = shapely.from_wkb(r["wkb"])
        A = (r["wikidata"] and named.get(r["wikidata"])) or names.get(r["name"].lower())
        if A is None:
            near = [(shapely.intersection(g, tree.geometries[i]).area, i) for i in tree.query(g, predicate="intersects")]
            near = [(x, i) for x, i in near if x > 0.5 * min(g.area, tree.geometries[i].area) and 1 / 3 < g.area / tree.geometries[i].area < 3
                    and not hills[i].get("gmba")]
            A = hills[max(near)[1]] if near else None
        if A is not None:
            if A["props"]["kind"] not in HILLS or A.get("gmba"):
                other += 1; continue
            A["G"], A["gmba"], A["anc"], A["hand"] = g, True, r["anc"], False   # (an ecoregion's outline too: the Alps)
            big = max(shapely.get_parts(g), key=lambda q: q.area)
            lab = polylabel(big, tolerance=max(0.01, (big.area ** 0.5) / 100))
            A["props"]["label"] = [round(lab.x, 3), round(lab.y, 3)]
            if r["wikidata"]:
                named.setdefault(r["wikidata"], A)
            flipped += 1; continue
        big = max(shapely.get_parts(g), key=lambda q: q.area)
        lab = polylabel(big, tolerance=max(0.01, (big.area ** 0.5) / 100))
        A = {"G": g, "mask": "land", "anc": r["anc"], "gmba": True, "props": {"name": r["name"], "name_en": None, "kind": "mountains", "mask": "land",
             "rank": r["rank"], "wikidata": r["wikidata"], "label": [round(lab.x, 3), round(lab.y, 3)]}}
        out.append(A); added.append(A); names[r["name"].lower()] = A
        if r["wikidata"]:
            named[r["wikidata"]] = A
    for A in sorted((A for A in out if "anc" in A), key=lambda A: len(A["anc"])):     # (the ancestors first: each ranked below its own whole)
        P = next((named[q] for q in A.pop("anc") if q in named and named[q] is not A and named[q]["props"]["kind"] in HILLS), None)
        #  (a range: not the Iberian Peninsula, Great Britain, Europe -- GMBA's hierarchy has its regions too)
        if P is not None and not A["props"].get("part_of"):
            A["props"]["part_of"] = P["props"]["name"]
            A["props"]["rank"] = max(A["props"]["rank"] or 0, (P["props"]["rank"] or 0) + 1)
    log(f"  GMBA: {flipped} of the map's ranges drawn by it, {len(added)} added, {sum(1 for A in out if A.get('gmba') and A['props'].get('part_of'))} "
        f"part of another; {other} the map has otherwise")


def no_overlap(out):
    """ONE RANGE OVER ANOTHER only as a part over its whole: where two others meet, the ground goes to the one drawn by
    hand, else to GMBA's (its outlines nested as its hierarchy), else to the smaller; a Natural Earth range left with
    under a fifth of itself (another's under another name) dropped -- its parts then its whole's. Then each part cut
    to its whole again."""
    H = [A for A in out if A["mask"] == "land" and A["props"]["kind"] in ("mountains", "foothills")]
    fam = family(out)
    for A in H:
        A["G"] = polys(A["G"]); A["a0"] = A["G"].area
    prio = lambda A: 2 if A.get("hand") else 1 if A.get("gmba") else 0
    tree = STRtree([A["G"] for A in H])
    moved = 0                                                # (first: GMBA's range mostly within another not its own, that one's part)
    for i, j in zip(*tree.query([A["G"] for A in H], predicate="intersects")):
        A, B = H[i], H[j]
        if i == j or not B.get("gmba") or prio(A) == 0 or B["G"].area >= A["G"].area or A["props"]["name"] in fam[B["props"]["name"]] \
                or B["props"]["name"] in fam[A["props"]["name"]]:
            continue
        if shapely.intersection(A["G"], B["G"]).area >= 0.6 * B["G"].area:
            B["props"]["part_of"] = A["props"]["name"]; moved += 1
            B["props"]["rank"] = max(B["props"]["rank"] or 0, (A["props"]["rank"] or 0) + 1)
            fam = family(out)
    cut = 0
    for i, j in zip(*tree.query([A["G"] for A in H], predicate="intersects")):
        if i >= j:
            continue
        A, B = H[i], H[j]
        if A["props"]["name"] in fam[B["props"]["name"]] or B["props"]["name"] in fam[A["props"]["name"]] or A["G"].is_empty or B["G"].is_empty:
            continue
        if shapely.intersection(A["G"], B["G"]).area < 1e-4:
            continue
        win, lose = (A, B) if (prio(A), -A["G"].area) > (prio(B), -B["G"].area) else (B, A)
        lose["G"] = polys(shapely.difference(lose["G"], win["G"])); cut += 1
    gone = {A["props"]["name"]: A["props"].get("part_of") for A in H if prio(A) == 0 and (A["G"].is_empty or A["G"].area < 0.2 * A["a0"])}
    out[:] = [A for A in out if A["props"]["name"] not in gone]
    for A in out:
        A.pop("a0", None)
        while A["props"].get("part_of") in gone:
            A["props"]["part_of"] = gone[A["props"]["part_of"]]
        if A["props"].get("part_of") is None:
            A["props"].pop("part_of", None)
    by = {A["props"]["name"]: A for A in out}
    for A in sorted(out, key=lambda A: len(fam.get(A["props"]["name"], ()))):    # (the wholes first)
        P = by.get(A["props"].get("part_of"))
        if P is not None and A["props"]["kind"] in ("mountains", "foothills") and not A.get("hand"):
            g = polys(shapely.intersection(shapely.make_valid(A["G"]), shapely.make_valid(P["G"])))
            if not g.is_empty:
                A["G"] = g
    log(f"  {moved} ranges made part of the one they lie in; {cut} overlaps of ranges cut; dropped, under another's name: {sorted(gone)}")


# THE VALLEYS BETWEEN THE RANGES (2026-12-04): the low ground the ranges leave -- within a range, between its parts
# (the Rhône's, the Inn's, the Engadine), and between ranges where they close round it (the ranges' outline closed by
# VALLEY_CLOSE: a gap up to twice that wide; beyond, where nothing closes it, no valley) -- named by Wikidata's valleys
# there (VALLEY_LINKS Wikipedias or more; valleys, river valleys, glens, not canyons, gorges, cirques, Mars's).
# Its floor: from the valley's lowest point near its own (VALLEY_NEAR), the ground flooded up to VALLEY_RISE above
# that and VALLEY_REACH_KM out, lowest first -- so two valleys of one gap part at the pass between them (raw/dem: build/dem.py). `part_of` the
# least range whose closed outline holds most of it. Cached: raw/wd_valleys.json.
VALLEY_CLASSES = "Q39816 Q2490191 Q1976531 Q649266 Q187971"
VALLEY_LINKS, VALLEY_CLOSE, VALLEY_RISE, VALLEY_NEAR = 8, 0.15, 300.0, 0.04
VALLEY_SADDLE_KM = 6.0      # a saddle between two basins of one gap: its cells this near one and twice this near the other, to the nearer
VALLEY_CLIMB = 100.0        # a metre of climb weighs as this many metres of level way (splitting a gap between basins)
VALLEY_REACH_KM = 40.0      # ... and no farther from it (cell by cell): a valley, not the plain it opens on to
VALLEY_MIN_KM2 = 30.0
VALLEY_RANK = [(40, 5), (20, 6), (12, 7), (0, 8)]


# (2026-12-08, the user's: "within the Carpathians I miss the valleys -- the Turčianska, the Podtatranská, where Martin and
# Poprad sit") THE BASINS: Wikidata's depressions and structural basins (the Slovak and Polish kotliny, the Romanian
# depresiuni) are valleys too, with fewer sitelinks (BASIN_LINKS) -- and a name in their own language where English has none
BASIN_CLASSES, BASIN_LINKS = "Q190429 Q749565", 4
BASIN_LANGS = ["sk", "cs", "pl", "ro", "uk", "sl", "hr", "sr", "bg", "hu", "de", "fr", "it", "es", "mul"]



def sparql_any(Q):
    """a SPARQL query's bindings: QLever, else the Wikidata query service (QLever answers 429 at times)"""
    import urllib.error
    for url in ("https://qlever.dev/api/wikidata", "https://query.wikidata.org/sparql"):
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"query": Q}).encode(),
                                         headers={"Accept": "application/sparql-results+json", "User-Agent": "mapbuild/1.0"})
            return json.load(urllib.request.urlopen(req, timeout=180))["results"]["bindings"]
        except urllib.error.HTTPError as e:
            log(f"  ({url}: {e.code})")
    raise RuntimeError("no SPARQL endpoint answered")

BASIN_AT = {   # (a basin whose Wikidata point lies at its edge, set to its middle: the seed its valley grows from -- 2026-12-08)
    "Q1478827": (20.3, 49.07),    # Podtatranská kotlina: Wikidata's at Štrba, its west end; the middle is Poprad's
    "Q1967773": (20.62, 48.94),   # Hornádska kotlina: Wikidata's by Poprad; the basin is Spišská Nová Ves's, down the Hornád
}


def wd_basins():
    return [dict(v, lon=BASIN_AT[v["q"]][0], lat=BASIN_AT[v["q"]][1]) if v["q"] in BASIN_AT else v for v in _wd_basins()]


def _wd_basins():
    """Wikidata's depressions and structural basins -> [{q, name, lon, lat, links}] (QLever; cached)"""
    path = os.path.join(ROOT, "raw/wd_basins.json")
    if os.path.exists(path):
        return json.load(open(path))
    vals = " ".join("wd:" + q for q in BASIN_CLASSES.split())
    Q = f"""PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT ?v ?c ?n (SAMPLE(?e) AS ?en) (GROUP_CONCAT(CONCAT(LANG(?l), "|", ?l); SEPARATOR="\t") AS ?any) WHERE {{ VALUES ?t {{ {vals} }} ?v wdt:P31 ?t . ?v wdt:P625 ?c .
 ?v wikibase:sitelinks ?n . FILTER(?n >= {BASIN_LINKS}) OPTIONAL {{ ?v rdfs:label ?e FILTER(LANG(?e) = "en") }}
 OPTIONAL {{ ?v rdfs:label ?l FILTER(LANG(?l) IN ("sk", "cs", "pl", "ro", "hu", "uk", "sl", "hr", "sr", "bg", "de", "fr", "it", "es", "mul")) }} }} GROUP BY ?v ?c ?n"""
    out, seen = [], set()
    for b in sparql_any(Q):
        q, c = b["v"]["value"].rsplit("/", 1)[-1], b["c"]["value"]
        m = re.fullmatch(r"\s*Point\(([-\d.eE]+) ([-\d.eE]+)\)\s*", c, re.I)
        local = dict(x.split("|", 1) for x in (b.get("any") or {}).get("value", "").split("\t") if "|" in x)
        name = (b.get("en") or {}).get("value") or next((local[k] for k in BASIN_LANGS if k in local), None)
        if q in seen or not m or not name:
            continue
        seen.add(q)
        out.append({"q": q, "name": name, "lon": float(m.group(1)), "lat": float(m.group(2)), "links": int(b["n"]["value"])})
    json.dump(out, open(path + ".new", "w")); os.replace(path + ".new", path)
    return out


def wd_valleys():
    """Wikidata's valleys on Earth -> [{q, name, lon, lat, links}] (QLever; cached), the basins too"""
    path = os.path.join(ROOT, "raw/wd_valleys.json")
    if os.path.exists(path):
        got = json.load(open(path)); have = {v["q"] for v in got}
        return got + [v for v in wd_basins() if v["q"] not in have]
    vals = " ".join("wd:" + q for q in VALLEY_CLASSES.split())
    Q = f"""PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
SELECT DISTINCT ?v ?l ?c ?n WHERE {{ VALUES ?t {{ {vals} }} ?v wdt:P31 ?t . ?v wdt:P625 ?c . ?v wikibase:sitelinks ?n .
 FILTER(?n >= {VALLEY_LINKS}) ?v rdfs:label ?l FILTER(LANG(?l) = "en") }}"""
    out, seen = [], set()
    for b in sparql_any(Q):
        q, c = b["v"]["value"].rsplit("/", 1)[-1], b["c"]["value"]
        m = re.fullmatch(r"\s*Point\(([-\d.eE]+) ([-\d.eE]+)\)\s*", c, re.I)        # (on another globe: "<...Q111> Point(...)")
        if q in seen or not m:
            continue
        seen.add(q)
        out.append({"q": q, "name": b["l"]["value"], "lon": float(m.group(1)), "lat": float(m.group(2)), "links": int(b["n"]["value"])})
    json.dump(out, open(path + ".new", "w")); os.replace(path + ".new", path)
    return out


def valley_areas(out):
    D = ground.heights()
    if D is None:
        log("  (no raw/dem: build/dem.py first -- no valleys)"); return
    HILLS = ("mountains", "foothills")
    R = [A for A in out if A["mask"] == "land" and A["props"]["kind"] in HILLS and not A["G"].is_empty]
    have = {A["props"].get("wikidata") for A in out} | {A["props"]["name"].lower() for A in out}
    parents = {A["props"].get("part_of") for A in R}
    close = lambda g: shapely.buffer(shapely.buffer(g, VALLEY_CLOSE, quad_segs=4), -VALLEY_CLOSE, quad_segs=4)
    gaps = polys(shapely.difference(close(shapely.union_all([A["G"] for A in R])),
                                    shapely.union_all([A["G"] for A in R if A["props"]["name"] not in parents])))
    pieces = [q for q in shapely.get_parts(gaps) if q.geom_type == "Polygon"]
    ptree = STRtree(pieces)
    seeds = collections.defaultdict(list)
    for v in sorted(wd_valleys(), key=lambda v: -v["links"]):
        if v["q"] in have or v["name"].lower() in have:
            continue
        p = shapely.Point(v["lon"], v["lat"])
        near = [i for i in ptree.query(p, predicate="dwithin", distance=VALLEY_NEAR)]
        if near:
            seeds[min(near, key=lambda i: pieces[i].distance(p))].append(v)
    rtree, closed = STRtree([A["G"] for A in R]), {}
    geod, made = pyproj.Geod(ellps="WGS84"), []
    for i, vs in seeds.items():
        piece = pieces[i]
        w = ground.window(D, piece.bounds, 0.02)
        if w is None:
            continue
        E, X, Y, s = w
        inside = ground.within(piece, X, Y)
        lab = np.zeros(E.shape, np.int32)
        heap, base = [], {}
        rad = max(1, int(round(VALLEY_NEAR * 60 / s)))
        for k, v in enumerate(vs, 1):
            r0 = int(np.clip(round((Y[0, 0] - v["lat"]) * 60 / s), 0, E.shape[0] - 1))
            c0 = int(np.clip(round((v["lon"] - X[0, 0]) * 60 / s), 0, E.shape[1] - 1))
            sub = np.where(inside[max(0, r0 - rad):r0 + rad + 1, max(0, c0 - rad):c0 + rad + 1],
                           E[max(0, r0 - rad):r0 + rad + 1, max(0, c0 - rad):c0 + rad + 1], np.inf)
            if not np.isfinite(sub).any():
                continue
            a, b = np.unravel_index(np.argmin(sub), sub.shape)
            r, c = max(0, r0 - rad) + a, max(0, c0 - rad) + b
            if lab[r, c]:
                continue
            base[k] = float(E[r, c])
            heapq.heappush(heap, (0.0, k, r, c, 0))
        reach = VALLEY_REACH_KM / (1.85 * s)
        climb = VALLEY_CLIMB / (1852 * s)                    # (a metre of climb, in cells of level way)
        while heap:                                          # (each cell to the valley nearest it by the way there, a climb
            cost, k, r, c, n = heapq.heappop(heap)           #  dearer than a level way: basins meet at the watershed between
            if lab[r, c]:                                    #  them -- 2026-12-08: the Hornad's, lower, had flooded over it
                continue                                     #  into the Poprad's, taking Poprad from the Podtatranska kotlina)
            lab[r, c] = k
            if n >= reach:
                continue
            for rr, cc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                if 0 <= rr < E.shape[0] and 0 <= cc < E.shape[1] and inside[rr, cc] and not lab[rr, cc] and E[rr, cc] <= base[k] + VALLEY_RISE:
                    heapq.heappush(heap, (cost + 1 + max(0.0, float(E[rr, cc] - E[r, c])) * climb, k, rr, cc, n + 1))
        if len(base) > 1:                                    # (a saddle between two of the gap's basins, over both their
            from scipy import ndimage                        #  floors: to the nearer -- the Štrba's, between the Liptov and
            near = int(round(VALLEY_SADDLE_KM / (1.85 * s)))  #  the Podtatranská kotlina; 2026-12-08)
            free_ = inside & (lab == 0)
            d1 = np.full(E.shape, np.inf, np.float32); d2 = d1.copy(); k1 = np.zeros(E.shape, np.int32)
            for k in sorted(base):                           # (the nearest basin and the next, kept as they come: one grid
                d = ndimage.distance_transform_edt(lab != k).astype(np.float32)   #  a basin at a time, not all stacked)
                m = d < d1
                d2 = np.where(m, d1, np.minimum(d2, d)); k1 = np.where(m, k, k1); d1 = np.minimum(d1, d)
                del d, m
            take = free_ & (d1 <= near) & (d2 <= 2 * near)
            lab[take] = k1[take]
        for k, v in enumerate(vs, 1):
            if k not in base:
                continue
            g = polys(shapely.intersection(ground.outline(lab == k, X, Y, s), piece))
            if g.is_empty or abs(geod.geometry_area_perimeter(g)[0]) / 1e6 < VALLEY_MIN_KM2:
                continue
            host = None
            for j in sorted(rtree.query(g), key=lambda j: R[j]["G"].area):
                if j not in closed:
                    closed[j] = close(R[j]["G"])
                if shapely.intersection(closed[j], g).area > 0.6 * g.area:
                    host = R[j]; break
            big = max(shapely.get_parts(g), key=lambda q: q.area)
            p = polylabel(big, tolerance=max(0.005, (big.area ** 0.5) / 100))
            props = {"name": v["name"], "name_en": None, "kind": "valley", "mask": "land", "wikidata": v["q"],
                     "rank": next(r for n, r in VALLEY_RANK if v["links"] >= n), "label": [round(p.x, 3), round(p.y, 3)]}
            if host is not None:
                props["part_of"] = host["props"]["name"]
            made.append({"G": g, "mask": "land", "props": props})
    out.extend(made)
    bq = {v["q"] for v in wd_basins()}   # (the basins: which became valleys, which found no gap between ranges near them)
    seeded = {v["q"] for vs in seeds.values() for v in vs}
    log(f"  basins: {sum(A['props']['wikidata'] in bq for A in made)} made ({', '.join(A['props']['name'] for A in made if A['props']['wikidata'] in bq)}); "
        f"{len(bq - seeded)} with no gap near: {', '.join(sorted(v['name'] for v in wd_basins() if v['q'] not in seeded))[:600]}")
    log(f"  {len(made)} valleys between the ranges ({sum(len(v) for v in seeds.values())} of Wikidata's in their gaps):",
        [A["props"]["name"] for A in made][:30])


# (2026-12-04) THE PENINSULAS NATURAL EARTH LACKS (a check of Wikidata's known in 20+ Wikipedias found ~70 that are
# land, not a cape's point nor a spit too thin for the grid): each drawn as a rough polygon -- across its neck (the
# Suez Canal and Sinai's border; the Elbe and Hamburg to Lübeck for Jutland; the Isthmus of Corinth; the Bolayır neck
# of Gallipoli; Taranto to Ostuni for the Salento; the Severn to Lyme Bay for the South West Peninsula), then out
# round it through the sea. Of the land in it only the one body joined to the neck is taken, by the heights
# (raw/dem/): what the water parts from it -- an island off its coast, the shore across a strait -- left out
# (pen_land). (name, rank, wikidata, part_of, corners)
PENINSULAS = [
    ("Anatolia", 2, "Q51614", None,
     [[40.5, 41.8], [35.0, 42.4], [31.0, 41.6], [29.15, 41.3], [29.07, 41.12], [29.02, 41.03], [28.98, 40.97], [28.6, 40.85], [27.5, 40.75],
      [26.86, 40.47], [26.68, 40.37], [26.39, 40.15], [26.2, 40.0], [25.9, 39.8], [25.8, 38.0], [26.5, 36.5], [27.5, 36.0], [29.0, 35.8],
      [32.0, 35.9], [34.0, 35.9], [35.6, 36.3], [36.15, 36.65], [37.3, 37.6], [38.3, 38.5], [39.0, 39.6], [39.8, 40.4], [40.3, 41.0]]),
    ("Labrador Peninsula", 2, "Q84170", None,
     [[-79.0, 51.4], [-75.0, 50.0], [-72.0, 49.0], [-69.6, 48.15], [-68.5, 49.0], [-66.5, 49.8], [-64.0, 50.0], [-60.0, 50.0], [-57.3, 51.35],
      [-56.6, 51.5], [-56.0, 51.68], [-55.3, 51.9], [-55.0, 53.0], [-60.0, 61.0], [-65.0, 61.0], [-70.0, 61.8], [-74.0, 62.0], [-78.3, 62.5],
      [-79.0, 60.0], [-80.0, 57.0], [-79.5, 54.5], [-80.0, 52.5], [-79.3, 51.6]]),
    ("Jutland", 3, "Q25389", None,
     [[8.0, 53.9], [8.85, 53.88], [9.2, 53.83], [9.45, 53.68], [9.75, 53.55], [10.0, 53.52], [10.3, 53.6], [10.7, 53.85], [10.88, 53.97],
      [11.3, 54.3], [10.2, 54.75], [9.85, 55.1], [9.82, 55.4], [9.72, 55.51], [9.85, 55.6], [10.2, 55.65], [10.6, 56.0], [11.1, 56.4],
      [10.9, 57.0], [10.8, 57.85], [9.5, 57.6], [8.0, 57.2], [7.9, 56.0], [7.9, 55.0]]),
    ("Sinai Peninsula", 3, "Q36755", None,
     [[32.33, 31.6], [34.2, 31.5], [34.24, 31.31], [34.9, 29.49], [34.87, 29.3], [34.75, 28.8], [34.5, 28.0], [34.25, 27.6], [33.7, 27.75],
      [33.2, 28.3], [32.6, 29.6], [32.58, 29.95], [32.6, 30.3], [32.35, 30.6], [32.33, 31.0]]),
    ("Peloponnese", 3, "Q78967", "Balkans",
     [[23.1, 37.85], [22.97, 37.92], [22.9, 38.05], [22.5, 38.15], [22.1, 38.25], [21.77, 38.32], [21.4, 38.33], [20.9, 38.2], [20.9, 37.5],
      [21.5, 36.6], [22.5, 36.2], [23.3, 36.3], [23.4, 37.0], [23.6, 37.6]]),
    ("Nova Scotia peninsula", 4, "Q2657206", None,
     [[-64.4, 45.72], [-64.1, 45.95], [-63.0, 45.8], [-61.6, 45.75], [-61.4, 45.6], [-61.3, 45.4], [-59.5, 45.0], [-65.5, 43.2], [-66.3, 44.3],
      [-65.0, 45.0], [-64.6, 45.5]]),
    ("Upper Peninsula of Michigan", 4, "Q1338", None,
     [[-90.42, 46.57], [-89.1, 46.15], [-88.1, 45.9], [-87.6, 45.1], [-87.3, 45.5], [-86.6, 45.6], [-85.0, 45.85], [-84.5, 45.9], [-83.5, 46.0],
      [-84.1, 46.3], [-84.5, 46.5], [-85.0, 47.0], [-88.5, 47.6], [-90.4, 47.2]]),
    ("Lower Peninsula of Michigan", 4, "Q3596", None,
     [[-87.0, 41.76], [-83.45, 41.73], [-83.15, 42.0], [-83.1, 42.3], [-82.9, 42.4], [-82.6, 42.55], [-82.48, 42.8], [-82.42, 43.0], [-82.2, 43.5],
      [-82.0, 44.3], [-83.0, 45.2], [-84.0, 45.8], [-84.73, 45.83], [-85.5, 45.8], [-87.0, 45.0], [-87.1, 43.0], [-87.2, 42.0]]),
    ("Eyre Peninsula", 4, "Q1385889", None,
     [[133.6, -32.1], [137.75, -32.45], [137.6, -33.2], [136.9, -34.0], [136.5, -34.5], [135.5, -35.2], [134.5, -33.5], [133.5, -32.5]]),
    ("Bird's Head Peninsula", 4, "Q646290", None,
     [[134.4, -0.5], [134.45, -2.65], [133.6, -2.55], [133.3, -2.45], [132.7, -2.5], [131.9, -2.7], [130.5, -1.5], [130.5, -0.5], [132.0, -0.2]]),
    ("South West Peninsula", 4, "Q11832366", None,
     [[-2.88, 51.45], [-2.75, 51.1], [-2.95, 50.71], [-3.0, 50.3], [-5.0, 49.85], [-5.9, 49.95], [-5.9, 50.3], [-4.7, 51.2], [-4.1, 51.36],
      [-3.47, 51.3], [-3.1, 51.38]]),
    ("Westfjords", 5, "Q727267", None,
     [[-21.0, 65.75], [-21.5, 65.55], [-21.8, 65.42], [-22.3, 65.3], [-24.8, 65.3], [-24.8, 66.5], [-21.0, 66.5]]),
    ("Yorke Peninsula", 5, "Q1422995", None,
     [[137.9, -33.6], [138.15, -34.18], [138.0, -34.5], [137.8, -35.0], [137.6, -35.4], [136.8, -35.3], [136.9, -34.6], [137.6, -33.6]]),
    ("Olympic Peninsula", 5, "Q780293", None,
     [[-124.9, 48.45], [-122.75, 48.15], [-122.68, 47.9], [-122.8, 47.7], [-122.95, 47.5], [-123.1, 47.38], [-122.95, 47.05], [-123.8, 46.95],
      [-124.4, 46.9]]),
    ("Delmarva Peninsula", 5, "Q1044515", None,
     [[-75.55, 39.65], [-75.95, 39.55], [-76.25, 39.2], [-76.43, 38.98], [-76.35, 38.5], [-76.15, 37.9], [-76.1, 37.4], [-75.95, 37.0],
      [-75.6, 37.1], [-74.9, 38.5], [-75.0, 38.85], [-75.2, 39.0], [-75.45, 39.35]]),
    ("Avalon Peninsula", 5, "Q790092", None,
     [[-53.75, 48.1], [-53.97, 47.88], [-54.1, 47.7], [-54.0, 47.0], [-53.8, 46.5], [-52.5, 46.6], [-52.5, 48.1]]),
    ("Mangyshlak Peninsula", 5, "Q1474188", None,
     [[50.0, 44.6], [51.0, 45.4], [52.5, 45.6], [53.6, 45.0], [53.5, 43.5], [52.5, 42.5], [51.5, 43.0], [51.2, 44.0]]),
    ("Kii Peninsula", 5, "Q1053290", None,
     [[135.1, 34.3], [136.8, 34.5], [136.9, 34.3], [136.5, 33.4], [135.6, 33.4], [135.0, 33.8]]),
    ("Minahasa Peninsula", 5, "Q2741496", None,
     [[124.0, 0.3], [124.0, 1.1], [125.4, 1.9], [125.4, 0.9]]),
    ("Cotentin Peninsula", 5, "Q463529", None,
     [[-1.1, 49.37], [-1.35, 49.28], [-1.62, 49.2], [-1.9, 49.2], [-2.0, 49.75], [-1.2, 49.75], [-1.05, 49.45]]),
    ("Chalkidiki", 5, "Q204728", "Balkans",
     [[22.88, 40.62], [23.2, 40.67], [23.7, 40.7], [23.85, 40.7], [24.5, 40.3], [24.3, 39.9], [23.0, 39.85], [22.75, 40.3]]),
    ("Salento", 5, "Q735628", "Apennine Peninsula",
     [[17.2, 40.48], [17.58, 40.8], [18.2, 40.7], [18.8, 40.2], [18.5, 39.7], [18.2, 39.75], [17.8, 40.1], [17.4, 40.3]]),
    ("Gallipoli Peninsula", 5, "Q192860", "Balkans",
     [[26.7, 40.6], [26.86, 40.47], [26.68, 40.37], [26.55, 40.27], [26.39, 40.15], [26.3, 40.08], [26.2, 40.02], [26.1, 40.02],
      [26.05, 40.12], [26.3, 40.42], [26.6, 40.56]]),
    ("Istria", 5, "Q639912", None,
     [[13.78, 45.6], [14.0, 45.55], [14.3, 45.36], [14.3, 45.3], [14.22, 45.05], [14.0, 44.75], [13.9, 44.7], [13.4, 44.85], [13.4, 45.6]]),
    ("Peary Land", 5, "Q1484427", None,
     [[-42.0, 82.6], [-34.0, 82.0], [-26.0, 81.8], [-20.0, 82.3], [-25.0, 83.7], [-42.0, 83.6]]),
    ("Fife", 6, "Q201149", None,
     [[-3.75, 56.08], [-3.6, 56.3], [-3.25, 56.37], [-2.9, 56.45], [-2.5, 56.5], [-2.4, 56.2], [-3.0, 56.05], [-3.4, 56.0], [-3.7, 56.05]]),
    ("Taman Peninsula", 6, "Q216664", None,
     [[36.55, 45.5], [36.58, 45.25], [36.58, 44.95], [37.25, 44.85], [37.3, 45.35], [37.1, 45.5]]),
    ("Kerch Peninsula", 6, "Q2084527", "Crimean Peninsula",
     [[35.35, 45.05], [35.4, 45.45], [36.0, 45.6], [36.53, 45.45], [36.52, 45.25], [36.5, 45.1], [36.5, 44.95], [35.6, 44.9]]),
    ("Tarkhankut Peninsula", 6, "Q2028610", "Crimean Peninsula",
     [[33.15, 45.7], [33.15, 45.3], [32.4, 45.2], [32.4, 45.7]]),
    ("Cape Cod", 6, "Q49152", None,
     [[-70.5, 41.8], [-70.64, 41.72], [-70.64, 41.5], [-69.85, 41.5], [-69.85, 42.1], [-70.3, 42.1], [-70.5, 41.85]]),
    ("Gargano", 6, "Q763332", "Apennine Peninsula",
     [[15.55, 41.95], [15.6, 41.6], [15.9, 41.45], [16.3, 41.7], [16.2, 42.0], [15.6, 42.0]]),
    ("Sorrento Peninsula", 6, "Q59116", "Apennine Peninsula",
     [[14.47, 40.71], [14.74, 40.68], [14.6, 40.5], [14.2, 40.55], [14.3, 40.68]]),
    ("Izu Peninsula", 6, "Q822822", None,
     [[138.85, 35.1], [139.1, 35.15], [139.2, 34.9], [139.0, 34.55], [138.8, 34.55], [138.7, 34.9]]),
    ("Bōsō Peninsula", 6, "Q1022115", None,
     [[139.95, 35.68], [140.85, 35.74], [140.95, 35.6], [140.5, 34.85], [139.75, 34.85], [139.77, 35.3], [139.85, 35.55]]),
    ("Oshima Peninsula", 6, "Q1370712", None,
     [[140.2, 42.7], [140.5, 42.5], [140.9, 42.0], [140.6, 41.35], [139.9, 41.35], [139.9, 42.5]]),
    ("Shimokita Peninsula", 6, "Q1321564", None,
     [[141.15, 40.88], [141.45, 40.9], [141.55, 41.5], [140.9, 41.6], [140.88, 41.1], [141.1, 41.0]]),
    ("Shiretoko Peninsula", 6, "Q629238", None,
     [[144.85, 43.97], [145.1, 43.85], [145.3, 44.1], [145.45, 44.4], [145.35, 44.45], [144.9, 44.1]]),
    ("Snæfellsnes", 6, "Q593025", None,
     [[-22.2, 64.65], [-22.2, 65.15], [-24.2, 65.0], [-24.2, 64.6]]),
    ("Reykjanes", 6, "Q374269", None,
     [[-22.0, 64.05], [-21.9, 63.8], [-22.9, 63.75], [-22.9, 64.1]]),
    ("Karpaz Peninsula", 6, "Q1418724", None,
     [[33.95, 35.2], [33.95, 35.6], [34.8, 35.8], [34.8, 35.4]]),
    ("Mani Peninsula", 6, "Q745295", "Peloponnese",
     [[22.1, 37.0], [22.57, 36.75], [22.6, 36.3], [22.4, 36.3], [22.05, 36.8]]),
    ("Kassandra Peninsula", 6, "Q2625955", "Chalkidiki",
     [[23.25, 40.21], [23.45, 40.19], [23.8, 39.95], [23.65, 39.85], [23.3, 39.9], [23.2, 40.1]]),
    ("Sithonia", 6, "Q922342", "Chalkidiki",
     [[23.65, 40.24], [23.9, 40.27], [24.05, 40.0], [23.95, 39.9], [23.7, 40.0]]),
    ("Athos peninsula", 6, "Q18524242", "Chalkidiki",
     [[23.85, 40.42], [24.0, 40.4], [24.5, 40.2], [24.4, 39.95], [23.95, 40.2]]),
    ("Pelješac", 6, "Q725896", None,
     [[17.72, 42.87], [17.66, 42.8], [17.4, 42.85], [17.2, 42.96], [16.9, 43.0], [17.0, 43.1], [17.45, 43.03], [17.68, 42.93]]),
    ("Kintyre", 6, "Q242083", None,
     [[-5.38, 55.88], [-5.52, 55.86], [-5.9, 55.8], [-5.9, 55.25], [-5.5, 55.25], [-5.42, 55.5], [-5.4, 55.75]]),
    ("Cape Peninsula", 6, "Q748494", None,
     [[18.42, -33.88], [18.5, -33.95], [18.48, -34.1], [18.6, -34.4], [18.3, -34.4], [18.3, -33.85]]),
    ("Fleurieu Peninsula", 6, "Q1353372", None,
     [[138.48, -35.05], [139.0, -35.25], [138.95, -35.6], [138.05, -35.65], [138.2, -35.35]]),
    ("Huon Peninsula", 6, "Q1350254", None,
     [[147.0, -6.75], [146.3, -6.2], [145.8, -5.5], [146.3, -5.0], [148.0, -5.6], [148.0, -6.5], [147.6, -6.9]]),
    ("Paraguaná Peninsula", 6, "Q1851445", None,
     [[-70.2, 11.75], [-69.7, 11.72], [-69.6, 12.2], [-70.0, 12.3], [-70.3, 12.0]]),
    ("Paria Peninsula", 6, "Q1668558", None,
     [[-63.0, 10.75], [-63.0, 10.5], [-62.2, 10.5], [-61.85, 10.72], [-62.0, 10.85]]),
    ("Jaffna Peninsula", 6, "Q2495624", None,
     [[79.8, 9.75], [80.0, 9.55], [80.4, 9.53], [80.45, 9.5], [80.6, 9.6], [80.3, 10.0], [79.8, 9.95]]),
    ("Varanger Peninsula", 6, "Q911240", None,
     [[28.2, 70.45], [28.15, 70.3], [28.6, 70.15], [29.5, 70.0], [31.3, 70.3], [30.5, 70.9], [28.6, 70.9]]),
    ("Bruce Peninsula", 6, "Q991438", None,
     [[-81.3, 44.72], [-81.05, 44.73], [-81.0, 45.0], [-81.6, 45.3], [-81.75, 45.25], [-81.4, 44.85]]),
    ("Inishowen", 6, "Q1432599", None,
     [[-7.25, 55.05], [-7.55, 54.98], [-7.65, 55.25], [-7.5, 55.45], [-6.9, 55.3], [-7.05, 55.15]]),
    ("Dingle Peninsula", 6, "Q1127558", None,
     [[-9.8, 52.3], [-9.85, 52.08], [-10.6, 52.05], [-10.6, 52.3]]),
    ("Iveragh Peninsula", 6, "Q1475521", None,
     [[-9.78, 52.1], [-9.55, 51.88], [-9.9, 51.75], [-10.4, 51.7], [-10.6, 51.9], [-10.2, 52.03]]),
    ("Llŷn Peninsula", 6, "Q1541249", None,
     [[-4.25, 52.9], [-4.35, 53.05], [-4.8, 52.9], [-4.8, 52.75], [-4.4, 52.8]]),
    ("Médoc", 6, "Q1435049", None,
     [[-1.3, 44.9], [-0.55, 44.9], [-0.62, 45.05], [-0.8, 45.3], [-1.0, 45.55], [-1.1, 45.62], [-1.35, 45.4]]),
    ("Rybachy Peninsula", 7, "Q973752", None,
     [[31.8, 69.75], [32.1, 69.65], [32.4, 69.55], [33.2, 69.55], [32.9, 70.0], [31.8, 70.0]]),
    ("Gower Peninsula", 7, "Q1141148", None,
     [[-4.0, 51.65], [-3.98, 51.57], [-4.35, 51.53], [-4.35, 51.65]]),
    ("Wirral Peninsula", 7, "Q1191558", None,
     [[-2.88, 53.3], [-3.05, 53.22], [-3.25, 53.35], [-3.15, 53.43], [-2.98, 53.45], [-2.95, 53.36]]),
    ("The Lizard", 7, "Q602760", "South West Peninsula",
     [[-5.3, 50.1], [-5.08, 50.1], [-5.1, 49.93], [-5.3, 49.93]]),
    ("Ardnamurchan", 7, "Q639680", None,
     [[-5.75, 56.78], [-5.75, 56.67], [-6.3, 56.67], [-6.3, 56.8]]),
    ("Cap Corse", 7, "Q858102", None,
     [[9.25, 42.7], [9.55, 42.7], [9.55, 43.05], [9.25, 43.05]]),
    ("Miura Peninsula", 7, "Q536757", None,
     [[139.52, 35.3], [139.65, 35.36], [139.75, 35.25], [139.7, 35.1], [139.55, 35.12]]),
    ("Ōsumi Peninsula", 7, "Q386078", None,
     [[130.7, 31.65], [131.1, 31.6], [131.2, 31.2], [130.85, 30.95], [130.65, 31.3]]),
    ("Shimabara Peninsula", 7, "Q522605", None,
     [[130.2, 32.85], [130.4, 32.85], [130.4, 32.55], [130.15, 32.6]]),
    ("Tasman Peninsula", 7, "Q1417350", None,
     [[147.75, -42.85], [148.05, -42.9], [148.05, -43.25], [147.6, -43.25], [147.65, -42.95]]),
    ("Muravyov-Amursky Peninsula", 7, "Q715179", None,
     [[131.82, 43.45], [132.3, 43.45], [132.0, 43.07], [131.85, 43.07]]),
    ("San Francisco Peninsula", 7, "Q1827082", None,
     [[-122.55, 37.85], [-122.35, 37.82], [-122.25, 37.6], [-122.0, 37.35], [-122.2, 37.2], [-122.55, 37.4], [-122.6, 37.8]]),
    ("Hanko Peninsula", 7, "Q1575641", None,
     [[23.3, 59.95], [23.3, 59.8], [22.85, 59.8], [22.85, 59.95]]),
    ("Sõrve Peninsula", 7, "Q1634832", None,
     [[21.9, 58.12], [22.25, 58.12], [22.2, 57.85], [21.95, 57.85]]),
]
PEN_IN = {"Ungava Peninsula": "Labrador Peninsula"}          # (Natural Earth's, a part of one of these)


def pen_land(poly):
    """poly without the land the water parts from its biggest body (by the heights): the islands and the far shores in it"""
    from scipy import ndimage
    P = shapely.Polygon(poly)
    D = ground.heights()
    w = D is not None and ground.window(D, P.bounds, 0.05)
    if not w:
        return P
    E, X, Y, s = w
    lab, n = ndimage.label((E > 0) & ground.within(P, X, Y), structure=np.ones((3, 3)))
    if n == 0:
        return P
    big = 1 + int(np.argmax(np.bincount(lab.ravel())[1:]))
    others = ground.outline((lab > 0) & (lab != big), X, Y, s)  # (only the others taken out: a marsh at the sea's level -- Jutland's
    return shapely.difference(P, shapely.buffer(others, 0.01))   #  west coast -- the grid's sea, the map's land)


def hand_areas(out):
    def add(name, kind, rank, wd, part_of, g, like):
        if kind in ("mountains", "foothills") and any(A.get("gmba") and ((wd and A["props"]["wikidata"] == wd) or A["props"]["name"] == name) for A in out):
            return                                           # (GMBA has it)
        if part_of and kind in ("mountains", "foothills"):   # (a part GMBA has under another name: half its ground one of GMBA's parts there)
            cut = shapely.make_valid(g)
            if any(A.get("gmba") and A["props"].get("part_of") == part_of and shapely.intersection(cut, A["G"]).area > 0.5 * cut.area for A in out if cut.area > 0):
                log("  (part", name, "GMBA's)"); return
        g = shapely.make_valid(g)
        g = shapely.union_all([q for q in shapely.get_parts(g) if q.geom_type == "Polygon" and q.area > 1e-4])
        if g is None or g.is_empty:
            log("  (no area left of", name + ")"); return
        big = max(shapely.get_parts(g), key=lambda q: q.area)
        lab = polylabel(big, tolerance=max(0.01, (big.area ** 0.5) / 100))
        props = {"name": name, "name_en": None, "kind": kind, "mask": "land", "rank": rank, "wikidata": wd, "label": [round(lab.x, 3), round(lab.y, 3)]}
        if part_of:
            props["part_of"] = part_of
        out.append({"G": g, "mask": "land", "props": props, "hand": True})
    for A in out:
        if A["props"]["name"] in RENAME:
            A["props"]["name"], wd = RENAME[A["props"]["name"]]
            A["props"]["wikidata"] = wd or A["props"]["wikidata"]
    out[:] = [A for A in out if A["props"]["name"] not in DROP]
    by = {A["props"]["name"]: A for A in out}
    for name, (others, more) in MERGE.items():
        A = by[name]
        A["G"] = shapely.union_all([shapely.make_valid(A["G"])] + [shapely.make_valid(by[o]["G"]) for o in others if o in by] + [shapely.Polygon(more)])
        A["hand"] = True
        lab = polylabel(max(shapely.get_parts(A["G"]), key=lambda q: q.area), tolerance=0.05)
        A["props"]["label"] = [round(lab.x, 3), round(lab.y, 3)]
        out[:] = [B for B in out if B["props"]["name"] not in others]
    for A in out:
        if A["props"]["name"] in SHAPES:
            A["G"] = shapely.Polygon(SHAPES[A["props"]["name"]]); A["hand"] = True
        elif A["props"]["name"] in ECO:
            eco(A)
        else:
            continue
        lab = polylabel(max(shapely.get_parts(A["G"]), key=lambda q: q.area), tolerance=0.05)
        A["props"]["label"] = [round(lab.x, 3), round(lab.y, 3)]
    for A in out:
        A["props"]["kind"] = KIND.get(A["props"]["name"], A["props"]["kind"])
    gmba_areas(out)                                          # (before the parts: those GMBA has not)
    by = {A["props"]["name"]: A for A in out}
    for parent, parts in PARTS.items():
        P = by.get(parent)
        if P is None:
            log("  (no range", parent + ")"); continue
        for name, rank, wd, poly in parts:
            add(name, P["props"]["kind"], max(rank, P["props"]["rank"] or 0), wd, parent, shapely.intersection(P["G"], shapely.Polygon(poly)), P)
    by = {A["props"]["name"]: A for A in out}
    hills = shapely.union_all([by[n]["G"] for n in NOT_IN if n in by])
    for name, kind, rank, wd, part_of, poly in PLAINS:
        add(name, kind, rank, wd, part_of, shapely.Polygon(poly) if kind == "peninsula" else shapely.difference(shapely.Polygon(poly), hills), None)
    low = {}
    for name, kind, rank, wd, part_of, top, poly in LOWLANDS:
        low[name] = shapely.difference(low_ground(poly, top), hills)
        add(name, kind, rank, wd, part_of, low[name], None)
    for name, (kind, rank, wd) in LOW_PARENT.items():
        parts = [low[n] for n, _, _, _, whole, *_ in LOWLANDS if whole == name and n in low]
        g = shapely.buffer(shapely.buffer(shapely.union_all(parts), 0.3, quad_segs=3), -0.3, quad_segs=3)
        add(name, kind, rank, wd, None, g, None)
    for name, rank, wd, part_of, poly in PENINSULAS:       # (one the map has as a region, an island -- the Peloponnese past its canal
        same = [A for A in out if A["props"]["wikidata"] == wd or A["props"]["name"] == name]   #  -- or a range GMBA names by it: drawn anew)
        if any(A["props"]["kind"] == "peninsula" for A in same):
            continue
        out[:] = [A for A in out if A not in same or not (A["props"]["kind"] in ("region", "island") or A.get("gmba"))]
        add(name, "peninsula", rank, wd, part_of, pen_land(poly), None)
    for A in out:
        if A["props"]["name"] in PEN_IN:
            A["props"]["part_of"] = PEN_IN[A["props"]["name"]]
    for A in out:                                            # (the hand ones too: the Patagonian, the Great Basin, the Mojave Desert)
        if A["props"]["name"] in ECO and A.get("hand") and A["props"]["name"] not in SHAPES:
            eco(A)
    for A in out:
        if A["props"]["name"] in IN_PLAIN:
            A["props"]["part_of"] = IN_PLAIN[A["props"]["name"]]
    for name, poly in CUTS.items():
        for A in out:
            if A["props"]["name"] == name:
                A["G"] = shapely.difference(shapely.make_valid(A["G"]), shapely.Polygon(poly))
    desert_in(out)                                           # (which desert is whose: by the outlines as drawn)
    tile(out)
    in_parent(out)
    no_overlap(out)
    valley_areas(out)
    tile(out)                                                # (a valley out of the plain or the range of another family it lies in)
    for A in out:                                            # (a label its area no longer holds: placed again)
        lab = A["props"].get("label")
        if lab and A["mask"] == "land" and not A["G"].is_empty and not A["G"].contains(shapely.Point(lab)):
            big = max(shapely.get_parts(A["G"]), key=lambda q: q.area)
            p = polylabel(big, tolerance=max(0.01, (big.area ** 0.5) / 100))
            A["props"]["label"] = [round(p.x, 3), round(p.y, 3)]
    return out


# (2026-12-03) ONE GROUND, ONE AREA: what covers the land (COVER: mountains, deserts, plateaus, plains, valleys...) is
# cut so two of a different kind never lie one over the other: they meet along one line. The smaller cuts the larger --
# a valley out of its mountains, the Ahaggar and the Tibesti out of the Sahara, the Sahara ending where the Sahel
# begins, the Caatinga out of the Brazilian Highlands, the Taklamakan out of the Tarim Basin (each by the outlines as
# drawn, before any cut). Two of one kind (a desert's parts) and a part and its whole are let be. A peninsula, an
# island, a region is a shape of the land, not what covers it: under them all. CUTS: a part of an area it does not reach --
# the Sahara not the Mediterranean belt of Libya and Egypt (the Jefara, the Gulf of Sirte's coast, the Jebel Akhdar).
COVER = {"gorge", "valley", "depression", "delta", "wetlands", "mountains", "foothills", "plateau", "desert", "basin", "plain", "lowland", "tundra"}
CUTS = {"Sahara": [[8.0, 32.4], [9.5, 32.3], [11.5, 31.9], [13.5, 31.8], [15.0, 31.5], [16.0, 30.9], [17.5, 30.5], [19.0, 30.3], [20.0, 30.8],
                   [21.0, 31.4], [23.0, 31.5], [25.0, 31.2], [27.0, 31.0], [29.0, 30.7], [30.5, 30.8], [32.5, 31.0], [32.5, 35.0], [8.0, 35.0]]}


def polys(g):
    g = shapely.make_valid(g)
    return shapely.union_all([q for q in shapely.get_parts(g) if q.geom_type in ("Polygon", "MultiPolygon") and q.area > 1e-4]) if not g.is_empty else g


def family(out):
    """name -> its ancestors' names (part_of on and on)"""
    up = {A["props"]["name"]: A["props"].get("part_of") for A in out}
    def anc(n):
        seen = []
        while up.get(n) and up[n] not in seen:
            n = up[n]; seen.append(n)
        return seen
    return {n: set(anc(n)) for n in up}


def tile(out):
    C = [A for A in out if A["mask"] == "land" and A["props"]["kind"] in COVER]
    fam = family(out)
    for A in C:
        A["G"] = polys(A["G"])
    G0 = [A["G"] for A in C]
    tree = shapely.STRtree(G0)
    cut, new = 0, []
    for k, A in enumerate(C):
        n, a = A["props"]["name"], G0[k].area
        over = [i for i in tree.query(G0[k], predicate="intersects") if i != k]
        over = [G0[i] for i in over if G0[i].area < a and C[i]["props"]["kind"] != A["props"]["kind"]
                and C[i]["props"]["name"] not in fam[n] and n not in fam[C[i]["props"]["name"]]]
        g = polys(shapely.difference(G0[k], shapely.union_all(over))) if over else G0[k]
        if over and not g.is_empty:                           # (no specks left: a part under 0.2 % of the whole, gone)
            g = shapely.union_all([q for q in shapely.get_parts(g) if q.area >= 0.002 * g.area])
        new.append(g if not g.is_empty else G0[k]); cut += bool(over)
    for A, g in zip(C, new):
        A["G"] = g
    log(cut, "areas cut by the smaller ground in them (COVER)")


def in_parent(out):
    """a part within its whole: cut to it (Natural Earth's Libyan Desert to the Sahara) -- or, one drawn by hand, its whole
    grown by it (the Eastern Desert on to Ethiopia: the Sahara with it, the Sahel then cut there)"""
    by, fam = {A["props"]["name"]: A for A in out}, family(out)
    for A in sorted(out, key=lambda A: -len(fam.get(A["props"]["name"], ()))):      # (the least parts first: a whole grown before it is cut to its own)
        P = by.get(A["props"].get("part_of"))
        if P is None:
            continue
        if A.get("hand") or A["props"]["name"] in GROW:
            grown = polys(shapely.union(shapely.make_valid(P["G"]), shapely.make_valid(A["G"])))
            for B in out:                                    # (the ground it now covers given up by the others of another kind)
                if B is not P and B["mask"] == "land" and B["props"]["kind"] in COVER and B["props"]["kind"] != P["props"]["kind"] \
                        and B["props"]["name"] not in fam[P["props"]["name"]] and B["G"].intersects(A["G"]) and B["G"].area > A["G"].area:
                    B["G"] = polys(shapely.difference(B["G"], A["G"]))
            P["G"] = grown
        else:
            g = polys(shapely.intersection(shapely.make_valid(A["G"]), shapely.make_valid(P["G"])))
            if not g.is_empty:
                A["G"] = g


# A DESERT IN A DESERT (2026-12-03): one lying mostly (DESERT_IN of it) within a larger one is `part_of` the least of
# those -- as a city in its conurbation: the Libyan Desert the Sahara's, the Western Desert the Libyan's, the Rub' al
# Khali and ad-Dahna the Arabian Desert's
DESERT_IN = 0.6


def desert_in(out):
    D = [A for A in out if A["props"]["kind"] == "desert"]
    for A in D:
        if A["props"].get("part_of"):
            continue
        a = A["G"].area
        hosts = [B for B in D if B is not A and B["G"].area > 1.5 * a and shapely.intersection(shapely.make_valid(A["G"]), shapely.make_valid(B["G"])).area >= DESERT_IN * a]
        if hosts:
            A["props"]["part_of"] = min(hosts, key=lambda B: B["G"].area)["props"]["name"]
            log("  ", A["props"]["name"], "part of", A["props"]["part_of"])


def seg_km(c):
    """the lengths of a line's segments in km (flat, each round its middle)"""
    dx = (np.diff(c[:, 0]) + 180.0) % 360.0 - 180.0
    return 111.0 * np.hypot(dx * np.cos(np.radians((c[1:, 1] + c[:-1, 1]) / 2)), np.diff(c[:, 1]))


def setup():
    """the map as stage 2 left it: its arcs (coast arcs knowing their ring), the landmasses, the coast as segments"""
    T = pickle.load(open(os.path.join(ROOT, "work/topology.pkl"), "rb"))
    ring_arcs = T["ring_arcs"]
    ring_of = {i: r for r, ids in enumerate(ring_arcs) for i in ids}
    arcs = [Arc(c, kind, src, 0, 0, None, ring=ring_of.get(i), cut=cut) for i, (c, kind, src, cut) in enumerate(T["arcs"])]
    polys, pids = topology.land_polygons(arcs, ring_arcs, T["poly"], T["hole"])
    land = [p if shapely.is_valid(p) else shapely.make_valid(p) for p in polys]
    seg_arc, seg_j, segs = [], [], []
    for i, a in enumerate(arcs):
        if a.kind == "coast" and not a.cut and len(a.c) > 1:
            segs.append(np.stack((a.c[:-1], a.c[1:]), axis=1)); seg_arc.append(np.full(len(a.c) - 1, i)); seg_j.append(np.arange(len(a.c) - 1))
    arc_pos, ring_km = np.zeros(len(arcs)), np.zeros(len(ring_arcs))   # (where each arc starts on its ring, in km)
    for r, ids in enumerate(ring_arcs):
        for i in ids:
            arc_pos[i] = ring_km[r]; ring_km[r] += seg_km(arcs[i].c).sum()
    seg_pos = np.concatenate([arc_pos[i] + np.r_[0.0, np.cumsum(seg_km(arcs[i].c))[:-1]] for i in (a[0] for a in seg_arc)])
    S = {"T": T, "arcs": arcs, "ring_arcs": ring_arcs, "polys": polys, "land": land, "ltree": STRtree(land),
         "seg_pos": seg_pos, "seg_len": np.concatenate([seg_km(arcs[a[0]].c) for a in seg_arc]), "ring_km": ring_km,
         "seg_arc": np.concatenate(seg_arc), "seg_j": np.concatenate(seg_j), "segs": np.concatenate(segs),
         "seg_ring": np.array([-1 if a.ring is None else a.ring for a in arcs])[np.concatenate(seg_arc)],
         "ctree": STRtree(shapely.linestrings(np.concatenate(segs)))}
    log(len(land), "landmasses,", len(S["seg_arc"]), "coast segments")
    return S


def across(A, S):
    """an area's lines across: all of its outline that is on its side of the coast (a sea's in the water, a range's on
    the land). Each piece ends exactly on the coast (it was cut there). -> [coords]"""
    return on_side(shapely.boundary(A["G"]), A["G"], A["mask"], S, ALONG_KM)


def on_side(B, G, mask, S, near_km=None):
    """the part of the lines B on one side of the coast ("water" or "land"; G: what to look for land near), cut where
    they meet it, without the pieces that only run along it (hugs) -> [coords]. build/bio.py cuts the ecoregions'
    borders so."""
    near = S["ltree"].query(shapely.buffer(G, 0.05))
    if mask == "land" and len(near) == 1 and B.geom_type == "LineString":   # (a line well inside one landmass -- most
        P = S["land"][near[0]]                                                # of a country's inner borders: as it is)
        shapely.prepare(P)
        if shapely.contains_properly(P, B):
            c = shapely.get_coordinates(B)
            return [c] if geo.length_km(c) >= 0.05 else []
    L = shapely.multipolygons([q for i in near for q in shapely.get_parts(S["land"][i]) if q.geom_type == "Polygon"]) if len(near) else None
    op = shapely.difference if mask == "water" else shapely.intersection
    try:
        part = B if L is None else op(B, L)
    except shapely.errors.GEOSException:                     # (two landmasses overlapping across a strait of 100 m)
        part = op(B, shapely.union_all(shapely.get_parts(L)))
    out = []
    for p in shapely.get_parts(shapely.line_merge(part)):
        if p.geom_type != "LineString" or p.is_empty:
            continue
        for c in (along(shapely.get_coordinates(p), S, near_km, G) if near_km else [shapely.get_coordinates(p)]):
            if geo.length_km(c) >= 0.05 and not hugs(c, S, near_km or NEAR_KM, G):
                out.append(c)
    return out


def coast_km(pts, S, r_km, segs=False):
    """for each point its distance to the coast in km (as on the ground, not in degrees: at 80 N a degree of
    longitude is 19 km) and the ring of the nearest coast -- np.inf and -1 where none is within r_km (segs: and
    the nearest coast segment's index, -1 so, and where on its ring that nearest point is, in km)"""
    pts = np.asarray(pts, dtype=float).reshape(-1, 2)
    d, ring, near, pos = np.full(len(pts), np.inf), np.full(len(pts), -1), np.full(len(pts), -1), np.zeros(len(pts))
    if not len(pts):
        return (d, ring, near, pos) if segs else (d, ring)
    cos = np.maximum(np.cos(np.radians(pts[:, 1])), 0.01)
    r = r_km / 111.0
    boxes = shapely.box(pts[:, 0] - r / cos, pts[:, 1] - r, pts[:, 0] + r / cos, pts[:, 1] + r)
    pi, si = S["ctree"].query(boxes)
    if not len(pi):
        return (d, ring, near, pos) if segs else (d, ring)
    P, seg = pts[pi], S["segs"][si]                         # (each pair in km, flat round its point)
    k = cos[pi][:, None]
    def flat(q):
        return np.column_stack((((q[:, 0] - P[:, 0] + 180.0) % 360.0 - 180.0) * k[:, 0], q[:, 1] - P[:, 1])) * 111.0
    a, b = flat(seg[:, 0]), flat(seg[:, 1])
    ab = b - a
    t = np.clip(-(a * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-18), 0.0, 1.0)
    dist = np.hypot(*(a + t[:, None] * ab).T)
    order = np.lexsort((dist, pi))                          # (per point its nearest: the first of its pairs by distance)
    first = order[np.r_[True, pi[order][1:] != pi[order][:-1]]]
    d[pi[first]] = dist[first]
    ring[pi[first]] = S["seg_ring"][si[first]]
    near[pi[first]] = si[first]
    pos[pi[first]] = S["seg_pos"][si[first]] + t[first] * S["seg_len"][si[first]]
    ring[d > r_km] = near[d > r_km] = -1
    d[d > r_km] = np.inf
    return (d, ring, near, pos) if segs else (d, ring)


def jumps(pts, ring, pos, S, near_km, G=None):
    """between each point and the next: does the nearest coast jump -- from one shore of a bay's mouth to the
    other, its whole shore away, rather than going on along the coast as a line along it does? -> bool per step.
    No G (the arcs into_coast drops: any area's): every jump. G an area's outline (a polygon): only where the
    shore jumped over is the area's own (Sherman Basin, behind
    the zigzag across its mouth) -- a sea's outline past a fjord's mouth jumps over the fjord, which is not the
    sea's, and the fjord may be the sea's face's too. G a line (build/bio.py's borders, cut by themselves): none --
    a border is no outline of a basin, and the coast it runs along is RESOLVE's or CShapes' own"""
    step = seg_km(pts)
    same = (ring[1:] == ring[:-1]) & (ring[1:] >= 0)
    L = S["ring_km"][np.maximum(ring[1:], 0)]
    a, b = pos[:-1], pos[1:]
    gone = np.abs(b - a)
    out = same & (np.minimum(gone, L - gone) > 2 * step + near_km)
    if G is not None and G.geom_type not in ("Polygon", "MultiPolygon"):
        return np.zeros_like(out)                            # (lines, not an area's outline -- bio's, history's: no test)
    if G is None or not out.any():
        return out
    shapely.prepare(G)
    for k in np.flatnonzero(out):                            # (the shore jumped over: the shorter way round its ring)
        lo, hi = min(a[k], b[k]), max(a[k], b[k])
        x = lo + (hi - lo) * np.linspace(0.1, 0.9, 9) if hi - lo <= L[k] / 2 else (hi + (L[k] - hi + lo) * np.linspace(0.1, 0.9, 9)) % L[k]
        q = ring_point(int(ring[k + 1]), x, S)
        out[k] = shapely.dwithin(G, shapely.points(q), 0.02).sum() > len(q) / 2
    return out


def ring_point(r, x, S):
    """the points of coast ring r at x km along it -> [[lon, lat]]"""
    if "ring_order" not in S:
        o = np.lexsort((S["seg_pos"], S["seg_ring"]))
        S["ring_order"], S["ring_from"] = o, np.searchsorted(S["seg_ring"][o], np.arange(len(S["ring_km"]) + 1))
    o = S["ring_order"][S["ring_from"][r]:S["ring_from"][r + 1]]
    j = o[np.clip(np.searchsorted(S["seg_pos"][o], x, side="right") - 1, 0, len(o) - 1)]
    t = np.clip((x - S["seg_pos"][j]) / np.maximum(S["seg_len"][j], 1e-12), 0.0, 1.0)[:, None]
    return S["segs"][j, 0] + t * (S["segs"][j, 1] - S["segs"][j, 0])


def along(c, S, near_km, G=None):
    """a piece without its stretches ALONG the coast: where it keeps within near_km of one coast ring for a stretch
    at least near_km long and four times as long as it ever stands off (a line across a bay's mouth stands off by half
    its length: it stays), its nearest coast going on along the coast with it (across a mouth it jumps: jumps) -- Natural Earth's coast beside the map's, in a piece that also goes across somewhere, which
    hugs, taking the piece whole, keeps. What is left of it ends off the coast and is tied to it (tie_loose_ends), so
    the area follows the map's coast there. A closed piece (the outline of a range wholly on land, along the coast
    for a stretch: the Taurus) is read from its point farthest off the coast; one never as far as near_km from it
    (a loop of the outline in the water: all of Maputo Bay the map has) stays whole. -> [coords]"""
    if np.array_equal(c[0], c[-1]):                          # (a ring: from its vertex farthest off the coast)
        d = coast_km(c[:-1], S, near_km)[0]
        if d.max() < near_km:
            return [c]
        k = int(np.argmax(d))
        c = np.vstack((c[k:-1], c[:k + 1]))
    pts = shapely.get_coordinates(shapely.segmentize(shapely.linestrings(c), 0.01))
    own = np.zeros(len(pts), bool)                         # (the piece's own vertices: only they and the cuts are kept --
    j = 0                                                  #  the points segmentize put in are for the measure)
    for k in range(len(pts)):
        if j < len(c) and np.array_equal(pts[k], c[j]):
            own[k] = True; j += 1
    d, ring, _, pos = coast_km(pts, S, near_km, segs=True)
    jump = np.r_[jumps(pts, ring, pos, S, near_km, G), False]
    step = np.r_[0.0, [geo.length_km(pts[k - 1:k + 1]) for k in range(1, len(pts))]]
    cut = np.zeros(len(pts), bool)
    i = 0
    while i < len(pts):
        if d[i] >= near_km or ring[i] < 0:
            i += 1; continue
        j = i
        while j + 1 < len(pts) and d[j + 1] < near_km and ring[j + 1] == ring[i] and not jump[j]:
            j += 1
        km = step[i + 1:j + 1].sum()
        if km >= near_km and km >= 4 * d[i:j + 1].max():
            cut[i + 1:j] = True                              # (its ends stay: the pieces either side end there)
            if i == 0: cut[0] = True
            if j == len(pts) - 1: cut[j] = True
        i = j + 1
    if not cut.any():
        return [c]
    out, run = [], []
    for k in range(len(pts)):
        if cut[k]:
            if len(run) > 1: out.append(np.array(run))
            run = []
        elif own[k] or not run or k + 1 == len(pts) or cut[k + 1]:
            run.append(pts[k])
    if len(run) > 1:
        out.append(np.array(run))
    return out


def tie_loose_ends(lines, S, near_km=None):
    """a line whose end meets no other line and is not on the coast, but is near it (where a piece along the coast
    was dropped as hugging -- one area's outline shares it with another's, which went on across from there):
    a connector from that end to the nearest coast point within twice near_km (what hugs drops), so the face closes
    there -> lines + connectors"""
    ends = collections.Counter()
    for c in lines:
        ends[(float(c[0][0]), float(c[0][1]))] += 1; ends[(float(c[-1][0]), float(c[-1][1]))] += 1
    add = []
    for c in lines:
        for p in (c[0], c[-1]):
            if ends[(float(p[0]), float(p[1]))] == 1:
                q = to_coast(p, S)
                km = geo.length_km(np.array([p, q]))
                if 1e-6 < km <= 2 * (near_km or NEAR_KM):
                    add.append(np.array([p, q]))
    log(len(add), "loose ends near the coast tied to it")
    return lines + add


def tie_to_lines(lines, S, km):
    """a line end that meets no other line and is not on the coast (two lines of one junction simplified a few metres
    apart): a connector from it to the nearest point of another line within km -> lines + connectors (the point on
    that line becomes a junction: topology.split_junctions)"""
    ends = collections.Counter()
    for c in lines:
        ends[(float(c[0][0]), float(c[0][1]))] += 1; ends[(float(c[-1][0]), float(c[-1][1]))] += 1
    geoms = [shapely.linestrings(c) for c in lines]
    tree = STRtree(geoms)
    add = []
    for n, c in enumerate(lines):
        for p in (c[0], c[-1]):
            if ends[(float(p[0]), float(p[1]))] != 1:
                continue
            pt = shapely.points(np.asarray(p, dtype=float))
            _, d = S["ctree"].query_nearest(pt, return_distance=True, all_matches=False)
            if len(d) and d[0] <= 1e-7:                          # (on the coast: insert_ends takes it)
                continue
            near = [j for j in tree.query(shapely.buffer(pt, km / 111.0)).tolist() if j != n]
            if not near:
                continue
            j = min(near, key=lambda j: shapely.distance(geoms[j], pt))
            q = shapely.get_coordinates(shapely.ops.nearest_points(geoms[j], pt)[0])[0]
            if 1e-9 < geo.length_km(np.array([p, q])) <= km:
                add.append(np.array([p, q]))
                c = lines[j]                                     # (q a vertex of that line too: split_junctions cuts at vertices)
                if not np.all(c == q, axis=1).any():
                    segs = shapely.linestrings(np.stack((c[:-1], c[1:]), axis=1))
                    s = int(np.argmin(shapely.distance(segs, shapely.points(q))))
                    lines[j] = np.vstack((c[:s + 1], [q], c[s + 1:]))
    log(len(add), "loose ends tied to the nearest line within", km, "km")
    return lines + add


def to_coast(p, S, r_km=50.0):
    """the point of the coast nearest p (on the ground, within r_km; else in degrees), on its segment exactly (as
    insert_ends wants it)"""
    si = coast_km(np.asarray(p, dtype=float)[None], S, r_km, segs=True)[2]
    if si[0] < 0:
        si = S["ctree"].query_nearest(shapely.points(np.asarray(p, dtype=float)[None]), all_matches=False)[1]
    a, b = S["segs"][int(si[0])]
    k = np.cos(np.radians(p[1]))                             # (the foot of the perpendicular, flat round p)
    ab, ap = (b - a) * (k, 1.0), (np.asarray(p) - a) * (k, 1.0)
    t = float(np.clip(np.dot(ap, ab) / max(np.dot(ab, ab), 1e-18), 0.0, 1.0))
    return a + t * (b - a)


NEAR_KM = 3.0               # an outline piece never farther than this from the coast, and flat along it, is the coast, not a line across
ALONG_KM = 6.0              # ...for an area's outline (Natural Earth's coast at 1:10m strays that far): a sea follows the map's
                            # coast, never a line of its own a few km off it


def hugs(c, S, near_km=NEAR_KM, G=None):
    """does the piece run along the coast (Natural Earth's coast, a little off the map's: round Lesbos, along
    Guinea) rather than across the water? Never farther from the coast than near_km, and than a quarter of its
    length -- a line across a strait stands off the coast by half its length at its middle -- and from one point
    of a coast ring to another of the same ring, which then closes the face by itself (a piece along a chain of
    islets, an atoll's rim, is what closes the face there, and stays). Its nearest coast never jumps: a zigzag across
    the narrow mouth of a basin (Sherman Basin's) is near the coast all the way, and stays."""
    km = geo.length_km(c)
    pts = shapely.get_coordinates(shapely.segmentize(shapely.linestrings(c), 0.01))
    d, ring, _, pos = coast_km(pts, S, near_km, segs=True)
    far = float(d.max()) if len(pts) else 0.0
    if not (far < near_km and far < 0.25 * km) or jumps(pts, ring, pos, S, near_km, G).any():
        return False
    (_, si), de = S["ctree"].query_nearest(shapely.points(c[[0, -1]]), return_distance=True, all_matches=False)
    if len(si) < 2 or de.max() > 1e-7:
        return False
    rings = [S["arcs"][int(S["seg_arc"][int(x)])].ring for x in si]
    return rings[0] is not None and rings[0] == rings[1]


def simplified(c, S):
    """a line across at AREA_KM -- or finer, where that would take it over an island or a cape"""
    for eps in (AREA_KM, config.EPS_KM):
        simple = c[geo.simplify(geo.to_xyz(c), eps)]
        if len(simple) == len(c) or not over_coast(simple, S):
            return simple
    return c


def merge_ends(lines, S, tol=1e-5, inland=False):
    """line ends closer than tol (~1 m) are one point -- the one on the coast, if one is: several lines meeting the coast
    a centimetre apart would cut it into arcs of a centimetre, finer than a coordinate can tell. `inland`: only the
    ends off the coast (before the lines are joined: two ends made one ON the coast would be joined into one line
    through it, which then no longer ends there)"""
    ends = np.array([p for c in lines for p in (c[0], c[-1])])
    parent = np.arange(len(ends))
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    (_, si), d = S["ctree"].query_nearest(shapely.points(ends), return_distance=True, all_matches=False)
    for i, j in cKDTree(ends).query_pairs(tol, output_type="ndarray").tolist():
        if not inland or min(d[i], d[j]) > 1e-9:
            parent[find(j)] = find(i)
    best = {}
    for i in range(len(ends)):
        r = find(i)
        if r not in best or d[i] < d[best[r]]:
            best[r] = i
    moved = 0
    for n, c in enumerate(lines):
        for e, i in ((0, 2 * n), (-1, 2 * n + 1)):
            b = best[find(i)]
            if b != i:
                c[e] = ends[b]; moved += 1
    log(moved, "line ends merged into another within", tol, "degrees")
    return [c for c in lines if not np.all(c == c[0])]


def insert_ends(S, pts):
    """the points where lines across meet the coast, put into the coast arcs (each lies on a coast segment already:
    the coast does not move) -> (their keys, for split_junctions; the points that are new vertices)"""
    arcs, add = S["arcs"], collections.defaultdict(list)
    P = np.array(pts)
    (_, si), d = S["ctree"].query_nearest(shapely.points(P), return_distance=True, all_matches=False)
    keys, added = [], []
    for p, s_, dd in zip(P, si.tolist(), d.tolist()):
        if dd > 1e-7:                                        # (not on the coast: a line that ends in the open)
            continue
        a, j = int(S["seg_arc"][s_]), int(S["seg_j"][s_])
        c = arcs[a].c
        keys.append(int(geo.key(p)))
        if np.all(c[j] == p) or np.all(c[j + 1] == p):
            continue
        add[a].append((j, float(np.hypot(*(p - c[j]))), p)); added.append(p)
    for a, ins in add.items():
        c = arcs[a].c
        ins = sorted({(j, t): p for j, t, p in ins}.items())
        rows, last = [], 0
        for (j, t), p in ins:
            rows.append(c[last:j + 1]); rows.append(p[None]); last = j + 1
        rows.append(c[last:])
        arcs[a].c = np.vstack(rows)
    log(len(keys), "ends of lines across on the coast,", sum(len(v) for v in add.values()), "of them new coast vertices")
    return np.array(keys, dtype=np.int64), added


def twin_lines(lines, tol=0.005):
    """lines -> without one of two with the same two ends on one path (within tol): ends merged (merge_ends) can make
    two lines that were apart one -- the Saskatchewan-Manitoba border, from two sources, straight from corner to
    corner --, and a line end tied to one of them only (tie_to_lines) leaves the faces beside them unreadable"""
    by, out = collections.defaultdict(list), []
    for c in lines:
        k0, k1 = int(geo.key(c[0])), int(geo.key(c[-1]))
        same = by[(min(k0, k1), max(k0, k1))]
        if k0 != k1 and any(shapely.hausdorff_distance(shapely.linestrings(c), shapely.linestrings(d)) <= tol for d in same):
            continue
        same.append(c); out.append(c)
    log(len(lines) - len(out), "lines dropped as the same path as another")
    return out


def drop_twins(arcs, tol=0.005):
    """a line across with the same two ends as another line, and on its path (within tol, ~500 m): dropped -- a
    coast that Natural Earth's outline follows for a stretch; two lines on one path make a loop of no area, and a
    face cannot close through it"""
    by = collections.defaultdict(list)
    for i, a in enumerate(arcs):
        if a.kind in ("coast", "area"):
            k0, k1 = int(geo.key(a.c[0])), int(geo.key(a.c[-1]))
            by[(min(k0, k1), max(k0, k1))].append(i)
    n = 0
    for ids in by.values():
        if len(ids) < 2:
            continue
        for i in ids:
            a = arcs[i]
            if a.kind != "area":
                continue
            for j in ids:
                if j != i and arcs[j].kind in ("coast", "area") and shapely.hausdorff_distance(shapely.linestrings(a.c), shapely.linestrings(arcs[j].c)) <= tol:
                    a.kind = "dup"; n += 1
                    break
    log(n, "lines across dropped as the same path as another line")


def drop_hugging(arcs, S, near_km):
    """a line across cut into arcs -- where it crosses the coast (simplified over a headland), where another line meets
    it -- can leave arcs that only run along the coast, from a point of a coast ring to another of the same ring
    (hugs), though the line as a whole stood off it somewhere: dropped, as such a line would have been; the sliver
    between it and the coast is then part of the face beside it, and the area follows the coast there"""
    n = pts = 0
    for a in arcs:
        if a.kind == "area" and len(a.c) > 1 and hugs(a.c, S, near_km):
            a.kind = "dup"; n += 1; pts += len(a.c)
    log(n, "arcs of lines across dropped as running along the coast,", pts, "points")


def refit_faces(T, pts):
    """the country and state faces of stage 2, given the points insert_ends put into the coast (each on a segment of
    theirs already): so they still follow the arcs vertex by vertex. -> (country faces, region faces)"""
    pts = np.asarray(pts, dtype=float).reshape(-1, 2)
    tree = STRtree(shapely.points(pts)) if len(pts) else None
    out = []
    for key in ("country_faces", "region_faces"):
        faces, n = [], 0
        for w, pid in T[key]:
            if tree is not None:
                f = shapely.from_wkb(w)
                near = tree.query(f, predicate="dwithin", distance=1e-7)
                if len(near):
                    w = shapely.to_wkb(shapely.snap(f, shapely.multipoints(pts[near]), 1e-9)); n += 1
            faces.append((w, pid))
        out.append(faces)
        log(f"  {key}: {n} given coast points of lines across")
    return out


def over_coast(c, S):
    """does the line cross the coast anywhere but at its ends?"""
    line = shapely.linestrings(c)
    hit = S["ctree"].query(line, predicate="intersects")
    if not len(hit):
        return False
    x = shapely.get_coordinates(shapely.intersection(line, shapely.union_all(S["ctree"].geometries[hit])))
    return bool(len(x) and np.any(np.min(np.stack([np.abs(x - c[0]).sum(1), np.abs(x - c[-1]).sum(1)]), axis=0) > 1e-9))


SLIVER_DEG = 0.03           # a face thinner than this (~3 km: twice its area over its outline) is a sliver between two coasts


def complete(sel, S):
    """the lines near an area (positions in S["use"]), completed: every coast ring one of them is on or ends on, whole,
    and the lines across that meet them at an end -- else a line whose far end is just outside would dangle and the
    face it closes would not close"""
    arcs, use, pos = S["arcs"], S["use"], S["pos"]
    need, rings = set(sel), set()
    for i in sel:
        a = arcs[use[i]]
        for k in (int(geo.key(a.c[0])), int(geo.key(a.c[-1]))):
            for j in S["coast_at"].get(k, ()):
                rings.add(arcs[j].ring)
            if a.kind == "area":
                need.update(pos[j] for j in S["area_at"].get(k, ()))
        if a.kind == "coast":
            rings.add(a.ring)
    for r in rings:
        need.update(pos[j] for j in S["ring_arcs"][r])
    return sorted(need)


def faces_of(n, A, S, atree, ageoms, gtree, areas):
    """the faces of the coast and the lines across on the area's side of the coast that are mostly inside it -- and
    the slivers (between Natural Earth's coast and the map's) that border it more than any other area"""
    G, kind, out = A["G"], A["props"]["kind"], []
    if kind in WHOLE:                                        # (an island: its landmasses whole)
        for i in S["ltree"].query(G).tolist():
            if share(S["land"][i], G) >= 0.5:
                out.append(S["polys"][i])
        return out
    lines = [ageoms[k] for k in complete(atree.query(shapely.box(*shapely.bounds(shapely.buffer(G, 0.3)))).tolist(), S)]
    for f in topology.polygonize(lines):
        on_land = len(S["ltree"].query(shapely.point_on_surface(f), predicate="within")) > 0
        if on_land != (A["mask"] == "land"):
            continue
        if share(f, G) >= 0.5:
            out.append(f)
        elif 2 * f.area / max(f.length, 1e-12) < SLIVER_DEG:
            around = shapely.buffer(f, SLIVER_DEG)
            best = max(((shapely.intersection(areas[i]["G"], around).area, i) for i in gtree.query(around).tolist()
                        if areas[i]["mask"] == A["mask"] and areas[i]["props"]["kind"] not in WHOLE), default=(0, None))
            if best[1] == n and best[0] > 0 and share(f, G) >= max(share(f, areas[i]["G"]) for i in gtree.query(f).tolist()):
                out.append(f)
    return out


def ends_onto_lines(lines, tol=1e-5):
    """a line end on another line, between two of its vertices (within tol, ~1 m): made a vertex of that one too -- two
    areas' outlines along one coast, each cut where it leaves the coast (along), end at different points of one
    segment; one then lies on the other, a hair off it, and they overlap unnoded (no face closes there: all Florida)"""
    geoms = [shapely.linestrings(c) for c in lines]
    tree = STRtree(geoms)
    ends = np.array([p for c in lines for p in (c[0], c[-1])])
    pi, li = tree.query(shapely.points(ends), predicate="dwithin", distance=tol)
    add = collections.defaultdict(list)
    for e, j in zip(pi.tolist(), li.tolist()):
        if j == e // 2:
            continue
        c, p = lines[j], ends[e]
        if np.abs(c - p).sum(1).min() <= tol:                 # (at a vertex of it already, or near enough: merge_ends')
            continue
        segs = shapely.linestrings(np.stack((c[:-1], c[1:]), axis=1))
        add[j].append((int(np.argmin(shapely.distance(segs, shapely.points(p)))), p))
    out = list(lines)
    for j, got in add.items():
        c = lines[j]
        by = collections.defaultdict(list)
        for k, p in got:
            by[k].append(p)
        rows = []
        for k in range(len(c) - 1):
            rows.append(c[k])
            ps = sorted(by.get(k, ()), key=lambda p: float(np.hypot(*(p - c[k]))))
            rows += ps
        rows.append(c[-1])
        out[j] = np.array(rows)
    log(sum(len(v) for v in add.values()), "line ends made vertices of the line they are on")
    return out


def split_on_coast(lines, S):
    """lines cut again at their inner vertices on the coast: line_merge joins two lines that end at one coast point
    (a gulf's mouth and the sea's outline beside it, both from one cape) into one through it, which then no longer
    ends there -- and where the two run off nearly together, the polygonizer gets a loop there and back, and the
    gulf no face"""
    out = []
    for c in lines:
        if len(c) < 3:
            out.append(c); continue
        on = S["ctree"].query(shapely.points(c[1:-1]), predicate="dwithin", distance=1e-9)[0] + 1
        bounds = [0, *np.unique(on).tolist(), len(c) - 1]
        out += [c[x:y + 1] for x, y in zip(bounds[:-1], bounds[1:])]
    return out


def into_coast(pieces, S, tie_km=0.0, near_km=NEAR_KM, hug_arcs=False):
    """the pieces of the lines across (linestrings) made the map's: joined into one set (a line two areas share once),
    simplified to AREA_KM, noded, their ends merged and tied to the coast and put into it (the coast arcs split there),
    and added to S["arcs"] as kind "area"; S["polys"] read again with the new coast points -> (lines, the new coast
    vertices: the country faces get them too). build/bio.py makes the ecoregions' borders so as well, with tie_km: a
    line end that meets nothing, off the coast, is tied to the nearest line within that (tie_to_lines). hug_arcs: the
    arcs they are cut into dropped where they only run along the coast (drop_hugging)"""
    arcs, ring_arcs = S["arcs"], S["ring_arcs"]
    # (ends a hair apart -- one junction, each line cut to the coast on its own -- made one first: joined, a line would
    # run on through it, and the third line ending there would hang)
    pieces = [shapely.linestrings(c) for c in ends_onto_lines(merge_ends([shapely.get_coordinates(g) for g in pieces], S, inland=True))]
    lines = [simplified(c, S) for c in split_on_coast([shapely.get_coordinates(g) for g in shapely.get_parts(shapely.line_merge(shapely.unary_union(shapely.multilinestrings(pieces))))], S)]
    # (simplified, two lines can cross where they did not meet: noded once more, or no face would close there)
    lines = split_on_coast([shapely.get_coordinates(g) for g in shapely.get_parts(shapely.line_merge(shapely.unary_union(shapely.multilinestrings([shapely.linestrings(c) for c in lines]))))], S)
    lines = twin_lines(merge_ends(lines, S))
    lines = tie_loose_ends(lines, S, near_km)
    if tie_km:
        lines = tie_to_lines(lines, S, tie_km)
    keys, added = insert_ends(S, [p for c in lines for p in (c[0], c[-1])])
    # (none of no length, and no loop there and back -- A to B to A, two ends merged: one edge twice, and GEOS's
    # polygonizer then loses the face around it, all of Thailand)
    arcs += [Arc(c, "area", "area", 0, 0, None) for c in lines if len(c) > 1 and not np.all(c == c[0])
             and not (np.array_equal(c[0], c[-1]) and len(np.unique(c[:-1], axis=0)) < 3)]
    # (a line across that still crosses the coast -- simplified, or Natural Earth's outline through a headland the
    # map has: noded there, or the polygonizer would let the sea into the land)
    xpts = []
    keys = np.concatenate([np.asarray(keys, dtype=np.int64), topology.node_crossings(arcs, xpts)])
    added += [np.asarray(p, dtype=float) for p in xpts]
    topology.split_junctions(arcs, ring_arcs, keys)
    drop_twins(arcs)
    if hug_arcs:
        drop_hugging(arcs, S, near_km)
    S["polys"], _ = topology.land_polygons(arcs, ring_arcs, S["T"]["poly"], S["T"]["hole"])   # (with the new coast points: an island whole is read back by them)
    log(len(lines), "lines across,", sum(len(c) for c in lines), "points")
    return lines, added


def main():
    S = setup()
    arcs, ring_arcs = S["arcs"], S["ring_arcs"]
    areas = ne_areas()
    log(len(areas), "areas from Natural Earth")

    # ---- the lines across, all areas' together: shared pieces once, crossings noded; their ends into the coast
    pieces = []
    for n, A in enumerate(areas):
        if A["props"]["kind"] in WHOLE or A["props"]["kind"] == "lake":
            continue
        pieces += [shapely.linestrings(c) for c in across(A, S)]
        if n % 200 == 0:
            log(f"  {n}/{len(areas)} areas, {len(pieces)} lines across")
    lines, added = into_coast(pieces, S, near_km=ALONG_KM, hug_arcs=True)

    # ---- the faces of each area
    use = [i for i, a in enumerate(arcs) if a.kind in ("coast", "area")]
    ageoms = [shapely.linestrings(arcs[i].c) for i in use]
    S["use"], S["pos"] = use, {j: i for i, j in enumerate(use)}
    S["coast_at"], S["area_at"] = collections.defaultdict(list), collections.defaultdict(list)
    for j in use:
        a = arcs[j]
        for k in (int(geo.key(a.c[0])), int(geo.key(a.c[-1]))):
            (S["coast_at"] if a.kind == "coast" else S["area_at"])[k].append(j)
    atree = STRtree(ageoms)
    lake_list = pickle.load(open(os.path.join(ROOT, "work/lakes.pkl"), "rb")) if os.path.exists(os.path.join(ROOT, "work/lakes.pkl")) else []
    lake_geoms = [shapely.make_valid(shapely.Polygon(L["rings"][0], L["rings"][1:])) for L in lake_list]
    lake_tree = STRtree(lake_geoms) if lake_geoms else None
    gtree = STRtree([A["G"] for A in areas])
    out, empty = [], []
    for n, A in enumerate(areas):
        rec = {"props": A["props"], "faces": [], "lakes": []}
        if A["props"]["kind"] != "lake":
            rec["faces"] = [shapely.to_wkb(f) for f in faces_of(n, A, S, atree, ageoms, gtree, areas)]
        if not rec["faces"] and A["mask"] == "water" and lake_tree is not None:    # (the Caspian: its lakes)
            rec["lakes"] = [i for i in lake_tree.query(A["G"]).tolist() if share(lake_geoms[i], A["G"]) >= 0.5]
        if rec["faces"] or rec["lakes"]:
            out.append(rec)
        else:
            empty.append(A["props"]["name"])
        if n % 100 == 0:
            log(f"  {n}/{len(areas)} areas cut into faces")
    log(len(out), "areas:", dict(collections.Counter(r["props"]["kind"] for r in out).most_common()), f"; {len(empty)} with nothing of the map's own:", empty[:40])
    cf, rf = refit_faces(S["T"], added)
    pickle.dump({"arcs": [(a.c, a.kind, a.src, a.cut) for a in arcs], "ring_arcs": ring_arcs, "areas": out,
                 "country_faces": cf, "region_faces": rf},
                open(os.path.join(ROOT, "work/areas.pkl"), "wb"))
    log("work/areas.pkl written")
    natural_points()


# (2026-12-03) MORE PEAKS: Natural Earth has ~630, few of a middle range's (not the Großer Arber, not Plechý in the
# Šumava, not Monte Amiata) -- Wikidata's mountains, volcanoes, summits and hills that PEAK_WIKIPEDIAS or more
# Wikipedias write about, not within PEAK_NEAR_KM of a peak already there; shown by how well known (PEAK_RANK:
# Wikipedias -> rank, the zoom tier of labels.js). Cached in raw/wd_peaks.json.
PEAK_CLASSES = "Q8502 Q8072 Q169358 Q207326 Q54050 Q212057 Q159675 Q1197120 Q1595289"
PEAK_WIKIPEDIAS, PEAK_NEAR_KM = 15, 4.0
PEAK_RANK = [(80, 6), (40, 7), (25, 8), (0, 9)]


def wd_peaks(have):
    path = os.path.join(ROOT, "raw/wd_peaks.json")
    if not os.path.exists(path):
        cls = " ".join("wd:" + q for q in PEAK_CLASSES.split())
        rows = wdnames.sparql(f"""PREFIX wikibase: <http://wikiba.se/ontology#>
SELECT ?item ?l ?c ?e ?n WHERE {{ VALUES ?cls {{ {cls} }} ?item wdt:P31 ?cls . ?item wikibase:sitelinks ?n .
 FILTER(?n >= {PEAK_WIKIPEDIAS}) ?item wdt:P625 ?c . OPTIONAL {{ ?item wdt:P2044 ?e }}
 OPTIONAL {{ ?item rdfs:label ?l FILTER(LANG(?l) = "en") }} }}""")
        out = {}
        for b in rows:
            m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", b["c"]["value"], re.I)
            q = b["item"]["value"].rsplit("/", 1)[-1]
            if not m or not b.get("l") or (q in out and out[q][3] is not None):
                continue
            e = b.get("e", {}).get("value")
            try:
                e = float(e) if e is not None else None
            except ValueError:
                e = None
            out[q] = [b["l"]["value"], float(m.group(1)), float(m.group(2)), e, int(b["n"]["value"])]
        json.dump(out, open(path, "w"), ensure_ascii=False)
    got = json.load(open(path))
    qs = {r["wikidata"] for r in have if r.get("wikidata")}
    P = np.array([[r["lon"], r["lat"]] for r in have if r["kind"] == "peak"])
    xyz = lambda a: geo.to_xyz(np.asarray(a, dtype=float))
    tree = cKDTree(xyz(P)) if len(P) else None
    chord = 2 * np.sin(PEAK_NEAR_KM / geo.R_KM / 2)
    out = []
    # (a summit of known height first, then the better known: Mount Lycabettus, 263 m, before the Areopagus 2.4 km off --
    #  a rock known for its council, no height given; such a hill only where no summit is near)
    for q, (name, lon, lat, e, n) in sorted(got.items(), key=lambda kv: (kv[1][3] is None, -kv[1][4])):
        if q in qs or not (-180 <= lon <= 180 and -90 <= lat <= 90) or re.match(r"^Q\d+$", name):
            continue
        if tree is not None and tree.query_ball_point(xyz([[lon, lat]])[0], chord):
            continue
        out.append({"name": name, "lon": round(lon, 3), "lat": round(lat, 3), "name_en": None, "kind": "peak",
                    "elevation_m": int(round(e)) if e is not None and -500 < e < 9000 else None,
                    "rank": next(r for k, r in PEAK_RANK if n >= k), "wikidata": q})
        P2 = xyz([[lon, lat]])
        tree = cKDTree(np.vstack([tree.data, P2])) if tree is not None else cKDTree(P2)
    log(len(out), "peaks more from Wikidata")
    return out


NATURE_COLUMNS = ["name", "lon", "lat", "kind", "elevation_m", "rank", "name_en", "wikidata"]


def natural_points():
    from points import write_points                          # (a table of points, as the cities')
    pts, why = [], collections.Counter()
    for fn in ("ne_10m_geography_regions_elevation_points", "ne_10m_geography_regions_points"):
        for f in json.load(open(os.path.join(NE, fn + ".geojson")))["features"]:
            p = f["properties"]
            kind = POINTS.get(p["featurecla"])
            name = name_of(p.get("name"), p.get("name_en"))
            if not kind or not name or kind in ("island", "islands", "plain"):     # (those are areas already)
                why[p["featurecla"]] += 1
                continue
            lon, lat = f["geometry"]["coordinates"][:2]
            el = p.get("elevation")
            pts.append({"name": name, "lon": lon, "lat": lat, "name_en": p.get("name_en") if p.get("name_en") != name else None,
                        "kind": kind, "elevation_m": int(el) if el not in (None, "", -99, -9999) else None,
                        "rank": p.get("scalerank"), "wikidata": p.get("wikidataid") or None})
    pts += wd_peaks(pts)
    pts.sort(key=lambda r: (99 if r["rank"] is None else r["rank"], -(r["elevation_m"] or 0)))
    path = os.path.join(ROOT, "data/natural_points.csv")
    write_points(pts, NATURE_COLUMNS, path)
    log(f"{path}: {len(pts)} points ({dict(collections.Counter(r['kind'] for r in pts))}); left out {dict(why)}")


ISLAND_RANK = [(10000, 5), (2000, 6), (500, 7), (100, 8), (20, 9), (5, 10)]   # (km2, rank: shown from what zoom -- Natural Earth's islands have 1-7)


def wd_islands():
    """Wikidata's islands (Q23442 and under) with a place: [(qid, English label, lon, lat, area km2 or None)] (cached
    in raw/wd_islands.json)"""
    path = os.path.join(ROOT, "raw/wd_islands.json")
    if not os.path.exists(path):
        rows = wdnames.sparql("""SELECT ?item ?l ?c ?a WHERE { ?item wdt:P31/wdt:P279* wd:Q23442 . ?item wdt:P625 ?c .
            OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) = "en") } OPTIONAL { ?item wdt:P2046 ?a } }""")
        out = {}
        for b in rows:
            m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", b["c"]["value"], re.I)
            q = b["item"]["value"].rsplit("/", 1)[-1]
            if m and b.get("l") and q not in out:
                a = b.get("a", {}).get("value")
                out[q] = [b["l"]["value"], float(m.group(1)), float(m.group(2)), float(a) if a else None]
        json.dump(out, open(path, "w"), ensure_ascii=False)
    return [(q, *v) for q, v in json.load(open(path)).items()]


def islands():
    """the landmasses that are no island area yet, named by Wikidata's islands: the island whose place is on the
    landmass (of several, the one most Wikipedias write about), when its area (P2046), if it has one, is that of the
    landmass within a factor of 5 -- else only a small landmass (an islet's item on a continent names nothing)"""
    from types import SimpleNamespace
    from points import Where
    A = pickle.load(open(os.path.join(ROOT, "work/areas.pkl"), "rb"))
    T = pickle.load(open(os.path.join(ROOT, "work/topology.pkl"), "rb"))
    polys, _ = topology.land_polygons([SimpleNamespace(c=a[0]) for a in A["arcs"]], A["ring_arcs"], T["poly"], T["hole"])
    del T
    km2 = [geo.ring_area_km2(np.asarray(p.exterior.coords)) for p in polys]
    tree = STRtree(polys)
    A["areas"] = [r for r in A["areas"] if r["props"].get("src") != "wikidata"]      # (from an earlier run)
    named = set()
    for rec in A["areas"]:
        if rec["props"]["kind"] == "island":                    # (a landmass in a named group -- the Cyclades -- still wants its own name)
            for w in rec["faces"]:
                named.update(tree.query(shapely.point_on_surface(shapely.from_wkb(w)), predicate="within").tolist())
    isl = wd_islands()
    pts = shapely.points(np.array([[x, y] for _, _, x, y, _ in isl]))
    pi, gi = tree.query(pts, predicate="within")
    cands = collections.defaultdict(list)
    for i, g in zip(pi.tolist(), gi.tolist()):
        q, name, x, y, a = isl[i]
        if g in named or abs(km2[g]) < config.MIN_ISLAND_KM2:
            continue
        if (a and 0.2 <= abs(km2[g]) / a <= 5) or (not a and abs(km2[g]) < 200):
            cands[g].append(i)
    wp = wdnames.wikipedias(sorted({isl[i][0] for c in cands.values() for i in c}))
    picks = {g: max(c, key=lambda i: (wp.get(isl[i][0], 0), isl[i][4] is not None)) for g, c in cands.items()}
    where = Where()
    cc, _ = where(np.array([isl[i][2] for i in picks.values()]), np.array([isl[i][3] for i in picks.values()]))
    del where
    local = wdnames.local_labels([(isl[i][0], c) for i, c in zip(picks.values(), cc)])
    for (g, i), c, loc in zip(picks.items(), cc, local):
        q, name, x, y, a = isl[i]
        rank = next((r for lim, r in ISLAND_RANK if abs(km2[g]) >= lim), 11)
        lab = polylabel(polys[g], tolerance=max(0.001, (polys[g].area ** 0.5) / 100))
        A["areas"].append({"props": {"name": name, "name_local": loc if loc and loc != name else None, "kind": "island", "mask": "land",
                                     "rank": rank, "wikidata": q, "wikipedias": wp.get(q) or None, "label": [round(lab.x, 3), round(lab.y, 3)],
                                     "src": "wikidata"},
                           "faces": [shapely.to_wkb(polys[g])], "lakes": []})
    log(len(picks), "landmasses named as islands by Wikidata (of", len(polys), "landmasses,", len(named), "islands named already);",
        sum(1 for i in picks.values() if wp.get(isl[i][0], 0) == 0), "in no Wikipedia; e.g.",
        ", ".join(isl[i][1] for i in list(picks.values())[:15]))
    pickle.dump(A, open(os.path.join(ROOT, "work/areas.pkl"), "wb"))
    log("work/areas.pkl written")


if __name__ == "__main__":
    islands() if sys.argv[1:] == ["islands"] else natural_points() if sys.argv[1:] == ["points"] else ecocheck() if sys.argv[1:] == ["ecocheck"] else main()
