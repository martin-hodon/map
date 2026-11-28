// voyages.js -- THE VOYAGES OF DISCOVERY (layer 19) on the historical map (2026-11-28): data/voyages.csv, written by hand (checked
// by build/voyages.py) -- Dias, Columbus, Cabot, da Gama, Cabral, Magellan and Elcano, Cartier, Drake, Tasman, Cook,
// Zheng He, Leif Erikson -- each its route as its places in order, the dated ones as known, the others dated between
// them by the distance sailed. On the day shown, a voyage under way is drawn as far as it has come, its ship where it
// is, the rest of the route faint ahead; one chosen (found by name, or a click on its line) is drawn whole, with arrows,
// its places named and dated, listed in the panel.
import { S, ctx, css, make } from "./state.js";
import { dayNum, histDay, showDay, yearOf, showYear } from "./history.js";
import { fetchText } from "./data.js";
import { addToIndex } from "./search.js";
import { writeName, visible } from "./labels.js";

S.voyages = null;   // [{ id, name, who, for, from, to, note, pts: [[lon, lat]], day: [day number], place: [name], by: [river/land] }]
S.voyage = null;    // the voyage drawn whole (an index), or null
const COLOURS = ["#c0392b", "#1f6fb2", "#1e8449", "#b9770e", "#7d3c98", "#117a65", "#a04000", "#ad1457", "#2e4053", "#7b7d00", "#0e6655", "#6c3483"];
export const voyageColour = (i) => COLOURS[i % COLOURS.length];

// a day number as a fraction of a year: to put the undated places between the dated ones
const frac = (n) => { const y = Math.floor(n / 10000), r = n - y * 10000, m = Math.floor(r / 100), d = r % 100; return y + (m - 1 + (d - 1) / 31) / 12; };
const years = (v) => { const a = yearOf(v.from), b = yearOf(v.to); return a === b ? showYear(a) : `${showYear(a)}–${b}`; };

