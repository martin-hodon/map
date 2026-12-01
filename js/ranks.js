// ranks.js -- the RANKINGS: a side view (beside the map on a wide screen, in its place on a phone) that orders what the
// map has by a number: countries by their people, area or density (in the world or a continent), a country's states
// so, cities by their people (in the world, a continent, a country or a state), rivers by their length, peaks by their
// height, seas, gulfs and bays by their area. A row chosen is selected on the map (flown to, named); on a phone the
// map comes back for it, and the button returns to the list as it was.
// The numbers are the map's own (population, area_km2, density, elevation_m) but for a river's length and a sea's
// area: Wikidata's (data/measures.json: build/measures.py) -- the map traces only a river's wide part and a sea without
// holes for its islands. Its rows are the search's (one a country, a river of many lines, England whole).
// THE MAP COLOURED BY IT: while the list is open (and "colour the map" ticked) the map shows the list -- what it ranks
// in seven shades by its NUMBER (the darkest from the top's, each shade's bounds a factor lower -- see cutsOf), with everything else of its kind
// plain (the country colours left out): countries and states filled, seas and gulfs, ranges, deserts and islands
// filled, rivers drawn over in their shade, cities as dots (by their people) and peaks as triangles. Each row's bar is in its
// shade, and a key under the choices gives each shade's numbers. On a phone a row chosen hides the list but not its
// colours: they stay on the map until the list is closed with its ×. A new scope (a continent, a country, a state) is
// flown to.
// WHAT IS GROWN AND MINED (2026-11-28): "crops grown" and "mined" rank the states of the world (or of a continent, a
// country), or the countries, by the tonnes a year of a crop or a raw material (data/stats.json: build/stats.py --
// crops MapSPAM's 2010 by state, and fruit, nuts, spices and vegetables FAOSTAT's by country (2026-11-30, grouped in the menu by stats.json "group"), the mined the USGS's and the BGS's for a country, shared out over its states by its mines'
// reports). A country whose figure is not shared out over its states (none, or too little known of its mines) is
// ranked among the states as itself, whole. Each list has only what makes 1 % of its first or more (stats.py prune);
// stats.json "shared" names the countries shared out over their states, "how_crops" by what (2026-11-30).
// AIRPORTS AND PORTS (2026-11-30): the map's cities by their airports' passengers a year, or by their container port's
// TEU a year (data/hubs.csv: build/hubs.py -- an airport or a port is its city's, or its metropolis's, or none).
import { S, $, index, fmt, fmtPop, dark, make } from "./state.js";
import { Map0 } from "./geom.js";
import { fetchText, LAYERS, layerLoad } from "./data.js";
import { game } from "./groups.js";
import { flagCode, flagSvg } from "./flags.js";
import { select, fly } from "./select.js";
import { collect } from "./search.js";
import { draw } from "./view.js";
import { scheme } from "./style.js";

