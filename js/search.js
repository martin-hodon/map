// search.js -- the index of names and the search over it
// (split out of index.html's one script, 2026-11-09: split.js in the session's scratchpad; the names are the script's own)
import { S } from "./state.js";
import { index, fmt, fmtPop } from "./state.js";
import { Thing, lengthKm, endsOf, Map0 } from "./geom.js";
import { showDay } from "./history.js";

// (a name as typed without its marks: "lodz" finds Łódź, "kobenhavn" København -- the accents come off by decomposing, and
//  the letters that do not decompose, Polish ł, Nordic ø and æ, ß, Croatian đ, Turkish ı, are folded by hand)
export const FOLD = { "ł": "l", "ø": "o", "đ": "d", "ð": "d", "þ": "th", "æ": "ae", "œ": "oe", "ß": "ss", "ı": "i", "ħ": "h", "ŧ": "t", "ŋ": "n" };
export const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[łøđðþæœßıħŧŋ]/g, (c) => FOLD[c]);
// THE FORGIVING KEY (the game's, and the search's second try): only letters and digits, no spaces; w = v, y = j = i, k = c,
// ou = u, no h, a doubled consonant single -- "Ho Chi Min", "Marseile", "Kioto", "Kualalumpur", "Bucuresti" all find theirs
// (doubled vowels are kept: Shanxi is not Shaanxi)
const words = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const squash = (s) => s.replace(/ /g, "").replace(/ou/g, "u").replace(/w/g, "v").replace(/[yj]/g, "i").replace(/k/g, "c").replace(/h/g, "").replace(/([^aeiou])\1+/gu, "$1").replace(/i+/g, "i");
export const fuzzyKey = (s) => squash(words(s));
// (what a selection draws: the shape itself, not made anew each frame)
export const frozen = (f) => f instanceof Thing ? { type: "Feature", properties: f.properties, geometry: f.geometry } : f;
export const collect = (feats) => feats.length === 1 ? frozen(feats[0]) : { type: "FeatureCollection", features: feats.map(frozen) };
export const addToIndex = (e) => {
  e.keys = [...new Set([e.name, ...String(e.alt || "").split(" / ")].filter(Boolean).map(norm))]; e.fkeys = [...new Set(e.keys.map(fuzzyKey))]; e.at0 = index.length; index.push(e);
  if (e.layer) for (const i of e.ids ?? []) { const k = e.layer + "|" + i; if (!PIECES.has(k)) PIECES.set(k, []); PIECES.get(k).push(e); }
};
// the entries drawn from these pieces of a layer, in the index's order -- a click's lookup (it was a filter of the whole
// index, ~55,000 entries, per layer per click): the pieces under the pointer, from the layer's R-tree, to their entries
const PIECES = new Map();   // ("regions|17" -> its entries)
export function entriesAt(layer, ids) {
  const out = new Set();
  for (const i of ids) for (const e of PIECES.get(layer + "|" + i) ?? []) out.add(e);
  return [...out].sort((a, b) => a.at0 - b.at0);
}
// THE WEIGHTS, of names found alike (two Victorias, three Santiagos): a place by its people -- a state by a tenth of
// them, so a city of its name comes first (Istanbul, São Paulo) and Australia's Victoria before Texas's; an area (an
// island, a gulf) by its rank, among the cities: Cape Verde's Santiago between Chile's and the Philippines' (2026-11-27)
const stateWeight = (people) => Math.max(1e5, (people || 0) / 10);
export function buildIndex() {
  const L = Map0, add = addToIndex;
  const countryName = Object.fromEntries(L.countries.map((f) => [f.properties.iso, f.properties.name]));
  L.countries.forEach((f, i) => {
    const p = f.properties;
    if (!f.has()) return;
    add({ cat: "country", name: p.name, alt: p.name_local, kind: p.subtype === "dependency" ? "dependency" : p.subtype === "continent" ? "continent" : "country",
          feats: [f], ids: [i], layer: "countries", mask: "land", weight: 1e10, info: [p.iso, p.population ? `${fmtPop(p.population)} people` : null, p.density != null ? `${Math.round(p.density)}/km²` : null, p.language, p.sovereign && p.sovereign !== p.iso ? `of ${countryName[p.sovereign] || p.sovereign}` : null] });
  });
  L.regions.forEach((f, i) => {
    const p = f.properties;
    if (!f.has()) return;
    add({ cat: "region", name: p.name, alt: p.name_local, kind: `state · ${countryName[p.country] || p.country}`, feats: [f], ids: [i], layer: "regions", mask: "land", weight: stateWeight(p.population), info: [p.iso, p.population ? `${fmtPop(p.population)} people` : null, p.density != null ? `${Math.round(p.density)}/km²` : null, p.language] });   // (below a city of the same name: Istanbul)
  });
  // a state drawn in parts (England, its nine regions): found as a whole too
  const regionAt = new Map(L.regions.map((f, i) => [f, i]));
  for (const [name, F] of d3.group(L.regions.filter((f) => f.properties.part_of && f.has()), (f) => f.properties.part_of)) {
    const p = F[0].properties, people = d3.sum(F, (f) => f.properties.population || 0);
    add({ cat: "region", name, kind: `state · ${countryName[p.country] || p.country}`, feats: F, ids: F.map((f) => regionAt.get(f)), layer: "regions", mask: "land", weight: stateWeight(people), flag: p.part_iso, info: [p.part_iso, people ? `${fmtPop(people)} people` : null, p.language] });
  }
  // a lake: its pieces (OSM's separate features) together, by Wikidata item or name
  const lakes = new Map();
  L.lakes.forEach((f, i) => { const p = f.properties; if (!p.name || !f.has()) return; const k = p.wikidata || p.name; if (!lakes.has(k)) lakes.set(k, []); lakes.get(k).push(i); });
  for (const ids of lakes.values()) {
    const fs = ids.map((i) => L.lakes[i]), p = fs[0].properties, area = Math.max(...fs.map((f) => f.properties.area_km2 || 0));
    add({ cat: "lake", name: p.name, alt: p.name_local, kind: p.type || "lake", feats: fs, ids, layer: "lakes", mask: "water", weight: area * 1e3, info: [`${fmt(area)} km²`] });
  }
  indexAreas(L);
}
// UNIONS OF COUNTRIES (data/unions.csv, 2026-11-30): the EU, ASEAN, NATO... -- each found as one, its member countries
// together (filled and flown to as a country's parts are); S.unions keeps them for a country's panel (select.js). A union
// has a flag of its code's only where the code is no country's (the EU's; not the African Union's AU, Australia's)
export function indexUnions(t) {
  const rows = d3.csvParse(t.split("\n").filter((l) => l && l[0] !== "#").join("\n")), F = Map0.countries;
  const at = new Map(F.map((f, i) => [f.properties.iso, i]));
  S.unions = [];
  for (const r of rows) {
    const ids = r.members.split(/\s+/).filter(Boolean).map((c) => at.get(c)).filter((i) => i != null);
    if (!ids.length) continue;
    const feats = ids.map((i) => F[i]), people = d3.sum(feats, (f) => f.properties.population || 0), area = d3.sum(feats, (f) => f.properties.area_km2 || 0);
    const u = { code: r.code, short: r.short || r.code, name: r.name, kind: r.kind, since: r.since, isos: feats.map((f) => f.properties.iso) };
    S.unions.push(u);
    addToIndex({ cat: "union", name: r.name, alt: [r.short, r.code].filter((x, k, a) => x && x !== r.name && a.indexOf(x) === k).join(" / ") || null, kind: `${r.kind} · since ${r.since}`, feats, ids, layer: "countries", mask: "land",
                 weight: 1e10, union: r.code, flag: "ORG-" + r.code,   // (2026-12-08: organizations' flags by ORG-code -- apart from countries')
                 info: [`${ids.length} countries`, people ? `${fmtPop(people)} people` : null, area ? `${fmt(Math.round(area))} km²` : null] });
  }
}
export function indexRivers(L) {                                           // a river: every line of one river (from where it is first wide to its end), together
  const add = addToIndex, rv = new Map();
  L.rivers.forEach((f, i) => { const p = f.properties; if (!p.name) return; const k = p.river || p.wikidata || p.name; if (!rv.has(k)) rv.set(k, []); rv.get(k).push(i); });
  for (const ids of rv.values()) {
    const fs = ids.map((i) => L.rivers[i]), p = fs[0].properties, wmax = Math.max(...fs.map((f) => f.properties.width_max_m || 0));
    const km = p.river_km || fs.reduce((n, f) => n + (f.properties.length_km || 0), 0);
    add({ cat: "river", name: p.name, alt: (p.names_local || []).join(" / ") || null, kind: "river", feats: fs, ids, layer: "rivers", weight: km * 1e3, info: [`${fmt(km)} km drawn`, `up to ${fmt(wmax)} m wide`] });
  }
}
export function indexAreas(L) {                                            // the areas: each by its name; the parts of one (North and South Pacific) also together, by their common name
  const add = addToIndex, byWd = new Map();
  L.areas.forEach((f, i) => {
    const p = f.properties;
    if (!f.has()) return;
    add({ cat: "area", name: p.name, alt: p.name_en || p.name_local, kind: p.kind, feats: [f], ids: [i], layer: "areas", mask: p.mask, at: p.label, weight: 1e7 / (1 + (p.rank ?? 9)) });
    if (p.wikidata) { if (!byWd.has(p.wikidata)) byWd.set(p.wikidata, []); byWd.get(p.wikidata).push(i); }
  });
  for (const ids of byWd.values()) {
    const fs = ids.map((i) => L.areas[i]), names = new Set(fs.map((f) => f.properties.name));
    if (fs.length < 2 || names.size < 2 || !fs[0].properties.name_en) continue;
    const p = fs[0].properties;
    add({ cat: "area", name: p.name_en, kind: p.kind, feats: fs, ids, layer: "areas", mask: p.mask, weight: 2e7 / (1 + (p.rank ?? 9)) });
  }
}
// the main lines: a road by its number or name -- its lines of that number that meet end to end (Germany's A1 and
// Italy's are two; a motorway's "A1" is found with its kind)
export const ROAD_MIN_FOUND_KM = 10;                                       // (a few km of a first-class road: too many to name)
export function indexLines(L, layers) {
  const add = addToIndex;
  for (const layer of layers) {
    const by = new Map();
    L[layer].forEach((f, i) => { const p = f.properties, k = p.ref || p.name; if (!k || !f.has() || (layer === "roads" && lengthKm(f) < ROAD_MIN_FOUND_KM)) return; if (!by.has(k)) by.set(k, []); by.get(k).push(i); });
    for (const all of by.values()) {
      const up = new Map(all.map((i) => [i, i])), find = (i) => { while (up.get(i) !== i) i = up.get(i); return i; }, end = new Map();
      for (const i of all) { for (const k of endsOf(L[layer][i])) { const j = end.get(k); if (j == null) end.set(k, i); else up.set(find(i), find(j)); } }
      const parts = new Map(); for (const i of all) { const r = find(i); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(i); }
      for (const ids of parts.values()) {
        const fs = ids.map((i) => L[layer][i]), p = fs[0].properties, km = fs.reduce((s, f) => s + lengthKm(f), 0);
        const kind = layer === "motorways" ? p.class : layer === "roads" ? `${p.class} road` : layer === "railways" ? (p.highspeed ? "high-speed railway" : "railway") : `${p.substance} pipeline`;
        add({ cat: "line", name: p.name || p.ref, alt: p.ref, kind, feats: fs, ids, layer, weight: km * 10, info: [`${fmt(Math.round(km))} km`, p.operator] });
      }
    }
  }
}
// a point layer: each point by its name (a monument weighs less than a city of its name -- Rabat the city before Rabat
// the World Heritage Site)
export function indexPoints(k) {
  const add = addToIndex, countryName = Object.fromEntries(Map0.countries.map((f) => [f.properties.iso, f.properties.name]));
  for (const [set, kindOf, weight, info] of [
    [S.src.cities, (p) => `${p.capital === "country" ? "capital" : "city"} · ${p.country || "?"}`, (p) => p.population, (p) => [`${fmtPop(p.population)} people`, countryName[p.country]]],
    [S.src.monuments, (p) => `${p.kind} · ${p.country || "?"}`, (p) => (4 - (p.level ?? 3)) * 2e4 + (p.visitors || 0) / 1e3, (p) => [p.visitors ? `${fmt(p.visitors)} visitors/yr${p.visitors_year ? " (" + p.visitors_year + ")" : ""}` : null, countryName[p.country]]],
    [S.src.airports, (p) => `airport · ${p.country || "?"}`, (p) => (p.passengers || 0) / 10, (p) => [[p.iata, p.icao].filter(Boolean).join(" / "), p.city, p.passengers ? `${fmtPop(p.passengers)} passengers/yr` : null]],
    [S.src.mines, (p) => `${p.type.replace(/\//g, ", ")} mine · ${p.country || "?"}`, (p) => 50 - (p.rank || 0), (p) => [p.status, p.output && `${p.output} a year`, p.opened && `opened ${p.opened}`, p.closed && `closed ${p.closed}`, countryName[p.country]]],
    [S.src.dams, (p) => `dam · ${p.country || "?"}`, (p) => 40 - (p.rank || 0), (p) => [p.height && `${fmt(+p.height)} m high`, p.river && `on the ${p.river}`, p.reservoir, p.opened && `opened ${p.opened}`, countryName[p.country]]],
    [S.src.nature, (p) => p.kind, (p) => (p.elevation_m || 0) * 100, (p) => [p.elevation_m != null && `${fmt(p.elevation_m)} m`]],
    [S.src.events, (p) => `${p.kind} · ${showDay(p.date)}`, (p) => (p.wikipedias || 0) * 100, (p) => [p.part_of, p.calendar === "julian" ? "Julian calendar" : null, p.place === "location" ? "at the place it happened in" : null, `${p.wikipedias} Wikipedias`]],
  ]) {
    if (!set || set !== S.src[k]) continue;
    for (const c of set.sets || []) {                               // (a conurbation: found as one, its members listed -- data.js citiesOf)
      const names = c.members.map((i) => set.features[i].properties).map((p) => p.country === c.country || countryName[p.country] === p.name ? p.name : `${p.name} (${countryName[p.country] || p.country})`);
      const mines = k === "mines";                                  // (a mining district: data.js minesOf)
      add({ cat: "point", src: k, name: c.name, alt: c.aka || null, kind: `${mines ? "mining district" : "conurbation"} · ${c.country}`, at: c.at, weight: mines ? 60 + c.members.length : c.population,
            feats: [{ type: "Feature", geometry: { type: "Point", coordinates: c.at }, properties: { name: c.name, population: c.population, country: c.country, region: c.region, district: mines ? c.members.length : undefined } }],
            info: mines ? [`${names.length} mines`, countryName[c.country], names.join(", ")] : [`${fmtPop(c.population)} people`, countryName[c.country], `${names.length} cities: ${names.join(", ")}`] });
    }
    for (const f of set.features) {
      const p = f.properties;
      add({ cat: "point", src: k, name: p.name, alt: [p.aka, p.name_local || p.name_en].filter(Boolean).join(" / ") || null, kind: kindOf(p), feats: [f], at: f.geometry.coordinates, weight: weight(p), info: info(p),   // (name_en: a peak's or cape's -- Cabo de Hornos, Cape Horn)
            ...(set === S.src.events ? { span: [p.date, p.date] } : {}) });   // (an event: chosen, the historical map on its day)
    }
  }
}
// TYPING NARROWS: a query that only adds letters to the last one can match nothing the last one did not, so it looks
// only among those (every match, not the 30 shown) -- the first letter scans the ~55,000 names, the rest a handful.
// (The names stay in memory: a scan of them takes milliseconds; IndexedDB would make each one slower, not faster.)
S.narrow = { n: null, size: -1, hits: null };
// A name not found as typed is looked for by its FORGIVING KEY too (fuzzyKey, as the game matches): ranked after those
// found as typed. (Narrowing stays sound: both the typed text and its key must only have grown.)
export function search(q) {
  const n = norm(q).trim(), f = fuzzyKey(q), loose = f.length >= 3;
  if (!n) return [];                                                // (loose: a key of three letters or more -- one or two, too loose to look for)
  // (the last hits narrow only if they were looked for the same way: "cha" -- key "ca", too short -- kept no Khartoum, so "chart" must look anew)
  const N = S.narrow, pool = N.n !== null && n.startsWith(N.n) && f.startsWith(N.f) && (N.loose || !loose) && N.size === index.length ? N.hits : index;   // (the index grows as bio and history load)
  const out = [], hits = [];
  for (const e of pool) {
    let s = 9;
    e.keys.forEach((k, j) => {                                       // (its own name spelled as typed first, then another of its names: 0.5)
      const i = k.indexOf(n);
      if (i >= 0) s = Math.min(s, k === n ? ((j === 0 && norm(e.name) === k) || (e.union && j === 1) ? 0 : 0.5) : i === 0 ? 1 : /[\s\-'(]/.test(k[i - 1]) ? 2 : 3);   // (a union's short name its own: NATO, not Åland's islet)
    });
    if (s === 9 && loose) for (const k of e.fkeys) { const i = k.indexOf(f); if (i >= 0) s = Math.min(s, k === f ? 4 : i === 0 ? 5 : 6); }
    if (s < 9) { out.push([s, -e.weight, e]); hits.push(e); }
  }
  S.narrow = { n, f, loose, size: index.length, hits };
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);                 // (an exact name first; of several alike -- two Valencias -- the most people)
  return out.slice(0, 30).map((r) => r[2]);
}
