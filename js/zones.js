// zones.js -- THE TIME ZONES, a map of their own beside the political and the geographical one (2026-11-28):
// data/timezones.csv (build/timezones.py) says which zone each country keeps, and each state that keeps another. No
// shapes of their own: the sea is cut into the hours' slices of longitude (15° each, the date line at ±180°), tinted by
// the hour, and the land is the countries' and the states' own shapes in a darker shade of their zone's hour -- a zone
// of a half or three quarters (India's +5:30, Nepal's +5:45) striped in its two hours'. A click's country or state: its
// zone, its offset, its daylight saving, the time there now (the browser's clock and rules, Intl); "UTC+5:30" and
// "Europe/Berlin" found by name.
import { S, css, dark } from "./state.js";
import { Map0 } from "./geom.js";
import { writeName, visible } from "./labels.js";
import { addToIndex } from "./search.js";

// "UTC+5:30", "UTC-3", "UTC+0" (minutes east of Greenwich)
export const offText = (m) => `UTC${m < 0 ? "-" : "+"}${Math.floor(Math.abs(m) / 60)}${Math.abs(m) % 60 ? ":" + String(Math.abs(m) % 60).padStart(2, "0") : ""}`;
const minutes = (t) => { const m = /^([+-])(\d+)(?::(\d+))?$/.exec(t || ""); return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : null; };
// THE COLOURS: round the colour wheel once a day (an hour 15° on), every other hour lighter -- so two hours side by side
// always differ, and the order still shows; the land a darker, stronger shade of the sea's hour
const hueOf = (h) => (((h + 12) * 15) % 360 + 360) % 360;
export function hourColour(h, land = false) {
  const dk = dark(), odd = ((h % 2) + 2) % 2, hue = hueOf(h);
  if (land) return `hsl(${hue} ${dk ? 50 : 62}% ${dk ? (odd ? 30 : 40) : (odd ? 52 : 66)}%)`;
  return `hsl(${hue} ${dk ? 40 : 60}% ${dk ? (odd ? 18 : 26) : (odd ? 80 : 90)}%)`;
}
// a zone's land colour: its hour's, or a half hour's two hours striped (paint.js / worker.js read "stripes:a:b")
export const zoneColour = (m) => m % 60 ? `stripes:${hourColour(Math.floor(m / 60), true)}:${hourColour(Math.floor(m / 60) + 1, true)}` : hourColour(m / 60, true);

// the file: code -> its zone (a country's, a state's of another zone)
export const Z = { of: new Map(), ready: false };
let loading = null;
export function loadZones(redraw) {
  return loading ??= fetch("data/timezones.csv").then((r) => r.ok ? r.text() : "").catch(() => "").then((t) => {
    const lines = t.split("\n").filter((l) => l && l[0] !== "#"), cols = (lines.shift() || "").split(",");
    for (const l of lines) {
      const v = d3.csvParseRows(l)[0], r = Object.fromEntries(cols.map((k, i) => [k, v[i] || null]));
      r.utc = minutes(r.utc); r.dst = minutes(r.dst); Z.of.set(r.code, r);
    }
    Z.ready = true; indexZones(); redraw?.();
    return Z;
  });
}
// a unit's zone: its own row, else (a state) its country's
export const zoneOfUnit = (p) => Z.of.get(p.iso) || (p.country ? Z.of.get(p.country) : null);

// THE SEA: the hours' slices, -12 to +12 (the two at the date line half wide), under the land
const slice = (h) => { const w = Math.max(-180, h * 15 - 7.5), e = Math.min(180, h * 15 + 7.5), r = [];
  for (let y = -90; y <= 90; y += 10) r.push([w, Math.max(-89.99, Math.min(89.99, y))]);   // (up its west side, down its east: clockwise, as d3 wants)
  for (let y = 90; y >= -90; y -= 10) r.push([e, Math.max(-89.99, Math.min(89.99, y))]);
  r.push(r[0]); return { type: "Polygon", coordinates: [r] }; };