S.measures = null; S.stats = null;
const WATER = { "oceans and seas": ["ocean", "sea"], "gulfs and bays": ["gulf", "bay", "inlet", "fjord", "sound", "lagoon", "estuary"], "straits and channels": ["strait", "channel"] };
const LAND = { "mountain ranges": ["mountains"], "deserts": ["desert"], "plateaus": ["plateau"], "peninsulas": ["peninsula"], "islands": ["island"] };
const km2 = (v) => `${fmt(v)} km²`;
const tonnes = (v) => v >= 1e6 ? `${+(v / 1e6).toPrecision(3)} million t` : `${fmt(v)} t`;
const STAT = (noun, label) => ({ noun, label, by: {}, within: "stat", short: (v) => v >= 1e6 ? `${+(v / 1e6).toPrecision(2)}M` : v >= 1e4 ? `${+(v / 1e3).toPrecision(2)}k` : fmt(v), add: true, share: true });
// each list: what it orders (rows), by which numbers, within what
export const LISTS = {
  countries: { noun: "countries", label: "countries", by: { population: fmtPop, area: km2, density: (v) => `${fmt(v)} /km²` }, within: "continent" },
  states: { noun: "states", label: "states of a country", by: { population: fmtPop, area: km2, density: (v) => `${fmt(v)} /km²` }, within: "country" },
  cities: { noun: "cities", label: "cities", by: { population: fmtPop }, within: "place" },
  airports: { noun: "cities", label: "airports", by: { passengers: (v) => `${fmtPop(v)} passengers` }, within: "place", hub: "passengers", short: (v) => fmtPop(v), add: true, share: true },
  ports: { noun: "cities", label: "container ports", by: { containers: (v) => `${fmtPop(v)} TEU` }, within: "place", hub: "teu", short: (v) => fmtPop(v), add: true, share: true },
  rivers: { noun: "rivers", label: "rivers", by: { length: (v) => `${fmt(v)} km` } },
  peaks: { noun: "peaks", label: "mountains (peaks)", by: { height: (v) => `${fmt(v)} m` } },
  water: { noun: "", label: "seas, gulfs, straits", by: { area: km2 }, within: "water" },
  land: { noun: "", label: "ranges, deserts, islands…", by: { area: km2 }, within: "land" },
  crops: STAT("places", "crops grown (t a year)"),
  mining: STAT("places", "mined (t a year)"),
};
// LISTS (2026-11-30): what the map has that no number orders -- the voyages, the wars, the currents, the unions... --
// in the same panel (the "Lists" button), in the order of their time or their names, each row chosen as a ranking's
const year = (e) => +(/^-?\d+/.exec(e.span?.[0] || "") || [0])[0];
const span = (e) => e.kind.split(" · ")[1] || "";
const byName = (a, b) => a.name.localeCompare(b.name);
export const LISTED = {
  voyages: { label: "voyages of discovery", noun: "voyages", of: (e) => e.cat === "voyage", sort: (a, b) => year(a) - year(b), sub: (e) => e.alt, v: span },
  wars: { label: "wars and campaigns", noun: "wars", of: (e) => e.cat === "war" && !(S.wars?.G[e.war]?.parent >= 0), sort: (a, b) => year(a) - year(b) || byName(a, b), sub: (e) => e.kind.split(" · ")[0], v: span,
          note: "the wars of the historical map, its campaigns within them listed under each war's panel" },
  unions: { label: "unions of countries", noun: "unions", of: (e) => e.cat === "union", sort: byName, sub: (e) => e.kind.split(" · ")[0], v: (e) => `${e.ids.length} countries` },
  conurbations: { label: "conurbations", noun: "conurbations", of: (e) => e.kind?.startsWith("conurbation"), sort: (a, b) => b.weight - a.weight, sub: (e) => Map0.countries.find((f) => f.properties.iso === e.kind.split(" · ")[1])?.properties.name, v: (e) => fmtPop(e.weight) },
  capitals: { label: "capitals of countries", noun: "capitals", of: (e) => e.cat === "point" && e.src === "cities" && e.feats[0].properties.capital === "country", sort: byName,
              sub: (e) => Map0.countries.find((f) => f.properties.iso === e.feats[0].properties.country)?.properties.name, v: () => "" },
  currents: { label: "ocean currents", noun: "currents", of: (e) => e.cat === "current", sort: byName, sub: () => "", v: (e) => e.kind.split(" ")[0] },
  plates: { label: "tectonic plates", noun: "plates", of: (e) => e.cat === "plate", sort: byName, sub: () => "", v: () => "" },
  zones: { label: "time offsets", noun: "offsets", of: (e) => e.cat === "zone" && e.kind.startsWith("time offset"), sort: (a, b) => a.offset - b.offset, sub: (e) => e.alt || "", v: (e) => e.feats.length === 1 ? "1 country or state" : `${e.feats.length} countries and states` },
};
const R = { list: "countries", by: "population", within: "", open: false, paint: true, mode: "rank", listed: "voyages" }, RS = R;
try { Object.assign(R, JSON.parse(localStorage.ranks || "{}"), { open: false }); } catch (e) { }
const save = () => { try { localStorage.ranks = JSON.stringify(R); } catch (e) { } };
const PANEL = { list: "rk-list", by: "rk-by", within: "rk-within" };

