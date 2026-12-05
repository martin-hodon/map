"""THE GROUND'S HEIGHTS, READ (2026-12-04): the grid build/dem.py makes (raw/dem/dem_1m.i16, an arc-minute a cell)
-- a window of it about an outline, the cells within an outline, and cells back to an outline. For build/gmba.py (a
range: its high ground) and build/areas.py (a valley: its floor between the ranges)."""
import os
import numpy as np, shapely

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DEM = os.path.join(ROOT, "raw/dem/dem_1m.i16")
MAX_CELLS = 3e6             # a bigger window read every 2nd (3rd...) cell


def heights():
    """the grid (memory-mapped), or None (build/dem.py not run)"""
    return np.memmap(DEM, np.int16, "r", shape=(10800, 21600)) if os.path.exists(DEM) else None


def window(D, bounds, margin, max_cells=MAX_CELLS):
    """the heights about bounds (lon0, lat0, lon1, lat1) and margin° more -> (E float32, X, Y cell centres, step in
    cells); None across 180°"""
    x0, y0, x1, y1 = bounds
    if x1 - x0 > 180:
        return None
    c0, c1 = max(0, int((x0 - margin + 180) * 60)), min(21600, int((x1 + margin + 180) * 60) + 1)
    r0, r1 = max(0, int((90 - y1 - margin) * 60)), min(10800, int((90 - y0 + margin) * 60) + 1)
    s = max(1, int(np.ceil(((c1 - c0) * (r1 - r0) / max_cells) ** 0.5)))
    E = np.asarray(D[r0:r1:s, c0:c1:s], dtype=np.float32)
    X, Y = np.meshgrid(-180 + (np.arange(c0, c1, s) + 0.5) / 60, 90 - (np.arange(r0, r1, s) + 0.5) / 60)
    return E, X, Y, s


def within(g, X, Y):
    """the cells whose centres g holds"""
    if g is None or g.is_empty:
        return np.zeros(X.shape, bool)
    shapely.prepare(g)
    return shapely.contains_xy(g, X, Y)


def outline(keep, X, Y, s):
    """cells -> their outline: the runs of each row as boxes, joined, the cells' steps rounded off (closed by 1.5 cells,
    opened by 1), simplified"""
    d, boxes = s / 60, []
    for i in range(keep.shape[0]):
        row = np.flatnonzero(np.diff(np.concatenate(([0], keep[i].view(np.int8), [0]))))
        for a, b in zip(row[::2], row[1::2]):
            boxes.append((X[i, a] - d / 2, Y[i, 0] - d / 2, X[i, b - 1] + d / 2, Y[i, 0] + d / 2))
    if not boxes:
        return shapely.Polygon()
    g = shapely.union_all(shapely.box(*np.array(boxes).T))
    g = shapely.buffer(shapely.buffer(g, 1.5 * d, quad_segs=3), -2.5 * d, quad_segs=3)
    g = shapely.buffer(g, 1.0 * d, quad_segs=3)
    return shapely.make_valid(shapely.simplify(g, 0.5 * d))
