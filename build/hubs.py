"""CITIES BY AIRPORTS AND PORTS (2026-11-30) -> data/hubs.csv: for the rankings' cities (js/ranks.js, "by air
passengers" / "by container port"), each city of data/cities.csv with its airports' passengers a year and its container
port's TEU a year -- only the map's cities: an airport or port with none of them is left out.

    .venv/bin/python build/hubs.py

AIRPORTS: data/airports.csv (build/points.py: Wikidata's passengers, P3872, each its own latest year). An airport is
a city's when its `city` names one of the country's cities within NAME_KM (Narita's "Narita" -- not Tokyo: as named),
else the most populous of the country's cities within NEAR_KM (Spata-Artemida's: Athens; Santa Ana's, Orange County: Los Angeles). A city's passengers are its
airports' summed; its year, their latest.

PORTS: the world's busiest container ports, their TEU in 2024 (Wikipedia, "List of busiest container ports", its table
of 2024 from Lloyd's List's One Hundred Container Ports 2025 -- fetched 2026-11-30, raw/ports/busiest.json), each given
to the map's city it serves by hand below (PORTS): Jebel Ali Dubai's, Tanjung Priok Jakarta's -- a port whose own town is
none of the map's, its metropolis's (Long Beach Los Angeles's, Oakland San Francisco's, Port Klang Kuala Lumpur's,
Jawaharlal Nehru Mumbai's) or the nearest city's (Laem Chabang Pattaya's, Mundra Gandhidham's, Felixstowe Ipswich's);
a city with two of them sums them (Los Angeles, Ho Chi Minh City)."""
import csv, math, os, re, sys, unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citiescsv

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "data", "hubs.csv")
NAME_KM, NEAR_KM = 80, 60
PORT_YEAR = 2024
# the port (as Wikipedia's table names it), the map's city it is (name, or name [CC] / [CC-SS] where alike), its TEU
# in thousands, 2024
PORTS = [
    ("Shanghai", "Shanghai", 51506), ("Singapore", "Singapore", 41124), ("Ningbo-Zhoushan", "Ningbo", 39308),
    ("Shenzhen", "Shenzhen", 33380), ("Qingdao", "Qingdao", 30870), ("Guangzhou", "Guangzhou", 26070),
    ("Busan", "Busan", 24402), ("Tianjin", "Tianjin", 23290), ("Jebel Ali", "Dubai", 15536),
    ("Port Klang", "Kuala Lumpur", 14645), ("Rotterdam", "Rotterdam", 13820), ("Hong Kong", "Hong Kong", 13668),
    ("Antwerp", "Antwerp", 13532), ("Xiamen", "Xiamen", 12255), ("Tanjung Pelepas", "Johor Bahru", 12253),
    ("Los Angeles", "Los Angeles", 10297), ("Tanger-Med", "Tangier", 10241), ("Taicang", "Suzhou [CN-JS]", 9670),
    ("Long Beach", "Los Angeles", 9650), ("Laem Chabang", "Pattaya", 9555), ("Kaohsiung", "Kaohsiung", 9228),
    ("Ho Chi Minh City", "Ho Chi Minh City", 9158), ("Beibu Gulf", "Qinzhou", 9020),
    ("New York / New Jersey", "New York", 8698), ("Mundra", "Gandhidham", 8217), ("Tanjung Priok", "Jakarta", 7827),
    ("Hamburg", "Hamburg", 7800), ("Colombo", "Colombo", 7780), ("Haiphong", "Haiphong", 7151),
    ("Cai Mep", "Ho Chi Minh City", 7083), ("Jawaharlal Nehru", "Mumbai", 7053), ("Rizhao", "Rizhao", 6710),
    ("Lianyungang", "Lianyungang", 6691), ("Yingkou", "Yingkou", 5560), ("Jeddah", "Jeddah", 5586),
    ("Savannah", "Savannah", 5546), ("Manila", "Manila", 5503), ("Santos", "Santos", 5485),
    ("Valencia", "Valencia [ES]", 5476), ("Abu Dhabi", "Abu Dhabi", 5421), ("Dalian", "Dalian", 5400),
    ("Colón", "Colón", 5395), ("Yantai", "Yantai", 5090), ("Piraeus", "Piraeus", 4792),
    ("Algeciras", "Algeciras", 4713), ("Tokyo", "Tokyo", 4701), ("Port Said", "Port Said", 4438),
    ("Bremen", "Bremerhaven", 4445), ("Tanjung Perak", "Surabaya", 4300), ("Houston", "Houston", 4140),
    ("Dongguan", "Dongguan", 4018), ("Balboa", "Panama City", 4014), ("Gioia Tauro", "Reggio Calabria", 3941),
    ("Salalah", "Salalah", 3790), ("Yokohama", "Yokohama", 2718), ("Felixstowe", "Ipswich", 2675),
    ("Kobe", "Kobe", 2177), ("Nagoya", "Nagoya", 2155), ("HAROPA", "Le Havre", 2132), ("Keelung", "Keelung", 2070),
    ("Oakland", "San Francisco", 2043), ("Osaka", "Osaka", 2009), ("Virginia", "Norfolk", 1982),
    ("Melbourne", "Melbourne", 1910), ("Barcelona", "Barcelona", 1883), ("Charleston", "Charleston [US-SC]", 1864),
    ("Khor Fakkan", "Sharjah", 1819), ("Tacoma", "Tacoma", 1798), ("Seattle", "Seattle", 1776),
    ("Durban", "Durban", 1717),
]


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[1], a[0], b[1], b[0]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def city_of(cities, a):
    at = (float(a["lon"]), float(a["lat"]))
    mine = [(c, km(at, c["at"])) for c in cities if c["country"] == a["country"]]
    names = {norm(p) for p in re.split(r"[/,;()]| - |-", a["city"]) if p.strip()} | {norm(a["city"])}
    named = [(c, d) for c, d in mine if d <= NAME_KM and names & c["keys"]]
    if named: return min(named, key=lambda x: x[1])[0]
    near = [(c, d) for c, d in mine if d <= NEAR_KM]
    return max(near, key=lambda x: x[0]["pop"])[0] if near else None


