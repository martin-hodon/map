// view.js -- the frame: which copy of a layer to draw from, the R-trees and what of the globe is in view, drawMap
// (split out of index.html's one script, 2026-11-09: split.js in the session's scratchpad; the names are the script's own)
import { S } from "./state.js";
import { palette, tone, geoColour, regionShades, shade, GEO, mode, densityColour, bioLayer, rankLanguages, bioColour } from "./style.js";
import { $, canvas, ctx, css, trees, points, on, HOW, dark } from "./state.js";
import { COPIES, RING, POLY, geoAt, traceAll, traceArcs, Map0, coastAt, B0, syncProj, viewNow } from "./geom.js";
import { W, painter, projParams, treeOfRows, treeOfPoints, queryTree } from "./wasm.js";
import { rowsOf, rowCosts } from "./geom.js";
import { histOn, histLines, pxKm } from "./history.js";
import { bioLabels, histLabels, unitLabels, areaLabels, cityDots, cityLabels, setsShown, setAreas, setDots, setLabels, setAreaNames, pointLabels, riverLabels, shown, SIZE, natural, LINE_TIERS, ROAD_TIERS, visible } from "./labels.js";
import { loads, wanted } from "./data.js";
import { groupsOn, drawGroups, game, bareGame, drawBare } from "./groups.js";
import { drawWars } from "./wars.js";
import { drawVoyages } from "./voyages.js";
import { drawCurrents, currentLabels } from "./currents.js";
import { rankMap, rampColour } from "./ranks.js";
import { SHAPES, whereGeom, outline, keepGameBase, gameLabels, drawGame } from "./game.js";
import { drawPlates, plateLabels } from "./plates.js";
import { cityShown, clipOut, cityAreas, cityLines, cityStations, cityNames } from "./city.js";
import { redraw } from "./data.js";
import { drawScale, showCopy } from "./scale.js";
import { drawSlices, drawZoneUnits, zoneLabels, Z as ZN } from "./zones.js";
import { drawParks, parkNames, PARK_ZOOM } from "./parks.js";

