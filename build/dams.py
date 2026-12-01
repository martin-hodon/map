"""LAYER 22 -- THE DAMS (2026-11-30): the world's dams -- the great ones and the well known: from Wikidata, an item that is
a dam (Q12323, or a kind of one: a gravity dam, an embankment dam, a barrage...), with a place (P625) and a country
(P17), and either articles in MIN_SITELINKS Wikipedias or more, or a height (P2048) of TALL_M or more. Wikidata has some
60,000 dams, most of them imported from national lists (the United States' 90,000 of the NID in part) with no article:
those are left out, as the mines' are.

    .venv/bin/python build/dams.py           # -> raw/dams.json (the answer, cached: --fetch asks again), data/dams.csv

data/dams.csv: grouped by country like data/cities.csv and data/mines.csv, the best known first in each:
    # ...                       comments
    name,lon,lat,height,river,reservoir,opened,wikidata
    [US] United States          a country
    Hoover Dam,-114.737,36.016,221,Colorado River,Lake Mead,1936,Q162329
height: metres, the least Wikidata gives (empty: unknown; Hoover Dam has 221 and 376); river: what it dams (P177 crosses, else P206 located by); reservoir: the lake it makes
(P4661); opened: the year (P1619 its opening, else P571 its inception).
"""
import os, sys, json, csv, io, re, math, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citiescsv

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = os.path.join(ROOT, "raw/dams.json")
OUT = os.path.join(ROOT, "data/dams.csv")
MIN_SITELINKS = 4          # (a dam written about in four Wikipedias -- or one this tall:)
TALL_M = 100
SAME_KM = 2                # (one dam twice -- the dam and its power station as one item each: the better known kept)
Q = """SELECT ?d (SAMPLE(?en) AS ?dLabel) (SAMPLE(?any) AS ?other) ?c ?cc ?links (MIN(?h) AS ?height) (SAMPLE(?riverLabel) AS ?river) (SAMPLE(?resLabel) AS ?res)
       (MIN(?open) AS ?opened) (MIN(?inc) AS ?inception) WHERE {
  ?d wdt:P31/wdt:P279* wd:Q12323; wdt:P625 ?c; wdt:P17 ?country; wikibase:sitelinks ?links .
  ?country wdt:P297 ?cc .
  OPTIONAL { ?d rdfs:label ?en . FILTER(LANG(?en) = "en") }
  OPTIONAL { ?d rdfs:label ?any . FILTER(LANG(?any) IN ("de", "fr", "es", "pt", "it", "ja", "zh", "ru", "tr")) }
  OPTIONAL { ?d p:P2048/psn:P2048/wikibase:quantityAmount ?h . FILTER(?h >= 2) }
  FILTER(?links >= %d || ?h >= %d)
  OPTIONAL { { ?d wdt:P177 ?r . } UNION { ?d wdt:P206 ?r . } ?r rdfs:label ?riverLabel . FILTER(LANG(?riverLabel) = "en") }
  OPTIONAL { ?d wdt:P4661 ?rs . ?rs rdfs:label ?resLabel . FILTER(LANG(?resLabel) = "en") }
  OPTIONAL { ?d wdt:P1619 ?open . }
  OPTIONAL { ?d wdt:P571 ?inc . }
} GROUP BY ?d ?c ?cc ?links"""   # (no label service: with GROUP BY it gave many dams their Q-id -- Hoover Dam among them)


def fetch():
    from points import sparql
    rows = sparql("PREFIX psn: <http://www.wikidata.org/prop/statement/value-normalized/>\n" + Q % (MIN_SITELINKS, TALL_M))
    json.dump(rows, open(RAW, "w"))
    return rows


