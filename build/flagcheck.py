"""THE FLAGS' COLOURS AGAINST THE OFFICIAL ONES (2026-12-07): each flag of data/flags/*.txt drawn beside its official
drawing -- Wikimedia Commons' SVG, found by Wikidata's P41 (flag image) for its ISO code, P94 (coat of arms image) for
`XX-arms` -- and each colour of ours set against the official one under it:

    python3 build/flagcheck.py [CODE ...]                (Pillow; none: every country, state and arms Wikidata has a drawing for)
        [--fetch]   fetch the drawings not yet kept in raw/flags_official/ (one each 8 s; where Commons says 429 -- it
                    does after a few hundred -- its 500 px PNG thumbnail instead, which is served from a cache)
        [--off 3.5] report a colour this far off (ΔE2000) or more

A flag is drawn at 240 x 160 (both stretched to it), and only pixels whose 3 x 3 is one colour in both count: for each
colour of ours (2 %+ of the flag), the official colour most of its pixels have, how many do (share), and how far apart
(ΔE2000). Where the share is low the two are not laid out alike (another version of the flag; Wikidata's pick is now and
then an old one) -- look at the pair: raw/flags_official/png/. Arms are not laid out alike (another drawing of the same
arms): each colour of ours (3 %+) is set against the nearest of the official drawing's (1 %+). Each official colour is
given with the nearest name of data/flags/colors.txt -- the name to write, or a new line there if none is near.
"""
import argparse, collections, json, math, os, re, subprocess, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
KEEP = os.path.join(ROOT, "raw", "flags_official")
UA = {"User-Agent": "map-build/1.0 (flag colour check)"}
W, H = 240, 160


def lab(c):
    def f(u):
        u /= 255; return u / 12.92 if u <= 0.04045 else ((u + 0.055) / 1.055) ** 2.4
    r, g, b = map(f, c); X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047; Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    t = lambda v: v ** (1 / 3) if v > 0.008856 else 7.787 * v + 16 / 116
    return (116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z)))