def main():
    rows = citiescsv.read()
    cities = []
    for r in rows:
        r["at"] = (float(r["lon"]), float(r["lat"])); r["pop"] = int(r["population"] or 0)
        r["keys"] = {norm(r["name"])} | {norm(x) for x in (r.get("aka") or "").split(" / ") if x} | ({norm(r["name_local"])} if r["name_local"] else set())
        cities.append(r)
    hub = {}
    def put(c):
        return hub.setdefault(c["wikidata"], {"c": c, "pax": 0, "pax_year": "", "airports": [], "teu": 0, "ports": []})
    lost = []
    with open(os.path.join(ROOT, "data", "airports.csv"), encoding="utf-8") as f:
        for a in csv.DictReader(f):
            if not a["passengers"]: continue
            c = city_of(cities, a)
            if not c: lost.append(f'{a["iata"]} {a["city"]} ({a["country"]}, {int(a["passengers"]) // 1000}k)'); continue
            h = put(c); h["pax"] += int(a["passengers"]); h["airports"].append(a["iata"] or a["name"])
            h["pax_year"] = max(h["pax_year"], a["passengers_year"])
    missing = []
    for port, name, teu in PORTS:
        m = re.match(r"(.*?)(?: \[([A-Z]{2})(?:-(\w+))?\])?$", name)
        n, cc, ss = m.group(1), m.group(2), m.group(3)
        hits = [c for c in cities if norm(n) in c["keys"] and (not cc or c["country"] == cc) and (not ss or c["region"] == f"{cc}-{ss}")]
        if not hits: missing.append(f"{port} ({name})"); continue
        c = max(hits, key=lambda c: c["pop"])
        h = put(c); h["teu"] += teu * 1000; h["ports"].append(port)
    out = sorted(hub.values(), key=lambda h: -(h["pax"] + h["teu"]))
    with open(OUT, "w", encoding="utf-8", newline="") as f:
        f.write("# data/hubs.csv -- the map's cities by their airports and container ports (build/hubs.py writes it): passengers a year\n"
                "# (data/airports.csv summed, the latest of their years), TEU a year (busiest container ports, %d)\n" % PORT_YEAR)
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["wikidata", "city", "country", "passengers", "passengers_year", "airports", "teu", "ports"])
        for h in out:
            w.writerow([h["c"]["wikidata"], h["c"]["name"], h["c"]["country"], h["pax"] or "", h["pax_year"] if h["pax"] else "",
                        " ".join(h["airports"]), h["teu"] or "", "; ".join(h["ports"])])
    print(f"{len(out)} cities: {sum(1 for h in out if h['pax'])} with airports, {sum(1 for h in out if h['teu'])} with ports -> {OUT}")
    print(f"airports with no city of the map ({len(lost)}):", "; ".join(lost[:60]))
    print(f"ports with no city of the map ({len(missing)}):", "; ".join(missing))


if __name__ == "__main__":
    main()