def labels(qids):
    """the English names (else German, French, Spanish...) of the items, from Wikidata's API -- the query's labels come
    back empty for some: Hoover Dam, whose name is under "mul", for all languages -- cached in raw/dams_labels.json"""
    import requests
    path = os.path.join(ROOT, "raw/dams_labels.json")
    have = json.load(open(path)) if os.path.exists(path) else {}
    need = [q for q in qids if q not in have]
    for i in range(0, len(need), 50):
        import time
        for attempt in range(6):
            resp = requests.get("https://www.wikidata.org/w/api.php", params={"action": "wbgetentities", "ids": "|".join(need[i:i + 50]), "props": "labels",
                                "languages": "en|mul|de|fr|es|pt|it", "format": "json", "maxlag": 5}, headers={"User-Agent": "map-build/1.0 (offline map)"}, timeout=60)
            if resp.ok and resp.headers.get("content-type", "").startswith("application/json") and "error" not in resp.json(): break
            time.sleep(30 * (attempt + 1))
        else: raise SystemExit("wikidata labels failed")
        r = resp.json(); time.sleep(2)
        for q, e in r.get("entities", {}).items():
            L = e.get("labels", {}); have[q] = next((L[k]["value"] for k in ("en", "mul", "de", "fr", "es", "pt", "it") if k in L), None)
        json.dump(have, open(path, "w"), ensure_ascii=False)
    return have


def year(v):
    m = re.match(r"^(-?)(\d{4})", v or "")
    return None if not m else -int(m.group(2)) if m.group(1) else int(m.group(2))


def main():
    rows = fetch() if "--fetch" in sys.argv or not os.path.exists(RAW) else json.load(open(RAW))
    D = {}
    names_ = labels(sorted({r["d"]["value"].rsplit("/", 1)[1] for r in rows}))
    for r in rows:
        q = r["d"]["value"].rsplit("/", 1)[1]
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["c"]["value"])
        name = names_.get(q) or q
        if not m or re.fullmatch(r"Q\d+", name): continue
        v = lambda k: r.get(k, {}).get("value", "")
        h = float(v("height")) if v("height") else None
        if h is not None and not (2 <= h <= 400): h = None              # (a height in feet or a slip: the tallest is 305 m)
        x = D.setdefault(q, {"name": name, "lon": float(m.group(1)), "lat": float(m.group(2)), "cc": set(), "links": int(v("links")),
                             "h": h, "river": v("river"), "res": v("res"), "year": year(v("opened")) or year(v("inception"))})
        x["cc"].add(v("cc"))
    keep = sorted(D, key=lambda q: (-D[q]["links"], -(D[q]["h"] or 0))); kept = []
    for q in keep:
        x = D[q]
        twin = next((y for y in kept if abs(y["lat"] - x["lat"]) < SAME_KM / 111 and
                     abs(y["lon"] - x["lon"]) * max(0.1, math.cos(math.radians(x["lat"]))) < SAME_KM / 111), None)
        if twin:
            for k in ("h", "river", "res", "year"): twin[k] = twin[k] or x[k]
        else: kept.append(x)
    names = citiescsv.names()
    groups = collections.defaultdict(list)
    for x in kept: groups[sorted(x["cc"])[0]].append(x)
    out = io.StringIO(); w = csv.writer(out, lineterminator="\n")
    out.write("# data/dams.csv -- the world's dams: Wikidata's written about in %d Wikipedias or more, or %d m tall or more (build/dams.py)\n"
              "# [XX] Name: a country, its dams under it, the best known first; height: metres; river: what it dams; reservoir: the lake it makes; opened: the year\n" % (MIN_SITELINKS, TALL_M))
    w.writerow(["name", "lon", "lat", "height", "river", "reservoir", "opened", "wikidata"])
    n = 0
    for cc in sorted(groups, key=lambda c: names.get(c, c).lower()):
        out.write(f"[{cc}] {names.get(cc, cc)}\n")
        for x in sorted(groups[cc], key=lambda x: (-x["links"], -(x["h"] or 0), x["name"])):
            q = next(k for k, y in D.items() if y is x)
            w.writerow([x["name"], round(x["lon"], 3), round(x["lat"], 3), "" if x["h"] is None else round(x["h"]), x["river"], x["res"],
                        "" if x["year"] is None else x["year"], q]); n += 1
    open(OUT, "w", encoding="utf-8").write(out.getvalue())
    top = collections.Counter({cc: len(g) for cc, g in groups.items()})
    print(f"{OUT}: {n} dams in {len(groups)} countries, {os.path.getsize(OUT) / 1024:.0f} kB;", ", ".join(f"{k} {v}" for k, v in top.most_common(15)))


if __name__ == "__main__":
    main()