const countryOf = () => Object.fromEntries(Map0.countries.map((f) => [f.properties.iso, f.properties]));
const regionOf = () => Object.fromEntries(Map0.regions.map((f) => [f.properties.iso, f.properties]));
// the rows of a list: { e (the search's entry), name, sub, v } -- of the list's choices R (the panel's), or a game's
export function rows(R = RS) {
  const C = countryOf(), out = [], p0 = (e) => e.feats[0].properties;
  if (R.list === "countries") for (const e of index) {
    if (e.cat !== "country" || e.kind === "continent") continue;
    const p = p0(e); if (R.within && p.continent !== R.within) continue;
    out.push({ e, name: e.name, sub: p.subtype === "dependency" ? `dependency of ${C[p.sovereign]?.name || p.sovereign}` : p.continent, v: { population: p.population, area: p.area_km2, density: p.density }[R.by] });
  }
  if (R.list === "states") for (const e of index) {
    if (e.cat !== "region") continue;
    const p = p0(e), whole = e.feats.length > 1;           // (England: its nine regions together)
    if (!whole && p.part_of) continue;
    if (p.country !== R.within) continue;
    const pop = whole ? e.feats.reduce((s, f) => s + (f.properties.population || 0), 0) : p.population, area = whole ? e.feats.reduce((s, f) => s + (f.properties.area_km2 || 0), 0) : p.area_km2;
    out.push({ e, name: e.name, sub: p.iso, v: { population: pop, area, density: area ? pop / area : null }[R.by] });
  }
  const hub = LISTS[R.list]?.hub;                                   // (airports, ports: the cities by data/hubs.csv's numbers)
  if ((R.list === "cities" || hub) && S.src.cities) {
    const Rg = regionOf(), F = new Set(S.src.cities.features), [scope, code] = (R.within || "world:").split(":");
    for (const e of index) {
      if (e.cat !== "point" || !F.has(e.feats[0])) continue;
      const p = p0(e), cont = (p.region && Rg[p.region]?.continent) || C[p.country]?.continent;
      if ((scope === "continent" && cont !== code) || (scope === "country" && p.country !== code) || (scope === "state" && p.region !== code)) continue;
      const h = hub && S.hubs?.get(p.wikidata);
      if (hub && !h?.[hub]) continue;
      out.push({ e, name: e.name, sub: hub ? [hub === "teu" ? h.ports : h.airports, C[p.country]?.name].filter((x) => x && x !== e.name).join(", ") : [p.capital === "country" ? "capital" : null, Rg[p.region]?.name, C[p.country]?.name].filter(Boolean).join(", "), v: hub ? h[hub] : p.population });
    }
  }
  if (R.list === "rivers") for (const e of index) {
    if (e.cat !== "river") continue;
    const wd = e.feats.map((f) => f.properties.wikidata).find(Boolean), v = S.measures?.length_km[wd];
    if (v) out.push({ e, name: e.name, sub: e.alt || "", v });
  }
  if (R.list === "peaks" && S.src.nature) {
    const F = new Set(S.src.nature.features.filter((f) => f.properties.kind === "peak"));
    for (const e of index) if (e.cat === "point" && F.has(e.feats[0]) && p0(e).elevation_m != null) out.push({ e, name: e.name, sub: p0(e).name_en && p0(e).name_en !== e.name ? p0(e).name_en : "", v: p0(e).elevation_m });
  }
  if (R.list === "crops" || R.list === "mining") {
    const T = S.stats?.[R.list]?.[R.by] || {}, how = R.list === "mining" ? S.stats.how[R.by] || {} : {}, [scope, code] = (R.within || "states:").split(":");
    const val = (p) => T[p.iso || p.overture] || 0, covered = new Set(S.stats?.shared?.[R.by] || []);   // (shared out over its states: not itself among them, though its states under 1 % of the first are gone)
    const note = (iso) => /^country/.test(how[iso] || "") ? "the whole country (its mines too little known to share out)" : R.list === "crops" && S.stats.year?.[R.by] ? "the whole country (no map of where it grows)" : "the whole country";
    if (scope === "countries") for (const e of index) {
      if (e.cat !== "country" || e.kind === "continent") continue;
      const p = p0(e); out.push({ e, name: e.name, sub: p.continent, v: T[p.iso] });
    } else {
      for (const e of index) {
        if (e.cat !== "region") continue;
        const p = p0(e), whole = e.feats.length > 1;
        if (!whole && p.part_of) continue;
        if ((scope === "continent" && p.continent !== code) || (scope === "country" && p.country !== code)) continue;
        const v = whole ? e.feats.reduce((s, f) => s + val(f.properties), 0) : val(p);
        if (v > 0) { covered.add(p.country); out.push({ e, name: e.name, sub: C[p.country]?.name || p.country, v }); }
      }
      for (const e of index) {                              // (a country not shared out: itself, whole)
        if (e.cat !== "country" || e.kind === "continent") continue;
        const p = p0(e);
        if (covered.has(p.iso) || !(T[p.iso] > 0) || (scope === "continent" && p.continent !== code) || (scope === "country" && p.iso !== code)) continue;
        out.push({ e, name: e.name, sub: note(p.iso), v: T[p.iso] });
      }
    }
  }
  if (R.list === "water" || R.list === "land") {
    const kinds = (R.list === "water" ? WATER : LAND)[R.within] || [], best = new Map();
    for (const e of index) {                                // (a sea in parts -- the North and South Pacific -- once, whole)
      if (e.cat !== "area" || !kinds.includes(e.kind)) continue;
      const wd = p0(e).wikidata, v = S.measures?.area_km2[wd];
      if (v && (!best.has(wd) || e.feats.length > best.get(wd).e.feats.length)) best.set(wd, { e, name: e.name, sub: e.kind, v });
    }
    out.push(...best.values());
  }
  return out.filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
}