def de2000(c1, c2):
    """CIEDE2000: about 1 is the least difference an eye sees side by side; under 3 none in a flag"""
    L1, a1, b1 = lab(c1); L2, a2, b2 = lab(c2)
    Cm = (math.hypot(a1, b1) + math.hypot(a2, b2)) / 2; G = 0.5 * (1 - math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)))
    a1p, a2p = a1 * (1 + G), a2 * (1 + G); C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360; h2p = math.degrees(math.atan2(b2, a2p)) % 360
    dh = 0 if C1p * C2p == 0 else (h2p - h1p if abs(h2p - h1p) <= 180 else h2p - h1p - 360 if h2p - h1p > 180 else h2p - h1p + 360)
    dHp = 2 * math.sqrt(C1p * C2p) * math.sin(math.radians(dh / 2)); Lm, Cmp = (L1 + L2) / 2, (C1p + C2p) / 2
    hm = h1p + h2p if C1p * C2p == 0 else ((h1p + h2p) / 2 if abs(h1p - h2p) <= 180 else (h1p + h2p + 360) / 2 if h1p + h2p < 360 else (h1p + h2p - 360) / 2)
    T = 1 - 0.17 * math.cos(math.radians(hm - 30)) + 0.24 * math.cos(math.radians(2 * hm)) + 0.32 * math.cos(math.radians(3 * hm + 6)) - 0.2 * math.cos(math.radians(4 * hm - 63))
    Rc = 2 * math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7)); Rt = -math.sin(math.radians(60 * math.exp(-((hm - 275) / 25) ** 2))) * Rc
    Sl = 1 + 0.015 * (Lm - 50) ** 2 / math.sqrt(20 + (Lm - 50) ** 2); Sc = 1 + 0.045 * Cmp; Sh = 1 + 0.015 * Cmp * T
    return math.sqrt(((L2 - L1) / Sl) ** 2 + ((C2p - C1p) / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * ((C2p - C1p) / Sc) * (dHp / Sh))


def hexrgb(h):
    h = h.lstrip("#"); h = "".join(c * 2 for c in h) if len(h) == 3 else h
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def palette():
    out = {}
    for l in open(os.path.join(ROOT, "data", "flags", "colors.txt"), encoding="utf-8"):
        m = re.match(r"^([a-z][a-z0-9-]*)\s+(#[0-9a-f]{3,6})\b", l.strip(), re.I)
        if m: out[m[1]] = hexrgb(m[2])
    return out


def drawings():
    """{code: Commons URL}: the flags (P41) of countries and states by ISO code, the arms (P94) as CODE-arms"""
    q = """SELECT ?code ?flag ?arms WHERE { { ?i wdt:P297 ?code } UNION { ?i wdt:P300 ?code }
      OPTIONAL { ?i p:P41 ?s . ?s ps:P41 ?flag . FILTER NOT EXISTS { ?s pq:P582 ?e } FILTER NOT EXISTS { ?s wikibase:rank wikibase:DeprecatedRank } }
      OPTIONAL { ?i p:P94 ?t . ?t ps:P94 ?arms . FILTER NOT EXISTS { ?t pq:P582 ?e2 } FILTER NOT EXISTS { ?t wikibase:rank wikibase:DeprecatedRank } } }"""
    req = urllib.request.Request("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}), headers=UA)
    out = {}
    for b in json.load(urllib.request.urlopen(req, timeout=300))["results"]["bindings"]:
        c = b["code"]["value"]
        for k, key in (("flag", c), ("arms", c + "-arms")):
            u = b.get(k, {}).get("value", "")
            if u.lower().endswith(".svg") and (key not in out or "Flag%20of" in u or "Coat%20of%20arms" in u): out[key] = u
    return out


def direct(u):
    """the file on upload.wikimedia.org (its folder from its name's md5): Special:FilePath's redirect is rate-limited sooner"""
    import hashlib
    name = urllib.parse.unquote(u.rsplit("/", 1)[1]).replace(" ", "_"); h = hashlib.md5(name.encode()).hexdigest()
    return f"https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{urllib.parse.quote(name)}"


def fetch(codes, urls):
    os.makedirs(os.path.join(KEEP, "svg"), exist_ok=True)
    for c in codes:
        path = os.path.join(KEEP, "svg", c + ".svg")
        if c not in urls or official(c): continue
        try:                                                    # the SVG; when Commons says 429, its 500 px thumbnail
            data = urllib.request.urlopen(urllib.request.Request(direct(urls[c]), headers=UA), timeout=60).read()
            if re.search(rb"<svg|<\?xml|<!--", data[:400]): open(path, "wb").write(data)
        except urllib.error.HTTPError as e:
            if e.code != 429: print(c, e.code)
            else:
                u = direct(urls[c]); name = u.rsplit("/", 1)[1]
                thumb = u.replace("/commons/", "/commons/thumb/") + f"/500px-{name}.png"
                try:
                    data = urllib.request.urlopen(urllib.request.Request(thumb, headers=UA), timeout=60).read()
                    if data[:4] == b"\x89PNG": open(path[:-4] + ".png", "wb").write(data)
                except Exception as e: print(c, "thumbnail", e); time.sleep(60)
        except Exception as e: print(c, e)
        time.sleep(8)


def official(c):
    """the kept official drawing: the SVG, else the PNG thumbnail"""
    for ext in (".svg", ".png"):
        p = os.path.join(KEEP, "svg", c + ext)
        if os.path.exists(p): return p
    return None


def ours(codes, out):
    """our SVGs, by flags.js (node)"""
    js = """const fs=require('fs'),F=require(process.argv[1]+'/flags.js');
    const lib=F.library(F.FILES.map(f=>fs.readFileSync(process.argv[1]+'/data/flags/'+f+'.txt','utf8')).join('\\n'));
    for(const c of process.argv.slice(3)) if(lib.has(c)) fs.writeFileSync(process.argv[2]+'/'+c+'.svg',lib.svg(c,{outline:'none'}));"""
    os.makedirs(out, exist_ok=True)
    subprocess.run(["node", "-e", js, ROOT, out, *codes], check=True)


def raster(svg, png, size, bg):
    if svg.endswith(".png"):                                    # a thumbnail: scaled as rsvg-convert would, over bg
        im = Image.open(svg).convert("RGBA"); w, h = im.size
        sz = (int(size[1]), int(size[3])) if size[0] == "-w" else (round(w * int(size[1]) / h), int(size[1]))
        back = Image.new("RGBA", sz, bg); back.alpha_composite(im.resize(sz, Image.LANCZOS))
        back = back.convert("RGB"); back.save(png); return back
    subprocess.run(["rsvg-convert", *size, "-b", bg, svg, "-o", png], check=True, capture_output=True)
    return Image.open(png).convert("RGB")


def flag_rows(c, mine, theirs, png):
    A, B = raster(mine, png + ".ours.png", ["-w", str(W), "-h", str(H)], "white"), raster(theirs, png + ".official.png", ["-w", str(W), "-h", str(H)], "white")
    solid = lambda im: (im.filter(ImageFilter.MinFilter(3)).load(), im.filter(ImageFilter.MaxFilter(3)).load())
    (amn, amx), (bmn, bmx), pa, pb = solid(A), solid(B), A.load(), B.load()
    by = collections.defaultdict(collections.Counter)
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            if amn[x, y] == amx[x, y] and bmn[x, y] == bmx[x, y]: by[pa[x, y]][pb[x, y]] += 1
    rows = []
    for col, cnt in sorted(by.items(), key=lambda kv: -sum(kv[1].values())):
        n = sum(cnt.values())
        if n < 0.02 * W * H: continue
        top, k = cnt.most_common(1)[0]
        rows.append(dict(ours=col, official=top, share=k / n, de=de2000(col, top)))
    return rows


def arms_rows(c, mine, theirs, png):
    def hist(svg, p):
        im = raster(svg, p, ["-h", "300"], "#7f7f7f"); g = collections.Counter()
        for k in im.getdata():
            if k != (127, 127, 127): g[tuple(round(v / 17) * 17 for v in k)] += 1
        n = sum(g.values()) or 1
        return {k: v / n for k, v in g.items()}
    A, B = hist(mine, png + ".ours.png"), hist(theirs, png + ".official.png")
    offc = [k for k, v in B.items() if v >= 0.01] or list(B)
    rows = []
    for k, v in sorted(A.items(), key=lambda kv: -kv[1]):
        if v < 0.03: continue
        best = min(offc, key=lambda o: de2000(k, o)); rows.append(dict(ours=k, official=best, share=1, de=de2000(k, best)))
    return rows


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("codes", nargs="*"); ap.add_argument("--fetch", action="store_true"); ap.add_argument("--off", type=float, default=3.5)
    a = ap.parse_args()
    urls_path = os.path.join(KEEP, "urls.json")
    if a.fetch or not os.path.exists(urls_path):
        os.makedirs(KEEP, exist_ok=True); json.dump(drawings(), open(urls_path, "w"), indent=0)
    urls = json.load(open(urls_path))
    codes = a.codes or sorted(urls)
    if a.fetch: fetch(codes, urls)
    have = [c for c in codes if official(c)]
    tmp = os.path.join(KEEP, "ours"); ours(have, tmp); os.makedirs(os.path.join(KEEP, "png"), exist_ok=True)
    pal = palette(); near = lambda c: min(pal, key=lambda k: de2000(pal[k], c))
    hx = lambda c: "#%02x%02x%02x" % c
    n_off = 0
    for c in have:
        mine = os.path.join(tmp, c + ".svg")
        if not os.path.exists(mine): continue
        try: rows = (arms_rows if c.endswith("-arms") else flag_rows)(c, mine, official(c), os.path.join(KEEP, "png", c))
        except subprocess.CalledProcessError: print(c, "not drawn"); continue
        for r in rows:
            if r["de"] < a.off: continue
            n_off += 1; k = near(r["official"])
            lay = "" if r["share"] >= 0.85 else f"  (only {r['share']:.0%} alike: another layout? look)"
            print(f"{c:<12} ours {hx(r['ours'])}  official {hx(r['official'])}  ΔE {r['de']:.1f}  -> {k} ({de2000(pal[k], r['official']):.1f}){lay}")
    print(f"{len(have)} checked ({len(codes) - len(have)} without a drawing kept: --fetch), {n_off} colours {a.off}+ off")


if __name__ == "__main__":
    main()