let loading = null;
export const loadVoyages = (redraw) => loading ??= readVoyages().then(() => { if (S.voyages?.length) redraw?.(); });
async function readVoyages() {
  const t = await fetchText("voyages.csv");
  if (!t) return;
  const V = []; let cols = null;
  for (const line of t.split("\n")) {
    if (!line || line[0] === "#") continue;
    if (!cols) { cols = d3.csvParseRows(line)[0]; continue; }
    if (line[0] === "[") {
      const m = /^\[([\w-]+)\] (.*)$/.exec(line), p = m ? m[2].split(";").map((s) => s.trim()) : [];
      if (p.length === 6) V.push({ id: m[1], name: p[0], who: p[1], for: p[2], from: p[3], to: p[4], note: p[5], pts: [], date: [], place: [], by: [] });
      continue;
    }
    const r = Object.fromEntries(cols.map((k, i) => [k, d3.csvParseRows(line)[0][i] ?? ""])), v = V[V.length - 1];
    if (!v || isNaN(+r.lon)) continue;
    v.pts.push([+r.lon, +r.lat]); v.date.push(r.date || null); v.place.push(r.place || ""); v.by.push(r.by || "");
  }
  for (const v of V) {
    // the distance sailed to each place, and each its day: the dated as given, the others between them by distance
    const km = [0]; for (let k = 1; k < v.pts.length; k++) km.push(km[k - 1] + d3.geoDistance(v.pts[k - 1], v.pts[k]));
    const f = v.date.map((d) => d ? frac(dayNum(d)) : null), known = f.map((x, k) => x == null ? -1 : k).filter((k) => k >= 0);
    if (!known.length) continue;
    v.t = f.map((x, k) => {
      if (x != null) return x;
      const a = [...known].reverse().find((j) => j < k) ?? known[0], b = known.find((j) => j > k) ?? known[known.length - 1];
      return a === b || km[b] === km[a] ? f[a] : f[a] + (f[b] - f[a]) * (km[k] - km[a]) / (km[b] - km[a]);
    });
    v.t0 = frac(dayNum(v.from)); v.t1 = frac(dayNum(v.to)) + (v.to.length === 4 ? 1 : v.to.length === 7 ? 1 / 12 : 0);
  }
  S.voyages = V.filter((v) => v.t);
  S.voyages.forEach((v, i) => {
    const line = { type: "Feature", properties: { name: v.name }, geometry: { type: "LineString", coordinates: v.pts } };
    addToIndex({ cat: "voyage", voyage: i, name: v.name, alt: v.who, kind: `voyage of discovery · ${years(v)} · ${v.who} (${v.for})`, info: [v.note], weight: 6e5,
                 feats: [line], at: v.pts[Math.floor(v.pts.length / 2)], span: [v.from, v.to] });
  });
}
// where it is on the day (a fraction of a year): the places passed, and the point between the last and the next
function progress(v, t) {
  let k = 0; while (k < v.t.length - 1 && v.t[k + 1] <= t) k++;
  if (k >= v.t.length - 1) return { k, at: v.pts[k] };
  const s = v.t[k + 1] > v.t[k] ? (t - v.t[k]) / (v.t[k + 1] - v.t[k]) : 0;
  return { k, at: d3.geoInterpolate(v.pts[k], v.pts[k + 1])(Math.max(0, Math.min(1, s))) };
}
const line = (coords, colour, width, dash = []) => { ctx.beginPath(); S.path({ type: "LineString", coordinates: coords }); ctx.setLineDash(dash); ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke(); ctx.setLineDash([]); };
// an arrow head along a leg, at its middle
function arrow(a, b, colour) {
  const m = d3.geoInterpolate(a, b), p = m(0.5), q = m(0.56);
  if (!visible(p) || !visible(q)) return;
  const P = S.proj(p), Q = S.proj(q); if (!P || !Q) return;
  const dx = Q[0] - P[0], dy = Q[1] - P[1], L = Math.hypot(dx, dy); if (L < 0.5) return;
  const ux = dx / L, uy = dy / L, h = 7;
  ctx.beginPath(); ctx.moveTo(P[0] + ux * h, P[1] + uy * h); ctx.lineTo(P[0] - uy * h * .5, P[1] + ux * h * .5); ctx.lineTo(P[0] + uy * h * .5, P[1] - ux * h * .5); ctx.closePath();
  ctx.fillStyle = colour; ctx.fill();
}
function ship(at, colour, dk) {
  if (!visible(at)) return;
  const [x, y] = S.proj(at);
  ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fillStyle = colour; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = dk ? "#000" : "#fff"; ctx.stroke();
}
// the voyages whose span holds the day, as far as they have come (view.js, the historical map with its voyages on)
export function drawVoyages(dk, boxes) {
  if (!S.voyages) return;
  const halo = dk ? "#000a" : "#fffc";
  if (S.voyage != null) return drawWhole(S.voyage, dk, boxes);
  const t = frac(dayNum(histDay()));
  S.voyages.forEach((v, i) => {
    if (t < v.t0 || t > v.t1) return;
    const c = voyageColour(i), { k, at } = progress(v, t), done = [...v.pts.slice(0, k + 1), at];
    line(v.pts.slice(k), c + "66", 1.3, [4, 4]);
    line(done, halo, 4.2); line(done, c, 2.2);
    ship(at, c, dk);
    if (visible(at)) writeName(boxes, v.name, [at[0], at[1]], 11, 600, c);
  });
}
// one chosen: whole, the arrows on its long legs, its named places and their days
function drawWhole(i, dk, boxes) {
  const v = S.voyages[i], c = voyageColour(i), halo = dk ? "#000a" : "#fffc";
  line(v.pts, halo, 4.5); line(v.pts, c, 2.4);
  const px = (p) => visible(p) ? S.proj(p) : null;
  for (let k = 0; k < v.pts.length - 1; k++) {
    const a = px(v.pts[k]), b = px(v.pts[k + 1]);
    if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 40) arrow(v.pts[k], v.pts[k + 1], c);
  }
  const ink = css("--ink");
  v.pts.forEach((p, k) => {
    if (!v.place[k] || !visible(p)) return;
    const [x, y] = S.proj(p); ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = dk ? "#000" : "#fff"; ctx.stroke();
    writeName(boxes, v.date[k] ? `${v.place[k]} (${showDay(v.date[k])})` : v.place[k], [p[0], p[1]], 10, 500, ink);
  });
  if (v.t) { const t = frac(dayNum(histDay())); if (t >= v.t0 && t <= v.t1) ship(progress(v, t).at, c, dk); }
}
// what a voyage chosen adds to the panel: its places in order, the days known (a click goes to that day there)
export function voyageInfo(i, info, goTo) {
  const v = S.voyages[i], ul = make("ul", { className: "voyage" });
  v.pts.forEach((p, k) => {
    if (!v.place[k]) return;
    const li = make("li", {}); li.append(make("span", { textContent: v.place[k] }), make("span", { textContent: v.date[k] ? showDay(v.date[k]) : "" }));
    li.onclick = () => goTo(p, v.date[k] || null);
    ul.append(li);
  });
  info.append(make("div", { className: "kind", textContent: `${v.who} · for ${v.for} · ${showDay(v.from)} – ${showDay(v.to)}` }), ul);
}
// a click near a voyage's drawn line (the chosen one's, or one under way): that voyage
export function voyageAt(px, dist = 7) {
  if (!S.voyages) return null;
  const t = frac(dayNum(histDay()));
  let best = null;
  S.voyages.forEach((v, i) => {
    if (S.voyage !== i && (t < v.t0 || t > v.t1)) return;
    for (let k = 0; k < v.pts.length - 1; k++) {
      const seg = d3.geoInterpolate(v.pts[k], v.pts[k + 1]), n = Math.max(2, Math.ceil(d3.geoDistance(v.pts[k], v.pts[k + 1]) * 60));
      for (let j = 0; j <= n; j++) { const q = seg(j / n); if (!visible(q)) continue; const P = S.proj(q), d = Math.hypot(P[0] - px[0], P[1] - px[1]); if (d < dist && (!best || d < best.d)) best = { d, i }; }
    }
  });
  return best?.i ?? null;
}