// the choices: what, by what, within what (each list its own) -- into the panel's selects, or a game's (ids: PANEL's)
export function choices(R, ids) {
  const L = LISTS[R.list];
  $(ids.list).value = R.list;
  const by = $(ids.by), groups = S.stats?.group?.[R.list]; by.innerHTML = "";
  if (groups) for (const [label, ks] of Object.entries(groups)) {   // (the crops by kind: stats.json "group")
    const g = make("optgroup", { label }); ks.filter((k) => L.by[k]).forEach((k) => g.append(new Option(k, k))); by.append(g);
  } else for (const k of Object.keys(L.by)) by.append(new Option(k, k));
  if (!L.by[R.by]) R.by = Object.keys(L.by)[0];
  by.value = R.by; by.hidden = Object.keys(L.by).length < 2;
  within(R, $(ids.within));
}
function within(R, sel) {
  const L = LISTS[R.list], C = Map0.countries.map((f) => f.properties);
  sel.innerHTML = ""; sel.hidden = !L.within;
  const add = (v, t) => sel.append(new Option(t, v));
  const conts = [...new Set(C.map((p) => p.continent).filter(Boolean))].sort();
  const countries = C.filter((p) => p.subtype !== "continent").sort((a, b) => a.name.localeCompare(b.name));
  if (L.within === "continent") { add("", "the world"); conts.forEach((c) => add(c, c)); }
  if (L.within === "country") { const has = new Set(Map0.regions.map((f) => f.properties.country)); countries.filter((p) => has.has(p.iso)).forEach((p) => add(p.iso, p.name)); }
  if (L.within === "place") {
    add("world:", "the world");
    const g1 = make("optgroup", { label: "a continent" }); conts.forEach((c) => g1.append(new Option(c, "continent:" + c)));
    const g2 = make("optgroup", { label: "a country" }); countries.forEach((p) => g2.append(new Option(p.name, "country:" + p.iso)));
    sel.append(g1, g2);
    const [scope, code] = (R.within || "").split(":"), cc = scope === "state" ? code.split("-")[0] : scope === "country" ? code : null;
    const st = Map0.regions.map((f) => f.properties).filter((p) => p.country === cc && !p.part_of).sort((a, b) => a.name.localeCompare(b.name));
    if (st.length) { const g3 = make("optgroup", { label: `a state of ${C.find((p) => p.iso === cc)?.name}` }); st.forEach((p) => g3.append(new Option(p.name, "state:" + p.iso))); sel.append(g3); }
  }
  if (L.within === "stat") {
    add("states:", "the world, by state"); add("countries:", "the world, by country");
    const g1 = make("optgroup", { label: "a continent's states" }); conts.forEach((c) => g1.append(new Option(c, "continent:" + c)));
    const has = new Set(Map0.regions.map((f) => f.properties.country));
    const g2 = make("optgroup", { label: "a country's states" }); countries.filter((p) => has.has(p.iso)).forEach((p) => g2.append(new Option(p.name, "country:" + p.iso)));
    sel.append(g1, g2);
  }
  if (L.within === "water" || L.within === "land") Object.keys(L.within === "water" ? WATER : LAND).forEach((k) => add(k, k));
  if (![...sel.options].some((o) => o.value === R.within)) R.within = sel.options[0]?.value ?? "";
  sel.value = R.within;
}
// THE SHADES, the lowest to the top (2026-11-26: one ramp per colour scheme, style.js -- soft, bold, earth -- each from its
// own palest to its strongest, a step in lightness and turning hue apart so neighbours read as two; on the dark scheme
// from dim to bright). In HCL: the hue from h0 to h1, the lightness from L0 to L1, the chroma from c0 to c1
const RAMPS = {
  soft:  { light: { h0: 95, h1: -45, L0: 95, L1: 32, c0: 30, c1: 55 }, dark: { h0: 95, h1: -45, L0: 24, L1: 82, c0: 18, c1: 52 } },
  bold:  { light: { h0: 100, h1: -60, L0: 93, L1: 28, c0: 55, c1: 75 }, dark: { h0: 100, h1: -60, L0: 26, L1: 85, c0: 30, c1: 75 } },
  earth: { light: { h0: 95, h1: 15, L0: 92, L1: 28, c0: 22, c1: 40 }, dark: { h0: 95, h1: 15, L0: 24, L1: 80, c0: 16, c1: 40 } },
};
const RAMPED = new Map();
export const rampColour = (k) => {
  const key = scheme() + dark() + k;
  if (!RAMPED.has(key)) {
    const r = RAMPS[scheme()][dark() ? "dark" : "light"], t = k / 6;
    RAMPED.set(key, d3.hcl(r.h0 + (r.h1 - r.h0) * t, r.c0 + (r.c1 - r.c0) * t, r.L0 + (r.L1 - r.L0) * t).formatHex());
  }
  return RAMPED.get(key);
};
// THE SHADES BY VALUE (2026-11-26; till then a seventh of the rows a shade: the rivers' first shade ran from 560 to 6,600 km).
// Each shade's lower bound a factor below the one above it, from the top's: the factor such that the six steps reach the
// value nine-tenths down the list, but never more than ×2.5 (a shade's values within that of each other) -- about halving
// for the rivers (3,000+, 1,500, 750...), ×2.5 for countries' people, ×1.5 for peaks -- each bound a round number (1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5 times a power of ten) where the steps are
// wide, two figures where narrow. cuts: the bounds, highest first; a value under the last is the palest
const NICE = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10];
const nice = (x) => { const k = 10 ** Math.floor(Math.log10(x)); return NICE.map((n) => n * k).reduce((a, b) => Math.abs(Math.log(b / x)) < Math.abs(Math.log(a / x)) ? b : a); };
export function cutsOf(vs) {
  const pos = vs.filter((v) => v > 0).sort((a, b) => b - a);
  if (!pos.length) return [];
  const top = pos[0], low = pos[Math.floor(0.9 * (pos.length - 1))];
  if (!(top > low)) return [];                                        // (all alike: one shade, the darkest)
  const f = Math.min(2.5, Math.max(1.02, (top / low) ** (1 / 6))), cuts = [];   // (at most ×2.5 a step: a shade no wider than that -- the bottom one takes what is left)
  for (let i = 1; i <= 6; i++) {
    const c = f >= 1.6 ? nice(top / f ** i) : +(top / f ** i).toPrecision(2);
    if (!cuts.length || c < cuts.at(-1)) cuts.push(c);
  }
  return cuts;
}
export const shadeBy = (v, cuts) => { let s = 6; for (const c of cuts) { if (v >= c) return s; s--; } return cuts.length ? s : 6; };
let cuts = [];
const shadeOf = (k) => shadeBy(shown[k].v, cuts);                    // (k: the place in the list, from 0)
// what the map draws for the list shown (view.js), or null: { layer, mask, unit (countries, states: the country colours
// left out), lines (rivers), by: [ids of each shade], dots: [{ at, shade, r }] the last first }
let painted = null;
let kept = false;                                                   // (the list hidden for a row on a phone: its colours kept)
// RIVERS KEPT: the rivers' lines are let go a few minutes after their layer is switched off (data.js: RELEASE), and with
// them every river's shape -- so while the list or a game (rankgame.js) ranks rivers they are kept, and read again first
S.keepLayer = (name) => name === "rivers" && (((R.open || kept) && R.list === "rivers") || (game.open && game.rk?.list === "rivers"));
export const riversReady = async (list) => { if (list === "rivers" && !LAYERS.rivers.ready) await layerLoad("rivers"); };
export const rankMap = () => (R.open || kept) && R.paint ? painted : null;
function paintOf() {
  if (!shown.length) return null;
  const e0 = shown[0].e, n = shown.length;
  if (e0.cat === "point") {
    const top = shown[0].v;
    return { peaks: R.list === "peaks", dots: shown.map((r, k) => ({ at: r.e.feats[0].geometry.coordinates, shade: shadeOf(k), r: R.list === "cities" || LISTS[R.list].hub ? 2 + 7 * Math.sqrt(r.v / top) : 2.5 + 0.6 * shadeOf(k) })).reverse() };
  }
  const by = Array.from({ length: 7 }, () => []), by2 = Array.from({ length: 7 }, () => []);
  let mixed = false;
  shown.forEach((r, k) => { const other = r.e.layer !== e0.layer; mixed ||= other; (other ? by2 : by)[shadeOf(k)].push(...r.e.ids); });
  const P = { layer: e0.layer, by };
  if (mixed) P.more = [{ layer: e0.layer === "regions" ? "countries" : "regions", by: by2 }];
  if (e0.layer === "countries" || e0.layer === "regions") P.unit = true;
  else if (e0.layer === "rivers") P.lines = true;
  else P.mask = e0.mask;
  return P;
}
// the key: each shade with the numbers of its rows (from its last to its first)
function key() {
  const k = $("rk-key"), L = LISTS[R.list], n = shown.length; k.innerHTML = "";
  k.hidden = !R.paint || !n;
  if (k.hidden) return;
  const short = (v) => L.short ? L.short(v) : R.by === "population" ? fmtPop(v) : L.by[R.by](v).replace(/ (km²|km|m|\/km²)$/, "");
  for (let s = 0; s < 7; s++) {
    const rows = shown.filter((_, j) => shadeOf(j) === s); if (!rows.length) continue;
    const lo = rows.at(-1).v, hi = rows[0].v, c = 6 - s, from = cuts[c], to = cuts[c - 1];   // (its bounds: the key reads 3,000+, 1,500–3,000, … under 75)
    const label = !cuts.length ? (lo === hi ? short(lo) : `${short(lo)}–${short(hi)}`) : from == null ? `<${short(to)}` : to == null ? `${short(from)}+` : `${short(from)}–${short(to)}`;
    k.append(make("span", { innerHTML: `<i style="background:${rampColour(s)}"></i>`, title: `${fmt(rows.length)} ${L.noun || "of them"}: ${L.by[R.by](lo)} – ${L.by[R.by](hi)}` }));
    k.lastChild.append(label);
  }
}
// a new scope flown to: a continent, a country, a state
export function flyWithin(R = RS) {
  const [scope, code] = LISTS[R.list].within === "place" || LISTS[R.list].within === "stat" ? (R.within || "world:").split(":") : [LISTS[R.list].within, R.within];
  const e = scope === "continent" ? index.find((x) => x.kind === "continent" && x.name === code)
    : scope === "country" ? index.find((x) => x.cat === "country" && x.feats[0].properties.iso === code)
    : scope === "state" ? index.find((x) => x.cat === "region" && x.feats[0].properties.iso === code) : null;
  if (e) { const geom = collect(e.feats); fly({ cat: "area", geom, at: d3.geoCentroid(geom) }); }
}
let shown = [], limit = 100;
export function render() {
  $("rk-title").textContent = R.mode === "list" ? "Lists" : "Rankings";
  $("rk-paint-l").hidden = $("rk-key").hidden = R.mode === "list";
  if (R.mode === "list") return renderList();
  const L = LISTS[R.list];
  if ($("rk-list").dataset.mode !== "rank") { $("rk-list").innerHTML = ""; for (const [k, x] of Object.entries(LISTS)) $("rk-list").append(new Option(x.label, k)); $("rk-list").dataset.mode = "rank"; }
  choices(R, PANEL); save();
  shown = rows(); limit = 100; cuts = cutsOf(shown.map((r) => r.v));
  const sum = shown.reduce((s, r) => s + r.v, 0), add = L.add || R.by === "population" || (R.list !== "water" && R.list !== "land" && R.by === "area");
  $("rk-sum").textContent = `${fmt(shown.length)} ${L.noun || R.within}` + (add && shown.length ? ` · ${L.by[R.by](sum)} in all` : "")
    + (R.list === "rivers" ? " · the whole river's length (Wikidata)" : R.list === "water" || R.list === "land" ? " · area (Wikidata)"
      : R.list === "airports" ? " · a year, each airport's latest known (Wikidata); a city's airports summed" : R.list === "ports" ? " · a year, 2024 (Lloyd's List, via Wikipedia): the 70 busiest container ports"
      : R.list === "crops" ? (S.stats?.year[R.by] ? ` · a year to ${Math.max(...Object.values(S.stats.year[R.by]))} (FAOSTAT)${Object.keys(S.stats.how_crops?.[R.by] || {}).length ? `; by state in ${Object.keys(S.stats.how_crops[R.by]).length === 1 ? "1 country" : Object.keys(S.stats.how_crops[R.by]).length + " countries"} (${[...new Set(Object.values(S.stats.how_crops[R.by]))].join(", ")})` : ", whole countries"}` : " · a year about 2010 (MapSPAM)") : R.list === "mining" ? ` · a year to ${Math.max(...Object.values(S.stats?.year[R.by] || { a: 2024 }))} (USGS, BGS); a state's estimated from its mines` : "");
  painted = paintOf(); key(); $("rk-paint").checked = R.paint;
  fill(); draw();
}
function fill() {
  const ol = $("rk-rows"), L = LISTS[R.list], top = shown[0]?.v || 1, sum = shown.reduce((s, r) => s + r.v, 0);
  ol.innerHTML = "";
  shown.slice(0, limit).forEach((r, k) => {
    const li = document.createElement("li");
    const share = (R.by === "population" || L.share) && sum ? ` · ${(100 * r.v / sum).toFixed(r.v / sum >= .1 ? 0 : 1)}%` : "";
    li.innerHTML = `<span class="n">${k + 1}</span><span class="nm">${flagSvg(flagCode(r.e), 11, { cls: "fl", outline: false })}</span><span class="v"></span><i style="width:${(100 * r.v / top).toFixed(1)}%${R.paint ? `;background:${rampColour(shadeOf(k))};opacity:1` : ""}"></i>`;
    li.querySelector(".nm").append(r.name, make("small", { textContent: r.sub ? " " + r.sub : "" }));
    li.querySelector(".v").textContent = L.by[R.by](r.v); li.title = L.by[R.by](r.v) + share;
    li.onclick = () => { for (const x of ol.children) x.classList.remove("on"); li.classList.add("on"); $("q").value = r.e.name; select(r.e); if (matchMedia("(max-width: 700px)").matches) openRanks(false, true); };
    ol.append(li);
  });
  if (shown.length > limit) {
    const more = make("li", { className: "more", textContent: `${fmt(shown.length - limit)} more…` });
    more.onclick = () => { limit += 200; fill(); }; ol.append(more);
  }
}
// a list: its rows in their order, a short note at the right (the years, the people) instead of a number
function renderList() {
  const L = LISTED[R.listed] || LISTED[R.listed = "voyages"], sel = $("rk-list");
  if (sel.dataset.mode !== "list") { sel.innerHTML = ""; for (const [k, x] of Object.entries(LISTED)) sel.append(new Option(x.label, k)); sel.dataset.mode = "list"; }
  sel.value = R.listed; $("rk-by").hidden = $("rk-within").hidden = true;
  save(); painted = null;
  const es = index.filter((e) => { try { return L.of(e); } catch (er) { return false; } }).sort(L.sort);
  $("rk-sum").textContent = `${fmt(es.length)} ${L.noun}` + (L.note ? ` · ${L.note}` : "");
  const ol = $("rk-rows"); ol.innerHTML = "";
  es.forEach((e, k) => {
    const li = document.createElement("li");
    li.innerHTML = `<span class="n">${k + 1}</span><span class="nm"></span><span class="v"></span>`;
    li.querySelector(".nm").append(e.name, make("small", { textContent: L.sub(e) ? " " + L.sub(e) : "" }));
    li.querySelector(".v").textContent = L.v(e) || "";
    li.title = [e.name, e.kind].filter(Boolean).join(" · ");
    li.onclick = () => { for (const x of ol.children) x.classList.remove("on"); li.classList.add("on"); $("q").value = e.name; select(e); if (matchMedia("(max-width: 700px)").matches) openRanks(false, true); };
    ol.append(li);
  });
  draw();
}
export async function openRanks(open, keep = false, mode = R.mode) {
  R.open = open; R.mode = mode; kept = keep; $("ranks").hidden = !open; $("ranks-btn").hidden = $("lists-btn").hidden = open; document.body.classList.toggle("ranking", open);
  if (!open) return void draw();
  await loadMeasures(); await riversReady(R.list); render();
}
// data/stats.json: its crops and materials the lists' choices, in its order
export async function loadStats() {
  if (S.stats) return;
  const t = await fetchText("stats.json"); S.stats = t ? JSON.parse(t) : { crops: {}, mining: {}, how: {}, year: {} };
  for (const k of ["crops", "mining"]) LISTS[k].by = Object.fromEntries(Object.keys(S.stats[k]).map((n) => [n, tonnes]));
  // data/hubs.csv (build/hubs.py): a city's airports and their passengers, its container port and its TEU, by wikidata
  const h = d3.csvParse(((await fetchText("hubs.csv")) || "").split("\n").filter((l) => l[0] !== "#").join("\n"));
  S.hubs = new Map(h.map((r) => [r.wikidata, { passengers: +r.passengers || 0, teu: +r.teu || 0, airports: r.airports.split(" ").slice(0, 4).join(" "), ports: r.ports }]));
}
export async function loadMeasures() { if (!S.measures) { const t = await fetchText("measures.json"); S.measures = t ? JSON.parse(t) : { length_km: {}, area_km2: {} }; } await loadStats(); }
export function init() {
  for (const id of ["g-rlist"]) { $(id).innerHTML = ""; for (const [k, L] of Object.entries(LISTS)) $(id).append(new Option(L.label, k)); }
  $("ranks-btn").onclick = () => { if (S.src) openRanks(true, false, "rank"); };
  $("lists-btn").onclick = () => { if (S.src) openRanks(true, false, "list"); };
  $("rk-close").onclick = () => openRanks(false);
  $("rk-list").onchange = async () => { if (R.mode === "list") { R.listed = $("rk-list").value; return renderList(); } R.list = $("rk-list").value; R.within = ""; await riversReady(R.list); render(); };
  $("rk-by").onchange = () => { R.by = $("rk-by").value; render(); };
  $("rk-within").onchange = () => { R.within = $("rk-within").value; render(); flyWithin(); };
  $("rk-paint").onchange = () => { R.paint = $("rk-paint").checked; render(); };
}
// (another colour scheme chosen: the list's bars and the key in its ramp too -- the map is redrawn by ui.js)
$("palette").addEventListener("change", () => { if (R.open || kept) { key(); fill(); } });