const SLICES = Array.from({ length: 25 }, (_, i) => [i - 12, slice(i - 12)]);
export function drawSlices(ctx, path) {
  for (const [h, g] of SLICES) { ctx.beginPath(); path(g); ctx.fillStyle = hourColour(h); ctx.fill(); }
}
// THE LAND: each country in its zone's colour, then the states of another zone over it
export function drawZoneUnits(L, v, fillAll, lv) {
  const by = {};
  for (const i of v("countries")) { const f = L.countries[i], z = Z.of.get(f.properties.iso); if (z && f.has(lv)) (by[zoneColour(z.utc)] ??= []).push(i); }
  for (const c in by) fillAll(L.countries, by[c], c);
  const rby = {};
  for (const i of v("regions")) { const f = L.regions[i], z = Z.of.get(f.properties.iso); if (z && f.has(lv)) (rby[zoneColour(z.utc)] ??= []).push(i); }
  for (const c in rby) fillAll(L.regions, rby[c], c);
}
// the hours written in the sea: each slice's at the middle of the view's latitude
export function zoneLabels(boxes) {
  const lat = Math.max(-60, Math.min(60, -S.rotate[1])), ink = css("--ink");
  for (const [h] of SLICES) { const at = [Math.max(-176, Math.min(176, h * 15)), lat]; if (visible(at)) writeName(boxes, offText(h * 60), at, 11, 600, ink); }
}
// what is said of a zone: its offset, its daylight saving, and the time there as the clock reads now
const clock = (tz) => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", weekday: "short" }).format(new Date()); } catch (e) { return null; } };
export function zoneInfo(z) {
  const dst = z.dst == null ? "no daylight saving" : z.dst > z.utc ? `daylight saving ${offText(z.dst)}${z.dst_abbr ? " (" + z.dst_abbr + ")" : ""}` : `${offText(z.dst)} for part of the year${z.dst_abbr ? " (" + z.dst_abbr + ")" : ""}`;
  const now = clock(z.tzid);
  return [`${offText(z.utc)}${z.abbr ? " (" + z.abbr + ")" : ""}`, z.tzid, dst, now ? `now ${now}` : null];
}
// the units of an offset, of a zone: the countries in it -- of a country with states of another zone (Russia, the
// United States, Australia...) only its states that keep the country's zone, not the whole of it -- and the states of
// another zone that are
function unitsWhere(test) {
  const out = [], split = new Set();
  for (const f of Map0.regions) if (Z.of.has(f.properties.iso) && f.properties.country) split.add(f.properties.country);
  for (const f of Map0.countries) {
    const iso = f.properties.iso, z = Z.of.get(iso);
    if (!z || !test(z)) continue;
    if (!split.has(iso)) { out.push(f); continue; }
    for (const r of Map0.regions) if (r.properties.country === iso && !Z.of.has(r.properties.iso)) out.push(r);
  }
  for (const f of Map0.regions) { const z = Z.of.get(f.properties.iso); if (z && test(z)) out.push(f); }
  return out;
}
// a click's zone: the state's (its own row) or the country's, of the units the click found
export function zoneHit(hits) {
  const u = hits.find((x) => x.cat === "region" && Z.of.has(x.feats[0].properties.iso)) || hits.find((x) => x.cat === "country" && Z.of.has(x.feats[0].properties.iso));
  if (!u) return null;
  const z = Z.of.get(u.feats[0].properties.iso);
  return { cat: "zone", name: offText(z.utc), kind: `time zone · ${z.tzid}`, feats: unitsWhere((y) => y.utc === z.utc), at: u.at, info: zoneInfo(z).slice(2), offset: z.utc };
}
// found by name: each offset with all its units, each zone by its id (and its city: "Berlin" -- below the city itself)
function indexZones() {
  const offs = new Set([...Z.of.values()].map((z) => z.utc)), tzs = new Map();
  for (const z of Z.of.values()) if (!tzs.has(z.tzid)) tzs.set(z.tzid, z);
  for (const m of offs) {
    const feats = unitsWhere((z) => z.utc === m);
    addToIndex({ cat: "zone", name: offText(m), alt: m ? null : "GMT", kind: `time offset · ${feats.length} countries and states`, feats, weight: 1e8, offset: m });
  }
  for (const [tz, z] of tzs) {
    const feats = unitsWhere((y) => y.tzid === tz);
    addToIndex({ cat: "zone", name: tz, alt: [tz.split("/").pop().replace(/_/g, " "), z.abbr, z.dst_abbr].filter(Boolean).join(" / "), kind: `time zone · ${offText(z.utc)}`,
                 feats, weight: 10, get info() { return zoneInfo(z).slice(2); } });
  }
}
