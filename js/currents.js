// currents.js -- THE OCEAN CURRENTS (layer 21, 2026-11-28): data/currents.csv, written by hand (checked by
// build/voyages.py --currents) -- the main surface currents, each its course the way it flows, warm (red) or cold
// (blue), drawn with arrows along it; named, found by name, a click near one says what it does.
import { S, ctx, dark } from "./state.js";
import { fetchText } from "./data.js";
import { addToIndex } from "./search.js";
import { writeName, visible } from "./labels.js";

S.currents = null;   // [{ id, name, warm, note, pts }]
const ink = (warm, dk) => warm ? (dk ? "#ff7b6b" : "#d1372b") : (dk ? "#6fb3ff" : "#1f63c6");
let loading = null;
export const loadCurrents = (redraw) => loading ??= fetchText("currents.csv").then((t) => {
  if (!t) return;
  const C = [];
  for (const line of t.split("\n")) {
    const l = line.trim();
    if (!l || l[0] === "#" || l === "lon,lat") continue;
    if (l[0] === "[") { const [name, kind, note] = l.slice(l.indexOf("]") + 1).split(";").map((s) => s.trim()); C.push({ id: l.slice(1, l.indexOf("]")), name, warm: kind === "warm", note, pts: [] }); continue; }
    const [x, y] = l.split(",").map(Number); if (C.length && isFinite(x)) C[C.length - 1].pts.push([x, y]);
  }
  S.currents = C;
  C.forEach((c, i) => addToIndex({ cat: "current", current: i, name: c.name, kind: `${c.warm ? "warm" : "cold"} ocean current`, info: [c.note], weight: 4e5,
    feats: [{ type: "Feature", properties: { name: c.name }, geometry: { type: "LineString", coordinates: c.pts } }], at: c.pts[Math.floor(c.pts.length / 2)] }));
  redraw?.();
});
// each current: a soft wide band and its line, an arrow head every ARROW_PX along it, the name at its middle
const ARROW_PX = 90;
export function drawCurrents(chosen) {
  if (!S.currents) return;
  const dk = dark();
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  S.currents.forEach((c, i) => {
    const col = ink(c.warm, dk), g = { type: "LineString", coordinates: c.pts }, hot = chosen === i;
    ctx.beginPath(); S.path(g); ctx.strokeStyle = col + (hot ? "55" : "26"); ctx.lineWidth = hot ? 12 : 8; ctx.stroke();
    ctx.beginPath(); S.path(g); ctx.strokeStyle = col; ctx.lineWidth = hot ? 2.4 : 1.5; ctx.stroke();
    // the arrows: walked along the course in small steps on the globe, one every ARROW_PX of screen
    let run = ARROW_PX / 2, prev = null;
    for (let k = 0; k < c.pts.length - 1; k++) {
      const seg = d3.geoInterpolate(c.pts[k], c.pts[k + 1]), n = Math.max(2, Math.ceil(d3.geoDistance(c.pts[k], c.pts[k + 1]) * 180));
      for (let j = 0; j <= n; j++) {
        const q = seg(j / n);
        if (!visible(q)) { prev = null; continue; }
        const P = S.proj(q);
        if (prev) {
          const dx = P[0] - prev[0], dy = P[1] - prev[1], L = Math.hypot(dx, dy);
          if (L > 60) { prev = P; continue; }                       // (a jump: cut at the map's edge)
          run -= L;
          if (run <= 0 && L > 0.01) { head(P, dx / L, dy / L, col); run = ARROW_PX; }
        }
        prev = P;
      }
    }
  });
  ctx.restore();
}
// their names, each at the middle of its course (with the labels: view.js)
export function currentLabels(boxes) {
  if (!S.currents) return;
  const dk = dark();
  for (const c of S.currents) { const m = c.pts[Math.floor(c.pts.length / 2)]; if (visible(m)) writeName(boxes, c.name, m, 10, 600, ink(c.warm, dk)); }
}
function head(P, ux, uy, col) {
  const h = 6;
  ctx.beginPath(); ctx.moveTo(P[0] + ux * h, P[1] + uy * h); ctx.lineTo(P[0] - ux * h * .4 - uy * h * .6, P[1] - uy * h * .4 + ux * h * .6);
  ctx.lineTo(P[0] - ux * h * .4 + uy * h * .6, P[1] - uy * h * .4 - ux * h * .6); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
}
// a click within `dist` pixels of a current's course: that current
export function currentAt(px, dist = 8) {
  if (!S.currents) return null;
  let best = null;
  S.currents.forEach((c, i) => {
    for (let k = 0; k < c.pts.length - 1; k++) {
      const seg = d3.geoInterpolate(c.pts[k], c.pts[k + 1]), n = Math.max(2, Math.ceil(d3.geoDistance(c.pts[k], c.pts[k + 1]) * 90));
      for (let j = 0; j <= n; j++) { const q = seg(j / n); if (!visible(q)) continue; const P = S.proj(q), d = Math.hypot(P[0] - px[0], P[1] - px[1]); if (d < dist && (!best || d < best.d)) best = { d, i }; }
    }
  });
  return best?.i ?? null;
}
