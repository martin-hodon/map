"""THE HEIGHT OF THE GROUND (2026-12-04): one global grid of heights, a cell an arc-minute (21,600 x 10,800, int16
metres, rows from the north, cell centres at 90 - (r + .5)/60, -180 + (c + .5)/60; the sea its depth), for outlining
ranges by the ground they stand on (build/gmba.py) and the low ground between them. From the Terrain Tiles on AWS
Open Data (Mapzen/Tilezen "terrarium" PNGs, zoom 7: a pixel ~1.2 km at the equator, finer north; SRTM, GMTED, ETOPO1
and others merged -- see the Tilezen joerd attribution). Each cell takes the tile pixel its centre falls in.

    python3 build/dem.py          # (system python: numpy + PIL) -> raw/dem/dem_1m.i16 (~470 MB), ~10 min

Read it as np.memmap(path, np.int16, "r", shape=(10800, 21600)).
"""
import os, sys, io, math, time, threading, queue, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "raw/dem/dem_1m.i16")
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
Z, ROWS, COLS, THREADS = 7, 10800, 21600, 16
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:6.0f}s]", *a, flush=True)


def tile_lat(y):
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** Z))))


def fetch(x, y):
    for k in range(4):
        try:
            req = urllib.request.Request(URL.format(z=Z, x=x, y=y), headers={"User-Agent": "mapbuild/1.0"})
            data = urllib.request.urlopen(req, timeout=60).read()
            a = np.asarray(Image.open(io.BytesIO(data)).convert("RGB")).astype(np.float64)
            return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        except Exception as e:
            if k == 3:
                raise
            time.sleep(2 + 4 * k)


def place(grid, x, y, e):
    n = 2 ** Z
    lon0, lon1 = x / n * 360 - 180, (x + 1) / n * 360 - 180
    lat0, lat1 = tile_lat(y), tile_lat(y + 1)                     # (top, bottom)
    c0, c1 = math.ceil((lon0 + 180) * 60 - 0.5), math.ceil((lon1 + 180) * 60 - 0.5)
    r0, r1 = math.ceil((90 - lat0) * 60 - 0.5), math.ceil((90 - lat1) * 60 - 0.5)
    r0, r1 = max(r0, 0), min(r1, ROWS)
    if r1 <= r0 or c1 <= c0:
        return
    lon = -180 + (np.arange(c0, c1) + 0.5) / 60
    lat = 90 - (np.arange(r0, r1) + 0.5) / 60
    px = np.clip(((lon + 180) / 360 * n - x) * 256, 0, 255).astype(int)
    my = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    py = np.clip((my - y) * 256, 0, 255).astype(int)
    grid[r0:r1, c0:c1] = np.round(e[np.ix_(py, px)]).clip(-32000, 32000).astype(np.int16)


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    grid = np.memmap(OUT + ".new", np.int16, "w+", shape=(ROWS, COLS))
    todo = queue.Queue()
    for y in range(2 ** Z):
        for x in range(2 ** Z):
            todo.put((x, y))
    total, done, lock, errors = todo.qsize(), [0], threading.Lock(), []

    def work():
        while True:
            try:
                x, y = todo.get_nowait()
            except queue.Empty:
                return
            try:
                e = fetch(x, y)
                with lock:
                    place(grid, x, y, e)
                    done[0] += 1
                    if done[0] % 1000 == 0:
                        log(f"  {done[0]}/{total} tiles")
            except Exception as ex:
                errors.append((x, y, repr(ex)))

    ts = [threading.Thread(target=work) for _ in range(THREADS)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    if errors:
        log(len(errors), "tiles failed:", errors[:5]); sys.exit(1)
    grid.flush(); del grid
    os.replace(OUT + ".new", OUT)
    g = np.memmap(OUT, np.int16, "r", shape=(ROWS, COLS))
    for name, lat, lon in (("Zugspitze", 47.421, 10.985), ("Brocken", 51.80, 10.617), ("Mont Blanc", 45.833, 6.865), ("Dead Sea", 31.5, 35.5)):
        log(f"  {name}: {g[int((90 - lat) * 60), int((lon + 180) * 60)]} m")
    log(OUT, "written")


if __name__ == "__main__":
    main()