export function pick(moving = false) {
  let i = 0;
  while (i + 1 < COPIES.length && COPIES[i + 1].km <= (moving ? 2.5 : 1.25) * pxKm()) i++;
  return i;
}
// ---- the R-trees: every piece by its box (a piece over the antimeridian by two) ---------------------------------
// (from the points: an edge's bulge over a straight line is within the view's margin; a ring all the way round the
//  globe has the pole in it)
export function tree(feats) {
  if (W && feats.length) {                                          // (in the module, when it has the rows: a list of one object, in its order)
    const o = feats[0].o, g = geoAt(o, 0);
    if (g.wid && feats.length <= o.n && feats.every((f, i) => f.o === o && f.i === i)) return treeOfRows(g, feats.length);
  }
  const items = [];
  feats.forEach((f, i) => {
    const g = geoAt(f.o, 0), T = g.T, xy = T?.xy;
    let w = 999, s = 999, e = -999, n = -999;
    for (let j = g.start[f.i], end = g.start[f.i + 1]; j < end; j++) {
      const a = g.refs[j];
      if (a === RING) { if (f.o.kind !== "polygon") { items.push({ minX: w, minY: s, maxX: e, maxY: n, i }); w = s = 999; e = n = -999; } continue; }
      if (a === POLY) { if (e - w >= 359) { if (s + n > 0) n = 90; else s = -90; } items.push({ minX: w, minY: s, maxX: e, maxY: n, i }); w = s = 999; e = n = -999; continue; }
      const r = a < 0 ? ~a : a;
      for (let k = 2 * T.at[r], x = 2 * T.at[r + 1]; k < x; k += 2) { const u = xy[k], v = xy[k + 1]; if (u < w) w = u; if (u > e) e = u; if (v < s) s = v; if (v > n) n = v; }
    }
  });
  const t = new RBush(); t.load(items); return t;
}
export function pointTree(set) {
  if (W && set) return treeOfPoints(set.features.flatMap((f) => f.geometry.coordinates));
  const t = new RBush();
  if (set) t.load(set.features.map((f, i) => { const [x, y] = f.geometry.coordinates; return { minX: x, minY: y, maxX: x, maxY: y, i }; }));
  return t;
}
export function query(t, boxes) {
  if (!t) return [];                                                // (a layer still loading: nothing of it yet)
  if (t.wid) return queryTree(t, boxes);
  const s = new Set();
  for (const [w, so, e, n] of boxes) for (const it of t.search({ minX: w, minY: so, maxX: e, maxY: n })) s.add(it.i);
  return [...s].sort((a, b) => a - b);
}
// what of the globe is in view, as longitude/latitude boxes (the screen sampled on a grid and turned back)
export function viewBoxes() {
  const lon = [], lat = [], nx = 24, ny = 16;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
    const x = i * S.W / nx, y = j * S.H / ny, p = S.proj.invert([x, y]);
    if (!p || !isFinite(p[0]) || !isFinite(p[1]) || !visible(p)) continue;
    const q = S.proj(p);
    if (!q || Math.hypot(q[0] - x, q[1] - y) > 2) continue;
    lon.push(p[0]); lat.push(p[1]);
  }
  if (lon.length < 4) return [[-180, -90, 180, 90]];
  const pad = Math.max(1, 30 * pxKm() / 111);
  let s = Math.max(-90, Math.min(...lat) - pad), n = Math.min(90, Math.max(...lat) + pad);
  let full = false;
  for (const pole of [90, -90]) {                                   // (a pole in view: all longitudes)
    const q = S.proj([0, pole]);
    if (q && visible([0, pole]) && q[0] >= 0 && q[0] <= S.W && q[1] >= 0 && q[1] <= S.H) { full = true; if (pole > 0) n = 90; else s = -90; }
  }
  lon.sort((a, b) => a - b);
  let gap = lon[0] + 360 - lon[lon.length - 1], at = lon.length - 1;           // (the widest stretch of longitude not seen)
  for (let i = 1; i < lon.length; i++) if (lon[i] - lon[i - 1] > gap) { gap = lon[i] - lon[i - 1]; at = i - 1; }
  if (full || gap < 3 * pad) return [[-180, s, 180, n]];
  const w = lon[(at + 1) % lon.length] - pad, e = lon[at] + pad;
  if (w <= e && w >= -180 && e <= 180) return [[w, s, e, n]];
  const W0 = ((w + 540) % 360) - 180, E0 = ((e + 540) % 360) - 180;
  return W0 <= E0 ? [[W0, s, E0, n]] : [[W0, s, 180, n], [-180, s, E0, n]];
}
// ---- drawing -------------------------------------------------------------------------------------------------------
export const draw = (fast = false) => drawMap(fast);
canvas.addEventListener("painters-lost", () => draw());            // (wasm.js: the workers gone, the map drawn here instead)
// THE FRAME: drawMap writes down what is to be painted, in order -- fills and strokes of rows (ops), and steps drawn here
// (main: the sphere, a selection, a clip) -- then the painters (paint.js) paint the ops in parallel and the bitmaps are
// stacked, or, with no painters, the ops are run here one after the other; the labels and the points come on top
// (after). The one-thread way and the painted way give the same pixels.
// (a nesting level's shade -- style.js SHADES steps: the whole as it is, a part darker, a part of a part lighter again)
const DEPTH_SHADE = [0, 3, 2, 3, 2];
let depthsOf = null, depths = null;
function areaDepths(A) {                                            // each area's depth in its `part_of` chain, by name
  if (depthsOf === A) return depths;
  const named = new Map(A.map((f) => [f.properties.name, f.properties.part_of]));
  depths = A.map((f) => { let d = 0, n = f.properties.part_of; const seen = new Set(); while (n && !seen.has(n) && d < 6) { seen.add(n); d++; n = named.get(n); } return d; });
  depthsOf = A; return depths;
}
export function drawMap(fast) {
  const t0 = performance.now();
  if (S.proj) { syncProj(); drawScale(); }
  document.body.classList.toggle("bare", bareGame());
  const lv = S.src ? pick(fast) : 0;
  if (S.src && bareGame()) {                                     // (drawn at once, here: told as a frame -- ui.js's pinch steps wait on it)
    ctx.clearRect(0, 0, S.W, S.H); ctx.lineJoin = "miter"; const r = drawBare(lv);
    canvas.dispatchEvent(new CustomEvent("drawn", { detail: { ms: performance.now() - t0, zoom: S.zoom, fast, bare: true } })); return r;
  }
  const F = { fast, lv, t0, ops: [], proj: projParams, W: S.W, H: S.H, dpr: S.dpr, done: compose };
  const main = (fn) => F.ops.push({ main: fn });
  const paint = (feats, ids, fill, color, width) => {
    if (!ids.length) return;
    F.ops.push({ feats, ids, lv, fill, color, width, alpha: ctx.globalAlpha, dash: ctx.getLineDash() });
  };
  const stroke = (feats, ids, color, width) => paint(feats, ids, false, color, width);
  const fillAll = (feats, ids, color) => paint(feats, ids, true, color, 0);
  const only = S.src && game.open && game.where?.kind === "country" ? whereGeom(lv) : null;   // (a country's game: that country alone, no globe round it)
  if (only) main(() => { ctx.save(); ctx.beginPath(); outline(only, lv); ctx.clip(); });
  main(() => { ctx.beginPath(); S.path({ type: "Sphere" }); ctx.fillStyle = css("--sea"); ctx.fill(); });
  if (!S.src) return compose(F);
  const L = Map0, boxes = viewBoxes(), dk = dark();
  const v = (k) => query(trees[k], boxes);
  const m = mode(), geo = m === "geographical", political = m === "political", rk = rankMap(), tz = m === "timezones" && !rk;
  const themed = (m === "language" || m === "density") && !rk;     // (a ranking shown: its colours the only ones)
  const rankFill = (alpha) => {                                    // (ranks.js: what the list ranks, in its shades)
    ctx.globalAlpha = alpha;
    for (const part of [...(rk.more || []).filter((m) => m.layer === "countries"), rk, ...(rk.more || []).filter((m) => m.layer !== "countries")]) {   // (a country whole under the states)
      const F = L[part.layer], seen = new Set(v(part.layer));      // (the largest first: a gulf over its sea)
      for (let s = 6; s >= 0; s--) fillAll(F, part.by[s].filter((i) => seen.has(i) && F[i].has(lv)), rampColour(s));
    }
    ctx.globalAlpha = 1;
  };
  const themeFill = (name) => {                                     // countries, then the states over them, by language or density
    const F = L[name], by = {};
    if (m === "language" && !Object.keys(S.langColour).length) rankLanguages();
    for (const i of v(name)) {
      const p = F[i].properties; if (!F[i].has(lv)) continue;
      const c = m === "language" ? (p.language ? tone(S.langColour[p.language] || "#d8d8d8") : null) : (p.density != null ? tone(densityColour(p.density), true) : null);
      if (c) (by[c] ??= []).push(i);
    }
    for (const c in by) fillAll(F, by[c], c);
  };
  const geoFill = (mask) => {                                      // the areas of one side of the coast, by kind, the bigger first
    // (a range's parts -- GMBA's sub-ranges, PARTS -- inside it: drawn after it, a shade off its colour by depth, outlined,
    //  so the Western Carpathians show within the Carpathians and the Tatras within them)
    const by = {}, dep = areaDepths(L.areas), lines = {};
    for (const i of v("areas")) { const p = L.areas[i].properties; if (p.mask === mask && GEO[p.kind] && L.areas[i].has(lv)) (by[`${dep[i]}|${p.kind}`] ??= []).push(i); }
    const top = (k) => k === "mountains" ? 2 : k === "foothills" ? 1 : 0;   // (the ranges over the plateaus and plains they rise from)
    const rk = (ids) => Math.min(...ids.map((i) => L.areas[i].properties.rank ?? 9));
    const order = Object.keys(by).map((k) => [k, +k.split("|")[0], k.split("|")[1]])
      .sort((a, b) => a[1] - b[1] || top(a[2]) - top(b[2]) || rk(by[a[0]]) - rk(by[b[0]]));
    for (const [k, d, kind] of order) {
      const ids = by[k].sort((i, j) => (L.areas[i].properties.rank ?? 9) - (L.areas[j].properties.rank ?? 9));
      fillAll(L.areas, ids, shade(geoColour(kind), DEPTH_SHADE[Math.min(d, DEPTH_SHADE.length - 1)]));
      if (d > 0) (lines[shade(geoColour(kind), 5)] ??= []).push(...ids);
    }
    for (const c in lines) stroke(L.areas, lines[c], c, 0.6);
  };
  if (geo && on("areas")) geoFill("water");
  if (rk?.mask === "water") rankFill(dk ? 0.85 : 1);
  if (S.sel && S.sel.cat === "area" && S.sel.mask === "water") main(() => highlight(S.sel));   // (a sea under the land: it has no holes for its islands)
  if (tz) main(() => drawSlices(ctx, S.path));                      // (the time zones' map: the sea in the hours' slices -- zones.js)
  if (on("land")) fillAll(L.land, v("land"), css("--land"));
  const pal = groupsOn("countries") || rk ? null : palette();   // (countries put into groups: only the groups coloured)
  const B = m === "bio" && S.src.bio ? B0 : null, bl = bioLayer();
  if (B) {                                                          // (the land by realm, biome or ecoregion; paler under groups)
    const by = {}; for (const i of v(bl)) { const f = B[bl][i]; if (f.has(lv)) (by[bioColour(f.properties)] ??= []).push(i); }
    ctx.globalAlpha = groupsOn(bl) ? 0.35 : 1; for (const c in by) fillAll(B[bl], by[c], c); ctx.globalAlpha = 1;
  }
  const Hl = m === "history" && S.src.hist ? histLines(lv) : null;
  if (Hl) {                                                         // (the day's country-periods; a dependency paler, in its ruler's colour)
    const now = histOn(), hp = palette(), by = {};
    for (const i of v("hregions")) { const pi = now.of[i]; if (pi < 0 || !S.H0.regions[i].has(lv)) continue; const p = S.H0.periods[pi];
      (by[`${now.colour.get(p.state) % hp.length}|${p.status === "culture" ? 2 : p.owner != null ? 1 : 0}`] ??= []).push(i); }
    for (const k in by) { const [c, dep] = k.split("|"); ctx.globalAlpha = [1, 0.55, 0.3][dep]; fillAll(S.H0.regions, by[k], hp[c]); }
    ctx.globalAlpha = 1;
  }
  if (political && on("countries") && pal) { const by = {}; for (const i of v("countries")) { const f = L.countries[i]; if (f.has(lv)) (by[f.properties.color % pal.length] ??= []).push(i); }
    for (const c in by) fillAll(L.countries, by[c], pal[c]);
    if (on("regions")) {                                            // (the states over them, in shades of their country's colour)
      const R = L.regions, sh = regionShades(), cls = new Map(L.countries.map((f) => [f.properties.iso, f.properties.color])), rby = {};
      for (const i of v("regions")) { const f = R[i], c = cls.get(f.properties.country); if (c != null && f.has(lv)) (rby[shade(pal[c % pal.length], sh[i])] ??= []).push(i); }
      for (const c in rby) fillAll(R, rby[c], c);
    } }
  if (themed) { themeFill("countries"); if (on("regions")) themeFill("regions"); }
  if (tz && ZN.ready) drawZoneUnits(L, v, fillAll, lv);              // (the land in its zone's colour, a half hour striped)
  if (rk?.unit) rankFill(dk ? 0.9 : 1);
  if (geo && on("areas")) geoFill("land");
  if (rk?.mask === "land") rankFill(0.85);
  drawGroups(L, B, v, fillAll);
  if (S.sel && S.sel.mask === "land") main(() => highlight(S.sel));
  if (on("land")) { fillAll(L.lakes, v("lakes"), css("--sea")); const c = coastAt(lv); stroke(c.lines, query(c.tree, boxes), css("--line"), 0.6); }
  // (a city's detail map, zoomed in close on it -- city.js: not in a game, nor on the historical or biogeographic map)
  const C = !game.open && m !== "history" && m !== "bio" && !rk ? cityShown(fast, redraw) : null;
  if (C) cityAreas(C, boxes, fillAll, stroke, fast);
  // (the national parks as areas, with the monuments: those more than a few pixels across -- parks.js)
  if (on("monuments") && S.zoom >= PARK_ZOOM && !loads.parks && !fast) wanted();   // (their file: once one could be drawn, the map at rest)
  const bigParks = on("monuments") && L.parks.length && !game.open && !C ? drawParks(v, fillAll, stroke, lv) : new Set();
  if (S.sel && S.sel.mask !== "land" && !(S.sel.cat === "area" && S.sel.mask === "water")) main(() => highlight(S.sel));
  if (B) {                                                          // (the outlines of the level shown, and the realms' over them)
    if (bl !== "realms") stroke(B[bl], v(bl), dk ? "#00000088" : "#ffffffaa", bl === "ecoregions" ? 0.5 : 0.7);
    stroke(B.realms, v("realms"), dk ? "#e8e8e8aa" : "#4a4a4aaa", 1.1);
  }
  if (Hl) {                                                         // (the day's land borders: an approximate one blurred -- wide and faint
    const ink = dk ? "#b9c2cb" : "#55606b";                   // under a thin line --, one to land no state held dashed)
    const arcs = (lists, color, width) => { const all = Int32Array.from(lists.flat()); if (all.length) F.ops.push({ T: Hl.T, arcs: all, fill: false, color, width, alpha: ctx.globalAlpha, dash: ctx.getLineDash() }); };
    ctx.globalAlpha = 0.18; arcs([Hl.rough, Hl.roughOpen], ink, 4); ctx.globalAlpha = 0.6; arcs([Hl.rough], ink, 0.6); ctx.globalAlpha = 1;
    arcs([Hl.fixed], ink, 0.8);
    ctx.globalAlpha = 0.7; arcs([Hl.partly], ink, 0.7); ctx.globalAlpha = 1;
    ctx.setLineDash([3, 3]); arcs([Hl.open], ink, 0.6); ctx.setLineDash([]);
    if (on("regions") && !fast) arcs([Hl.inner], dk ? "#6a7580" : "#a8b0b8", 0.4);   // (a province's border within its state: as a modern state's)
  }
  const gu = game.open && game.units && SHAPES.has(game.style) ? game.units.layer : null;   // (a countries' game: their borders, whatever the layers)
  if (((political || themed || tz) && on("regions") && !fast) || gu === "regions" || rk?.layer === "regions") stroke(L.rb, v("rb"), dk ? "#6a7580" : "#a8b0b8", 0.4);
  if (((political || themed || tz) && on("countries")) || gu || rk?.unit) stroke(L.cb, v("cb"), dk ? "#b9c2cb" : "#55606b", 0.8);
  // (the map's own rivers, roads, railways: not in the city's window -- clipped out; and not at all while the map moves
  //  over a city, which keeps its frames to the painters' chunks: a clip is a main-thread step, a cut between chunks)
  const nets = !(C && fast);
  if (C && nets) main(() => clipOut(C));
  if (on("rivers") && L.rivers.length) {                           // (rivers even in a moving frame over a city, unclipped: thin, cheap, and
                                                                  //  a river that vanished while the map moved looked broken -- 2026-11-22)
    const min = S.zoom < 1.5 ? 600 : S.zoom < 3 ? 250 : S.zoom < 6 ? 100 : 0;    // (the long rivers first, the rest closer in)
    // (three LEVELS, three widths -- build/riverlevels.py: 1 the great rivers into the sea, over 2,000 km; 2 over 500 km into
    //  the sea or a great river's longest tributaries; 3 the rest. Levels 1 and 2 at every zoom, the rest by length)
    const ids = v("rivers"), lvl = (i) => L.rivers[i].properties.lvl || 3, col = dk ? "#4d86b3" : "#5b95c7";
    stroke(L.rivers, ids.filter((i) => lvl(i) === 3 && (L.rivers[i].properties.river_km || 0) >= min), col, 0.7);
    stroke(L.rivers, ids.filter((i) => lvl(i) === 2), col, 1.25);
    stroke(L.rivers, ids.filter((i) => lvl(i) === 1), col, 2);
  }
  if (rk?.lines) { const seen = new Set(v("rivers")); rk.by.forEach((ids, s) => stroke(L.rivers, ids.filter((i) => seen.has(i)), rampColour(s), 1.2 + 0.45 * s)); }
  // the main lines by tier (LINE_TIERS): none from afar, the main roads first, the rest closer in; a railway dashed, a pipeline dotted
  const tiered = (feats, ids) => ids.filter((i) => S.zoom >= LINE_TIERS[(feats[i].properties.tier || 3) - 1]);
  const lw = Math.min(1, 0.35 + 0.2 * Math.log2(S.zoom + 1));      // (thinner the farther out: a continent's roads are many)
  const G = game.open;                                            // (the game: no names but the cities named, nothing to go by but the map)
  if (nets && on("pipelines") && L.pipelines.length && !G) { ctx.setLineDash([1.5, 2.5]); stroke(L.pipelines, tiered(L.pipelines, v("pipelines")), dk ? "#b58b5a" : "#8a5a2b", lw); ctx.setLineDash([]); }
  if (nets && on("railways") && L.railways.length && !G) { ctx.setLineDash([4, 2]); stroke(L.railways, tiered(L.railways, v("railways")), dk ? "#c8ccd2" : "#4a4f57", 0.9 * lw); ctx.setLineDash([]); }
  if (on("motorways") && S.zoom >= ROAD_TIERS[0] && !loads.roads && !fast) wanted();   // (their file: only once they would be drawn -- and the map at rest: read mid-pinch it held the frames up for seconds)
  if (nets && on("motorways") && L.roads.length && !G) stroke(L.roads, v("roads").filter((i) => S.zoom >= ROAD_TIERS[L.roads[i].properties.tier - 1]), dk ? "#c9b45c" : "#b48c0a", 0.7 * lw);   // (under the motorways, thinner and yellow)
  if (nets && on("motorways") && L.motorways.length && !G) stroke(L.motorways, tiered(L.motorways, v("motorways")), dk ? "#e0914a" : "#d9731f", 1.1 * lw);
  if (C) { if (nets) main(() => ctx.restore()); cityLines(C, boxes, stroke, fast); }
  if (on("currents") && !G) main(() => drawCurrents(S.sel?.cat === "current" ? S.sel.current : null));   // (the ocean currents: currents.js)
  if (on("plates") && !G) main(drawPlates);                        // (the tectonic plates' boundaries: over the lines, under a chosen one)
  if (S.sel && (S.sel.cat === "river" || S.sel.cat === "line")) main(() => { ctx.beginPath(); S.path(S.sel.geom); ctx.strokeStyle = css("--hi"); ctx.lineWidth = 2.5; ctx.stroke(); });
  if (only) main(() => ctx.restore());
  F.after = () => {
  if (G && !fast) keepGameBase();                                // (the map under the game: a guess repaints only what lies on it)
  if (G) drawGame(fast);
  // (a moving map keeps its icons; its names too while it is dragged -- not while it zooms, where they would be laid out anew
  //  at every step; the labels cost a few ms of the frame, less than the painters leave the thread idle for)
  const names = !fast || !!S.drag;
  const placed = [];                                            // (labels placed so far: a label that would overlap one is left out)
  ctx.lineJoin = "round";                                       // (a name's halo: pointed, it runs out in spikes at an M, a W)
  if (G) { if (names) gameLabels(placed); return; }
  if (names && B) bioLabels(placed);
  if (names && Hl) histLabels(placed);
  if (names && (political || themed || tz) && on("countries")) unitLabels(placed, !!C);   // (in a city map no state's name: "London", "Community of Madrid" on its districts')
  if (names && on("plates")) plateLabels(placed);                 // (the plates' names before the seas': with their layer on, they are what is looked at)
  if (names && on("currents")) currentLabels(placed);              // (the currents' names, before the seas')
  if (names && tz) zoneLabels(placed);                             // ("UTC+1" in the sea's slices, before the seas' names)
  if (names && on("areas")) areaLabels(placed, geo);
  if (rk?.dots) {                                               // (cities, peaks ranked: a dot each, the first on top)
    ctx.strokeStyle = dk ? "#000a" : "#fffc"; ctx.lineWidth = 0.8;
    for (const d of rk.dots) { if (!visible(d.at)) continue; const [x, y] = S.proj(d.at); ctx.fillStyle = rampColour(d.shade); ctx.beginPath();
      if (rk.peaks) { ctx.moveTo(x, y - 1.3 * d.r); ctx.lineTo(x + 1.1 * d.r, y + 0.7 * d.r); ctx.lineTo(x - 1.1 * d.r, y + 0.7 * d.r); ctx.closePath(); } else ctx.arc(x, y, d.r, 0, 7);
      ctx.fill(); ctx.stroke(); }
  }
  if (on("cities") && S.src.cities) {
    const ids = query(points.cities, boxes);
    const near = ids.filter((i) => shown("cities", i) && (!C || S.src.cities.features[i].properties.wikidata !== C.id));   // (!C first: a city without an item -- Fulda -- has no wikidata, and undefined !== undefined hid it everywhere off a city map, 2026-11-26)   // (in its own city map a city's name would sit on its middle's square: its districts' and stations' names say where)
    const sets = setsShown();                                      // (the conurbations shown as one: their names first)
    setAreas(); setDots(sets); cityDots(near, political); if (names) { setLabels(placed, sets); cityLabels(placed, near); setAreaNames(placed); }
  }
  if (names && on("rivers") && L.rivers.length && !C) riverLabels(placed, L.rivers, v("rivers"), lv);   // (a city's: its own waterways')
  if (C) cityStations(C);
  iconLayers(boxes, names ? placed : null, dk, C, bigParks);
  if (names) parkNames(placed, bigParks);
  if (C && names) cityNames(C, placed, boxes);
  if (Hl && on("events") && S.src.events && S.war == null) drawWars(dk);   // (the moves between the day's battles, under them)
  if (Hl && on("events") && S.src.events) {                          // (the day's events: the best known first, more the closer in)
    const F = S.src.events.features;
    ctx.fillStyle = dk ? "#ff7a8a" : "#b0124a"; ctx.strokeStyle = dk ? "#000" : "#fff"; ctx.lineWidth = 1;
    for (const i of query(points.events, boxes)) {
      if (!shown("events", i) || !visible(F[i].geometry.coordinates)) continue;
      const [x, y] = S.proj(F[i].geometry.coordinates);
      ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 3.5, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 3.5, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  if (Hl && on("events") && S.src.events && S.war != null) drawWars(dk);   // (a war chosen: whole, over the day's events)
  if (Hl && (on("voyages") || S.voyage != null)) drawVoyages(dk, placed);   // (the voyages of discovery under way on the day, or the one chosen whole)
  if (names && S.sel) mark(S.sel);
  };
  if (painter) { F.ops = F.ops.flatMap(forPainters); F.view = viewNow(); painter.paint(F); } else compose(F);
}
// a mine's colour by what it yields (data/mines.csv: build/mines.py)
export const MINE_COLOURS = { gold: "#d4a017", silver: "#9aa3ad", platinum: "#7f8c99", copper: "#c0622d", iron: "#8b3a2b", coal: "#2b2b2b", lignite: "#7a5a32",
  diamond: "#2bb3d9", gems: "#c2185b", uranium: "#6dbb2a", nickel: "#5f8f7a", cobalt: "#2f55c4", lithium: "#a55bd6", "rare earths": "#8e44ad", zinc: "#6b8ea6", lead: "#55606b",
  tin: "#a8a8a0", salt: "#e8e2d0", potash: "#e07a5f", phosphate: "#c9b458", bauxite: "#b5523b", chromium: "#3d8c6e", manganese: "#7d4e6f" };
// the icons of the point layers -- monuments, nature, airports, mines, dams -- and, with `placed` (names shown), their names
function iconLayers(boxes, placed, dk, city, bigParks) {
  // (one layer: its points in view and shown, each drawn at its place, then their names -- in a city map its monuments
  //  and airport whatever the switch: city.js)
  const each = (layer, ink, draw) => {
    if (!(on(layer) || (city && layer !== "nature" && layer !== "mines" && layer !== "dams")) || !S.src[layer]) return;
    const F = S.src[layer].features, seen = [];
    for (const i of query(points[layer], boxes)) {
      const f = F[i];
      if (!shown(layer, i) || !visible(f.geometry.coordinates)) continue;
      const [x, y] = S.proj(f.geometry.coordinates); seen.push(i);
      draw(f, x, y, i);
    }
    if (placed) pointLabels(placed, layer, seen, ink);
  };
  // (a work of nature -- a park, a waterfall -- a tree; a building or a ruin a temple's front; by its level the larger)
  const M = S.src.monuments?.features, monumentInk = (i) => natural(M[i].properties) ? (dk ? "#9be07a" : "#2e7d32") : (dk ? "#e0a3d8" : "#8e3a80");
  each("monuments", monumentInk, (f, x, y, i) => {
    if (city?.areas?.has(f.properties.wikidata) || bigParks.has(f.properties.wikidata)) return;   // (drawn as its area -- the city map's, a park's: its name only)
    const s = SIZE[f.properties.level] ?? 1;
    ctx.fillStyle = monumentInk(i); ctx.beginPath();
    if (natural(f.properties)) { ctx.arc(x, y - 1.2 * s, 2.6 * s, 0, 2 * Math.PI); ctx.rect(x - 0.6 * s, y, 1.2 * s, 2.6 * s); }
    else { ctx.moveTo(x, y - 3.4 * s); ctx.lineTo(x + 3.2 * s, y - 1.2 * s); ctx.lineTo(x - 3.2 * s, y - 1.2 * s); ctx.closePath();
           ctx.rect(x - 2.6 * s, y - 0.6 * s, 1.3 * s, 2.4 * s); ctx.rect(x + 1.3 * s, y - 0.6 * s, 1.3 * s, 2.4 * s); ctx.rect(x - 3.2 * s, y + 2.1 * s, 6.4 * s, 1 * s); }
    ctx.fill();
  });
  // (a peak a triangle, the rest a square)
  const natureInk = dk ? "#c9a27a" : "#7a4f2a";
  if (on("nature") && S.src.nature) ctx.fillStyle = natureInk;
  each("nature", natureInk, (f, x, y) => {
    ctx.beginPath();
    if (f.properties.kind === "peak") { ctx.moveTo(x, y - 3.5); ctx.lineTo(x + 3, y + 1.5); ctx.lineTo(x - 3, y + 1.5); }
    else ctx.rect(x - 1.8, y - 1.8, 3.6, 3.6);
    ctx.fill();
  });
  // (a plane, by its passengers in three sizes)
  const airInk = dk ? "#8fb8ff" : "#1d4f9c";
  if ((on("airports") || city) && S.src.airports) { ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = airInk; }
  each("airports", airInk, (f, x, y) => {
    ctx.font = `${Math.round(11 * (SIZE[f.properties.level] ?? 1))}px system-ui, sans-serif`;
    ctx.fillText("✈", x, y);
  });
  // (a dam: its wall, a thick arc bowed against the water, the water a blue wedge behind it -- the taller, the larger)
  const damInk = dk ? "#7fb8e6" : "#1f5f99";
  each("dams", damInk, (f, x, y) => {
    const s = f.properties.height >= 150 ? 1.3 : f.properties.height >= 60 ? 1.1 : 0.9;
    ctx.fillStyle = dk ? "#2f6d9e" : "#7fb3dc"; ctx.beginPath(); ctx.moveTo(x - 4 * s, y - 3 * s); ctx.lineTo(x + 4 * s, y - 3 * s); ctx.lineTo(x, y + 0.5 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = damInk; ctx.lineWidth = 2.2 * s; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(x, y - 6 * s, 6.5 * s, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke(); ctx.lineCap = "butt";
  });
  // (a MINING DISTRICT -- data.js minesOf: its mines' hull, washed and dashed in the mines' brown, its name in italics at its
  //  middle while the mines are few on the screen (below zoom 7.5); from build/mines.py DISTRICTS)
  if (on("mines") && S.src.mines?.sets) {
    const ink = dk ? "#d8c9b0" : "#5a4632";
    for (const d of S.src.mines.sets) {
      if (!d.area || !visible(d.at)) continue;
      ctx.beginPath(); S.path(d.area);
      ctx.globalAlpha = dk ? 0.16 : 0.10; ctx.fillStyle = ink; ctx.fill();
      ctx.globalAlpha = 0.7; ctx.strokeStyle = ink; ctx.lineWidth = 1.2; ctx.setLineDash([5, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    if (S.zoom < 7.5) {
      ctx.font = "italic 600 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 3;
      ctx.strokeStyle = dk ? "rgba(0,0,0,.7)" : "rgba(255,255,255,.85)"; ctx.fillStyle = ink;
      for (const d of S.src.mines.sets) {
        if (!d.area || !visible(d.at)) continue;
        const [x, y] = S.proj(d.at); ctx.strokeText(d.name, x, y - 9); ctx.fillText(d.name, x, y - 9);
      }
    }
  }
  // (a mine a small diamond in the colour of what it yields, its main thing; one closed hollow)
  each("mines", dk ? "#d8c9b0" : "#5a4632", (f, x, y) => {
    const c = MINE_COLOURS[f.properties.type.split("/")[0]] || "#888";
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 3.4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 3.4, y); ctx.closePath();
    if (f.properties.status === "closed") { ctx.lineWidth = 1.6; ctx.strokeStyle = c; ctx.stroke(); }
    else { ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = dk ? "#000" : "#fff"; ctx.stroke(); }
  });
}
// an op as the painters take it: the rows (or arcs) of the module's copy, and the weight of each (its points) -- a list
// of several objects' Things (the land: continents and islands) an op per object when opaque; what they cannot paint is
// drawn here (the main-thread fallback)
function forPainters(o) {
  if (o.main) return [o];
  if (o.arcs) {
    if (!o.T.pid) return [{ main: () => runOp(o) }];
    const at = o.T.at, costs = Int32Array.from(o.arcs, (a) => { const r = a < 0 ? ~a : a; return at[r + 1] - at[r]; });
    return [{ ...o, lid: o.T.pid, items: o.arcs, costs, cost: costs.reduce((s, c) => s + c, 0) }];
  }
  const runs = [];                                                  // (runs of one object's Things, in order)
  for (const i of o.ids) { const f = o.feats[i], last = runs.at(-1); if (last && last.o === f.o) last.ids.push(i); else runs.push({ o: f.o, ids: [i] }); }
  if (runs.length > 1 && o.alpha !== 1) return [{ main: () => runOp(o) }];
  return runs.map((run) => {
    const r = rowsOf(o.feats, run.ids, o.lv);
    if (!r) return { main: () => runOp({ ...o, ids: run.ids }) };
    const rc = rowCosts(r.g), costs = Int32Array.from(r.rows, (i) => rc[i]);
    return { ...o, pid: r.g.pid, items: r.rows, costs, cost: costs.reduce((s, c) => s + c, 0) };
  });
}
// a fill's colour, or "stripes:a:b" -- a half-hour time zone in its two hours' colours (zones.js): diagonal stripes, a pattern
// made once for each pair (the same in worker.js)
const stripes = new Map();
function fillOf(c, color) {
  if (!color.startsWith("stripes:")) return color;
  let p = stripes.get(color);
  if (!p) {
    const [, a, b] = color.split(":"), n = 12, cv = new OffscreenCanvas(n, n), x = cv.getContext("2d");
    x.fillStyle = a; x.fillRect(0, 0, n, n); x.fillStyle = b;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(n / 2, 0); x.lineTo(0, n / 2); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(n, 0); x.lineTo(n, n / 2); x.lineTo(n / 2, n); x.lineTo(0, n); x.closePath(); x.fill();
    p = c.createPattern(cv, "repeat"); stripes.set(color, p);
  }
  return p;
}
// an op run here, through the module or d3 (the fallback)
function runOp(o) {
  ctx.globalAlpha = o.alpha; ctx.setLineDash(o.dash); ctx.beginPath();
  if (o.arcs) traceArcs(o.T, o.arcs); else traceAll(o.feats, o.ids, o.lv);
  if (o.fill) { ctx.fillStyle = fillOf(ctx, o.color); ctx.fill(); } else { ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.stroke(); }
  ctx.globalAlpha = 1; ctx.setLineDash([]);
}
// the frame onto the canvas: the painters' bitmaps in order with the main-thread steps between them -- or every op run
// here -- then what comes on top
function compose(F) {
  const live = F.view && { proj: S.proj, path: S.path, rotate: S.rotate, zoom: S.zoom };   // (the frame's view while it is drawn: the map may have moved on)
  if (F.view) Object.assign(S, F.view);
  try { composeNow(F); } finally { if (live) Object.assign(S, live); }
}
function composeNow(F) {
  ctx.clearRect(0, 0, S.W, S.H); ctx.lineJoin = "miter";
  const t1 = performance.now(); let tm = 0, ti = 0;                  // (where the frame's time went: the drawn event tells)
  if (F.seq) for (const it of F.seq) { const t = performance.now(); if (it.main) { it.main(); tm += performance.now() - t; } else { const b = F.chunks[it.chunk].bitmap; if (b) { ctx.drawImage(b, 0, 0, S.W, S.H); b.close(); } ti += performance.now() - t; } }
  else for (const o of F.ops) { if (o.main) o.main(); else runOp(o); }
  const t2 = performance.now();
  if (F.after) F.after();
  const ms = performance.now() - F.t0;
  const detail = { ms, zoom: S.zoom, fast: F.fast, lv: F.lv, names: !F.fast || !!S.drag, wait: F.tAll ? F.tAll - F.t0 : t1 - F.t0, main: tm, images: ti, ops: t2 - t1, after: performance.now() - t2,
                   chunks: F.chunks?.map((c) => ({ cost: c.cost, ops: c.ops.length, ms: Math.round(c.ms), paint: Math.round(c.paint) })),
                   fallback: F.seq ? F.ops.filter((o) => o.main && !o.cost && (o.feats || o.arcs)).length : 0 };
  if (!F.fast) showCopy(F.lv);
  if (!F.fast && S.src) $("hint").textContent = `drawn in ${Math.round(ms)} ms (${["full", "small", "xsmall"][F.lv]}${painter ? `, ${painter.n} painters` : ""}) · ${HOW}`;
  canvas.dispatchEvent(new CustomEvent("drawn", { detail }));   // (a frame on the canvas: for whoever measures)
}
// the selection: an area of the map's own lines (a sea is water only, a range land only), a country, a lake -- filled
export function highlight(s) {
  if (s.cat === "river" || s.cat === "line" || s.cat === "point" || s.cat === "war" || s.cat === "voyage" || s.cat === "current") return;
  ctx.beginPath(); S.path(s.geom); ctx.fillStyle = css("--hi-fill"); ctx.fill();
  if (s.edge) { ctx.beginPath(); S.path(s.edge); }                   // (a plate: its boundaries, not its shape's cut at the 180th meridian and down to the pole)
  ctx.strokeStyle = css("--hi"); ctx.lineWidth = 1.4; ctx.stroke();
}
// the selection's name (and a ring round a point)
export function mark(s) {
  const p = s.cat !== "war" && s.cat !== "voyage" && s.at && visible(s.at) ? S.proj(s.at) : null;   // (a war: its events numbered, drawWars)
  if (!p) return;
  const [x, y] = p;
  if (s.cat === "point") { ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.strokeStyle = css("--hi"); ctx.lineWidth = 2; ctx.stroke(); }
  ctx.font = "600 13px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = 3.5; ctx.strokeStyle = css("--bg"); ctx.fillStyle = css("--ink");
  const ty = s.cat === "point" ? y - 16 : y;
  ctx.strokeText(s.name, x, ty); ctx.fillText(s.name, x, ty);
}
