// FLAGS AND COATS OF ARMS FROM TEXT: a flag written as a line -- France `blue | white | red`, Germany `[3:5] black /
// red / gold`, Japan `white + red disc size 0.6` -- drawn to SVG or onto a canvas, the same shapes either way. A coat of
// arms is the same language in a shield (`[shield] ...`), and a part of one can be another flag or arms (`@castile`).
// The whole language is in flags.html (the gallery and an editor); the definitions are data/flags/*.txt (Flags.FILES:
// colors -- every colour by name, `name #rgb` --, components -- the parts and motifs --, crowns -- those of the crown engine --,
// countries, dependencies, states, unions, arms; read in that order and joined).
//
//   const lib = Flags.library(text)                 the definitions file: `CODE: definition` a line (# a comment)
//   lib.svg("FR", { height: 20 })                    an <svg> string;  Flags.svg("blue | white | red", ...) one alone
//   lib.draw(ctx, "FR", x, y, w, h)                  onto a canvas (w or h null: from the flag's own ratio)
//   lib.image("FR", 20)                              a canvas of it, kept: for drawImage on a map
//   lib.has("FR"), lib.ratio("FR"), lib.codes, lib.gaps (the codes defined as `-`: no flag), lib.errors
(function (root) {
"use strict";

// ---- colours: by name, from data/flags/colors.txt (Flags.FILES' first: `name #rgb`, one hex digit a channel), read by
// library() before the definitions; or written out, #rgb / #rrggbb
const COLORS = {};
const COLOR_LINE = /^([a-z][a-z0-9-]*)\s+(#[0-9a-f]{3}|#[0-9a-f]{6})$/i;
const color = (name) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(name) ? name : COLORS[name];
const isColor = (name) => !!color(name);

class FlagError extends Error { constructor(msg, at) { super(at == null ? msg : `${msg} (at ${at + 1})`); this.at = at; } }

// ---- the language ----------------------------------------------------------------------------------------------
//   def      := [shape] {styles} expr         [2:3] (height:width, the default), [1:1], [shield] (iberian, french: other
//                                             shields; any with its own h:w: [iberian 6:5]; [iberian 0.25 1.214:1]: its foot a half ellipse a quarter of the height deep), [pennant], [round], [burgee] (Ohio's)
//                                             {gold #c8b100}: a style named for a colour repaints it throughout, and in all it uses
//   expr     := field ('+' charge)*           charges drawn over the field, in order
//             | ('+' charge)+                a motif: charges alone, no field (a constellation), used as + @name
//   field    := cols ('/' cols)*              bands top to bottom
//   cols     := part ('|' part)*              bands hoist to fly
//   part     := atom ['*' weight]             a band's share (1 by default): red / yellow*2 / red
//   atom     := colour | '(' expr ')' | @name | division '(' args ')'
//   charge   := [colour [colour]] shape {modifier}    or   canton|box|shield|circle '(' expr ')' {modifier}   or  @name {modifier}
//   modifier := at x,y | size s | size w,h | w s | n k | rot deg | points k | r s | span deg | t s | from x,y | to x,y | near | far (a ring: its lower / upper half alone)
//             | ring | row | arc | grid r,c | flip | flipv | outline (a shape as lines, w wide: a star as its line star)
//             | repeat n by dx,dy (n copies, each shifted by dx,dy: a poly's in its box, any other charge's at)
//             | aim x,y (the charge turned to face that point: a star's top point, a crescent's opening; rot adds to it)
//             | out d (its middle d from `at` toward the aim) | back d (its middle d short of the aim point)
//             | hole s (a crescent's inner disc, s wide; with aim, out / back place the hole's middle, not the crescent's)
//   {unit U} after the [shape]: its numbers in a drawing's own units, the field U high (a construction sheet's: Pakistan
//             {unit 20}) -- at x,y from its part's top left corner, size, w, aim, out, back, hole in them too
//             | smooth (a poly's or line's points joined by a curve through them; x,y! a corner in it)
//             | mirror (the charge again, mirrored about its middle: for a poly or line give one side, and an outline
//                       that starts and ends on the middle, x = 0.5, is joined to its mirror image as one)
//   poly x,y x,y … [/ x,y x,y …]               outlines, filled even-odd (a / starts the next: a hole, or another piece)
//   path "M … A … Z"                          an SVG path's data (M L H V A Q T C S Z, true arcs and curves), filled nonzero; from x,y
//                                             to x,y: its own units' corners laid on the box (0,0 to 1,1); mirror: again mirrored about
//                                             the box's middle; open: its lines drawn w wide (flat: butt ends, sharp corners); repeat n by;
//                                             turn n; edge e: outlined e wide in the second colour (an SVG's stroke)
//   line x,y x,y … [/ x,y x,y …]               lines w wide, with round ends: a stroke of a pen
//   bar from x,y to x,y w a,b                 a bar a wide at its start, b at its end, its edges bowing out to the wide end
//                                             (the flared arms of Slovakia's cross; w a: straight)
//   steps x,y dy dx dy dx … [/ …]             outlines of right angles: from x,y down dy, across dx, down… (grid gx,gy: the
//                                             numbers in those units -- a drawing's own: Belarus's ornament, grid 200,900)
//   text "WORDS"                              letters (A-Z, 0-9, accents) drawn as strokes, size their height, w the pen's width;
//                                             r bends their line round a circle that wide (of the height; minus: the other way)
//   strings x,y … / x,y …                     n lines straight down, evenly spaced, from the first curve to the second (a harp's)
//   quills x,y … / x,y …                      n strokes w wide with round ends, the i-th from the first curve to the second, each
//                                             at the same share along both (a row of feathers, a fanned tail); edge e: a rim in c1
//                                             taper: each a pointed feather w wide at its base; mirror: the fan again about the middle
//   arch                                      a round arch's band, size its outer width,height (from the springing up), t its
//                                             thickness (of the half-width, 0.3), span deg (180); edge e: a rim in c1
//   volute                                    a scroll: a spiral n turns (2.25) in from size wide, a line w wide (flip: the other way)
//   ribbon "WORDS"                            a band size length,width (of the field's width, height), its ends forked, r bent as
//                                             text; its words on it in the second colour
const SHAPES = ["rect", "shield", "iberian", "french", "pennant", "round", "burgee", "sling", "slant"];
const ARMS = new Set(["shield", "iberian", "french"]);    // (the shields: a coat of arms' shapes)
const DIVISIONS = new Set(["quarterly", "up", "down", "x", "stripes", "pales", "checky", "lozengy"]);
const BOXES = new Set(["canton", "box", "shield", "circle"]);
const MODS_NUM = new Set(["size", "w", "n", "rot", "points", "r", "span", "t", "inner", "k", "d", "turn", "tilt", "repeat", "cross", "edge", "big", "small", "space", "out", "back", "hole", "fruit"]);
const MODS_PAIR = new Set(["at", "from", "to", "grid", "by", "aim"]);
const WORDS = new Set(["text", "path", "ribbon", "figure", "beast", "bird", "crown", "crux", "tree", "ship", "wreath", "eagle", "lion", "castle", "helm", "anchor", "vine", "spray"]);   // (the charges that take "words"; a figure or beast its pose)
const OPTIONAL_WORDS = new Set(["anchor", "helm", "vine", "spray"]);                     // (these take words if given: a plain anchor)
const MODS_FLAG = new Set(["ring", "row", "arc", "flip", "flipv", "outline", "smooth", "mirror", "grain", "taper", "oval", "blunt", "radial", "near", "far", "oak", "open", "flat"]);

function tokenize(s) {
  const out = [], re = /\s*(?:(#[0-9a-fA-F]{3,6}\b)|(-?\d*\.?\d+)|(@?[A-Za-z_][\w.-]*)|([|/+*(),\[\]:!{}])|"([^"]*)")/y;
  let m, i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    if (/^\s*$/.test(s.slice(i))) break;
    if (!(m = re.exec(s))) throw new FlagError(`can't read "${s.slice(i).trim().slice(0, 12)}"`, i);
    const at = m.index + m[0].length - (m[5] != null ? m[5].length + 2 : (m[1] || m[2] || m[3] || m[4]).length);
    if (m[5] != null) out.push({ t: "str", v: m[5], at });
    else if (m[1]) out.push({ t: "word", v: m[1].toLowerCase(), at });
    else if (m[2]) out.push({ t: "num", v: parseFloat(m[2]), at });
    else if (m[3]) out.push(m[3][0] === "@" ? { t: "ref", v: m[3].slice(1), at } : { t: "word", v: m[3].toLowerCase(), at });
    else out.push({ t: m[4], at });
    i = re.lastIndex;
  }
  out.push({ t: "end", at: s.length });
  return out;
}

function parse(text) {
  const T = tokenize(text);
  let p = 0;
  const peek = (k = 0) => T[p + k], next = () => T[p++];
  const want = (t) => { const x = next(); if (x.t !== t) throw new FlagError(`expected "${t}" but found ${show(x)}`, x.at); return x; };
  const show = (x) => x.t === "end" ? "the end" : x.t === "word" || x.t === "ref" ? `"${x.v}"` : x.t === "num" ? x.v : `"${x.t}"`;
  const num = () => { const x = next(); if (x.t !== "num") throw new FlagError(`expected a number but found ${show(x)}`, x.at); return x.v; };

  let shape = "rect", ratio = 2 / 3, cut = 0.75;
  if (peek().t === "[") {
    next();
    if (peek().t === "num") { const h = num(); want(":"); const w = num(); ratio = h / w; }
    else { const x = next(); if (x.t !== "word" || !SHAPES.includes(x.v)) throw new FlagError(`unknown shape ${show(x)}`, x.at); shape = x.v;
           ratio = { shield: 1.2, iberian: 1.15, french: 1.12, pennant: 1.22, round: 1, burgee: 8 / 13, slant: 1 / 2, rect: ratio }[shape];
           if (shape === "iberian" || shape === "french") cut = 0;
           if ((shape === "slant" || shape === "iberian" || shape === "french") && peek().t === "num" && peek(1).t !== ":") cut = num();   // ([slant 0.73]: where the cut fly meets the foot, of the width; [iberian 0.25]: the foot a half ellipse that deep, of the height; [french 0.9]: the sides straight that far down (0.8))
           if (peek().t === "num") { const h = num(); want(":"); const w = num(); ratio = h / w; } }
    want("]");
  }
  const styles = {}; let unit = 0;                                    // ({star points 7}: how every star of it is drawn; {name …}: style name)
  while (peek().t === "{") { next(); const x = next(); if (x.t !== "word") throw new FlagError(`a style wants a name: {star …}`, x.at);
    if (x.v === "unit") { unit = num(); if (!(unit > 0)) throw new FlagError("{unit U} wants a number above 0", x.at); want("}"); continue; }   // ({unit 20}: the field 20 high)
    const st = { colors: [], mods: {}, at: x.at, from: isColor(x.v) ? color(x.v) : null }; while (peek().t === "word" && isColor(peek().v)) st.colors.push(color(next().v));
    modifiers(st); want("}"); styles[x.v] = st; }
  const body = expr();
  if (peek().t !== "end") throw new FlagError(`unexpected ${show(peek())}`, peek().at);
  return { shape, ratio, cut, body, styles, unit, motif: body.k === "layer" && !body.base };

  function expr() {
    const base = peek().t === "+" ? null : field(), charges = [];
    while (peek().t === "+") { next(); charges.push(charge()); }
    return charges.length ? { k: "layer", base, charges } : base;
  }
  // (each level gives {node, wt}: a lone band keeps its weight for the level above -- the yellow*2 of red / yellow*2 / red)
  function field() { return split("/", "h", () => split("|", "v", part)).node; }
  function split(op, dir, sub) {
    const items = [sub()];
    while (peek().t === op) { next(); items.push(sub()); }
    return items.length === 1 ? items[0] : { node: { k: "split", dir, parts: items.map((q) => ({ node: q.node, wt: q.wt ?? 1 })) } };
  }
  function part() {
    const node = atom();
    if (peek().t === "*") { next(); return { node, wt: num() }; }
    return { node, wt: undefined };
  }
  function atom() {
    const x = next();
    if (x.t === "(") { const e = expr(); want(")"); return e; }
    if (x.t === "ref") return { k: "ref", name: x.v, at: x.at };
    if (x.t === "word" && isColor(x.v)) return { k: "color", c: color(x.v) };
    if (x.t === "word" && DIVISIONS.has(x.v) && peek().t === "(") {
      next(); const args = [];
      do { args.push(peek().t === "num" ? next().v : expr()); } while (peek().t === "," && next());
      want(")");
      return { k: "div", name: x.v, args, at: x.at };
    }
    throw new FlagError(`expected a colour, "(", @name or a division but found ${show(x)}`, x.at);
  }
  function charge() {
    const colors = [];
    while (peek().t === "word" && isColor(peek().v)) colors.push(color(next().v));
    const x = next(), ch = { colors, mods: {}, at: x.at };
    if (x.t === "ref") { ch.shape = "ref"; ch.sub = { k: "ref", name: x.v, at: x.at }; }
    else if (x.t === "word" && BOXES.has(x.v) && peek().t === "(") { next(); ch.shape = x.v; ch.sub = expr(); want(")"); }
    else if (x.t === "word" && CHARGES[x.v]) ch.shape = x.v;
    else throw new FlagError(`unknown charge ${show(x)}`, x.at);
    if (x.t === "word" && peek().t === "num" && (x.v === "stars" || x.v === "trigram")) ch.mods.n = next().v;   // (stars 12, trigram 101)
    if (WORDS.has(ch.shape) && !(OPTIONAL_WORDS.has(ch.shape) && peek().t !== "str")) { const q = next(); if (q.t !== "str") throw new FlagError(`${ch.shape} wants its words in quotes: ${ch.shape} "…"`, q.at); ch.text = q.v; }
    modifiers(ch);
    if (ch.shape === "path") {                                          // path "M … A … Z": SVG path data, its from x,y → to x,y the box
      const [x0, y0] = ch.mods.from || [0, 0], [x1, y1] = ch.mods.to || [1, 1]; delete ch.mods.from; delete ch.mods.to;
      ch.rings = svgRings(ch.text, x.at).map((q) => Object.assign(q.map(([u, v]) => [(u - x0) / (x1 - x0), (v - y0) / (y1 - y0)]), { closed: q.closed }));
    }
    if (ch.shape === "steps") {                                         // steps x,y dy dx dy …: from a corner, down, across, down…
      ch.rings = [];
      do {
        const a = num(); want(","); const ring = [a, num()];
        while (peek().t === "num") ring.push(num());
        if (ring.length < 4) throw new FlagError("steps wants a corner and two moves or more", x.at);
        ch.rings.push(ring);
      } while (peek().t === "/" && peek(1).t === "num" && next());
      modifiers(ch);
    }
    if (ch.shape === "poly" || ch.shape === "line" || ch.shape === "strings" || ch.shape === "quills") {   // poly x,y x,y x,y ... (fractions of the field; x,y! a corner)
      ch.rings = [];
      do {
        const ring = [];
        while (peek().t === "num") { const a = num(); want(","); const q = [a, num()]; if (peek().t === "!") { next(); q.push(true); } ring.push(q); }
        if (ring.length < (ch.shape === "poly" ? 3 : 2)) throw new FlagError(`${ch.shape} wants ${ch.shape === "poly" ? "three" : "two"} points or more`, x.at);
        ch.rings.push(ring);
      } while (peek().t === "/" && peek(1).t === "num" && next());
      modifiers(ch);
    }
    return ch;
  }
  function modifiers(ch) { for (;;) {
      const m = peek();
      if (m.t !== "word") break;
      if (m.v === "style") { next(); const q = next(); if (q.t !== "word") throw new FlagError(`style wants a name`, q.at); ch.mods.style = q.v; continue; }
      if (MODS_FLAG.has(m.v)) { next(); ch.mods[m.v] = true; continue; }
      if (MODS_NUM.has(m.v) || MODS_PAIR.has(m.v)) {
        next(); const a = num();
        if (peek().t === "," && peek(1).t === "num") { next(); ch.mods[m.v] = [a, num()]; }
        else if (MODS_PAIR.has(m.v)) throw new FlagError(`"${m.v}" wants two numbers: x,y`, m.at);
        else ch.mods[m.v] = a;
        continue;
      }
      break;
  } }
}

// ---- drawing: a definition becomes OPS -- fills, strokes and clipped groups of them, with SVG path data in the
// flag's own units -- which svg() writes as elements and draw() paints with Path2D ---------------------------------
const f2 = (v) => Math.round(v * 100) / 100;
const darker = (c, k = 0.6) => { if (/^#[0-9a-f]{3}$/i.test(c)) c = "#" + [...c.slice(1)].map((h) => h + h).join("");   // (#rgb: the colour names' form)
  const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c;   // (a colour's shade: a beast's far legs, its hooves)
  return "#" + [0, 2, 4].map((i) => Math.round(parseInt(m[1].slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join(""); };
const rectD = (x, y, w, h) => `M${f2(x)} ${f2(y)}H${f2(x + w)}V${f2(y + h)}H${f2(x)}Z`;
const polyD = (pts) => "M" + pts.map((q) => `${f2(q[0])} ${f2(q[1])}`).join("L") + "Z";
const lineD = (pts) => "M" + pts.map((q) => `${f2(q[0])} ${f2(q[1])}`).join("L");
// a curve through the points, each one's tangent along the way from the point before it to the one after; at a corner
// (q[2]) or an open end none, so the curve comes straight at it
// the same curve as points, each piece in k steps (to find where a line meets it)
function curvePts(pts, closed, k = 12) {
  const n = pts.length, at = (i) => pts[(i + n) % n], out = [pts[0]];
  const along = (i) => { if (at(i)[2] || (!closed && (i === 0 || i === n - 1))) return null;
    const a = at(i - 1), b = at(i + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = at(i), q = at(i + 1), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) / 3, s = along(i), e = along(i + 1);
    const c1 = s ? [p[0] + s[0] * l, p[1] + s[1] * l] : [p[0] + dx / 3, p[1] + dy / 3], c2 = e ? [q[0] - e[0] * l, q[1] - e[1] * l] : [q[0] - dx / 3, q[1] - dy / 3];
    for (let j = 1; j <= k; j++) { const t = j / k, u = 1 - t;
      out.push([0, 1].map((a) => u * u * u * p[a] + 3 * u * u * t * c1[a] + 3 * u * t * t * c2[a] + t * t * t * q[a])); } }
  return out;
}
function curveD(pts, closed) {
  const n = pts.length, at = (i) => pts[(i + n) % n];
  const along = (i) => { if (at(i)[2] || (!closed && (i === 0 || i === n - 1))) return null;
    const a = at(i - 1), b = at(i + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  let d = `M${f2(pts[0][0])} ${f2(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = at(i), q = at(i + 1), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) / 3, s = along(i), e = along(i + 1);
    d += `C${f2(s ? p[0] + s[0] * l : p[0] + dx / 3)} ${f2(s ? p[1] + s[1] * l : p[1] + dy / 3)} ${f2(e ? q[0] - e[0] * l : q[0] - dx / 3)} ${f2(e ? q[1] - e[1] * l : q[1] - dy / 3)} ${f2(q[0])} ${f2(q[1])}`;
  }
  return closed ? d + "Z" : d;
}
// a poly's or line's outline and its mirror image about the middle: one outline if it ends on the middle, else two
// SVG path data to rings of points: M L H V A Q T C S Z, absolute and relative; arcs a point every 3 degrees, curves 16 points
function svgRings(d, at) {
  const tk = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [], out = []; let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = "", cur = null, lc = null, lq = null;
  const n = () => { const v = parseFloat(tk[i++]); if (!isFinite(v)) throw new FlagError(`path: a number expected in "${d.slice(0, 30)}…"`, at); return v; };
  const flush = (closed) => { if (cur && cur.length > 1) { cur.closed = closed; out.push(cur); } cur = null; };
  const bez = (pts, t) => { let q = pts; while (q.length > 1) q = q.slice(1).map((p, k) => [q[k][0] + (p[0] - q[k][0]) * t, q[k][1] + (p[1] - q[k][1]) * t]); return q[0]; };
  while (i < tk.length) {
    if (/[a-zA-Z]/.test(tk[i])) cmd = tk[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === "Z") { flush(true); x = sx; y = sy; lc = lq = null; continue; }
    if (!cur) cur = [[x, y]];
    if (C === "M") { flush(false); x = ox + n(); y = oy + n(); sx = x; sy = y; cur = [[x, y]]; cmd = rel ? "l" : "L"; lc = lq = null; continue; }
    if (C === "L") { x = ox + n(); y = oy + n(); cur.push([x, y]); lc = lq = null; }
    else if (C === "H") { x = ox + n(); cur.push([x, y]); lc = lq = null; }
    else if (C === "V") { y = (rel ? y : 0) + n(); cur.push([x, y]); lc = lq = null; }
    else if (C === "C" || C === "S" || C === "Q" || C === "T") {
      const p0 = [x, y]; let ps;
      if (C === "C") ps = [p0, [ox + n(), oy + n()], [ox + n(), oy + n()]];
      else if (C === "S") ps = [p0, lc ? [2 * x - lc[0], 2 * y - lc[1]] : p0, [ox + n(), oy + n()]];
      else if (C === "Q") ps = [p0, [ox + n(), oy + n()]];
      else ps = [p0, lq ? [2 * x - lq[0], 2 * y - lq[1]] : p0];
      const e = [ox + n(), oy + n()]; ps.push(e);
      for (let k = 1; k <= 16; k++) cur.push(bez(ps, k / 16));
      if (C === "C" || C === "S") { lc = ps[2]; lq = null; } else { lq = ps[1]; lc = null; }
      x = e[0]; y = e[1];
    } else if (C === "A") {
      let rx = Math.abs(n()), ry = Math.abs(n()); const ph = n() * Math.PI / 180, fa = n(), fs = n(), ex = ox + n(), ey = oy + n();
      const cp = Math.cos(ph), sp = Math.sin(ph), dx = (x - ex) / 2, dy = (y - ey) / 2, x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
      const lam = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry); if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
      const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1, co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
      const cxp = co * rx * y1 / ry, cyp = -co * ry * x1 / rx, ccx = cp * cxp - sp * cyp + (x + ex) / 2, ccy = sp * cxp + cp * cyp + (y + ey) / 2;
      const ang = (ux, uy) => Math.atan2(uy, ux), t1 = ang((x1 - cxp) / rx, (y1 - cyp) / ry); let dt = ang((-x1 - cxp) / rx, (-y1 - cyp) / ry) - t1;
      if (fs && dt < 0) dt += 2 * Math.PI; if (!fs && dt > 0) dt -= 2 * Math.PI;
      const k = Math.max(2, Math.ceil(Math.abs(dt) / (Math.PI / 60)));
      for (let j = 1; j <= k; j++) { const t = t1 + dt * j / k; cur.push([ccx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, ccy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp]); }
      x = ex; y = ey; lc = lq = null;
    } else throw new FlagError(`path: unknown command ${cmd}`, at);
  }
  flush(false); return out;
}

function mirrored(q, closed) {
  const onIt = (p) => Math.abs(p[0] - 0.5) < 0.002, back = q.map(([x, y, c]) => [1 - x, y, c]).reverse();
  if (onIt(q[0]) && onIt(q[q.length - 1])) return closed ? [[...q, ...back.slice(1, -1)]] : [q, back];
  if (!closed && onIt(q[q.length - 1])) return [[...q, ...back.slice(1)]];
  if (!closed && onIt(q[0])) return [[...back.slice(0, -1), ...q]];
  return [q, back];
}
function outlineD(shape, x, y, w, h, cut) {
  if (shape === "slant") return polyD([[x, y], [x + w, y], [x + w * (cut ?? 0.75), y + h], [x, y + h]]);   // (the fly cut aslant: Greater Poland's)
  if (shape === "shield") return `M${f2(x)} ${f2(y)}H${f2(x + w)}V${f2(y + h * 0.5)}C${f2(x + w)} ${f2(y + h * 0.78)} ${f2(x + w * 0.62)} ${f2(y + h * 0.9)} ${f2(x + w / 2)} ${f2(y + h)}` +
                                 `C${f2(x + w * 0.38)} ${f2(y + h * 0.9)} ${f2(x)} ${f2(y + h * 0.78)} ${f2(x)} ${f2(y + h * 0.5)}Z`;
  if (shape === "iberian") { const r = cut > 0 && cut < 1 ? h * cut : Math.min(w / 2, h / 2);   // (round at the foot: Spain's, Portugal's; cut: a flatter foot, that deep)
    return polyD([[x, y], [x + w, y], ...arc(x + w / 2, y + h - r, w / 2, r, 0, Math.PI, 32), [x, y]]); }
  if (shape === "french") { const A = cut > 0 && cut < 1 ? cut : 0.8, [B, C, D] = A === 0.8 ? [0.9, 0.91, 0.92] : [0.5, 0.55, 0.6].map((k) => A + (1 - A) * k);   // (cut: the sides straight that far down)
    return `M${f2(x)} ${f2(y)}H${f2(x + w)}V${f2(y + h * A)}Q${f2(x + w)} ${f2(y + h * B)} ${f2(x + w * 0.64)} ${f2(y + h * C)}` +   // (square, a point at the foot)
                                 `Q${f2(x + w * 0.54)} ${f2(y + h * D)} ${f2(x + w / 2)} ${f2(y + h)}Q${f2(x + w * 0.46)} ${f2(y + h * D)} ${f2(x + w * 0.36)} ${f2(y + h * C)}` +
                                 `Q${f2(x)} ${f2(y + h * B)} ${f2(x)} ${f2(y + h * A)}Z`; }
  if (shape === "round") return polyD(arc(x + w / 2, y + h / 2, w / 2, h / 2, 0, 2 * Math.PI, 48));
  if (shape === "sling") return `M${f2(x + w / 2)} ${f2(y)}C${f2(x + w * 0.8)} ${f2(y + h * 0.12)} ${f2(x + w)} ${f2(y + h * 0.3)} ${f2(x + w)} ${f2(y + h * 0.52)}` +   // (a sling stone, pointed at both ends: Guam's seal)
                               `C${f2(x + w)} ${f2(y + h * 0.74)} ${f2(x + w * 0.78)} ${f2(y + h * 0.9)} ${f2(x + w / 2)} ${f2(y + h)}C${f2(x + w * 0.22)} ${f2(y + h * 0.9)} ${f2(x)} ${f2(y + h * 0.74)} ${f2(x)} ${f2(y + h * 0.52)}` +
                               `C${f2(x)} ${f2(y + h * 0.3)} ${f2(x + w * 0.2)} ${f2(y + h * 0.12)} ${f2(x + w / 2)} ${f2(y)}Z`;
  if (shape === "burgee") return polyD([[x, y], [x + w, y + h * 3 / 16], [x + w * 10 / 13, y + h / 2], [x + w, y + h * 13 / 16], [x, y + h]]);   // (swallow-tailed: Ohio's)
  if (shape === "pennant") return polyD([[x, y], [x + w, y + h * 0.5137], [x + w * 0.3687, y + h * 0.5137], [x + w * 0.9615, y + h], [x, y + h]]);   // (Nepal's, its border's outer edge by the constitution's construction)
  return rectD(x, y, w, h);
}
const arc = (cx, cy, rx, ry, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
// a line from a to b carried on past both ends (so a wide stroke's square ends lie outside the field)
const longLine = (a, b, k = 3) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return [[a[0] - dx * k, a[1] - dy * k], [b[0] + dx * k, b[1] + dy * k]]; };

// the charges: each a default size and place (fractions of the field; size of its height), and how it is drawn
const CHARGES = {
  // lines across the field (w: their width, of the field's height)
  bar:     { w: 0.1 },                                                 // (from x,y to x,y; w a,b: wide a at the start, b at the end)
  cross:   { w: 0.2, line: (R, c, m) => [longLine([R.x, c[1]], [R.x + R.w, c[1]], 0.1), longLine([c[0], R.y], [c[0], R.y + R.h], 0.1)] },
  nordic:  { w: 0.2, at: [0.37, 0.5], line: (R, c) => CHARGES.cross.line(R, c) },
  saltire: { w: 0.2, line: (R) => [longLine([R.x, R.y], [R.x + R.w, R.y + R.h], 0.1), longLine([R.x + R.w, R.y], [R.x, R.y + R.h], 0.1)] },
  band:    { w: 0.2, line: (R, c) => [longLine([R.x, c[1]], [R.x + R.w, c[1]], 0.1)] },
  pale:    { w: 0.2, line: (R, c) => [longLine([c[0], R.y], [c[0], R.y + R.h], 0.1)] },
  // a wave across: n waves over the width, r high (of the height)
  wave:    { w: 0.06, line: (R, c, m) => { const n = m.n ?? 4, a = (m.r ?? 0.03) * R.h, q = [];
    if (m.rot) {                                                   // (rot: turned about `at`, a crest there, long enough to cross the flag; n waves a width)
      const L = Math.hypot(R.w, R.h), per = R.w / n, k = Math.ceil(L / per) * 24, t = m.rot * Math.PI / 180, ct = Math.cos(t), st = Math.sin(t);
      for (let i = -k; i <= k; i++) { const u = i / 24 * per, v = -a * Math.cos(2 * Math.PI * i / 24); q.push([c[0] + u * ct - v * st, c[1] + u * st + v * ct]); } return [q]; }
    for (let i = -2; i <= n * 24 + 2; i++) { const x = R.x + i / (n * 24) * R.w; q.push([x, c[1] - a * Math.cos(2 * Math.PI * i / 24)]); } return [q]; } },   // (a crest at the hoist)
  // (the diagonals, through `at`: the middle unless moved)
  bend:    { w: 0.25, line: (R, c) => [longLine([c[0] - R.w / 2, c[1] - R.h / 2], [c[0] + R.w / 2, c[1] + R.h / 2], 0.2)] },
  rise:    { w: 0.25, line: (R, c) => [longLine([c[0] - R.w / 2, c[1] + R.h / 2], [c[0] + R.w / 2, c[1] - R.h / 2], 0.2)] },
  // a Y on its side: from the hoist's two corners to `at`, and on to the fly
  pall:    { w: 0.2, at: [0.33, 0.5], line: (R, c) => [[R.x, R.y], [R.x, R.y + R.h]].map((k) => [[k[0] - (c[0] - k[0]) * 0.3, k[1] - (c[1] - k[1]) * 0.3], c, [R.x + R.w * 1.1, c[1]]]), join: "miter" },
  border:  { w: 0.1, outline: true },
  // shapes at a place (at: their middle) of a size
  disc: { size: 0.5 }, pie: { size: 0.5, span: 45 }, ring: { size: 0.5 }, star: { size: 0.3 }, stars: { size: 0.12 }, crescent: { size: 0.5 }, plus: { size: 0.6 },
  square: { size: 0.5 }, diamond: { size: [0.86, 0.8] }, sun: { size: 0.5 }, wheel: { size: 0.5 }, chakra: { size: 0.5 }, taegeuk: { size: 0.5 },
  triangle: { size: 0.5 }, poly: {}, path: { w: 0.02 }, line: { w: 0.02 }, quills: { w: 0.03 }, branch: { size: 0.08, w: 0.012 }, steps: {}, text: { size: 0.1 }, ribbon: { size: [0.6, 0.08] }, script: { size: [0.55, 0.22] }, triskele: { size: 0.7 }, trigram: { size: 0.25 }, figure: { size: 0.8 }, beast: { size: 0.6 }, bird: { size: 0.6 }, crown: { size: 0.3 }, tree: { size: 0.6 }, ship: { size: 0.6 }, wreath: { size: 0.6 }, eagle: { size: 0.6 }, lion: { size: 0.6 }, castle: { size: 0.6 }, helm: { size: 0.6 }, anchor: { size: 0.3 }, vine: { size: 0.3 }, spray: { size: 0.15 }, crux: { size: 0.6667 }, strings: { w: 0.01 }, arch: { size: [0.8, 0.4] }, volute: { size: 0.1, w: 0.008 },
  // a field within the field: canton (from the top left: size its width and height), box, shield, circle (at their middle)
  canton: { size: [0.5, 0.5] }, box: { size: [0.5, 0.5] }, shield: { size: 0.5 }, circle: { size: 0.5 }, ref: { size: 0.5 },
};

// {gold #c8b100}: a style named for a colour repaints that colour, in the definition and all it uses (Spain's arms: their own darker gold)
function recolor(ops, styles) {
  const map = {}; for (const k in styles || {}) if (styles[k].from && styles[k].colors[0]) map[styles[k].from] = styles[k].colors[0];   // (from: the named colour, read with the definition)
  if (!Object.keys(map).length) return ops;
  const walk = (list) => list.map((o) => o.ops ? { ...o, ops: walk(o.ops) } : { ...o, ...(o.fill && map[o.fill] ? { fill: map[o.fill] } : {}), ...(o.stroke && map[o.stroke] ? { stroke: map[o.stroke] } : {}) });
  return walk(ops);
}
function compile(def, lib, x, y, w, h) {
  const out = [], seen = [];
  let given = { colors: [], points: null, styles: def.styles || {}, unit: def.unit ? h / def.unit : 0 };   // (what a motif's charges take when they say none; the flag's star styles)
  const R0 = { x, y, w, h, outline: outlineD(def.shape, x, y, w, h, def.cut) };
  out.push({ clip: R0.outline, ops: recolor(node(def.body, R0), def.styles) });
  return out;

  function resolve(name, at) {
    const d = lib && lib.def(name);
    if (!d) throw new FlagError(`no flag "@${name}"`, at);
    if (seen.includes(name)) throw new FlagError(`"@${name}" refers to itself`, at);
    return d;
  }
  function node(n, R) {
    if (n.k === "color") return [{ fill: n.c, d: rectD(R.x, R.y, R.w, R.h) }];
    if (n.k === "ref") { const d = resolve(n.name, n.at); seen.push(n.name); const was = given; given = { ...given, unit: d.unit ? R.h / d.unit : 0 };
      try { return recolor(node(d.body, R), d.styles); } finally { given = was; seen.pop(); } }   // (another definition: its own units, if any)
    if (n.k === "split") return split(n.dir, n.parts, R);
    if (n.k === "div") return division(n, R);
    if (n.k === "layer") {
      const o = n.base ? node(n.base, R) : [];
      for (const ch of n.charges) o.push(...charge(ch, R));
      return [{ clip: R.outline, ops: o }];
    }
    throw new FlagError("?");
  }
  // bands: a plain colour is filled on to the field's far edge, the next band over it (no seam between two)
  function split(dir, parts, R) {
    const total = parts.reduce((a, q) => a + q.wt, 0), o = [];
    let at = 0;
    for (const q of parts) {
      const a = at / total, b = (at + q.wt) / total; at += q.wt;
      const S = dir === "v" ? sub(R, R.x + a * R.w, R.y, (b - a) * R.w, R.h) : sub(R, R.x, R.y + a * R.h, R.w, (b - a) * R.h);
      const n = q.node, base = n.k === "layer" ? n.base : n;       // (a band with charges of its own: its colour so too, the charges over it)
      if (!base || base.k !== "color") { o.push(...node(n, S)); continue; }
      o.push({ fill: base.c, d: dir === "v" ? rectD(S.x, S.y, R.x + R.w - S.x, S.h) : rectD(S.x, S.y, S.w, R.y + R.h - S.y) });
      if (n !== base) o.push({ clip: S.outline, ops: n.charges.flatMap((ch) => charge(ch, S)) });
    }
    return o;
  }
  function piece(n, R, pts, many) {                               // (a part cut out of the field: a triangle, or many diamonds)
    const d = many ? many.map(polyD).join("") : polyD(pts);
    if (n.k === "color") return [{ fill: n.c, d }];
    return [{ clip: d, ops: node(n, R) }];
  }
  function division(n, R) {
    const A = n.args, want = (k, nums = 0) => { if (A.length !== k) throw new FlagError(`${n.name}() wants ${k} parts`, n.at);
      for (let i = 0; i < k; i++) if ((i < nums) !== (typeof A[i] === "number")) throw new FlagError(`${n.name}(): ${i < nums ? "a number" : "a colour or field"} as part ${i + 1}`, n.at); };
    const { x, y, w, h } = R, TL = [x, y], TR = [x + w, y], BL = [x, y + h], BR = [x + w, y + h], C = [x + w / 2, y + h / 2];
    switch (n.name) {
      case "quarterly": want(4); return split("h", [{ node: { k: "split", dir: "v", parts: [{ node: A[0], wt: 1 }, { node: A[1], wt: 1 }] }, wt: 1 },
                                                    { node: { k: "split", dir: "v", parts: [{ node: A[2], wt: 1 }, { node: A[3], wt: 1 }] }, wt: 1 }], R);
      case "up": want(2); return [...node(A[1], R), ...piece(A[0], R, [TL, TR, BL])];       // (a above the line rising to the fly's top)
      case "down": want(2); return [...node(A[1], R), ...piece(A[0], R, [TL, TR, BR])];     // (a above the line falling to the fly's foot)
      case "x": want(4); return [...node(A[0], R), ...piece(A[1], R, [TR, BR, C]), ...piece(A[2], R, [BL, BR, C]), ...piece(A[3], R, [TL, BL, C])];
      case "stripes": case "pales": {
        want(3, 1); const k = Math.max(1, Math.round(A[0]));
        return split(n.name === "stripes" ? "h" : "v", Array.from({ length: k }, (_, i) => ({ node: A[1 + i % 2], wt: 1 })), R);
      }
      case "lozengy": {                                           // (diamonds of b on a, r rows and c columns; a fifth number turns them by
        // that many degrees about the top of the hoist, r and c then any numbers: Bavaria's lozenges, bendwise)
        const turn = A.length === 5 && typeof A[4] === "number" ? A[4] : 0;
        if (A.length !== (turn ? 5 : 4) || typeof A[0] !== "number" || typeof A[1] !== "number" || typeof A[2] === "number" || typeof A[3] === "number")
          throw new FlagError("lozengy() wants rows, columns, two colours or fields, and a turn (degrees) if any", n.at);
        const r = turn ? A[0] : Math.round(A[0]), c = turn ? A[1] : Math.round(A[1]), o = node(A[2], R), dw = w / c, dh = h / r, ps = [];
        const t = turn * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t), to = ([u, v]) => [x + u * cs - v * sn, y + u * sn + v * cs];
        let i0 = 0, i1 = r, j0 = 0, j1 = c;
        if (turn) {                                               // (every cell the turned grid needs to cover the field)
          const uv = [[0, 0], [w, 0], [0, h], [w, h]].map(([a, b]) => [a * cs + b * sn, -a * sn + b * cs]);
          j0 = Math.floor(Math.min(...uv.map((q) => q[0])) / dw) - 1; j1 = Math.ceil(Math.max(...uv.map((q) => q[0])) / dw) + 1;
          i0 = Math.floor(Math.min(...uv.map((q) => q[1])) / dh) - 1; i1 = Math.ceil(Math.max(...uv.map((q) => q[1])) / dh) + 1;
        }
        for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) { const pu = (j + 0.5) * dw, pv = (i + 0.5) * dh;   // (tip to tip: a shows between)
          ps.push([[pu, pv - dh / 2], [pu + dw / 2, pv], [pu, pv + dh / 2], [pu - dw / 2, pv]].map(to)); }
        return [...o, { clip: R.outline, ops: piece(A[3], R, null, ps) }];
      }
      case "checky": {
        want(4, 2); const r = Math.round(A[0]), c = Math.round(A[1]), o = node(A[2], R);
        for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) if ((i + j) % 2) o.push(...node(A[3], sub(R, x + j * w / c, y + i * h / r, w / c, h / r)));
        return o;
      }
    }
    throw new FlagError(`unknown division ${n.name}`, n.at);
  }
  function sub(R, x, y, w, h, shape = "rect", cut) { return { x, y, w, h, outline: outlineD(shape, x, y, w, h, cut) }; }

  function charge(ch, R) {                                       // (outline: the shape's fills drawn as lines instead)
    ch = construct(ch, R);
    if (ch.mods.repeat > 1 && !ch.rings && ch.mods.by) {               // (any charge n times, each shifted by dx,dy of the box: a chain's links)
      const { repeat, by, ...rest } = ch.mods, at = rest.at || (CHARGES[ch.shape] || {}).at || [0.5, 0.5], o = [];
      for (let i = 0; i < Math.round(repeat); i++) o.push(...charge({ ...ch, mods: { ...rest, at: [at[0] + by[0] * i, at[1] + by[1] * i] } }, R));
      return o;
    }
    const o = shapeOps(ch, R), m = ch.mods;
    if (m.mirror && !ch.rings) o.push({ turn: true, rot: 0, sx: -1, sy: 1, cx: R.x + (m.at ? m.at[0] : 0.5) * R.w, cy: R.y, ops: o.slice() });
    if (!m.outline) return o;
    const w = (m.w ?? 0.03) * R.h;
    const lined = (l) => l.map((q) => q.ops ? { ...q, ops: lined(q.ops) } : q.fill ? { stroke: q.fill, width: w, d: q.d, join: "miter" } : q);
    return lined(o);
  }
  // a charge given in a drawing's units ({unit U}) or by aim / out / back / hole: the same in the field's shares
  function construct(ch, R) {
    const m = ch.mods, u = given.unit;
    if (m.built || (!u && !m.aim && m.hole == null)) return ch;   // (built: done once already -- a repeated charge's copies)
    const n = { ...m }, D = CHARGES[ch.shape] || {};
    const pt = (q) => u ? [R.x + q[0] * u, R.y + q[1] * u] : [R.x + q[0] * R.w, R.y + q[1] * R.h];
    const len = (v) => v * (u || R.h);
    if (u && m.size != null) n.size = Array.isArray(m.size) ? [m.size[0] * u / R.w, m.size[1] * u / R.h] : m.size * u / R.h;
    if (u && m.w != null) n.w = Array.isArray(m.w) ? m.w.map((v) => v * u / R.h) : m.w * u / R.h;
    for (const k of ["from", "to"]) if (u && m[k]) n[k] = [m[k][0] * u / R.w, m[k][1] * u / R.h];
    if (u && m.by && !ch.rings) n.by = [m.by[0] * u / R.w, m.by[1] * u / R.h];
    const A = m.at ? pt(m.at) : [R.x + (D.at || [0.5, 0.5])[0] * R.w, R.y + (D.at || [0.5, 0.5])[1] * R.h];
    const S = (Array.isArray(n.size) ? n.size[1] : n.size ?? (Array.isArray(D.size) ? D.size[1] : D.size ?? 0.5)) * R.h;   // (its size, in the field's units)
    let C = A;
    if (m.aim) {
      const P = pt(m.aim), th = Math.atan2(P[1] - A[1], P[0] - A[0]), e = [Math.cos(th), Math.sin(th)];
      const moved = m.out != null ? [A[0] + e[0] * len(m.out), A[1] + e[1] * len(m.out)] : m.back != null ? [P[0] - e[0] * len(m.back), P[1] - e[1] * len(m.back)] : null;
      if (ch.shape === "crescent") { if (moved) n.d = Math.hypot(moved[0] - A[0], moved[1] - A[1]) / S; }
      else if (moved) C = moved;
      n.rot = th * 180 / Math.PI + (STARRY.has(ch.shape) ? 90 : 0) + (m.rot || 0);   // (a star's top point, a crescent's opening, toward it)
    }
    if (m.hole != null) n.k = len(m.hole) / S;
    if (m.at || m.aim) n.at = [(C[0] - R.x) / R.w, (C[1] - R.y) / R.h];
    delete n.aim; delete n.out; delete n.back; delete n.hole; n.built = true;
    return { ...ch, mods: n };
  }
  function shapeOps(ch, R) {
    if (STARRY.has(ch.shape)) { const st = given.styles[ch.mods.style || "star"];   // (a star takes its flag's style: its own words first)
      if (st) ch = { ...ch, colors: ch.colors.length ? ch.colors : st.colors, mods: { ...st.mods, ...ch.mods } }; }
    const D = CHARGES[ch.shape], m = ch.mods, c0 = ch.colors[0] || given.colors[0] || "#ffffff", c1 = ch.colors[1] || given.colors[1] || "#000000";
    const points = m.points || given.points || 5;
    const at = m.at || D.at || [0.5, 0.5], cx = R.x + at[0] * R.w, cy = R.y + at[1] * R.h;
    const size = m.size ?? D.size ?? 0.5;
    const [sw, sh] = Array.isArray(size) ? [size[0] * R.w, size[1] * R.h] : [size * R.h, size * R.h];
    const lw = (m.w ?? D.w ?? 0.1) * R.h;
    const rot = (m.rot || 0) * Math.PI / 180, fx = m.flip ? -1 : 1, fy = m.flipv ? -1 : 1;
    // local (x right, y down, both -0.5..0.5 of the charge's box) to the field
    const place = (pts, bx = cx, by = cy, w = sw, h = sh) => pts.map(([u, v]) => { u *= w * fx; v *= h * fy;
      return [bx + u * Math.cos(rot) - v * Math.sin(rot), by + u * Math.sin(rot) + v * Math.cos(rot)]; });
    place.w = sw; place.h = sh;                                      // (so a point of the field can go through it: bender)
    const fillP = (polys, col = c0, eo = false) => ({ fill: col, d: polys.map(polyD).join(""), eo });

    if (D.line) return [{ stroke: c0, width: lw, d: D.line(R, [cx, cy], m).map(lineD).join(""), join: D.join }];
    if (D.outline) return [{ stroke: c0, width: lw * 2, d: R.outline }];
    switch (ch.shape) {
      case "canton": {
        const S = Array.isArray(size) ? sub(R, R.x, R.y, sw, sh) : sub(R, R.x, R.y, R.w * size, R.h * size);
        return node(ch.sub, S);
      }
      case "ref": {                                                  // (a motif: its charges in a box of its ratio, size 1 -- the field's height -- unless given; rot turns it about its centre, flip flipv mirror it)
        const d = resolve(ch.sub.name, ch.sub.at);
        if (!d.motif) break;
        const z = m.size ?? 1, [w, h] = Array.isArray(z) ? [z[0] * R.w, z[1] * R.h] : [z * R.h / d.ratio, z * R.h];
        const was = given; given = { colors: ch.colors.length ? ch.colors : given.colors, points: m.points || given.points, styles: { ...(d.styles || {}), ...given.styles }, unit: d.unit ? h / d.unit : 0 };
        try { const o = node(ch.sub, sub(R, cx - w / 2, cy - h / 2, w, h));
          return m.rot || m.flip || m.flipv ? [{ turn: true, rot: m.rot || 0, sx: m.flip ? -1 : 1, sy: m.flipv ? -1 : 1, cx, cy, ops: o }] : o; } finally { given = was; }
      }
    }
    switch (ch.shape) {
      case "box": case "shield": case "circle": case "ref": {
        let shape = ch.shape === "box" ? "rect" : ch.shape === "circle" ? "round" : ch.shape, w = sw, h = sh;
        let cut; if (ch.shape === "ref") { const d = resolve(ch.sub.name, ch.sub.at); shape = d.shape; cut = d.cut; if (!Array.isArray(size)) w = sh / d.ratio; }
        else if (ch.shape === "shield" && !Array.isArray(size)) w = sh / 1.2;
        const S = sub(R, cx - w / 2, cy - h / 2, w, h, shape, cut);
        const o = [{ clip: S.outline, ops: node(ch.sub, S) }];   // (a definition's units go with it: node's ref)      // (a shield or arms gets a fine line round it)
        if (ARMS.has(shape)) o.push({ stroke: "#00000033", width: Math.max(0.3, h * 0.012), d: S.outline });
        return o;
      }
      case "disc": { const q = place(arc(0, 0, 0.5, 0.5, 0, 2 * Math.PI, 64)), ew = (m.edge || 0) * R.h;   // (edge e: a rim of the second colour under it, e/2 showing)
        return [...(ew ? [{ stroke: c1, width: ew, d: polyD(q), join: "round" }] : []), fillP([q])]; }
      case "pie": {                                                 // a disc less a slice span degrees wide, its middle toward the fly (rot turns it)
        const g = (m.span ?? D.span) * Math.PI / 360;
        return [fillP([place([[0, 0], ...arc(0, 0, 0.5, 0.5, g, 2 * Math.PI - g, 64)])])];
      }
      case "bar": {                                                 // a bar from one point to the other, w at the first, w2 at the second (w a,b), its edges bowed out toward the wider end
        const [a, b] = (Array.isArray(m.w) ? m.w : [m.w ?? D.w, m.w ?? D.w]).map((v) => v * R.h / 2);
        const P = [R.x + (m.from || [0, 0.5])[0] * R.w, R.y + (m.from || [0, 0.5])[1] * R.h], Q = [R.x + (m.to || [1, 0.5])[0] * R.w, R.y + (m.to || [1, 0.5])[1] * R.h];
        const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1, e = [(Q[0] - P[0]) / L, (Q[1] - P[1]) / L], nn = [-e[1], e[0]], N = 24, left = [], right = [];
        const half = (t) => a < b ? a + (b - a) * t * t : b + (a - b) * (1 - t) * (1 - t);   // (flat where it is narrow, flaring to the wide end)
        for (let i = 0; i <= N; i++) { const t = i / N, h = half(t), x = P[0] + e[0] * L * t, y = P[1] + e[1] * L * t;
          left.push([x + nn[0] * h, y + nn[1] * h]); right.push([x - nn[0] * h, y - nn[1] * h]); }
        return [fillP([[...left, ...right.reverse()]])];
      }
      case "ring": if (m.near || m.far) return [{ stroke: c0, width: m.w != null ? lw : sh * 0.12, d: lineD(place(arc(0, 0, 0.5, 0.5, m.near ? 0 : Math.PI, m.near ? Math.PI : 2 * Math.PI, 40))) }];   // (near / far: its lower or upper half alone -- a band seen
        return [{ stroke: c0, width: m.w != null ? lw : sh * 0.12, d: polyD(place(arc(0, 0, 0.5, 0.5, 0, 2 * Math.PI, 64))) }];   // (size w,h an ellipse; rot turns it)   //  passing in front of, or behind, another: Portugal's sphere)
      case "arch": {                                                // (a round arch's band: size its outer width, height; t its thickness, of the half-width)
        const k = 1 - (m.t ?? 0.3), g = (m.span ?? 180) * Math.PI / 360, ew = (m.edge || 0) * R.h;
        const d = polyD(place([...arc(0, 0.5, 0.5, 1, -Math.PI / 2 - g, -Math.PI / 2 + g, 72), ...arc(0, 0.5, 0.5 * k, k, -Math.PI / 2 + g, -Math.PI / 2 - g, 72)]));
        return [{ fill: c0, d }, ...(ew ? [{ stroke: c1, width: ew, d, join: "round" }] : [])];
      }
      case "volute": {                                              // (a scroll: a spiral n turns in from size wide, w its pen; flip turns it the other way)
        const n = m.n ?? 2.25, N = Math.round(n * 48), pts = [];
        for (let i = 0; i <= N; i++) { const f = i / N, th = f * n * 2 * Math.PI, r = 0.5 * (1 - 0.9 * f); pts.push([r * Math.cos(th), r * Math.sin(th)]); }
        return [{ stroke: c0, width: lw, d: lineD(place(pts)), join: "round", cap: "round" }];
      }
      case "square": return [fillP([place([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]])])];
      case "diamond": return [fillP([place([[0, -0.5], [0.5, 0], [0, 0.5], [-0.5, 0]])])];
      case "triangle": {                                            // from the hoist (flip: from the fly) to a point size of the width in
        const d = (Array.isArray(m.size) ? m.size[0] : m.size ?? 0.5) * R.w, x0 = m.flip ? R.x + R.w : R.x, s = m.flip ? -1 : 1;
        const ty = m.at ? cy : R.y + R.h / 2, half = (m.size && Array.isArray(m.size) ? m.size[1] : 1) * R.h / 2;
        return [fillP([[[x0, ty - half], [x0 + s * d, ty], [x0, ty + half]]])];
      }
      case "poly": case "line": {
        const closed = ch.shape === "poly";
        let rings = (m.mirror ? ch.rings.flatMap((q) => mirrored(q, closed)) : ch.rings).map((q) => q.map(([u, v, c]) => [R.x + u * R.w, R.y + v * R.h, c]));
        if (m.repeat > 1) { const [dx, dy] = m.by || [0, 0], k = Math.round(m.repeat);   // (n copies, each shifted by dx,dy of the box)
          rings = rings.flatMap((q) => Array.from({ length: k }, (_, i) => q.map(([x, y, c]) => [x + i * dx * R.w, y + i * dy * R.h, c]))); }
        if (m.turn > 1) { const k = Math.round(m.turn), ox = R.x + R.w / 2, oy = R.y + R.h / 2, sx = m.oval ? R.w / R.h : 1;   // (n copies turned round the box's middle; oval: round an oval the box's shape)
          rings = rings.flatMap((q) => Array.from({ length: k }, (_, i) => { const a = i * 2 * Math.PI / k, c = Math.cos(a), sn = Math.sin(a);
            return q.map(([x, y, cc]) => { const u = (x - ox) / sx; return [ox + (u * c - (y - oy) * sn) * sx, oy + u * sn + (y - oy) * c, cc]; }); })); }
        const d = rings.map((q) => m.smooth ? curveD(q, closed) : closed ? polyD(q) : lineD(q)).join("");
        const ew = (m.edge || 0) * R.h;                               // (edge: a rim of the second colour, round a poly or under a line)
        if (closed) return [{ fill: c0, d, eo: true }, ...(ew ? [{ stroke: c1, width: ew, d, join: "round" }] : [])];
        return [...(ew ? [{ stroke: c1, width: lw + 2 * ew, d, join: "round", cap: "round" }] : []), { stroke: c0, width: lw, d, join: "round", cap: "round" }];
      }
      case "path": {                                                // (each copy, and the mirror image, a fill of its own: nonzero within it)
        let rings = ch.rings.map((q) => Object.assign(q.map(([u, v]) => [R.x + u * R.w, R.y + v * R.h]), { closed: q.closed }));
        if (m.repeat > 1) { const [dx, dy] = m.by || [0, 0]; rings = Array.from({ length: Math.round(m.repeat) }, (_, i) => rings.map((q) => Object.assign(q.map(([x, y]) => [x + i * dx * R.w, y + i * dy * R.h]), { closed: q.closed }))).flat(); }
        if (m.turn > 1) { const k = Math.round(m.turn), ox = R.x + R.w / 2, oy = R.y + R.h / 2;   // (turn n: n copies turned round the box's middle)
          rings = Array.from({ length: k }, (_, i) => { const a = i * 2 * Math.PI / k, c = Math.cos(a), sn = Math.sin(a);
            return rings.map((q) => Object.assign(q.map(([x, y]) => [ox + (x - ox) * c - (y - oy) * sn, oy + (x - ox) * sn + (y - oy) * c]), { closed: q.closed })); }).flat(); }
        const sets = [rings]; if (m.mirror) { const mx = 2 * R.x + R.w; sets.push(rings.map((q) => Object.assign(q.map(([x, y]) => [mx - x, y]), { closed: q.closed }))); }
        const ew = (m.edge || 0) * R.h;                               // (edge e: filled and outlined e wide in the second colour, as an SVG's stroke)
        if (ew && !m.open) return sets.flatMap((rs) => { const d = rs.map(polyD).join(""); return [{ fill: c0, d, eo: false }, { stroke: c1, width: ew, d, join: "miter" }]; });
        if (m.open) return sets.map((rs) => ({ stroke: c0, width: lw, d: rs.map((q) => q.closed ? polyD(q) : lineD(q)).join(""), join: m.flat ? "miter" : "round", cap: m.flat ? "butt" : "round" }));   // (open: its lines drawn w wide; flat: butt ends, sharp corners, as an SVG's)
        return sets.map((rs) => ({ fill: c0, d: rs.map(polyD).join(""), eo: false }));
      }
      case "strings": {                                             // n lines straight down, evenly spaced, from the first curve to the second
        const [A, B] = ch.rings.map((q) => { const f = q.map(([u, v, c]) => [R.x + u * R.w, R.y + v * R.h, c]); return m.smooth ? curvePts(f, false) : f; });
        if (!B) throw new FlagError("strings want two curves: x,y x,y … / x,y x,y …", ch.at);
        const span = (q) => [Math.min(...q.map((p) => p[0])), Math.max(...q.map((p) => p[0]))], [a0, a1] = span(A), [b0, b1] = span(B);
        const x0 = Math.max(a0, b0), x1 = Math.min(a1, b1), n = Math.max(1, Math.round(m.n ?? 10)), d = [];
        const yAt = (q, x) => { for (let i = 1; i < q.length; i++) { const [p, r] = [q[i - 1], q[i]]; if ((p[0] - x) * (r[0] - x) <= 0 && p[0] !== r[0]) return p[1] + (r[1] - p[1]) * (x - p[0]) / (r[0] - p[0]); } return null; };
        for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * (i + 0.5) / n, y0 = yAt(A, x), y1 = yAt(B, x); if (y0 != null && y1 != null) d.push(lineD([[x, y0], [x, y1]])); }
        return [{ stroke: c0, width: lw, d: d.join(""), cap: "butt" }];
      }
      case "quills": {                                              // n strokes, the i-th from the first curve to the second, at (i+.5)/n along each
        if (ch.rings.length < 2) throw new FlagError("quills want two curves: x,y x,y … / x,y x,y …", ch.at);
        const side = (rs) => rs.map((q) => { const f = q.map(([u, v]) => [R.x + u * R.w, R.y + v * R.h]); return m.smooth ? curvePts(f, false) : f; });
        const sets = [side(ch.rings.slice(0, 2)), ...(m.mirror ? [side(ch.rings.slice(0, 2).map((q) => q.map(([u, v]) => [1 - u, v])))] : [])];   // (mirror: the same fan about the middle)
        const along = (q, t) => { const L = [0]; for (let i = 1; i < q.length; i++) L.push(L[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
          const g = t * L[L.length - 1]; let i = 1; while (i < q.length - 1 && L[i] < g) i++; const k = (g - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
          return [q[i - 1][0] + (q[i][0] - q[i - 1][0]) * k, q[i - 1][1] + (q[i][1] - q[i - 1][1]) * k]; };
        const n = Math.max(1, Math.round(m.n ?? 8)), ew = (m.edge || 0) * R.h;   // (each quill on its own rim, so they overlap like feathers)
        if (m.taper) return sets.flatMap(([A, B], si) => Array.from({ length: n }, (_, i) => {   // (taper: each a feather, its base w wide, pointed at its tip; k: bowed that share of its length, to its left)
          const [ax, ay] = along(A, (i + 0.5) / n), [bx, by] = along(B, (i + 0.5) / n), L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L * lw / 2, ny = (bx - ax) / L * lw / 2;
          const bow = (m.k || 0) * (si ? -1 : 1) * L * 4 / lw * 2;   // (in half-widths; the mirrored fan bowed the mirrored way)
          const at = (t, k) => { k += bow * t * (1 - t); return [ax + (bx - ax) * t + nx * k, ay + (by - ay) * t + ny * k]; };
          const d = polyD(curvePts(m.blunt ? [at(-0.06, 0), at(0, 0.95), at(0.55, 1.05), at(0.86, 0.95), at(0.97, 0.6), [bx, by], at(0.97, -0.6), at(0.86, -0.95), at(0.55, -1.05), at(0, -0.95)]   // (blunt: a round tip)
            : [at(-0.06, 0), at(0, 0.95), at(0.55, 1.05), at(0.88, 0.55), [bx, by], at(0.88, -0.55), at(0.55, -1.05), at(0, -0.95)], true));
          return [{ fill: c0, d }, ...(ew ? [{ stroke: c1, width: ew, d, join: "round" }] : [])]; }).flat());
        return sets.flatMap(([A, B]) => Array.from({ length: n }, (_, i) => { const d = lineD([along(A, (i + 0.5) / n), along(B, (i + 0.5) / n)]);
          return [...(ew ? [{ stroke: c1, width: lw + 2 * ew, d, cap: "round" }] : []), { stroke: c0, width: lw, d, cap: "round" }]; }).flat());
      }
      case "steps": {                                               // (each ring: corner, then moves down and across in turn)
        const [gx, gy] = m.grid || [1, 1];
        const rings = ch.rings.map((q) => { let px = q[0], py = q[1]; const o = [[px / gx, py / gy]];
          for (let i = 2; i < q.length; i++) { if (i % 2) px += q[i]; else py += q[i]; o.push([px / gx, py / gy]); } return o; });
        const all = (m.mirror ? rings.flatMap((q) => mirrored(q, true)) : rings).map((q) => q.map(([u, v]) => [R.x + u * R.w, R.y + v * R.h]));
        return [{ fill: c0, d: all.map(polyD).join(""), eo: true }];
      }
      case "text": {                                                // (letters size high at `at`, along a line or bent round r)
        const H = sh, d = words(ch.text, H, m.r != null ? m.r * R.h : 0, cx, cy, place, undefined, m.space ?? 1.5), tw = m.w != null ? lw : H * 0.13, ew = (m.edge || 0) * R.h;
        return [...(ew ? [{ stroke: c1, width: tw + 2 * ew, d, join: "round", cap: "round" }] : []), { stroke: c0, width: tw, d, join: "round", cap: "round" }];   // (edge: a rim in c1)
      }
      case "ribbon": {                                              // (a band along the same line, its ends forked; its words on it)
        const [L, Wd] = Array.isArray(size) ? [sw, sh] : [sh * 6, sh], rr = m.r != null ? m.r * R.h : 0, bend = bender(rr, cx, cy, place);
        const band = [], n = 40, fork = Wd * 0.6;
        for (let i = 0; i <= n; i++) band.push(bend(-L / 2 + L * i / n, Wd / 2));
        band.push(bend(L / 2 + fork, Wd / 2), bend(L / 2 + fork * 0.3, 0), bend(L / 2 + fork, -Wd / 2));
        for (let i = n; i >= 0; i--) band.push(bend(-L / 2 + L * i / n, -Wd / 2));
        band.push(bend(-L / 2 - fork, -Wd / 2), bend(-L / 2 - fork * 0.3, 0), bend(-L / 2 - fork, Wd / 2));
        const o = [...(m.edge ? [{ stroke: ch.colors[2] || c1, width: 2 * m.edge * R.h, d: fillP([band]).d, join: "round" }] : []), fillP([band])], H = Wd * 0.56;   // (edge: a rim in the third colour, under it)
        if (ch.text) o.push({ stroke: c1, width: m.w != null ? lw : H * 0.13, d: words(ch.text, H, rr, cx, cy, place, L * 0.94), join: "round", cap: "round" });
        return o;
      }
      case "plus": { const t = (m.t ?? 0.3) / 2;
        return [fillP([place([[-t, -0.5], [t, -0.5], [t, -t], [0.5, -t], [0.5, t], [t, t], [t, 0.5], [-t, 0.5], [-t, t], [-0.5, t], [-0.5, -t], [-t, -t]])])]; }
      case "star": {
        if (m.edge && !m.outline) { const k = 1 + m.edge / (Array.isArray(size) ? size[1] : size);   // (edge: a rim of the second colour, that much wider)
          return [fillP([place(star(points, m.inner, m.cross).map(([u, v]) => [u * k, v * k]))], c1), fillP([place(star(points, m.inner, m.cross))])]; }
        if (!m.outline) return [fillP([place(star(points, m.inner, m.cross))])];
        const o = star(points, m.inner, m.cross).filter((_, i) => i % 2 === 0), lines = [];   // (the line star: each point to the next but one)
        for (let s0 = 0; s0 < (points % 2 ? 1 : 2); s0++) { const q = []; for (let i = s0; q.length < (points % 2 ? points : points / 2); i += 2) q.push(o[i % points]); lines.push(place(q)); }
        return [fillP(lines)];
      }
      case "trigram": {                                             // three bars (n: 1 whole, 0 broken, top to bottom), size their length
        const bits = String(Math.round(m.n ?? 111)).padStart(3, "0").slice(-3), [L, T] = Array.isArray(size) ? [sw, sh] : [sh, sh * 2 / 3], q = [];
        for (let i = 0; i < 3; i++) { const v0 = -0.5 + i * 0.375, v1 = v0 + 0.25;
          for (const [u0, u1] of bits[i] === "1" ? [[-0.5, 0.5]] : [[-0.5, -1 / 24], [1 / 24, 0.5]]) q.push(place([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], cx, cy, L, T)); }
        return [fillP(q)];
      }
      case "branch": {                                              // a stalk from `from` to `to` (bowed by span degrees), n pairs of
        // leaves along it and one at its tip, all alike: size a leaf's length, k its width (of the length), rot its angle off the stalk
        const P = (q) => [R.x + q[0] * R.w, R.y + q[1] * R.h], a = m.from ? P(m.from) : [cx, cy + R.h / 4], b = m.to ? P(m.to) : [cx, cy - R.h / 4];
        const th = (m.span || 0) * Math.PI / 180, c = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let at_ = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir = () => Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (Math.abs(th) > 1e-3) {                                  // (an arc: bowed to the right of the way from `from` to `to`; minus, the left)
          const nx = -(b[1] - a[1]) / c, ny = (b[0] - a[0]) / c, d = c / 2 / Math.tan(th / 2);
          const C = [(a[0] + b[0]) / 2 - nx * d, (a[1] + b[1]) / 2 - ny * d], rr = Math.hypot(a[0] - C[0], a[1] - C[1]);
          const a0 = Math.atan2(a[1] - C[1], a[0] - C[0]), s1 = ((Math.atan2(b[1] - C[1], b[0] - C[0]) - a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
          const sweep = Math.abs(s1 - Math.abs(th)) < 1e-6 ? s1 : s1 - 2 * Math.PI;
          at_ = (t) => [C[0] + rr * Math.cos(a0 + sweep * t), C[1] + rr * Math.sin(a0 + sweep * t)];
          dir = (t) => a0 + sweep * t + Math.sign(sweep) * Math.PI / 2;
        }
        const L = sh, W = L * (m.k ?? 0.36), off = (m.rot ?? 40) * Math.PI / 180, n = Math.round(m.n ?? 5), leaves = [];
        const leaf = ([x0, y0], g) => { const o = [];                // (pointed at both ends, its base on the stalk)
          const N = m.oak ? 40 : 16;                               // (oak: its edges lobed, four rounded lobes a side)
          for (let i = 0; i <= N; i++) { const s = i <= N / 2 ? i / (N / 2) : (N - i) / (N / 2), e = (i <= N / 2 ? 1 : -1) * W / 2 * Math.sin(Math.PI * s) * (m.oak ? 0.72 + 0.34 * Math.abs(Math.sin(4 * Math.PI * s)) : 1);
            o.push([x0 + s * L * Math.cos(g) - e * Math.sin(g), y0 + s * L * Math.sin(g) + e * Math.cos(g)]); }
          return o; };
        const fruits = [], cups = [], fr = (m.fruit || 0) * L;               // (fruit f: a berry -- an acorn, oak -- f of a leaf long by each pair, in the third colour)
        for (let i = 0; i < n; i++) { const t = n > 1 ? 0.12 + 0.76 * i / (n - 1) : 0.5, p = at_(t), g = dir(t);
          leaves.push(leaf(p, g - off), leaf(p, g + off));
          if (fr) { const t2 = n > 1 ? t + 0.38 / (n - 1) : t, q = at_(Math.min(1, t2)), g2 = dir(Math.min(1, t2)) + (i % 2 ? 1 : -1) * 1.2, c = [q[0] + Math.cos(g2) * fr * 0.9, q[1] + Math.sin(g2) * fr * 0.9];
            const put = (q) => q.map(([u, v]) => [c[0] + u * Math.cos(g2) - v * Math.sin(g2), c[1] + u * Math.sin(g2) + v * Math.cos(g2)]);
            if (m.oak) {                                            // (an acorn: the nut, pointed outward, sat in its cup by the stalk)
              const nut = []; for (let j = 0; j <= 16; j++) { const t = j / 8 - 1, sw = 1 - Math.abs(t); nut.push([fr * (-0.15 + 0.8 * Math.sin(Math.PI / 2 * sw)), Math.sign(t) * fr * 0.3 * Math.cos(Math.PI / 2 * sw) ** 0.7]); }   // (an ogive: round at the cup, pointed at its tip)
              fruits.push(put(nut)); cups.push(put([[0, -fr * 0.4], ...arc(-fr * 0.06, 0, fr * 0.3, fr * 0.4, -Math.PI / 2, -3 * Math.PI / 2, 12).slice(1, -1), [0, fr * 0.4], [fr * 0.06, fr * 0.2], [fr * 0.06, -fr * 0.2]]));
            } else fruits.push(put(arc(0, 0, fr * 0.5, fr * 0.5, 0, 2 * Math.PI, 16))); } }
        leaves.push(leaf(b, dir(1)));
        const ew = (m.edge || 0) * R.h, stalk = { stroke: c0, width: lw, d: lineD(Array.from({ length: 49 }, (_, i) => at_(i / 48))) };   // (edge e: each leaf outlined in the second colour)
        const lv = ew ? leaves.flatMap((q) => [{ fill: c0, d: polyD(q) }, { stroke: c1, width: ew, d: polyD(q), join: "round" }]) : [fillP(leaves)];
        const fu = [...fruits.map((q) => [q, ch.colors[2] || "#d4a017"]), ...cups.map((q) => [q, ch.colors[3] || "#8a6a2e"])].flatMap(([q, f]) => [{ fill: f, d: polyD(q) }, ...(ew ? [{ stroke: c1, width: ew, d: polyD(q), join: "round" }] : [])]);   // (cups: in the fourth colour)
        return [...(ew ? [{ stroke: c1, width: lw + 2 * ew, d: stalk.d, cap: "round" }] : []), stalk, ...lv, ...fu];
      }
      case "stars": {
        const n = Math.max(1, Math.round(m.n || 5)), pts = starPlaces(n, m, R, cx, cy, sh);
        const S = star(points, m.inner, m.cross), k = 1 + (m.edge || 0) / (Array.isArray(size) ? size[1] : size);
        // (radial: each turned to point away from the ring's middle -- the Cook Islands')
        const turn = (Q, px, py) => { if (!m.radial) return Q; const a = Math.atan2(py - cy, px - cx) + Math.PI / 2, c = Math.cos(a), s = Math.sin(a); return Q.map(([u, v]) => [u * c - v * s, u * s + v * c]); };
        return [...(m.edge ? [fillP(pts.map(([px, py]) => place(turn(S.map(([u, v]) => [u * k, v * k]), px, py), px, py)), c1)] : []), fillP(pts.map(([px, py]) => place(turn(S, px, py), px, py)))];
      }
      case "crescent": {
        // a disc less a smaller one (k: its size, of the first) moved toward the fly by d (of the size); rot turns it
        const k = m.k ?? 0.8, r = 0.5, ri = r * k, dd = m.d ?? 0.2;
        const xi = (r * r - ri * ri + dd * dd) / (2 * dd), yi = Math.sqrt(Math.max(0, r * r - xi * xi));
        const t0 = Math.atan2(yi, xi), p0 = Math.atan2(yi, xi - dd);
        const pts = [...arc(0, 0, r, r, t0, 2 * Math.PI - t0, 40), ...arc(dd, 0, ri, ri, 2 * Math.PI - p0, p0, 40)];
        return [fillP([place(pts)])];
      }
      case "sun": {                                                 // a disc and n rays (r: their reach, of the size)
        const n = Math.round(m.n || 16), r = 0.5, rin = (m.inner ?? 0.62) * r, ray = [], o = [];
        if (m.grain) {                                              // (grains: one kernel -- a broad foot, a point out -- turned n
          const u = r / 210.1, q = [], k = [], bz = (a, b, c, d, t) => a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3;   //  times round, clear of the disc:
          const rd = 0.6404 * r;   // (Kazakhstan's, exactly: the official kernel, two curves a side, of the tip's radius 210.1)
          for (const sd of [-1, 1]) { const h = [];
            for (let i = 0; i <= 8; i++) { const t = i / 8; h.push([bz(152.9, 153, 158.1, 164, t), bz(0, 8, 11, 11, t)]); }
            for (let i = 1; i <= 10; i++) { const t = i / 10; h.push([bz(164, 172, 210.1, 210.1, t), bz(11, 11, 0, 0, t)]); }
            const hs = h.map(([a, b]) => [a * u, sd * b * u]); k.push(...(sd < 0 ? hs : hs.reverse())); }
          for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n, c = Math.cos(a), sn = Math.sin(a);
            q.push(place(k.map(([u, v]) => [u * c - v * sn, u * sn + v * c]))); }
          return [fillP(q), fillP([place(arc(0, 0, rd, rd, 0, 2 * Math.PI, 48))], ch.colors[1] || c0)];
        }
        for (let i = 0; i < 2 * n; i++) { const a = -Math.PI / 2 + i * Math.PI / n; ray.push([(i % 2 ? rin * 0.92 : r) * Math.cos(a), (i % 2 ? rin * 0.92 : r) * Math.sin(a)]); }
        o.push(fillP([place(ray)]), fillP([place(arc(0, 0, rin * 0.82, rin * 0.82, 0, 2 * Math.PI, 40))], ch.colors[1] || c0));
        return o;
      }
      case "wheel": {                                               // a ring with n spokes
        const n = Math.round(m.n || 24), d = [];
        for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n; d.push(place([[0, 0], [0.5 * Math.cos(a), 0.5 * Math.sin(a)]])); }
        return [{ stroke: c0, width: sh * 0.07, d: polyD(place(arc(0, 0, 0.47, 0.47, 0, 2 * Math.PI, 48))) },
                { stroke: c0, width: sh * 0.025, d: d.map(lineD).join("") }, fillP([place(arc(0, 0, 0.08, 0.08, 0, 2 * Math.PI, 16))])];
      }
      case "chakra": {                                              // the Ashoka Chakra (India): a rim, n tapered spokes, a hub, n small discs on the rim between the spokes (the official sheet's measures)
        const n = Math.round(m.n || 24), u = 0.5 / 9.25, spokes = [], dots = [], P = (r, a) => [r * u * Math.sin(a), -r * u * Math.cos(a)];
        for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n, t = (x, y) => { const r = Math.hypot(x, y), b = Math.atan2(x, -y); return P(r, a + b); };
          spokes.push(place([t(0, -8), t(0.3, -4.81409), t(0, -0.80235), t(-0.3, -3.18591)]));
          const [dx, dy] = P(8, a + Math.PI / n); dots.push(place(arc(dx, dy, 0.35 * u, 0.35 * u, 0, 2 * Math.PI, 16))); }
        return [fillP([place(arc(0, 0, 0.5, 0.5, 0, 2 * Math.PI, 96)), place(arc(0, 0, 8 * u, 8 * u, 0, 2 * Math.PI, 96))], c0, true),
                fillP(spokes), fillP(dots), fillP([place(arc(0, 0, 1.6 * u, 1.6 * u, 0, 2 * Math.PI, 32))])];
      }
      case "script": {                                              // writing, as a mere impression: a line and strokes up from it
        const n = Math.round(m.n || 14), d = [lineD(place([[-0.5, 0.42], [0.5, 0.42]]))];
        for (let i = 0; i < n; i++) { const u = -0.47 + 0.94 * (i + 0.5) / n, f = Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
          d.push(lineD(place([[u, 0.42], [u + (f > 0.7 ? 0.03 : 0), 0.42 - (0.25 + 0.6 * f)]]))); if (f < 0.25) d.push(lineD(place([[u + 0.02, -0.4], [u + 0.04, -0.46]]))); }
        return [{ stroke: c0, width: sh * 0.1, d: d.join(""), join: "round" }];
      }
      case "triskele": {                                            // three running legs (Man, Sicily)
        const d = [];
        for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / 3, b = a + Math.PI * 0.55;
          const k = [0.26 * Math.cos(a), 0.26 * Math.sin(a)], f = [k[0] + 0.24 * Math.cos(b), k[1] + 0.24 * Math.sin(b)], t = [f[0] + 0.1 * Math.cos(b + Math.PI / 2), f[1] + 0.1 * Math.sin(b + Math.PI / 2)];
          d.push(lineD(place([[0, 0], k, f, t]))); }
        return [{ stroke: c0, width: sh * 0.1, d: d.join(""), join: "round" }, fillP([place(arc(0, 0, 0.08, 0.08, 0, 2 * Math.PI, 16))])];
      }
      case "bird": return bird(ch.text, place, c0, ch.colors[1] || c0, ch.colors[2] || "#f2b632");
      case "beast": return beast(ch.text, place, c0, ch.colors[1] || darker(c0));
      case "crux": {                                                // the Southern Cross: γ above α size apart, β δ ε about them as on the flag named
        const L = CRUX[(ch.text || "au").trim()]; if (!L) throw new FlagError(`crux "${ch.text}": the layouts are ${Object.keys(CRUX).join(" ")}`, ch.at);
        const g = L[0][2], kb = m.big != null ? m.big / g : 1, o = [];
        for (const [i, [x, y, d0, p, inn]] of L.entries()) { const eps = i === 4, d = eps ? (m.small ?? d0) : d0 * kb; if (!d) continue;
          const S = star(p ?? (eps ? 5 : points), inn ?? m.inner, m.cross), at_ = (k) => place(S.map(([u, v]) => [x + u * k, y + v * k]));
          if (m.edge) o.push(fillP([at_(d + m.edge)], c1));
          o.push(fillP([at_(d)])); }
        return o;
      }
      case "crown": return crown(ch.text, place, c0, ch.colors[1] || "#a8232e", ch.colors[2] || "#ffffff", ch.colors[3]);
      case "wreath": return wreath(ch.text, place, c0, ch.colors[1] || darker(c0, 0.75), ch.colors[2] || darker(c0, 0.5), ch.colors[3] || "#c8102e");
      case "ship": return ship(ch.text, place, c0, ch.colors[1] || "#f2c230", ch.colors[2] || "#ffffff", ch.colors[3] || "#1a1a1a", ch.colors[4] || "#d21f2f");
      case "helm": return helm(ch.text, place, c0, ch.colors[1] || "#c8102e", ch.colors[2] || "#ffffff");
      case "anchor": return anchor(ch.text, place, c0);
      case "vine": return vine(ch.text, place, c0, ch.colors[1] || "#8e1f8e", ch.colors[2] || "#7a2a1a", ch.colors[3]);
      case "spray": return spray(ch.text, place, c0, ch.colors[1] || "#f2c230", ch.colors[2]);
      case "castle": return castle(ch.text, place, c0, ch.colors[1] || "#1a1a1a", ch.colors[2]);
      case "eagle": return eagle(ch.text, place, c0, ch.colors[1] || "#f2c230", ch.colors[2], ch.colors[3] || "#3a7d2c", ch.colors[4] || ch.colors[1] || "#f2c230", ch.colors[5] || "#c8102e");
      case "lion": { const red = (c) => { const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || ""); if (!h) return false; const x = h[1].length === 3 ? [...h[1]].map((k) => parseInt(k + k, 16)) : [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)); return x[0] > 140 && x[0] > 1.8 * x[1] && x[0] > 1.8 * x[2]; };
        const arm = ch.colors[1] || (red(c0) ? "#0033a0" : "#c8102e");   // (armed and langued gules -- azure on a red lion)
        return lion(ch.text, place, c0, arm, ch.colors[2] || arm, ch.colors[3] || "#f2c230", ch.colors[4], ch.colors[5] || "#c0c0c0"); }
      case "tree": return tree(ch.text, place, c0, ch.colors[1] || "#7a4a22", ch.colors[2] || "#f08a1c", ch.colors[3]);
      case "figure": return figure(ch.text, place, c0, ch.colors[1] || c0, ch.colors[2] || c0, ch.colors[3]);
      case "taegeuk": {                                             // the first colour above, the second below, an S between
        const top = [...arc(0, 0, 0.5, 0.5, Math.PI, 2 * Math.PI, 40), ...arc(0.25, 0, 0.25, 0.25, 0, Math.PI, 20), ...arc(-0.25, 0, 0.25, 0.25, 0, -Math.PI, 20)];
        return [fillP([place(arc(0, 0, 0.5, 0.5, 0, 2 * Math.PI, 64))], c1), fillP([place(top)], c0)];
      }
    }
    throw new FlagError(`can't draw ${ch.shape}`, ch.at);
  }
}
// ---- THE SOUTHERN CROSS (crux "layout"): its stars as each flag sets them -- γ at 0,-0.5 above α at 0,0.5 (size: the
// distance between them, of the height; at: the middle of it), then β δ ε; each x, y, its size (all of that distance),
// and for some its points and notch (inner). big: γ's size, the rest as many times theirs; small: ε's (0: none). The
// stars take the flag's style ({star points 7 inner 0.444}: Australia's; {star crimson white edge 0.09}: New Zealand's).
const STARRY = new Set(["star", "stars", "crux"]);
const CRUX = {
  au: [[0, -0.5, 0.2143], [-0.375, -0.0938, 0.2143], [0.3333, -0.1938, 0.2143], [0, 0.5, 0.2143], [0.15, 0.0625, 0.125, 5]],     // (Australia: ε five-pointed)
  nz: [[0, -0.5, 0.1752], [-0.3851, -0.1126, 0.1752], [0.3301, -0.2131, 0.146], [0, 0.5, 0.2045]],                                // (New Zealand, Tokelau)
  ws: [[0, -0.5, 0.3427], [-0.4482, -0.1333, 0.3427], [0.4584, -0.2051, 0.3213], [0, 0.5, 0.4284], [0.2241, 0.1181, 0.2142]],  // (Samoa)
  pg: [[0, -0.5, 0.2857], [-0.3143, -0.0714, 0.2857], [0.2857, -0.1, 0.2857], [0, 0.5, 0.2857], [0.1429, 0.1857, 0.1429]],     // (Papua New Guinea)
  vic: [[0, -0.5, 0.2316, 7, 0.5], [-0.4275, -0.0368, 0.2316, 7, 0.5], [0.397, -0.1526, 0.1985, 6, 0.509], [0, 0.5, 0.2526, 8, 0.5], [0.1737, 0.0789, 0.139, 5, 0.5]],   // (Victoria: points by brightness)
  nt: [[0, -0.5, 0.27, 7, 0.593], [-0.3967, -0.08, 0.27, 7, 0.593], [0.3533, -0.16, 0.24, 6, 0.45], [0, 0.5, 0.3, 8, 0.533], [0.1533, 0.04, 0.16, 5, 0.5625]],          // (Northern Territory)
};
// ---- A CROWN of its parts (crown "words": size high -- or size wide, if wider -- at its middle): a band round the head, seen a little from above
// (its front lower), ornaments standing on it, arches over a cap, an orb and a cross where they meet, a lining below.
// Colours: its metal, its cap (velvet), its lining (ermine). Words:
//   royal       arches 3, a cap, an orb and cross, crosses and fleurs, jewels, ermine (a king's crown)
//   high K      the arches K times as high (0.8: lower, as Serbia's); wide K: bulging out K times past the band; thick K: K times as broad;
//   arches N    the half-arches seen (3: the two sides and the front; 5 with two between); dip: they sag where they
//               meet (St Edward's), else round; pearls along them
//   fleurs crosses leaves points pearls towers   the ornaments on the band, n of them seen (5), in turn from the
//               middle out (crosses fleurs: a cross in the middle, fleurs beside it, ...); towers: a mural crown
//   mitre       the cap in two halves with an arch between (arches 1: Austria's imperial crown, Russia's)
//   hat         the princely hat (Liechtenstein's): a brim of five lobes flaring to points, ermine tails on it, a fringe
//               at its foot; two loops, pearls round them (hatched: their insides lined with the metal); a middle arch of
//               pearls; lozenge: the cross of lozenges; banded: the orb banded
//   bent        the cross on top leaning left (Hungary's; bent N: N degrees, + to the right); budded: its arms ending in knobs
//   pendants    chains hanging at the sides;  flat: the band straight (seen square on);  band K: the band K times as tall
//   arcs gables (ornaments) round-topped and gabled plates;  orn K: the ornaments K times as tall;  stones: a gem on a stalk
//               over each ornament (enamel: the plates' faces coloured);  beads: pearls along the band's edges;  panels: enamels on the band between the jewels
//   tiara       a tall hive in the lining's colour, three crowns round it (of the ornament named: leaves), an orb and
//               cross, two lappets (the cap's colour on the metal): the papal tiara
//   cap  orb  jewels  ermine   the parts by themselves (globe: the orb in the cap's colour, banded; gilt: jewels of the metal);  line: every part edged in black (or the 4th colour);  plain: all of the metal (no
//   cap, jewels or lining: a crown as a silhouette, a charge of one colour)
const ORN = (() => {                                                // (each ornament standing on 0,0, 1 high, up is -y)
  const half = [[.5, .13], [.55, .2], [.58, .3], [.57, .41], [.54, .54], [.58, .54], [.6, .44], [.66, .34], [.75, .3], [.85, .32], [.91, .4], [.89, .5],
    [.83, .55], [.84, .47], [.8, .41], [.73, .41], [.67, .46], [.64, .54], [.72, .54], [.72, .63], [.58, .63], [.62, .72], [.7, .8], [.77, .82], [.68, .87], [.59, .84], [.54, .76], [.5, .82]];
  const fl = half.map(([x, y]) => [(x - 0.5) / 0.74, (y - 0.87) / 0.74]);
  return {
    fleurs: [...fl, ...fl.slice().reverse().map(([x, y]) => [-x, y])],
    crosses: [[-.12, 0], [.12, 0], [.07, -.36], [.32, -.26], [.32, -.74], [.07, -.62], [.16, -1], [-.16, -1], [-.07, -.62], [-.32, -.74], [-.32, -.26], [-.07, -.36]],
    leaves: [[-.1, 0], [.1, 0], [.08, -.3], [.4, -.24], [.5, -.42], [.36, -.6], [.2, -.56], [.26, -.82], [0, -1], [-.26, -.82], [-.2, -.56], [-.36, -.6], [-.5, -.42], [-.4, -.24], [-.08, -.3]],
    points: [[-.26, 0], [.26, 0], [0, -.82]],
    pearls: [[-.05, 0], [.05, 0], [.03, -.7], [-.03, -.7]],
    arcs: [[-.32, 0], [.32, 0], ...Array.from({ length: 13 }, (_, i) => [.32 * Math.cos(Math.PI * i / 12), -.64 - .34 * Math.sin(Math.PI * i / 12)])],   // (a round-topped plate)
    gables: [[-.36, 0], [.36, 0], [.36, -.42], [0, -1], [-.36, -.42]],                                                            // (a gabled plate)
    towers: [[-.34, 0], [.34, 0], [.34, -1], [.2, -1], [.2, -.86], [.07, -.86], [.07, -1], [-.07, -1], [-.07, -.86], [-.2, -.86], [-.2, -1], [-.34, -1]],
  };
})();
// (the crown language, word by word: [the word as written, a crown showing it, what it does] -- flags.html draws each
// sample with and without its word; a word the engine learns belongs here too)
// THE LION'S AND THE EAGLE'S LANGUAGES, word by word ([word, sample, what it does]: flags.html shows each sample without
// its word, then with it -- as the crowns')
const LION_WORDS = [
  ["rampant", "rampant tongue", "up on one hind leg, the forepaws raised (the default)"],
  ["salient", "salient tongue", "leaping: both hind feet down, both forepaws up"],
  ["passant", "passant tongue", "walking, a forepaw raised"],
  ["statant", "statant tongue", "standing on all four"],
  ["sejant", "sejant tongue", "sitting"],
  ["erect", "erect tongue", "sitting up, the forepaws raised"],
  ["couchant", "couchant", "lying down, the head up"],
  ["guardant", "passant guardant tongue", "the head full face to the viewer (England's)"],
  ["regardant", "rampant regardant tongue", "looking back over its shoulder"],
  ["shut", "rampant shut", "the jaws shut"],
  ["tongue", "rampant tongue", "langued: the tongue out, in its colour"],
  ["crown", "rampant crown tongue", "crowned: a coronet in its colour"],
  ["winged", "passant winged tongue", "with wings (Venice's lion of St Mark)"],
  ["forked", "rampant forked tongue", "queue fourchée: two tails from the root (Bohemia's)"],
  ["twined", "rampant twined tufts 5 tuftk 1.5", "Bohemia's two tails: twined up into a long loop, crossing at its top, each ending in a great tuft (twined K: its size; tuftk: the tufts')"],
  ["gothic", "gothic twined mane 9 shag 7 slim 0.75", "rampant in the Gothic manner: slim, the legs spread wide (Bohemia's)"],
  ["clawk K", "rampant toes 3 clawk 1.8", "the claws K times as long (León's)"],
  ["slim K", "rampant slim 0.7", "the body, neck and legs K as thick"],
  ["shag N", "rampant shag 7", "N locks down the chest's front"],
  ["crossed", "rampant crossed tongue", "the two tails crossed in saltire (Luxembourg's)"],
  ["nowed", "rampant nowed tongue", "the tail knotted"],
  ["down", "statant down", "the tail hanging"],
  ["coward", "passant coward", "the tail between the legs"],
  ["tufts N", "rampant tufts 5 tongue", "the tail's tuft in N locks"],
  ["mane N", "rampant mane 0 tongue", "the mane's locks (0: none)"],
  ["toes N", "rampant toes 3 tongue", "toes a paw (4, or 3)"],
  ["smooth", "rampant smooth tongue", "no flame-locks at elbows and knees"],
  ["big K", "rampant big 1.6 tongue", "the head K times as big (1.25)"],
  ["sword", "rampant crown sword tongue", "a sword in the raised paw (the Netherlands', Sri Lanka's)"],
  ["axe", "rampant crown axe tongue", "a Norwegian axe"],
  ["sceptre", "rampant sceptre", "a sceptre"],
  ["orb", "sejant orb", "an orb"],
  ["cross", "passant cross crown", "a cross on a staff (Ethiopia's)"],
  ["plain", "rampant plain", "no outline: a silhouette"],
  ["fly", "rampant fly tongue", "facing the fly"],
];
const EAGLE_WORDS = [
  ["up", "up tongue", "the wings raised (the default)"],
  ["out", "out tongue", "the wings spread level"],
  ["down", "down tongue", "the wings lowered"],
  ["heads N", "up heads 2 tongue", "two heads (the Byzantine, Russian, Albanian eagle)"],
  ["crown", "up crown tongue", "the head crowned"],
  ["crowns", "up heads 2 crowns tongue", "each head crowned"],
  ["nimbus", "up heads 2 nimbus", "haloed (the Holy Roman Empire's)"],
  ["tongue", "up tongue", "the tongue out"],
  ["open", "up open", "the beak open"],
  ["bald", "out bald", "a white head (the American eagle)"],
  ["regardant", "up regardant tongue", "looking back"],
  ["checky K", "up checky 0.06", "the body chequered, squares K wide, in the third colour (Moravia's)"],
  ["feettongue", "up legs 40 claws tongue feettongue", "the legs and claws in the tongue's colour (Silesia's red)"],
  ["moon K", "up moon 0.32 moony -0.36", "Silesia's crescent: across breast and wings, K wide, its horns ending in trefoils, a cross on its middle (moony: its height; moonk: the trefoils' size)"],
  ["crescent", "up crescent tongue", "a crescent across the breast and wings (Silesia's)"],
  ["scales", "up scales tongue", "the breast feathered in scales"],
  ["claws", "up claws tongue", "armed: the talons in their colour"],
  ["fan", "up fan tongue", "the wing feathers fanned"],
  ["round", "up round tongue", "the wings rounded"],
  ["comb", "up comb curl feathers 7 drop 0.36 broad 1.5", "the wing out level, then up; its quills hung straight down side by side (the Bundesadler's)"],
  ["curl", "up comb curl tongue", "the wing's tip hooked over"],
  ["drop N", "up comb drop 0.4", "how low the comb's quills hang"],
  ["spikes", "up heads 2 spikes feathers 7 necks 0.1", "the wing square: level along the top, its feathers straight out to one upright line, each end turned down there (the Albanian eagle's)"],
  ["necks N", "up heads 2 necks 0.16", "two heads that far apart, the necks diverging"],
  ["broad N", "up broad 1.5 tongue", "the body that much wider"],
  ["long N", "up long 1.3 tongue", "the tail's feathers that much longer"],
  ["strips", "up strips tongue", "the wings in strips of feathers"],
  ["rows N", "up rows 3 tongue", "rows of feathers a wing"],
  ["feathers N", "up feathers 5 tongue", "the long feathers a wing"],
  ["tail N", "up tail 9 tongue", "the tail's feathers"],
  ["trefoil", "up trefoil tongue", "the tail a trefoil"],
  ["pointed", "up pointed tongue", "the tail pointed"],
  ["spine", "up spikes feathers 7 tail 7 spine", "the tail a middle feather with a pointed end, pairs of feathers slanting off it (the Albanian eagle's)"],
  ["blunt", "up heads 2 spikes blunt bend 0.2 feathers 7 necks 0.1", "spikes: each feather's end rounded, the feather square to its own curve"],
  ["droop K", "up spikes feathers 7 tail 7 spine droop 0.3 bend 0.2", "spine: the side feathers' slope down (0.95; 0: level)"],
  ["splay", "up legs 48 ankle 92 splay hind 1", "the front toes spread evenly round the shank's way"],
  ["under N", "up spikes blunt feathers 7 under 2 bend 0.2", "spikes: short feathers out of the body's side below the wing, pointing up and out (the Albanian's two)"],
  ["root N", "up spikes blunt feathers 7 tail 7 spine root 0.27 bend 0.2", "spine with blunt: where the side feathers fan out of the stem, all from there (0.19)"],
  ["tilt N", "up legs 30 ankle 88 splay 0.65 tilt 10 toe 0.11 balls", "splay: the toes' fan turned that many degrees down"],
  ["hindto N", "up hind 1 hindto 150 balls", "the hind toe's angle from the shank's way (162)"],
  ["hipsx N", "up hipsx 0.12 legs 25", "the legs that far out from the middle (0.06): room between thigh and tail"],
  ["thighw K", "up thighw 0.6 legs 30", "the thighs that much as wide"],
  ["pinch K", "up legs 30 thighw 1 pinch 0.35", "the thigh square-ended, its sides hollowed in by that share (0.3)"],
  ["flat K", "up flat 0.75 tongue", "the head that much as high: long and low"],
  ["clubbed", "up heads 2 spikes blunt clubbed bend 0.2 feathers 7 necks 0.1", "blunt feathers thin at the root, broad at the end"],
  ["tailbend K", "up spikes blunt feathers 7 tail 7 spine tailbend -0.3", "the tail's own bend (as bend; minus: arched, the ends hooked down)"],
  ["stem N", "up spikes blunt feathers 7 tail 7 spine stem 0.035", "spine with blunt: the column's half width (0.05)"],
  ["kite N", "up spikes blunt feathers 7 tail 7 spine kite 0.1", "spine with blunt: the tail's body one long diamond, that half wide at its widest, low down"],
  ["kitey K", "up spikes blunt feathers 7 tail 7 spine kitey 0.3", "spine with blunt: where the tail's diamond is widest, that share of the way down (0.42)"],
  ["endw N", "up spikes blunt feathers 7 tail 7 spine endw 0.1", "spine with blunt: the end feather, a second diamond under the tail's, that half wide"],
  ["tailw K", "up spikes blunt feathers 7 tail 7 spine tailw 0.7", "the tail's side feathers that much as broad"],
  ["tailstep N", "up spikes blunt feathers 7 tail 7 spine tailstep 0.06", "spine with blunt: the side feathers that far apart down the tail"],
  ["endl N", "up spikes blunt feathers 7 tail 7 spine endl 0.1", "spine with blunt: the end diamond that long (0.13)"],
  ["wedge", "up comb wedge head 1.5", "the head angular: a flat crown, the nape a point jutting back (the Bundesadler's)"],
  ["veye", "up comb wedge veye head 1.5", "the eye a small white V"],
  ["neckb N", "up comb neck 0.1 neckw 0.16 neckb 0.3", "the neck that wide where it meets the body (0.12)"],
  ["toew K", "up legs 40 toew 1.8 hooked claws", "the toes that much as thick"],
  ["hooked", "up legs 40 toew 1.6 hooked claws", "the claws hooks (without balls' pads)"],
  ["curls N", "up fan span -50,60 tail 7 curls 9 fan 90 long 1.3", "the tail n feathers fanned down, each rolled over at its end, a shorter row over them (Austria's)"],
  ["beard N", "up head 1.5 beard 4", "curled feathers down the front of the neck, under the beak"],
  ["span lo,hi", "up fan span -50,60 flen 0.4 feathers 10", "fan: the feathers from lo to hi degrees above level, outward; flen: their length"],
  ["sharp", "up fan span -50,60 feathers 10 sharp", "pointed feather ends"],
  ["ragged", "up fan span -50,60 feathers 10 sharp ragged", "each feather split, barbs off its edge (Austria's)"],
  ["grip K", "up legs 50 ankle 82 shank 0.2 grip 1.2 sickle hammer tools 1.3", "the feet fists round upright handles (the held things upright in them; tools k: those that much larger)"],
  ["chains N", "up legs 50 ankle 82 shank 0.2 grip chains 7", "broken chains of n links hanging from the ankles"],
  ["tiers N", "up comb sabre feathers 9 tiers 2 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "drawn wings: rows of feathers, each shorter one over the last"],
  ["sabre", "up comb sabre ragged lines feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "drawn wings: the feathers long, curved and pointed (Austria's); lines: a light shaft down each"],
  ["mane N", "up head 1.3 mane 5", "ragged curled feathers down the back of the neck"],
  ["cuff", "up legs 50 ankle 70 shank 0.2 grip chains 7 cuff", "a band round each wrist, in the chains' colour"],
  ["starang D", "up comb legs 50 thigh 0.2 shank 0.09 ankle 40 star starang 58 toe 0.1 toew 1.6 claws", "star: the toes that many degrees apart (72)"],
  ["leafy", "up comb sabre leafy feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "sabre: the feathers leaf-shaped, narrow at the root, broadest two thirds out"],
  ["hook K", "up comb sabre leafy hook 0.5 feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "sabre: each feather's tip bent down, k radians"],
  ["ruff N", "up comb sabre ruff 7 feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "drawn wings: n small curled coverts down the column"],
  ["leafdown D", "up tail 7 acanthus 3 leafdown 25 lines", "acanthus: the top pair's angle below level, degrees (38)"],
  ["leafsteep D", "up tail 7 acanthus 3 leafsteep 50 lines", "acanthus: how much steeper the lowest pair hangs, degrees (40)"],
  ["leafstep K", "up tail 7 acanthus 3 leafstep 0.15 lines", "acanthus: the pairs' spacing down the stem, in leaf lengths (0.3)"],
  ["leaflen K", "up tail 7 acanthus 3 leaflen 1.6 lines", "acanthus: the top pair's length, in tail lengths (1.15)"],
  ["lbend K", "up tail 7 acanthus 3 lbend 1.2 lines", "acanthus: how far each leaf turns outward before its volute, radians (0.9)"],
  ["vol K", "up tail 7 acanthus 3 vol 1.8 lines", "acanthus: the volutes' size (1)"],
  ["sleaf K", "up tail 7 acanthus 3 sleaf 0.65 lines", "acanthus: how much of each leaf runs before it rolls into its volute (0.5)"],
  ["acanthus N", "up tail 7 acanthus 3 long 1.6 lines", "the tail a stem with n pairs of acanthus leaves -- broad, scrolled up and outward at their ends, lobed -- and a flame leaf at its foot (Austria's)"],
  ["toesbody", "up claws toesbody", "the shanks and toes in the body's colour, the claws in the tongue's (Poland's)"],
  ["inklines", "up comb sabre lines inklines feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "lines: in the outline's colour, not light (a white eagle's)"],
  ["lineW N", "up comb sabre lines lineW 0.01 feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "lines: their width (0.006)"],
  ["roundtip", "up comb sabre roundtip feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "sabre: the feathers even, their ends rounded (Serbia's)"],
  ["arm x,y ...", "up comb sabre feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26 arm 0.05,0.0 0.15,-0.05 0.23,-0.2 armw 0.08", "drawn wings: the wing's bone over the feathers' roots, shoulder to wrist (right wing, mirrored)"],
  ["armw N", "up comb sabre feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26 arm 0.05,0.0 0.15,-0.05 0.23,-0.2 armw 0.12", "arm: its width (0.07)"],
  ["knot K", "up comb sabre feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26 arm 0.05,0.0 0.15,-0.05 0.23,-0.2 knot 1.2", "arm: a four-pointed star on the wrist, k its size (Poland's)"],
  ["deep", "up deep crown", "the beak short and deep, hooked sharply down (Poland's)"],
  ["brow", "up brow crown", "a frowning ridge over the eye"],
  ["crown5 K", "up crown crown5 1.3", "the crown a royal one of five points on a band, k its size (Poland's)"],
  ["trousers N", "up trousers 4 legs 55 thigh 0.24", "the thigh a stack of n pointed feathers down the leg (Poland's)"],
  ["scalek K", "up scales 6 scalek 1.4", "scales: their size"],
  ["scaley N", "up scales 6 scaley -0.2", "scales: the top row's height (-0.1)"],
  ["outlined", "up comb sabre roundtip outlined feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "sabre: each feather edged in the outline's colour, over those under it"],
  ["flamewave K", "up tail 7 acanthus 3 flamewave 0", "acanthus: the foot leaf's waving (1; 0 straight)"],
  ["flame K", "up tail 7 acanthus 3 flame 0.5", "acanthus: the foot leaf that much as long"],
  ["scalew N", "up scales 6 scalew 0.13", "scales: the rows that wide each side of the middle"],
  ["tailrows N", "up tail 9 fan 50 tailout tailrows 3", "fan tail: in n layers, each over the one under it shorter"],
  ["tailout", "up tail 9 fan 50 tailout", "fan tail: each feather outlined, the middle ones over the outer"],
  ["tailw2 K", "up tail 9 fan 50 tailout tailw2 0.7", "fan tail: the feathers that much as wide"],
  ["roundk K", "up comb sabre roundtip roundk 0.5 feathers 9 mass 0.07,0.06 0.12,-0.25 0.22,-0.38 0.27,-0.33 0.2,0.06 roots 0.23,-0.33 0.16,0.04 ends 0.4,-0.36 0.5,0.05 0.42,0.26", "roundtip: the share of each feather rounded at its end (0.2); roundk2, roundk3...: per feather set"],
  ["tuft K", "up trousers 4 tuft 0.8 legs 55 thigh 0.24", "trousers: the tufts that long (0.55)"],
  ["regalia K", "up sceptre orb regalia 1.2", "the sceptre long and knobbed with a cross, slanting out; the orb a banded sphere in the fourth colour with a cross; k their size (Montenegro's)"],
  ["star", "up comb legs 50 thigh 0.2 shank 0.09 ankle 40 star toe 0.1 toew 1.6 claws", "the feet stars: four toes spread evenly, the shank the fifth arm, each claw bent square (the Bundesadler's)"],
  ["tailtop N", "up tail 7 curls 7 tailtop 0.15", "curls: where the tail's leaves start, down the body (0.06)"],
  ["roll K", "up tail 7 curls 7 roll 1", "curls: how far the leaves' tips curl, in half turns (0.55)"],
  ["currows N", "up tail 7 curls 7 currows 1", "curls: that many rows of tail feathers (2)"],
  ["head K", "up comb head 1.5", "the head (beak, tongue, eye) that much larger"],
  ["torso x,y ...", "up comb torso 0,-0.3 0.1,-0.25 0.1,-0.05 0.07,0.2 0.05,0.35", "the body's outline, its right half top to bottom (mirrored)"],
  ["tailshape x,y ...", "up comb tailshape 0,0.08 0.05,0.1 0.05,0.2 0.2,0.26 0.3,0.4 0.3,0.4 0.15,0.4 0.04,0.42 0,0.5", "the tail's outline, its right half top to bottom (mirrored); a point given twice: a sharp corner (Moravia's, Silesia's)"],
  ["flare N", "up comb tail 3 flare 0.16 stem 0.06", "the tail a column down from the body, then a short fan, that half wide, ending in as many points as the tail's feathers"],
  ["mass x,y ...", "up comb feathers 5 mass 0.08,-0.06 0.1,-0.24 0.3,-0.29 0.37,-0.4 0.25,-0.45 0.3,-0.53 0.45,-0.49 0.47,-0.18 0.2,-0.11 roots 0.44,-0.21 0.15,-0.11 ends 0.44,0.4 0.15,0.16", "comb, drawn: the wing's outline (right wing, eagle units, y down); with roots and ends (the feathers' roots and ends, outermost first) the feathers hang between"],
  ["fw N", "up heads 2 spikes blunt fw 0.035 feathers 7 necks 0.1", "spikes: the feathers' width (0.05)"],
  ["toe N", "up legs 48 ankle 92 splay toe 0.11 balls", "the toes' length (0.075)"],
  ["balls", "up claws toe 0.1 balls", "a round pad at each toe's end, the claw out of it"],
  ["smooth", "up smooth claws", "no feather tips over the knees"],
  ["hind K", "up hind 1 claws", "the hind toe that long of a front toe's (0.77): 1, as big (the Albanian's)"],
  ["neck N", "up heads 2 neck 0.06 curve 0.25 necks 0.12", "the necks that much longer"],
  ["curve K", "up heads 2 curve 0.3 necks 0.12", "the necks bowed out (minus: in), that share of their length"],
  ["dot", "up dot tongue", "the eye a plain round, no pupil, in the colour of what it holds (Albania's)"],
  ["noeye", "up noeye tongue", "no eye drawn"],
  ["hooks", "up heads 2 spikes hooks feathers 7 necks 0.1", "spikes: each feather's end turned down at the outer line (without: cut square)"],
  ["crest N", "up crest 3 tongue", "small pointed feathers out of the back of the head"],
  ["ankle N", "up legs 20 ankle 80 thigh 0.2 shank 0.12", "the shank's angle out from straight down (40): the toes turn with it"],
  ["mural", "up crown mural tongue", "the crown a mural crown: a wall and three towers (Austria's)"],
  ["sickle", "up sickle hammer", "a sickle in one foot (the hammer: in the other) -- Austria's"],
  ["hammer", "up hammer", "a hammer"],
  ["chains", "up chains claws", "broken chains hanging from the ankles, in the leaves' colour (Austria's)"],
  ["fess", "up fess tongue", "on the breast a shield red, a white band across (Austria's)"],
  ["bend K", "up spikes feathers 7 tail 7 spine bend 0.12", "every feather, of the wings and the tail, curved: sagging that share of its length, its end lifted up"],
  ["thigh N", "up thigh 0.24 shank 0.14", "the legs' lengths: the thigh (0.16) and the shank (0.09), in the eagle's own units"],
  ["hips N", "up hips 0.12 legs 60", "where the legs leave the body, down from its middle (0.07)"],
  ["inner, outer", "up spikes feathers 7 inner 0.2,-0.28 0.16,0.04 outer 0.5,-0.3 0.5,0 0.42,0.3", "the curves the feathers run between, top to bottom, x,y in the eagle's own units (the right wing's, mirrored): how long each is"],
  ["olive", "out olive arrows 3", "an olive branch in a claw"],
  ["arrows N", "out arrows 3", "arrows in a claw"],
  ["sword", "up heads 2 sword orb crowns", "a sword"],
  ["sceptre", "up heads 2 sceptre orb crowns", "a sceptre"],
  ["orb", "up heads 2 orb crowns", "an orb"],
  ["shield", "up shield tongue", "a shield on the breast"],
  ["plain", "up plain", "no outline"],
  ["fly", "up fly tongue", "facing the fly"],
];
const CROWN_WORDS = [
  ["royal", "royal", "a king's crown: arches 3, cap, orb and cross, crosses and fleurs, jewels, pearls, ermine"],
  ["arches N", "fleurs cap orb arches 3", "the half-arches seen over the cap: 3 (the sides and the front), 5 (two between)"],
  ["high K", "royal high 1.5", "the arches K times as high (0.8: lower, as Serbia's)"],
  ["dip", "royal dip", "the arches sag where they meet (St Edward's), else round"],
  ["pearls", "fleurs arches 3 pearls", "pearls along the arches; alone, pearls on stalks as the ornament"],
  ["fleurs", "fleurs", "fleurs-de-lis on the band"],
  ["crosses", "crosses", "crosses pattée on the band; with fleurs, in turn from the middle out"],
  ["leaves", "leaves", "strawberry leaves on the band"],
  ["points", "points", "plain points on the band (a coronet)"],
  ["towers", "towers", "towers on the band: a mural crown"],
  ["arcs", "arcs", "round-topped plates on the band"],
  ["gables", "gables", "gabled plates on the band"],
  ["n N", "fleurs n 9", "how many ornaments are seen (5)"],
  ["orn K", "fleurs orn 1.6", "the ornaments K times as tall"],
  ["band K", "fleurs band 1.8", "the band K times as tall"],
  ["flat", "fleurs flat", "the band straight, seen square on"],
  ["cap", "arches 3 cap", "the velvet cap under the arches (the second colour)"],
  ["orb", "fleurs cap orb", "the orb and cross on top (arches always have one where they meet)"],
  ["jewels", "fleurs jewels", "gems along the band"],
  ["ermine", "fleurs ermine", "the ermine lining below the band (the third colour)"],
  ["beads", "fleurs beads", "pearls along the band's edges"],
  ["panels", "fleurs jewels panels", "enamels on the band between the jewels"],
  ["stones", "arcs stones", "a gem on a stalk over each ornament"],
  ["enamel", "arcs gables enamel", "the plates' faces coloured"],
  ["pendants", "fleurs arches 3 orb pendants", "chains hanging at the sides"],
  ["bent", "arches 3 cap orb bent", "the cross on top leaning (Hungary's); bent N: N degrees, + to the right"],
  ["budded", "arches 3 cap orb budded", "the cross's arms ending in knobs"],
  ["mitre", "mitre arches 1 jewels fleurs", "the cap in two halves, an arch between (Austria's, Russia's)"],
  ["tiara", "tiara", "the papal tiara: a hive, three crowns round it, orb and cross, lappets"],
  ["hat", "hat", "the princely hat (Liechtenstein's): a lobed ermine brim, loops, an arch of pearls"],
  ["hatched", "hat hatched", "the hat's loops lined with the metal"],
  ["lozenge", "hat lozenge", "the hat's cross of lozenges"],
  ["banded", "hat banded", "the hat's orb banded"],
  ["fringe 0", "hat fringe 0", "the hat without the fringe at its foot"],
  ["line", "royal line", "every part edged in black, or in the crown's fourth colour (gold red white #c86d1c crown \"... line\")"],
  ["globe", "arches 5 pearls globe line", "the orb in the cap's colour, banded in the metal (Montenegro's)"],
  ["gilt", "arches 5 pearls fleurs jewels gilt line", "the jewels and pearls of the metal (pearls set on the arches), not coloured stones"],
  ["wide K", "arches 5 pearls fleurs wide 1.3", "the arches bulging out past the band, K times as wide at half height"],
  ["thick K", "arches 5 fleurs thick 1.8", "the arches K times as broad"],
  ["plain", "royal plain", "all of the metal: a silhouette, a charge of one colour"],
];
function crown(pose, place, metal, capc, lining, lineCol) {
  const P = {}, toks = String(pose || "").trim().split(/\s+/);
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (!t) continue; if (/^-?[\d.]+$/.test(toks[i + 1] ?? "")) P[t] = +toks[++i]; else P[t] = true; }
  if (P.royal) { P.arches ??= 3; P.cap ??= true; P.orb ??= true; P.jewels ??= true; P.ermine ??= true; P.pearls ??= true; }
  let kinds = toks.filter((t) => ORN[t]); if (!kinds.length && P.royal) kinds = ["crosses", "fleurs"];
  if (P.plain) { P.cap = P.jewels = P.ermine = false; }
  const o = [], ink = "#161111", dark = darker(metal, 0.45);          // (parts gathered, then the whole fitted to size high)
  const lc = lineCol || ink;                                        // (line: the edges in the fourth colour, else black)
  const fill = (pts, col) => { o.push({ pts, col, w: 0 }); if (P.line) o.push({ pts, col: lc, w: 0.014, ring: true }); };
  const pen = (pts, w, col) => { if (P.line) o.push({ pts, col: lc, w: w + 0.028 }); o.push({ pts, col, w }); };
  const ball = (x, y, r, col) => fill(arc(x, y, r, r, 0, 2 * Math.PI, 20), col);
  const tall = kinds.includes("towers"), R = 0.42, e = P.flat ? 0 : 0.045;                   // (the band: half as wide as the crown, its front e lower)
  const rimY = P.arches ? 0.12 : tall ? 0.02 : 0.0, bandH = (P.ermine ? 0.15 : 0.2) * (P.band ?? 1), top = (th) => [R * Math.sin(th), rimY + e * Math.cos(th)];
  const n = Math.max(1, Math.round(P.n ?? 5)), spread = Math.PI * 0.42, ths = Array.from({ length: n }, (_, i) => n === 1 ? 0 : -spread + 2 * spread * i / (n - 1));
  // (the arches: each at its bearing th, from the band up over the crown; dip sags them to their meeting)
  const A = Math.round(P.arches ?? 0), H = rimY + 0.36 * (P.high ?? 1), meet = P.dip ? 0.72 : 1;
  const archPts = (th) => Array.from({ length: 17 }, (_, i) => { const f = i / 16 * Math.PI / 2, h = H * Math.sin(f) * (P.dip ? 1 - 0.3 * Math.pow(f / (Math.PI / 2), 6) : 1);
    return [R * 0.97 * Math.cos(f) * Math.sin(th) * (1 + ((P.wide ?? 1) - 1) * Math.sin(2 * f)), rimY + e * Math.cos(th) * Math.cos(f) - h]; });
  const bearings = A >= 5 ? [-90, -45, 0, 45, 90] : A >= 3 ? [-90, 0, 90] : A >= 2 ? [-90, 90] : A ? [0] : [];
  function orbCross(oy, r) {                                        // (the orb at oy, r round, and its cross; banded: a band round it and up over it)
    ball(0, oy, r, P.globe ? capc : metal);                         // (globe: the orb in the cap's colour, banded in the metal)
    if (P.banded || P.globe) { pen([[-r * 0.96, oy], [r * 0.96, oy]], r * 0.16, metal); pen([[0, oy], [0, oy - r * 0.96]], r * 0.16, metal); }
    const k = r / 0.065, cy = oy - r;
    const bt = P.bent === true ? -0.45 : (P.bent || 0) * Math.PI / 180, cb = Math.cos(bt), sb = Math.sin(bt);   // (bent: the cross leaning left, Hungary's; bent N: N degrees, + to the right)
    const turn = ([x, y]) => [x * cb - (y - cy) * sb, cy + x * sb + (y - cy) * cb];
    if (P.lozenge) {                                                // (lozenge: the cross of four lozenges round a small one, Liechtenstein's)
      const c = cy - 1.3 * r, d0 = 0.32 * r, hw = 0.5 * r;
      for (const [ux, uy, L] of [[0, -1, 1.9 * r], [1, 0, 1.9 * r], [-1, 0, 1.9 * r], [0, 1, 1.3 * r]]) {
        const at = (a, b) => turn([ux * a - uy * b, c + uy * a + ux * b]);
        fill([at(d0, 0), at((d0 + L) / 2, hw), at(L, 0), at((d0 + L) / 2, -hw)], metal); }
      fill([[0, c - 0.26 * r], [0.26 * r, c], [0, c + 0.26 * r], [-0.26 * r, c]].map(turn), metal); return; }
    const cr = [[-0.022, cy], [0.022, cy], [0.022, cy - 0.04], [0.06, cy - 0.04], [0.06, cy - 0.08], [0.022, cy - 0.08], [0.022, cy - 0.13], [-0.022, cy - 0.13], [-0.022, cy - 0.08], [-0.06, cy - 0.08], [-0.06, cy - 0.04], [-0.022, cy - 0.04]];
    fill(cr.map(([x, y]) => [x * k, cy + (y - cy) * k]).map(turn), metal);
    if (P.budded) for (const q of [[0, cy - 0.14 * k], [-0.066 * k, cy - 0.06 * k], [0.066 * k, cy - 0.06 * k]]) { const [x, y] = turn(q); ball(x, y, 0.026 * k, metal); }
  }
  if (P.tiara) {                                                    // (the tiara: a tall hive, three crowns round it, an orb and cross, two lappets)
    const W = 0.36, base = rimY + 0.2, topY = rimY - 0.78, hw = (t) => W * (1 - 0.3 * t) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 4))), yOf = (t) => base + (topY - base) * t;
    for (const sx of [-1, 1]) { const q = [[sx * 0.2, base], [sx * 0.25, base + 0.3]]; pen(q, 0.08, metal); pen(q, 0.035, capc); }
    const ts = Array.from({ length: 25 }, (_, i) => i / 24);
    fill([...ts.map((t) => [-hw(t), yOf(t)]), ...ts.slice().reverse().map((t) => [hw(t), yOf(t)])], lining);
    [0.05, 0.38, 0.68].forEach((t, j) => { const y = yOf(t), w = hw(t) * 1.04, bh = 0.07 - j * 0.008, oh = 0.11 - j * 0.015, m = 5;
      for (let i = 0; i < m; i++) { const x = -w * 0.8 + 1.6 * w * i / (m - 1), sx = Math.max(0.4, Math.cos(Math.asin(Math.min(1, x / w)))) * oh;
        fill((kinds[0] ? ORN[kinds[0]] : ORN.leaves).map(([u, v]) => [x + u * sx, y - bh / 2 + 0.005 + v * oh]), metal); }
      fill([[-w, y - bh / 2], [w, y - bh / 2], [w, y + bh / 2], [-w, y + bh / 2]], metal);
      if (P.jewels) for (let i = 0; i < 3; i++) fill(arc(-w * 0.5 + w * 0.5 * i, y, 0.025, 0.018, 0, 2 * Math.PI, 12), ["#2040a0", "#c8102e", "#1a7a4a"][i]); });
    ball(0, topY - 0.045, 0.055, metal); const cy = topY - 0.09;
    fill([[-0.018, cy], [0.018, cy], [0.018, cy - 0.035], [0.05, cy - 0.035], [0.05, cy - 0.068], [0.018, cy - 0.068], [0.018, cy - 0.11], [-0.018, cy - 0.11], [-0.018, cy - 0.068], [-0.05, cy - 0.068], [-0.05, cy - 0.035], [-0.018, cy - 0.035]], metal);
  } else if (P.hat) {                                              // (the princely hat, Liechtenstein's: units of its width, from its middle)
    const L = (pts) => pts.map(([x, y, c]) => [x / 1000, y / 1000, c]), both = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y, c]) => [-x, y, c])];
    // (the loops: their insides in the cap's colour, hatched with the metal; the loop's band; pearls round its outside)
    const loop = [[-55, 300], [-200, 300], [-320, 315], [-385, 360], [-405, 430], [-405, 520]].map(([x, y]) => [x / 1000, y / 1000]), lc = curvePts(loop, false, 10);
    const lineY = (x) => { for (let i = 1; i < lc.length; i++) { const [x0, y0] = lc[i - 1], [x1, y1] = lc[i]; if ((x0 - x) * (x1 - x) <= 0) return y0 + (y1 - y0) * ((x - x0) / ((x1 - x0) || 1)); } return 0.52; };
    for (const sx of [-1, 1]) {
      fill([...lc, [-0.43, 0.6], [-0.055, 0.6]].map(([x, y]) => [sx * x, y]), capc);   // (down under the brim: no field between its lobes)
      if (P.hatched) for (let x = -0.08; x > -0.38; x -= 0.032) o.push({ w: 0, col: metal, pts: [[x, lineY(x) + 0.02], [x - 0.015, lineY(x - 0.015) + 0.02], [x - 0.015, 0.52], [x, 0.52]].map(([u, v]) => [sx * u, v]) });   // (no rim: they'd drown in it)
      pen(lc.map(([x, y]) => [sx * x, y]), 0.028, metal);
      const out = curvePts(L([[-45, 262], [-200, 260], [-330, 272], [-410, 320], [-445, 420], [-438, 500]]), false, 20);
      const len = [0]; for (let i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
      for (let j = 0; j < 12; j++) { const g = len[len.length - 1] * j / 11; let i = 1; while (i < out.length - 1 && len[i] < g) i++; ball(sx * out[i][0], out[i][1], 0.02, metal); } }
    // (the middle arch: two bars, pearls between)
    fill(L([[-55, 300], [55, 300], [45, 600], [-45, 600]]), capc);
    for (const sx of [-1, 1]) pen([[sx * 0.055, 0.3], [sx * 0.045, 0.49]], 0.026, metal);
    for (const y of [0.292, 0.33, 0.37, 0.41, 0.45]) ball(0, y, 0.013, metal);
    orbCross(0.215, 0.05);
    // (the brim: five lobes, flaring to points at its sides; ermine tails on it; a fringe at its foot)
    fill(curvePts(L(both([[0, 798, 1], [-350, 798, 1], [-455, 580], [-495, 555, 1], [-440, 530], [-360, 520], [-310, 540], [-285, 570, 1], [-260, 525], [-190, 500], [-120, 525], [-95, 570, 1], [-70, 520], [0, 492]])), true, 8), metal);
    const tail = [[0, 0], [10, 28], [42, 22], [22, 50], [3, 140], [-3, 140], [-22, 50], [-42, 22], [-10, 28]];
    for (const [x, y, rot, k] of [[0, 555, 0, 1], [-200, 572, -0.12, 0.95], [200, 572, 0.12, 0.95], [-370, 605, -0.4, 0.85], [370, 605, 0.4, 0.85]])
      fill(tail.map(([u, v]) => [(x + k * (u * Math.cos(rot) - v * Math.sin(rot))) / 1000, (y + k * (u * Math.sin(rot) + v * Math.cos(rot))) / 1000]), ink);
    if (P.fringe ?? true) { const fr = []; for (let i = 0; i <= 56; i++) { const x = -340 + 680 * i / 56, base = 798 - 32 * (1 - (x / 345) ** 2); fr.push([x / 1000, (i % 2 ? base - 22 : base) / 1000]); }
      fill([...fr, [0.345, 0.798], [-0.345, 0.798]], ink); }
  } else {
  if (P.mitre) for (const sx of [-1, 1]) {                         // (a mitre crown: the cap in two halves, the arch between them)
    const a = 0.035, b = R * 0.9, cx = sx * (a + b) / 2;
    fill([...arc(cx, rimY + 0.03, (b - a) / 2, H * 0.86, Math.PI, 2 * Math.PI, 20)], capc); }
  else if (P.cap && A) { const side = archPts(-Math.PI / 2); fill([...side, ...side.slice().reverse().map(([x, y]) => [-x, y])].map(([x, y]) => [x * 0.96, y + 0.03]).concat([[R * 0.9, rimY + 0.1], [-R * 0.9, rimY + 0.1]]).slice(0), capc); }
  else if (P.cap) fill([...arc(0, rimY, R * 0.92, 0.3, Math.PI, 2 * Math.PI, 24), [R * 0.9, rimY + 0.06], [-R * 0.9, rimY + 0.06]], capc);
  const aw = 0.05 * (P.thick ?? 1);                                  // (thick K: the arches K times as broad)
  for (const b of bearings) { const th = b * Math.PI / 180, q = archPts(th); pen(q, aw, metal);
    if (P.pearls && P.gilt) { for (let i = 2; i < 16; i += 2) ball(q[i][0], q[i][1], aw * 0.3, metal); continue; }   // (gilt: pearls of the metal, on the arch)
    if (P.pearls) for (let i = 2; i < 16; i += 2) { const [x, y] = q[i], side = Math.abs(b) === 90;
      const [nx, ny] = side ? (() => { const [x2, y2] = q[i + 1], [x0, y0] = q[i - 1], dx = x2 - x0, dy = y2 - y0, l = Math.hypot(dx, dy); return [dy / l * Math.sign(b), -dx / l * Math.sign(b)]; })() : [0, 0];
      ball(x - nx * 0.045, y - ny * 0.045, side ? 0.022 : 0.016, P.plain ? metal : "#f4f1ea"); } }
  const meetY = rimY - H * meet;
  if (P.orb || A) orbCross((A || !P.cap ? meetY : rimY - 0.3) - 0.055, 0.065);   // (no arches: the orb sits on the cap's top)
  // (the ornaments, standing on the band; those round the side narrower)
  const oh = (tall ? 0.3 : 0.2) * (P.orn ?? 1);
  ths.forEach((th, i) => { const k = kinds.length ? kinds[Math.abs(Math.round(i - (n - 1) / 2)) % kinds.length] : null; if (!k) return;
    const [bx, by] = top(th), sx = Math.max(0.35, Math.cos(th)) * (tall ? 0.9 : 1) * oh;
    fill(ORN[k].map(([x, y]) => [bx + x * sx, by + 0.01 + y * oh]), metal);
    if (P.enamel && (k === "arcs" || k === "gables")) fill(ORN[k].map(([x, y]) => [bx + x * sx * 0.7, by - 0.01 + y * oh * 0.8]), k === "arcs" ? "#1a7a4a" : "#2040a0");   // (enamel: the plates' coloured faces)
    if (k === "points" || k === "pearls") ball(bx, by - oh * (k === "points" ? 0.86 : 0.76), oh * 0.13, P.plain ? metal : "#f4f1ea");
    if (k === "towers") fill([[bx - 0.08 * sx / oh * 0.5, by], [bx + 0.08 * sx / oh * 0.5, by], [bx + 0.08 * sx / oh * 0.5, by - oh * 0.4], [bx - 0.08 * sx / oh * 0.5, by - oh * 0.4]], dark);
    if (P.stones) { const ty = by + 0.01 - oh, c = ["#c8102e", "#2040a0"][Math.abs(Math.round(i - (n - 1) / 2)) % 2];   // (stones: a gem on a stalk over each)
      pen([[bx, ty + 0.01], [bx, ty - 0.035]], 0.01, metal); fill(arc(bx, ty - 0.065, 0.024 * Math.max(0.5, Math.cos(th)), 0.034, 0, 2 * Math.PI, 14), c); } });
  // (the band, its jewels; the lining under it)
  const edge = (y0) => Array.from({ length: 17 }, (_, i) => top(-Math.PI / 2 + Math.PI * i / 16)).map(([x, y]) => [x, y + y0]);
  fill([...edge(0), ...edge(bandH).reverse()], metal);
  if (tall) for (const th of ths.slice(0, -1)) { const [x, y] = top(th + spread / (n - 1)); fill([[x - 0.008, y + 0.03], [x + 0.008, y + 0.03], [x + 0.008, y + bandH - 0.03], [x - 0.008, y + bandH - 0.03]], dark); }
  if (P.panels) ths.slice(0, -1).forEach((th, i) => { const t2 = th + spread / (n - 1), [x, y] = top(t2), w = 0.045 * Math.max(0.35, Math.cos(t2)), h = bandH * 0.3;   // (panels: enamels between)
    fill([[x - w, y + bandH / 2 - h], [x + w, y + bandH / 2 - h], [x + w, y + bandH / 2 + h], [x - w, y + bandH / 2 + h]], ["#c8102e", "#1a7a4a", "#2040a0"][i % 3]); });
  if (P.beads) for (const y0 of [0.014, bandH - 0.014]) for (let i = 1; i < 32; i++) { const [x, y] = top(-Math.PI / 2 + Math.PI * i / 32);   // (beads: pearls along the band's edges)
    const r = 0.0105 * Math.max(0.5, Math.sqrt(Math.abs(Math.cos(-Math.PI / 2 + Math.PI * i / 32)))); o.push({ pts: arc(x, y + y0, r, r, 0, 2 * Math.PI, 12), col: P.plain ? metal : "#f4f1ea", w: 0 }); }   // (beads: pearls along the band's edges)
  if (P.jewels) ths.forEach((th, i) => { const [x, y] = top(th), c = P.gilt ? metal : ["#2040a0", "#1a7a4a", "#c8102e"][Math.abs(Math.round(i - (n - 1) / 2)) % 3], w = 0.038 * Math.max(0.4, Math.cos(th));
    fill(arc(x, y + bandH / 2, w, 0.03, 0, 2 * Math.PI, 16), c); });
  if (P.ermine) { const lo = edge(bandH).map(([x, y]) => [x * 0.96, y]); fill([...lo, ...lo.slice().reverse().map(([x, y]) => [x, y + 0.12])], lining);
    for (const th of ths) { const [x, y] = top(th), yy = y + bandH + 0.06;
      fill([[x, yy - 0.02], [x + 0.014, yy + 0.03], [x - 0.014, yy + 0.03]], ink); for (const dx of [-0.016, 0, 0.016]) ball(x + dx, yy - 0.03 + Math.abs(dx) * 0.6, 0.006, ink); } }
  if (P.pendants) for (const sx of [-1, 1]) for (const f of [0.97, 0.84]) {   // (pendants: chains hanging at the sides, each ending in a drop)
    const [x, y] = top(sx * Math.asin(f)), y0 = y + bandH, y1 = y0 + 0.17; pen([[x, y0], [x, y1]], 0.012, metal); fill(arc(x, y1 + 0.02, 0.018, 0.028, 0, 2 * Math.PI, 12), metal); }
  }
  let y0 = Infinity, y1 = -Infinity, x1 = 0;
  for (const q of o) for (const [x, y] of q.pts) { y0 = Math.min(y0, y - q.w / 2); y1 = Math.max(y1, y + q.w / 2); x1 = Math.max(x1, Math.abs(x) + q.w / 2); }
  const k = 1 / Math.max(y1 - y0, x1 * 2), my = (y0 + y1) / 2, fit = (pts) => place(pts.map(([x, y]) => [x * k, (y - my) * k]));
  return o.map((q) => q.w === 0 ? { fill: q.col, d: polyD(fit(q.pts)) }
    : { stroke: q.col, width: q.w * k * place.h, d: q.ring ? polyD(fit(q.pts)) : lineD(fit(q.pts)), join: "round", cap: q.ring ? undefined : "round" });
}
// ---- shared by the drawing engines (tree, ...): a pose's words -- a word alone (true) or a word and its number --,
// and the parts gathered in the engine's own units ({pts, col, w}: w 0 filled, else a line that wide; ring: closed)
// fitted to the charge's box, the larger of their width and height filling it, centred
function poseWords(pose) {
  const P = {}, toks = String(pose || "").trim().split(/\s+/);
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (!t) continue;
    if (/^-?[\d.]+$/.test(toks[i + 1] ?? "")) P[t] = +toks[++i];
    else if (/^-?[\d.]+,-?[\d.]+$/.test(toks[i + 1] ?? "")) { P[t] = []; while (/^-?[\d.]+,-?[\d.]+$/.test(toks[i + 1] ?? "")) P[t].push(toks[++i].split(",").map(Number)); }   // (a curve: x,y x,y ...)
    else P[t] = true; }
  return P;
}
function fitArt(o, place) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of o) for (const [x, y] of q.pts) { x0 = Math.min(x0, x - q.w / 2); x1 = Math.max(x1, x + q.w / 2); y0 = Math.min(y0, y - q.w / 2); y1 = Math.max(y1, y + q.w / 2); }
  const k = 1 / Math.max(x1 - x0, y1 - y0), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, fit = (pts) => place(pts.map(([x, y]) => [(x - mx) * k, (y - my) * k]));
  const checks = (q) => { let a = Infinity, b = -Infinity, c = Infinity, e = -Infinity; for (const [x, y] of q.pts) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); e = Math.max(e, y); }
    const z = q.checks, sq = [];                                       // (a checky part's squares: those of the whole grid over its box, clipped to it)
    for (let i = Math.floor(a / z); i * z < b; i++) for (let j = Math.floor(c / z); j * z < e; j++) if ((i + j) % 2 === 0) sq.push(polyD(fit([[i * z, j * z], [(i + 1) * z, j * z], [(i + 1) * z, (j + 1) * z], [i * z, (j + 1) * z]])));
    return { clip: polyD(fit(q.pts)), ops: sq.length ? [{ fill: q.col, d: sq.join("") }] : [] }; };
  return o.map((q) => q.checks ? checks(q) : q.w === 0 ? { fill: q.col, d: polyD(fit(q.pts)) }
    : { stroke: q.col, width: q.w * k * place.h, d: q.ring ? polyD(fit(q.pts)) : lineD(fit(q.pts)), join: "round", cap: q.ring ? undefined : "round" });
}
// a band along a path of points, w0 wide at its start to w1 at its end (a trunk, a limb, a neck): its outline
function band(path, w0, w1) {
  const L = [], R = [], n = path.length;
  for (let i = 0; i < n; i++) { const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const w = (w0 + (w1 - w0) * i / (n - 1)) / 2, nx = -dy / d * w, ny = dx / d * w; L.push([path[i][0] + nx, path[i][1] + ny]); R.push([path[i][0] - nx, path[i][1] - ny]); }
  return [...L, ...R.reverse()];
}
// a quadratic curve a -> b bowed through m, n + 1 points
const quad = (a, m, b, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * m[0] + t * t * b[0], u * u * a[1] + 2 * u * t * m[1] + t * t * b[1]]; });
// a leaf or frond along a spine (points): leaflets cut into both edges, teeth of them a side, w its widest (at
// `belly` of its length); the teeth swept toward the tip. teeth 0: a smooth leaf.
function frond(spine, w, teeth, belly = 0.45, inner = 0.3) {
  const n = spine.length - 1, at = (t) => { const f = t * n, i = Math.min(n - 1, Math.floor(f)), r = f - i, a = spine[i], b = spine[i + 1];
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, b[0] - a[0], b[1] - a[1]]; };
  const prof = (t) => w * (t < belly ? Math.sin(Math.PI / 2 * t / belly) : Math.cos(Math.PI / 2 * (t - belly) / (1 - belly))) ** 0.8;
  const side = (s) => { const out = [], m = teeth ? teeth * 2 : 24;
    for (let j = 0; j <= m; j++) { let t = j / m; const tooth = teeth && j % 2 === 1, k = teeth ? (tooth ? 1 : inner) : 1;
      if (tooth) t = Math.min(1, t + 0.5 / m);
      const [x, y, dx, dy] = at(t), d = Math.hypot(dx, dy) || 1, r = prof(t) * k / 2; out.push([x - dy / d * r * s, y + dx / d * r * s]); }
    return out; };
  return [...side(1), ...side(-1).reverse()];
}
// ---- A TREE of its parts (tree "words": size its height or width, the larger): a trunk, then its leaves. palm: fronds
// fanned from the top, each a drooping spine with leaflets (n fronds, droop, long: their length, rings on the trunk,
// fans n: fan leaves instead, n segments spread from a stalk's end -- a palmetto's; fw their width,
// nuts under the crown); pine: tiers of level branches with needles, short at the top (n tiers: Norfolk Island's);
// broad: a crown of round clumps, shaded (n clumps, clump their size, lobes n: each clump lobed, an oak's; boughs n, fruit n: round fruits among them; roots n: the foot flared); cedar: flat layers, tier on
// tier (Lebanon's). line (n: its width): every part edged in the trunk's colour, darkened. trunk: its height (a share), wide: its width, lean: degrees to the fly (- to the hoist), bend: its
// bow; ground: a mound under it. Colours: leaves, trunk, fruit, the leaves' shade.
function tree(pose, place, leaf, wood, fruit, shade) {
  const P = poseWords(pose), o = [], pen = (pts, w, col) => o.push({ pts, col, w });
  const fill = (pts, col) => { o.push({ pts, col, w: 0 }); if (P.line) o.push({ pts, col: darker(wood, 0.6), w: 0.007 * P.line, ring: true }); };
  const kind = P.palm ? "palm" : P.pine ? "pine" : P.cedar ? "cedar" : "broad", sh = shade || darker(leaf, 0.72), dw = darker(wood, 0.6);
  const th = P.trunk ?? { palm: 0.66, pine: 0.98, cedar: 0.3, broad: 0.42 }[kind], lean = (P.lean ?? 0) * Math.PI / 180;
  const top = [Math.sin(lean) * th, -Math.cos(lean) * th], mid = [top[0] / 2 + (P.bend ?? 0) * th, top[1] / 2];
  const stem = quad([0, 0], mid, top, 20), w0 = P.wide ?? { palm: 0.06, pine: 0.04, cedar: 0.08, broad: 0.09 }[kind];
  if (P.ground) fill(arc(0, 0.01, 0.3 * P.ground, 0.06 * P.ground, Math.PI, 2 * Math.PI, 24), sh);
  if (P.roots) for (const sx of [-1, 1]) fill([[sx * w0 * 0.3, -0.12], [sx * w0 * (0.5 + P.roots), 0.005], [sx * w0 * 0.1, -0.01]], wood);   // (roots: the foot flared)
  fill(band(stem, w0, w0 * (kind === "palm" ? 0.65 : kind === "broad" ? 0.55 : 0.2)), wood);
  if (P.rings) for (let i = 1; i <= P.rings; i++) { const j = Math.round(20 * i / (P.rings + 1)), [x, y] = stem[j], w = (w0 - w0 * 0.35 * j / 20) / 2;
    pen(quad([x - w, y - w * 0.2], [x, y + w * 0.5], [x + w, y - w * 0.2], 6), w0 * 0.12, dw); }
  const n = Math.max(1, Math.round(P.n ?? { palm: 9, pine: 7, cedar: 4, broad: 9 }[kind]));
  if (kind === "palm") {                                            // (the fronds, the far ones -- hanging -- first, in the shade)
    const L = P.long ?? 0.5, drop = (P.drop ?? 35) * Math.PI / 180, droop = P.droop ?? 0.45, teeth = Math.round(P.teeth ?? 9);
    const fr = Array.from({ length: n }, (_, i) => -Math.PI / 2 + (n === 1 ? 0 : -1 + 2 * i / (n - 1)) * (Math.PI / 2 + drop));
    fr.sort((a, b) => Math.abs(Math.cos(b)) - Math.abs(Math.cos(a)));
    for (const a of fr) { const tip = [top[0] + Math.cos(a) * L, top[1] + Math.sin(a) * L], h = Math.abs(Math.cos(a));
      const sp = quad(top, [top[0] + Math.cos(a) * L * 0.55, top[1] + Math.sin(a) * L * 0.55 - L * 0.12], [tip[0], tip[1] + droop * L * h], 14);
      if (!P.fans) { fill(frond(sp, L * (P.fw ?? 0.34), teeth, 0.4, 0.25), h > 0.85 ? sh : leaf); continue; }
      const k = Math.round(P.fans === true ? 9 : P.fans), end = sp[Math.round(P.stalk ?? 6)], ga = Math.atan2(sp[8][1] - sp[4][1], sp[8][0] - sp[4][0]);   // (a fan leaf: a stalk, segments spread from its end)
      pen(sp.slice(0, Math.round(P.stalk ?? 6) + 1), L * 0.05, h > 0.85 ? sh : leaf);
      for (let j = 0; j < k; j++) { const b = ga + (j / (k - 1) - 0.5) * 1.9, sl = L * 0.6 * (0.75 + 0.25 * Math.sin(Math.PI * j / (k - 1))), sg = sl * (P.fw ?? 0.1);
        const tip = [end[0] + Math.cos(b) * sl, end[1] + Math.sin(b) * sl + droop * sl * 0.4 * h], nx = -Math.sin(b) * sg, ny = Math.cos(b) * sg;
        fill([end, [end[0] + Math.cos(b) * sl * 0.5 + nx, end[1] + Math.sin(b) * sl * 0.5 + ny], [tip[0] + nx * 0.4, tip[1] + ny * 0.4], [tip[0] - Math.cos(b) * sl * 0.12, tip[1] - Math.sin(b) * sl * 0.12],
          [tip[0] - nx * 0.4, tip[1] - ny * 0.4], [end[0] + Math.cos(b) * sl * 0.5 - nx, end[1] + Math.sin(b) * sl * 0.5 - ny]], h > 0.85 ? sh : leaf); } }
    if (P.nuts) for (const dx of [-0.035, 0.035, 0]) fill(arc(top[0] + dx, top[1] + 0.045 + (dx ? 0 : 0.03), 0.032, 0.035, 0, 2 * Math.PI, 16), fruit);
  } else if (kind === "pine") {                                     // (branches each side, tier on tier, the lower longer; needles cut in)
    const W = P.span ?? 0.42, b0 = P.base ?? 0.12;
    for (let i = 0; i < n; i++) { const t = i / (n - 1 || 1), [x, y] = stem[Math.round(20 * (b0 + (1 - b0) * (1 - t)) * 0.999)], L = W * (0.25 + 0.75 * t);
      for (const s of [-1, 1]) { const sp = quad([x, y], [x + s * L * 0.5, y - L * 0.08], [x + s * L, y + L * 0.12 * (P.droop ?? 1)], 10);
        fill(frond(sp, (P.fw ?? 0.16) * (0.5 + 0.5 * L / W) * W, Math.round(P.teeth ?? 7), 0.55, 0.45), i % 2 ? sh : leaf); } }
    fill(frond(quad(top, [top[0], top[1] - 0.04], [top[0], top[1] - 0.09], 6), 0.05, 3), leaf);
  } else if (kind === "cedar") {                                    // (flat layers, wide below, a little lift at their ends)
    const W = P.span ?? 0.5, H = P.high ?? 0.62;
    for (let i = 0; i < n; i++) { const t = i / (n - 1 || 1), y = top[1] - t * H, half = W * (1 - 0.7 * t), d = 0.06 + 0.04 * (1 - t);
      fill([[0, y - d * 1.3], ...quad([0, y - d * 1.3], [half * 0.6, y - d * 0.9], [half, y - d * 1.5], 10).slice(1), ...quad([half, y - d * 1.5], [half * 0.5, y + d * 0.4], [0, y + d * 0.1], 10).slice(1),
        ...quad([0, y + d * 0.1], [-half * 0.5, y + d * 0.4], [-half, y - d * 1.5], 10).slice(1), ...quad([-half, y - d * 1.5], [-half * 0.6, y - d * 0.9], [0, y - d * 1.3], 10).slice(1)], leaf); }
  } else {                                                          // (round clumps filling an oval crown, a golden-angle spiral
    const rx = P.span ?? 0.4, ry = P.high ?? 0.3, cy = top[1] - ry * 0.7, f = stem[14], cs = [];   //  of them -- each first in the shade,
    const r = (P.clump ?? 0.42) * Math.min(rx, ry) * Math.sqrt(9 / n);                     //  a little lower right, then lit --; boughs under them)
    for (let i = 0; i < n; i++) { const a = i * 2.39996 + 0.6, d = Math.sqrt((i + 0.5) / n); cs.push([Math.cos(a) * (rx - r) * d, cy + Math.sin(a) * (ry - r) * d, r * (1.1 - 0.2 * d)]); }
    const nb = Math.round(P.boughs ?? 2);
    for (let j = 0; j < nb; j++) { const a = -Math.PI / 2 + (nb === 1 ? 0 : -1 + 2 * j / (nb - 1)) * 1.0, t = [Math.cos(a) * rx * 0.62, cy + Math.sin(a) * ry * 0.55];
      fill(band(quad(f, [f[0] + (t[0] - f[0]) * 0.25, f[1] + (t[1] - f[1]) * 0.6], t, 10), w0 * 0.5, w0 * 0.12), wood); }
    cs.sort((p, q) => q[1] - p[1]);
    const lobe = Math.round(P.lobes ?? 0), clump = (x, y, rr) => Array.from({ length: 36 }, (_, i) => { const a = i * Math.PI / 18, k = 1 + (lobe ? 0.16 * Math.cos(lobe * a) : 0);
      return [x + Math.cos(a) * rr * k, y + Math.sin(a) * rr * k]; });
    for (const [x, y, rr] of cs) fill(clump(x + rr * 0.12, y + rr * 0.14, rr), sh);
    for (const [x, y, rr] of cs) fill(clump(x - rr * 0.06, y - rr * 0.08, rr * 0.86), leaf);
    if (P.fruit) for (let i = 0; i < P.fruit; i++) { const a = i * 2.39996, d = Math.sqrt((i + 0.5) / P.fruit);
      fill(arc(Math.cos(a) * rx * 0.78 * d, cy + Math.sin(a) * ry * 0.72 * d, 0.028, 0.028, 0, 2 * Math.PI, 12), fruit); }
  }
  return fitArt(o, place);
}
// ---- A WREATH of its parts (wreath "words": size across): two branches up from its foot round a circle, leaves in
// pairs along them, smaller to the tips. laurel, olive (narrow), oak (lobed), palm (long, leaflets cut in) -- two kinds:
// the left branch's, then the right's; n leaves a branch, span (degrees up from the foot, 150), open (the gap at the
// foot, degrees), leaf (its length), wide (its width, of its length), stem (the stem drawn), veins (each leaf's mid-
// rib), berries n, tie (a ribbon bow at the foot), sprays (n leaves on a twig, the twigs n along the branch: Russia's).
// Colours: leaves, their shaded half, stem and veins, tie and berries.
function wreath(pose, place, leaf, shade, stemc, tiec) {
  const P = poseWords(pose), kinds = String(pose || "").split(/\s+/).filter((t) => ["laurel", "olive", "oak", "palm"].includes(t));
  const o = [], fill = (pts, col) => o.push({ pts, col, w: 0 }), pen = (pts, w, col) => o.push({ pts, col, w });
  const n = Math.max(1, Math.round(P.n ?? 9)), span = (P.span ?? 150) * Math.PI / 180, gap = (P.open ?? 20) * Math.PI / 180, R = 0.4;
  const oneLeaf = (kind, x, y, a, L) => {                           // (from its stalk at x,y, pointing a; the far half shaded)
    const W = L * (P.wide ?? { laurel: 0.36, olive: 0.24, oak: 0.5, palm: 0.2 }[kind]), c = Math.cos(a), s = Math.sin(a), m = 14;
    const lobes = kind === "oak" ? 3 : 0, side = (sg) => Array.from({ length: m + 1 }, (_, i) => { const t = i / m;
      let w = W / 2 * Math.sin(Math.PI * Math.min(1, t * 1.08)) ** 0.8; if (lobes) w *= 0.75 + 0.25 * Math.abs(Math.cos(t * Math.PI * lobes));
      if (kind === "palm" && i % 2) w *= 0.4; return [x + c * L * t - s * w * sg, y + s * L * t + c * w * sg]; });
    const a1 = side(1), a2 = side(-1);
    fill([...a1, ...a2.slice().reverse()], leaf); fill([...a2, [x + c * L, y + s * L]], shade);
    if (P.veins) pen([[x, y], [x + c * L * 0.9, y + s * L * 0.9]], L * 0.04, stemc);
  };
  for (const sg of [-1, 1]) {                                        // (the left branch, then the right: up from the foot)
    const kind = (sg < 0 ? kinds[0] : kinds[1] ?? kinds[0]) ?? "laurel", L0 = P.leaf ?? 0.17;
    const ang = (t) => Math.PI / 2 - sg * (gap / 2 + (span - gap / 2) * t);   // (the angle round the circle at t from foot to tip)
    const at = (t) => [R * Math.cos(ang(t)), R * Math.sin(ang(t))];
    if (P.stem) pen(Array.from({ length: 25 }, (_, i) => at(i / 24 * 0.97)), 0.012, stemc);
    if (P.sprays) {                                                  // (twigs off the branch, leaves along each)
      const k = Math.round(P.sprays);
      for (let i = 0; i < n; i++) { const t = (i + 0.3) / n, [x, y] = at(t), tan = ang(t) - sg * Math.PI / 2, sc = 1 - 0.35 * t;
        for (let j = 0; j < k; j++) { const u = j / k, px = x + Math.cos(tan) * L0 * 0.9 * u * sc, py = y + Math.sin(tan) * L0 * 0.9 * u * sc;
          for (const side of [-1, 1]) oneLeaf(kind, px, py, tan + side * 0.75, L0 * 0.55 * sc * (1 - 0.3 * u)); }
        oneLeaf(kind, x + Math.cos(tan) * L0 * 0.9 * sc, y + Math.sin(tan) * L0 * 0.9 * sc, tan, L0 * 0.5 * sc); }
    } else for (let i = 0; i < n; i++) {                              // (a pair at each step: one out, one in, along the branch)
      const t = (i + 0.5) / n, [x, y] = at(t), tan = ang(t) - sg * Math.PI / 2, L = L0 * (1 - 0.4 * t);
      oneLeaf(kind, x, y, tan - sg * 0.55, L); oneLeaf(kind, x, y, tan + sg * 0.45, L * 0.92); }
    if (P.tip ?? true) { const [x, y] = at(1), tan = ang(1) - sg * Math.PI / 2; oneLeaf(kind, x, y, tan, L0 * 0.55); }
    if (P.berries) for (let i = 0; i < P.berries; i++) { const t = (i + 0.8) / (P.berries + 0.5), [x, y] = at(t), r = R + 0.035 * (i % 2 ? 1 : -1);
      fill(arc(r * Math.cos(ang(t)), r * Math.sin(ang(t)), 0.016, 0.016, 0, 2 * Math.PI, 10), tiec); }
  }
  if (P.tie) { const y = R + 0.02;                                    // (a bow: two loops and two ends)
    for (const sg of [-1, 1]) { fill([[0, y], [sg * 0.09, y - 0.05], [sg * 0.11, y + 0.03]], tiec); fill([[sg * 0.01, y + 0.01], [sg * 0.08, y + 0.14], [sg * 0.05, y + 0.15], [sg * 0.0, y + 0.03]], tiec); }
    fill(arc(0, y, 0.025, 0.025, 0, 2 * Math.PI, 10), tiec); }
  return fitArt(o, place);
}
// ---- A HELM above arms (helm "words": size its width or height, the larger): a helmet seen from the front, a torse
// (the twisted wreath) on it, mantling (the cloth cut in leafy scrolls) flowing out and down both sides -- room left
// between for the shield, which goes under it. barred (the visor's bars, else slits), n scrolls a side (4), long (the
// mantling's length, 1), tassels (at its ends), torse 0, mantling 0. Colours: the helmet, the mantling, its lining (the
// torse twists the two).
function helm(pose, place, steel, cloth, lining) {
  const P = poseWords(pose), o = [], fill = (pts, col) => o.push({ pts, col, w: 0 }), pen = (pts, w, col) => o.push({ pts, col, w });
  const dark = darker(steel, 0.65), n = Math.max(1, Math.round(P.n ?? 4)), L = P.long ?? 1;
  if (P.mantling !== 0) for (const sg of [-1, 1]) {                 // (a broad stem out from the helmet and down; leaves off it)
    const at = (t) => t < 0.25 ? [sg * (0.08 + 0.26 * Math.sin(t / 0.25 * Math.PI / 2)), -0.12 + 0.1 * (1 - Math.cos(t / 0.25 * Math.PI / 2))]
      : [sg * (0.34 + 0.05 * Math.sin((t - 0.25) / 0.75 * Math.PI * 2)), -0.02 + 0.92 * L * (t - 0.25) / 0.75];
    const stem = Array.from({ length: 31 }, (_, i) => at(i / 30));
    fill(band(stem, 0.16, 0.07), cloth); fill(band(stem.slice(2), 0.05, 0.02), lining);
    const leaf = (t, ang, len, col, inner) => {                       // (a leaf off the stem at t: out at ang, curling back at its tip)
      const [x, y] = at(t), path = Array.from({ length: 12 }, (_, k) => { const u = k / 11, a = ang + (P.droop ? -1.3 : ang > 1 ? -1.1 : 1.1) * u * u;
        return [x + sg * Math.cos(a) * len * u, y - Math.sin(a) * len * u + 0.04 * u * u]; });
      fill(band(path, 0.17 * len / 0.2, 0.03), col); fill(band(path.slice(3), 0.05 * len / 0.2, 0.01), inner);
      const [ex, ey] = path[11];                                        // (the tip cut in three points)
      for (const d of [-0.5, 0, 0.5]) fill([[ex, ey], [ex + sg * Math.cos(ang - d) * 0.05, ey - Math.sin(ang - d) * 0.07], [ex + 0.012, ey + 0.012]], col);
    };
    leaf(0.1, 1.1, 0.28, cloth, lining);                              // (one up beside the helmet)
    for (let i = 0; i < n; i++) { const t = 0.28 + 0.7 * i / n, out = i % 2 === 0;
      leaf(t, out ? 0.25 : 0.85, 0.3 * (1 - 0.3 * i / n), out ? lining : cloth, out ? cloth : lining); }
    if (P.tassels) { const [x, y] = at(1); fill([[x - 0.035, y + 0.11], [x, y], [x + 0.035, y + 0.11]], lining); }
  }
  const h0 = o.length;                                              // (the helmet, its visor and torse: scaled down onto the shield)
  const dome = [...arc(0, -0.02, 0.11, 0.12, Math.PI, 2 * Math.PI, 16), [0.1, 0.08], [0.15, 0.15], [-0.15, 0.15], [-0.1, 0.08]];
  fill(dome, steel); fill([[0, -0.14], ...arc(0, -0.02, 0.11, 0.12, 1.5 * Math.PI, 2 * Math.PI, 8), [0.1, 0.08], [0.15, 0.15], [0, 0.15]], darker(steel, 0.85));
  if (P.barred) for (let k = -2; k <= 2; k++) pen([[k * 0.03, -0.01], [k * 0.03, 0.07]], 0.012, dark);
  else for (let k = 0; k < 3; k++) pen([[-0.08, -0.01 + k * 0.03], [0.08, -0.01 + k * 0.03]], 0.012, dark);
  if (P.torse !== 0) for (let k = 0; k < 6; k++) { const x = -0.15 + k * 0.05;   // (six twists, slanted, the two colours in turn)
    fill([[x, -0.11], [x + 0.05, -0.11], [x + 0.065, -0.16], [x + 0.015, -0.16]], k % 2 ? cloth : lining); }
  for (const q of o.slice(h0)) { q.pts = q.pts.map(([x, y]) => [x * 1.35, (y - 0.15) * 1.35 + 0.25]); q.w *= 1.35; }
  return fitArt(o, place);
}
// ---- AN ANCHOR (anchor "words": size its height): a shank, a ring at its head, a stock across it, two arms curving up
// from its foot to flukes. stock 0, ring 0, w (the line's width, .07), wide (the arms' span, of the height: .7).
function anchor(pose, place, c) {
  const P = poseWords(pose), o = [], w = P.w ?? 0.07, R = (P.wide ?? 0.7) / 2;
  o.push({ pts: [[0, -0.38], [0, 0.48]], col: c, w });
  if (P.ring !== 0) o.push({ pts: arc(0, -0.44, 0.06, 0.06, 0, 2 * Math.PI, 16), col: c, w: w * 0.6, ring: true });
  if (P.stock !== 0) o.push({ pts: [[-R * 0.75, -0.28], [R * 0.75, -0.28]], col: c, w });
  const arm = arc(0, 0.5 - R, R, R, 0.1 * Math.PI, 0.9 * Math.PI, 20);  // (the arms: the lower part of a circle)
  o.push({ pts: arm, col: c, w });
  for (const p of [arm[0], arm[arm.length - 1]]) { const sg = Math.sign(p[0]);   // (each fluke: a barb up and out from the arm's end)
    o.push({ pts: [[p[0] - sg * 0.02, p[1] + 0.03], [p[0] + sg * 0.07, p[1] - 0.13], [p[0] + sg * 0.1, p[1] + 0.06]], col: c, w: 0 }); }
  return fitArt(o, place);
}
// a vine's or an oak's lobed leaf at x,y on its stalk, pointing a, L long: lobes 5 (a vine's, palmate) or 3
function lobedLeaf(x, y, a, L, lobes = 5) {
  const pts = [], m = lobes * 2, c = Math.cos(a), s = Math.sin(a), cx = x + c * L * 0.5, cy = y + s * L * 0.5;
  for (let i = 0; i <= m * 3; i++) { const t = i / (m * 3), ang = a + Math.PI + (t - 0.5) * 2 * Math.PI * 0.92;
    const lobe = Math.abs(Math.cos(t * Math.PI * lobes)), r = L * 0.5 * (0.6 + 0.4 * lobe ** 2);
    pts.push([cx + Math.cos(ang + Math.PI) * r, cy + Math.sin(ang + Math.PI) * r]); }
  return [[x, y], ...pts];
}
// ---- A VINE on its pole (vine "words": size its height): the pole, the vine twisting up round it, bunches of grapes
// hanging off it to either side, its leaves between, the ground at its foot. n bunches (4), turns (of the vine, 1.5),
// ground 0, pole 0. Colours: leaves, grapes, the wood, the ground (the leaves').
function vine(pose, place, leaf, grape, wood, ground) {
  const P = poseWords(pose), o = [], fill = (pts, col) => o.push({ pts, col, w: 0 }), pen = (pts, w, col) => o.push({ pts, col, w });
  const n = Math.max(1, Math.round(P.n ?? 4)), turns = P.turns ?? 1.5, A = 0.1;
  const at = (t) => [A * Math.sin(t * turns * 2 * Math.PI) * (0.4 + 0.6 * t), 0.44 - t * 0.86];   // (t 0 the foot, 1 the top)
  if (P.ground !== 0) fill([[-0.26, 0.47], [-0.1, 0.43], [0.1, 0.43], [0.26, 0.47], [0.1, 0.49], [-0.1, 0.49]], ground || leaf);
  if (P.pole !== 0) pen([[0, 0.46], [0, -0.42]], 0.035, wood);
  for (let i = 0; i < n; i++) {                                     // (a bunch to one side, a leaf to the other, up the vine)
    const t = 0.3 + 0.62 * i / Math.max(1, n - 1), [x, y] = at(t), s = i % 2 ? 1 : -1, bx = s * 0.26, by = y + 0.03;
    pen([[x, y], [bx * 0.7, y - 0.03], [bx, by - 0.05]], 0.012, wood);
    for (let r = 0; r < 4; r++) for (let k = 0; k <= 3 - r; k++)   // (the grapes: rows of 4, 3, 2, 1 down to a point)
      fill(arc(bx + (k - (3 - r) / 2) * 0.052, by - 0.045 + r * 0.045, 0.03, 0.03, 0, 2 * Math.PI, 10), grape);
    fill(lobedLeaf(x, y, s > 0 ? Math.PI * 1.1 : -Math.PI * 0.1, 0.25), leaf);
  }
  pen(Array.from({ length: 40 }, (_, i) => at(i / 39)), 0.028, darker(wood, 0.8));
  const [tx, ty] = at(1); fill(lobedLeaf(tx, ty, -Math.PI / 2 - 0.7, 0.19), leaf); fill(lobedLeaf(tx, ty, -Math.PI / 2 + 0.7, 0.18), leaf);
  return fitArt(o, place);
}
// ---- A SPRAY of leaves and fruit (spray "words": size across): n leaves fanned up and out from a point, k fruits on
// them. n (5), k (3), span (degrees, 160), lobes (3 an oak's, 5 a vine's). Colours: the leaves, the fruit, its rim.
function spray(pose, place, leaf, fruit, rim) {
  const P = poseWords(pose), o = [], n = Math.max(1, Math.round(P.n ?? 5)), k = Math.round(P.k ?? 3), span = (P.span ?? 160) * Math.PI / 180;
  for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (n > 1 ? (i / (n - 1) - 0.5) * span : 0);
    o.push({ pts: lobedLeaf(0, 0, a, 0.45 * (1 - 0.2 * Math.abs(i / Math.max(1, n - 1) - 0.5)), P.lobes ?? 5), col: leaf, w: 0 }); }
  for (let j = 0; j < k; j++) { const x = (j - (k - 1) / 2) * 0.16, y = -0.05 - (j % 2 ? 0.08 : 0);
    if (rim) o.push({ pts: arc(x, y, 0.1, 0.1, 0, 2 * Math.PI, 20), col: rim, w: 0 });
    o.push({ pts: arc(x, y, rim ? 0.085 : 0.1, rim ? 0.085 : 0.1, 0, 2 * Math.PI, 20), col: fruit, w: 0 }); }
  return fitArt(o, place);
}
// ---- A SHIP of its parts (ship "words": size its length or height, the larger; bow to the fly, flip to the hoist): a
// hull -- galley (low, its ends raised: a lymphad), carrack (high, round, a castle at the stern), canoe (long, thin,
// its ends curled up) --, masts n with square sails (sails n a mast, stacked; furl: the top one furled; tilt: the yard's
// slope, degrees; yards n: bare yards, the sails furled; gilt: masts and yards in the trim colour), castles (a deck house at each end, fans n along it), oars n, ports n (round ports along the hull),
// bands n (stripes along it), pennant (a long streamer from the main mast), flags (small flags at the ends), rig
// (stays from the mastheads to the ends), sprit (a bowsprit), ensign (a flag at the stern, white, a cross in the flag colour). Colours: hull, trim (bands, fans), sails, lines, flags.
function ship(pose, place, hullc, trim, sailc, ink, flagc) {
  const P = poseWords(pose), o = [], fill = (pts, col) => o.push({ pts, col, w: 0 }), pen = (pts, w, col) => o.push({ pts, col, w });
  const edged = (pts, col, w = 0.008) => { fill(pts, col); o.push({ pts, col: ink, w, ring: true }); };
  const kind = P.carrack ? "carrack" : P.canoe ? "canoe" : "galley";
  const T = P.deck ?? { galley: 0.1, carrack: 0.14, canoe: 0.04 }[kind], D = P.depth ?? { galley: 0.1, carrack: 0.14, canoe: 0.05 }[kind];
  const R = P.rise ?? { galley: 0.1, carrack: 0.08, canoe: 0.16 }[kind], half = 0.5;
  const topY = (x) => -T - R * (Math.abs(x) / half) ** (kind === "canoe" ? 3 : 4), botY = (x) => D * (1 - (Math.abs(x) / half) ** (kind === "canoe" ? 1.6 : 2.4));
  const xs = Array.from({ length: 41 }, (_, i) => -half + i / 40);
  const hull = [...xs.map((x) => [x, topY(x)]), ...xs.slice().reverse().map((x) => [x * (kind === "canoe" ? 1 : 0.94), botY(x)])];
  // (the masts, their sails and yards -- behind the castles' rails, before the hull)
  const nm = Math.max(0, Math.round(P.masts ?? 1)), H = P.mast ?? 0.62, tilt = (P.tilt ?? 0) * Math.PI / 180, spar = P.gilt ? trim : ink;
  const mx = nm === 1 ? [P.mx ?? 0] : Array.from({ length: nm }, (_, i) => -0.25 + 0.5 * i / (nm - 1));
  const tops = [];
  for (const [i, x] of mx.entries()) { const h = H * (nm > 2 && i !== Math.floor(nm / 2) ? 0.82 : 1), y0 = topY(x), y1 = y0 - h; tops.push([x, y1]);
    pen([[x, y0], [x, y1]], 0.018, spar);
    if (P.rig) for (const e of [-0.46, 0.46]) pen([[x, y1 + 0.02], [e, topY(e)]], 0.005, ink);
    const ns = Math.max(0, Math.round(P.sails ?? 1)), W = (P.wide ?? (nm > 1 ? 0.2 : 0.46)) * (nm > 2 && i !== Math.floor(nm / 2) ? 0.85 : 1);
    for (let k = 0; k < ns; k++) {                                   // (sail k from the top: each lower one wider and taller)
      const sh = (h * 0.8) / ns, yt = y1 + 0.05 + k * sh, yb = yt + sh * 0.92, w = W * (0.75 + 0.25 * (k + 1) / ns), c = Math.cos(tilt), sn = Math.sin(tilt);
      const yard = (u) => [x + u * c, yt + u * sn];
      if (P.furl && k === 0 && ns > 1) { pen([yard(-w / 2), yard(w / 2)], 0.03, sailc); pen([yard(-w / 2), yard(w / 2)], 0.012, ink); continue; }
      const belly = P.billow ?? 0.25, l = yard(-w / 2), r = yard(w / 2), bl = [x - w * 0.47, yb], br = [x + w * 0.47, yb];
      const sail = [...quad(l, [l[0] - w * belly * 0.4, (l[1] + bl[1]) / 2], bl, 10), ...quad(bl, [x, yb + sh * belly * 0.5], br, 10).slice(1), ...quad(br, [r[0] + w * belly * 0.6, (r[1] + br[1]) / 2], r, 10).slice(1)];
      edged(sail, sailc); pen([yard(-w / 2 - 0.02), yard(w / 2 + 0.02)], 0.016, ink); }
    if (P.yards) { const ny = Math.round(P.yards); for (let k = 0; k < ny; k++) {   // (bare yards, the sails furled: shorter up the mast)
      const yy = y1 + 0.04 + (h * 0.62) * k / Math.max(1, ny - 1), w = (P.wide ?? 0.2) * (0.6 + 0.4 * k / Math.max(1, ny - 1));
      pen([[x - w / 2, yy + 0.008], [x + w / 2, yy + 0.008]], 0.006, darker(spar, 0.25)); pen([[x - w / 2, yy], [x + w / 2, yy]], 0.014, spar); } }
    pen([[x - 0.015, y1], [x + 0.015, y1]], 0.02, spar);
  }
  if (P.ensign) { const x = -0.47, y = topY(x) - (kind === "carrack" ? 0.1 : 0.02);   // (a flag at the stern: white, a cross of the flag colour)
    pen([[x, y], [x - 0.02, y - 0.16]], 0.01, darker(hullc, 0.5)); const f = [[x - 0.02, y - 0.16], [x - 0.15, y - 0.16], [x - 0.15, y - 0.08], [x - 0.02, y - 0.08]];
    fill(f, "#ffffff"); fill([[x - 0.075, y - 0.16], [x - 0.095, y - 0.16], [x - 0.095, y - 0.08], [x - 0.075, y - 0.08]], flagc); fill([[x - 0.02, y - 0.13], [x - 0.15, y - 0.13], [x - 0.15, y - 0.11], [x - 0.02, y - 0.11]], flagc); }
  if (P.pennant && tops.length) { const [x, y] = tops[Math.floor(tops.length / 2)], L = P.pennant === true ? 0.4 : P.pennant;   // (a streamer, waving to the stern)
    const up = Array.from({ length: 17 }, (_, i) => { const t = i / 16; return [x - L * t, y + 0.01 - 0.03 * Math.sin(t * Math.PI * 2.2) + t * 0.0]; });
    fill([...up.map(([u, v], i) => [u, v - 0.012 * (1 - i / 16)]), ...up.slice().reverse().map(([u, v], i) => [u, v + 0.012 * (i / 16)])], flagc); }
  if (P.sprit) pen([[0.44, topY(0.44)], [0.62, topY(0.44) - 0.12]], 0.014, ink);
  if (P.oars) { const n = Math.round(P.oars); for (let i = 0; i < n; i++) { const x = -0.12 + 0.3 * (n === 1 ? 0.5 : i / (n - 1));
    pen([[x, topY(x) + 0.02], [x + 0.05, D + 0.12]], 0.016, ink); pen([[x + 0.04, D + 0.07], [x + 0.055, D + 0.14]], 0.03, ink); } }
  edged(hull, hullc);
  if (P.bands) { const n = Math.round(P.bands);                       // (stripes along the hull, between its top and its keel)
    for (let i = 1; i <= n; i++) { const f = i / (n + 1), pts = xs.slice(2, -2).map((x) => [x * (1 - 0.06 * f), topY(x) + (botY(x) - topY(x)) * f * 0.9]); pen(pts, 0.012, trim); } }
  if (P.ports) { const n = Math.round(P.ports); for (let i = 0; i < n; i++) { const x = -0.3 + 0.6 * (n === 1 ? 0.5 : i / (n - 1)); fill(arc(x, topY(x) + (botY(x) - topY(x)) * 0.3, 0.018, 0.018, 0, 2 * Math.PI, 12), ink); } }
  if (P.castles || kind === "carrack") for (const s of P.castles ? [-1, 1] : [-1]) {   // (a deck house at each end: its box, a rail, fans along it)
    const x0 = s * 0.47, x1 = s * (kind === "carrack" ? 0.22 : 0.26), y0 = Math.min(topY(x0), topY(x1)) + 0.02, h = P.castle ?? 0.1;
    const box = [[x0, y0], [x1, y0], [x1, y0 - h], [x0 + s * 0.03, y0 - h]]; edged(box, hullc);
    pen([[x0 + s * 0.04, y0 - h - 0.012], [x1 - s * 0.01, y0 - h - 0.012]], 0.014, ink);
    const nf = Math.round(P.fans ?? 3); for (let i = 0; i < nf; i++) { const u = x1 + (x0 - x1) * (i + 0.5) / nf;
      fill(arc(u, y0 - h * 0.3, 0.035, 0.04, Math.PI, 2 * Math.PI, 10), trim); }
    pen([[x1, y0 - h * 0.62], [x0 + s * 0.02, y0 - h * 0.62]], 0.008, trim);
    if (P.flags) { const fx = (x0 + x1) / 2 + s * 0.02, fy = y0 - h; pen([[fx, fy], [fx, fy - 0.16]], 0.012, ink);
      fill([[fx, fy - 0.16], [fx - s * 0.0 - 0.09, fy - 0.15], [fx - 0.09, fy - 0.11], [fx, fy - 0.115]], flagc); }
  }
  if (P.flip) for (const q of o) q.pts = q.pts.map(([x, y]) => [-x, y]);
  return fitArt(o, place);
}
// ---- A CASTLE of its parts (castle "words": size its width or height, the larger): n towers in a row on a wall,
// each crenellated (merlons n a tower), its top corbelled out a little (flat: not). tall: each tower's height, high:
// the middle one's height over the rest's (step: each tower nearer the middle that much higher), wide: a tower's
// width, keep: the middle one's width over the rest's; wall: the curtain wall's height (0: none), its merlons;
// base n: a plinth under it all; raised: the towers on the wall, behind its top (span: their row's width; flare n:
// the wall's foot spread out), shut: the gate shut, its doors drawn; gatew, gateh: its width, height. turret: a smaller tower on the middle one (turrets:
// on each), dome: the middle one domed (cross: a cross on it). gate: an arched gate in the wall's middle (gates: one
// in each tower), windows: an arched window in each tower (slits: narrow ones), bricks: masonry drawn in, line: every
// part edged. Colours: the stone, the openings, the lines.
function castle(pose, place, stone, ink, lineCol) {
  const P = poseWords(pose), o = [], lc = lineCol || darker(stone, 0.55), lw = P.line ? 0.006 * (P.line === true ? 1 : P.line) : 0;
  const fill = (pts, col) => { o.push({ pts, col, w: 0 }); if (lw && col === stone) o.push({ pts, col: lc, w: lw, ring: true }); };
  const rect = (x0, y0, x1, y1, col) => fill([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], col);
  const archD = (cx, y, w, h) => [[cx - w / 2, y], ...arc(cx, y - h + w / 2, w / 2, w / 2, Math.PI, 2 * Math.PI, 10), [cx + w / 2, y]];
  const n = Math.max(1, Math.round(P.n ?? 3)), mid = (n - 1) / 2, tw = P.wide ?? Math.min(0.26, 0.8 / n), T = P.tall ?? 0.62;
  const sp = P.span ?? 1, xs = Array.from({ length: n }, (_, i) => n === 1 ? 0 : (-0.5 + tw / 2 + (1 - tw) * i / (n - 1)) * sp);
  const hs = xs.map((_, i) => { const k = mid ? 1 - Math.abs(i - mid) / mid : 1; return T + (P.step ?? 0) * k * mid + (i === Math.round(mid) && n % 2 ? (P.high ?? 0) : 0); });
  const crown = (x0, x1, y, m, col) => {                            // (a crenellated top: merlons on a corbelled band)
    const cap = P.flat ? 0 : (x1 - x0) * 0.08, a = x0 - cap, b = x1 + cap, ch = 0.05, mw = (b - a) / (2 * m - 1);
    rect(a, y, b, y - ch, col);
    for (let j = 0; j < m; j++) rect(a + 2 * j * mw, y - ch + 0.002, a + (2 * j + 1) * mw, y - ch - 0.055, col);
    return y - ch - 0.055; };
  const wh = P.wall ?? 0.4, wm = Math.round(P.merlons ?? 3);
  const up = P.raised ? -wh : 0;                                    // (raised: the towers stand on the wall, behind its top)
  if (wh > 0 && n > 1 && !P.raised) for (let i = 0; i < n - 1; i++) { const a = xs[i] + tw / 2, b = xs[i + 1] - tw / 2; if (b <= a) continue;
    rect(a, 0, b, -wh, stone); crown(a + 0.01, b - 0.01, -wh, Math.max(1, Math.round(wm * (b - a) / tw)), stone); }
  if (wh > 0 && n === 1 && !P.raised) { rect(-0.5, 0, 0.5, -wh, stone); }
  const tops = [], holes = [];
  for (let i = 0; i < n; i++) { const isMid = i === Math.round(mid) && n % 2, w = isMid ? tw * (P.keep ?? 1) : tw, x0 = xs[i] - w / 2, x1 = xs[i] + w / 2, h = hs[i];
    rect(x0, up + 0.02, x1, up - h, stone); let top = up - h;
    if (P.dome && isMid) { fill(arc(xs[i], up - h, tw / 2 + 0.01, tw * 0.55, Math.PI, 2 * Math.PI, 16), stone); top = up - h - tw * 0.55;
      if (P.cross) { rect(xs[i] - 0.008, top, xs[i] + 0.008, top - 0.09, stone); rect(xs[i] - 0.03, top - 0.05, xs[i] + 0.03, top - 0.066, stone); } }
    else top = crown(x0, x1, up - h, Math.round(P.m ?? 3), stone);
    if (P.turrets || (P.turret && isMid)) { const t0 = xs[i] - tw * 0.3, t1 = xs[i] + tw * 0.3, th = h * 0.35;
      rect(t0, top + 0.06, t1, top - th, stone); crown(t0, t1, top - th, 3, stone);
      if (P.windows || P.slits) holes.push(archD(xs[i], top - th * 0.25, tw * 0.16, th * 0.5)); }
    tops.push(top);
    if (P.windows) holes.push(archD(xs[i], up - h * 0.45, w * 0.34, h * 0.28));
    if (P.slits) holes.push(archD(xs[i], up - h * 0.45, tw * 0.14, h * 0.3));
    if (P.gates) holes.push(archD(xs[i], 0, w * 0.5, Math.min(h * 0.35, 0.2))); }
  if (P.raised) {                                                   // (the wall in front, its foot flared out: flare n)
    const f = (P.flare ?? 0) * 0.12, side = (sx) => quad([sx * 0.5, -wh], [sx * 0.5, -wh * 0.2], [sx * (0.5 + f), 0], 8);
    fill([...side(-1).reverse(), ...side(1)], stone); crown(-0.5, 0.5, -wh, Math.round(P.merlons ?? 7), stone); }
  if (P.base) rect(-0.5 - 0.03, 0, 0.5 + 0.03, 0.05 * P.base, stone);
  if (P.gate) { const gw = P.gatew ?? Math.min(0.2 * (P.keep ?? 1), (n > 1 ? xs[Math.ceil(mid)] - xs[Math.floor(mid)] || tw : tw) * 0.6 * (P.keep ?? 1)); const g = archD(0, 0, gw, (P.gateh ?? Math.min(wh || T, T) * 0.6));
    if (P.shut) { o.push({ pts: g, col: stone, w: 0 }, { pts: g, col: lc, w: 0.012, ring: true }, { pts: [[0, 0], [0, -(P.gateh ?? Math.min(wh || T, T) * 0.6)]], col: lc, w: 0.008 }); } else holes.push(g); }
  if (P.bricks) {                                                   // (masonry: courses across, joints staggered)
    const rows = Math.round(P.bricks === true ? 8 : P.bricks), bw = lw || 0.005;
    for (let i = 0; i < n; i++) { const x0 = xs[i] - tw / 2, x1 = xs[i] + tw / 2, h = hs[i], dy = h / rows;
      for (let r = 1; r < rows; r++) o.push({ pts: [[x0, -r * dy], [x1, -r * dy]], col: lc, w: bw });
      for (let r = 0; r < rows; r++) for (let k = (r % 2 ? 0.25 : 0.5); k < 1; k += 0.5) o.push({ pts: [[x0 + (x1 - x0) * k, -r * dy], [x0 + (x1 - x0) * k, -(r + 1) * dy]], col: lc, w: bw }); }
    if (wh > 0 && n > 1) for (let i = 0; i < n - 1; i++) { const a = xs[i] + tw / 2, b = xs[i + 1] - tw / 2, rr = Math.max(2, Math.round(rows * wh / T)), dy = wh / rr;
      for (let r = 1; r < rr; r++) o.push({ pts: [[a, -r * dy], [b, -r * dy]], col: lc, w: bw }); } }
  for (const h of holes) o.push({ pts: h, col: ink, w: 0 });
  return fitArt(o, place);
}
// ---- AN EAGLE as on arms (eagle "words": size its span or height, the larger), of its parts: displayed -- the body
// upright, the wings spread each side, the head in profile turned to the hoist (fly: to the fly; heads 2: a two-headed
// eagle, one each way). WINGS: up (elevated, the tips over the head: the default), out (half raised: a seal's), down
// (inverted, lowered); lift n (degrees); feathers n: the long quills a wing, hung from the wing's bone, longest at the
// tip; style: strips (the German manner: long straight quills side by side), fan (fanned out from the bone: the Polish,
// the Russian), round (short rounded quills); rows n: rows of short coverts along the bone. TAIL: tail n (its feathers),
// fan n (their spread, degrees), or tail round / trefoil / pointed. LEGS: feathered thighs, then the shanks and toes in
// the second colour; toes 3 (three forward and a hind one: the default 4 counts the hind one), claws (armed: the claws in
// the tongue's colour); legs n: how far apart (degrees). HEAD: tongue (langued, red), open (the beak open: with a
// tongue), crown (crowned; crowns: each head), bald (the head in the third colour), nimbus (a halo behind each head),
// regardant (looking back). In its claws: olive, sword, sceptre, club, arrows n, orb, whisk; swap: hands changed. On the
// breast: shield (a plain one), us (the United States' shield), crescent (Silesia's), scales (rows of breast feathers).
// plain: no outline. Colours: body and wings, beak and feet (gold), the head, the olive's leaves, what it holds, the
// tongue (and claws).
function eagle(pose, place, body, gilt, headc, leafc, gear, tonguec) {
  const P = poseWords(pose), o = [], ink = darker(body === "#000" || body === "#000000" ? "#555555" : body, 0.45), lw = P.plain ? 0 : (P.edge ?? 0.009);
  const d = P.fly ? 1 : -1, heads = P.heads === 2 ? [-1, 1] : [d], hc = P.bald ? (headc || "#ffffff") : body;
  let G = [];
  const fill = (pts, col, edge = lw) => G.push({ pts, col, edge });
  const flush = () => { for (const q of G) if (q.edge) o.push({ pts: q.pts, col: ink, w: q.edge * 2, ring: true });
    for (const q of G) { o.push({ pts: q.pts, col: q.col, w: 0 }); if (P.checky && q.col === body) o.push({ pts: q.pts, col: headc || "#ffffff", w: 0, checks: P.checky === true ? 0.055 : P.checky }); } G = []; };
  // (checky k: the body's every part chequered, squares k wide on one grid over the whole bird, of the third colour -- Moravia's)
  const pen = (pts, w, col) => { flush(); o.push({ pts, col, w }); };
  const ell = (x, y, rx, ry, col, a = 0, edge = lw) => fill(arc(0, 0, rx, ry, 0, 2 * Math.PI, 24).map(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]), col, edge);
  const bend = P.bend ?? 0;                                           // (bend k: every feather sagging that share of its length, its end lifted up)
  const upward = (ang) => { const nx = Math.cos(ang + Math.PI / 2), ny = Math.sin(ang + Math.PI / 2); return ny > 0 ? [-nx, -ny] : [nx, ny]; };
  const quill = (a, ang, len, w, blunt = 0.45) => {                  // (a feather from a, its end rounded)
    const b = [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len], up = upward(ang), k = bend ? bend : 0;
    const m = k ? [a[0] + (b[0] - a[0]) * 0.6 - up[0] * len * k, a[1] + (b[1] - a[1]) * 0.6 - up[1] * len * k] : [(a[0] + b[0]) / 2 + Math.cos(ang + 1.57) * len * 0.04, (a[1] + b[1]) / 2 + Math.sin(ang + 1.57) * len * 0.04];
    const s = band(quad(a, m, b, 8), w, w * 0.85), tip = arc(b[0], b[1], w * blunt, w * blunt, ang - Math.PI / 2, ang + Math.PI / 2, 8);
    return [...s.slice(0, 9), ...tip, ...s.slice(9)]; };
  const smooth = (pts, k = 6) => { const out = [];
    for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3))); } }
    out.push(pts[pts.length - 1]); return out; };
  // a curled feather: from base at angle ang, length len, its end rolled over (dir: +1 clockwise, -1 counter), tapering from w
  const lights = [];                                                 // (light lines over black parts: lines -- the engraving's highlights)
  const curled = (base, ang, len, w, dir, roll = 1.3, tip = 0.35) => { const pts = [], r0 = len * 0.12, sx = len * 0.85;
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([base[0] + Math.cos(ang) * sx * t - Math.sin(ang) * dir * 0.06 * len * Math.sin(Math.PI * t), base[1] + Math.sin(ang) * sx * t + Math.cos(ang) * dir * 0.06 * len * Math.sin(Math.PI * t)]); }
    const e = pts[pts.length - 1], c = [e[0] - Math.sin(ang) * dir * r0, e[1] + Math.cos(ang) * dir * r0], a0 = Math.atan2(e[1] - c[1], e[0] - c[0]);
    for (let i = 1; i <= 14; i++) { const t = i / 14, r = r0 * (1 - 0.45 * t), a = a0 + dir * roll * Math.PI * t; pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]); }
    if (P.lines) lights.push(pts.slice(2, -3));
    return band(pts, w, w * tip); };
  // an acanthus leaf: out from base, broad in its middle, its end rolled into a scroll (dir as curled), lobes off its outer edge
  const leafCurl = (base, ang, len, w, dir, roll = 1.1, lobes = 2) => { const pts = [base], out = [], N = 48;
    // (the leaf walked by its heading: first a gentle S, bowing down then back out; then its end rolled into a volute,
    // turning dir-wise -- for a leaf hanging down and out, that rolls up and outward -- the steps shortening as it winds)
    let a = ang, p = base;
    for (let i = 1; i <= N; i++) { const t = i / N, sl = P.sleaf ?? 0.5;
      if (t <= sl) a = ang + dir * (P.lbend ?? 0.9) * t / sl;   // (lbend: the turn over the leaf's run, radians -- hanging steeply, bending out)
      else { const u = (t - sl) / (1 - sl); a = ang + dir * ((P.lbend ?? 0.9) + roll * Math.PI * u ** 1.3); }
      const st = len / N * (t <= sl ? 1.1 : 1.25 * (P.vol ?? 1) * (1 - 0.6 * (t - sl) / (1 - sl)));   // (vol: the volutes' size)
      p = [p[0] + Math.cos(a) * st, p[1] + Math.sin(a) * st]; pts.push(p); }
    const L = [], R = [], n = pts.length;
    for (let j = 0; j < n; j++) { const t = j / (n - 1), a = pts[Math.min(n - 1, j + 1)], b = pts[Math.max(0, j - 1)], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, nx = -(a[1] - b[1]) / l, ny = (a[0] - b[0]) / l;
      const hw = w / 2 * (t < 0.45 ? 0.45 + 0.55 * Math.sin(Math.PI / 2 * t / 0.45) : 0.12 + 0.88 * (1 - (t - 0.45) / 0.55) ** 1.6);
      L.push([pts[j][0] + nx * hw, pts[j][1] + ny * hw]); R.push([pts[j][0] - nx * hw, pts[j][1] - ny * hw]); }
    out.push([...L, ...R.reverse()]);
    for (let k = 0; k < lobes; k++) { const j = Math.round(n * (0.18 + 0.16 * k)), e0 = L[j], e1 = L[j + 3], dx = e1[0] - e0[0], dy = e1[1] - e0[1], l = Math.hypot(dx, dy) || 1;   // (lobes: small points off the leaf's upper edge, leaning toward its tip)
      out.push([e0, e1, [e1[0] + dx / l * w * 0.35 + dy / l * w * 0.45 * (P.lobeside ?? 1), e1[1] + dy / l * w * 0.35 - dx / l * w * 0.45 * (P.lobeside ?? 1)]]); }
    if (P.lines) lights.push(L.slice(3, Math.round(n * 0.75)).map((q, j) => [q[0] + (pts[j + 3][0] - q[0]) * 0.35, q[1] + (pts[j + 3][1] - q[1]) * 0.35]));
    return out; };
  const style = P.comb ? "comb" : P.spikes ? "spikes" : P.fan ? "fan" : P.round ? "round" : P.strips ? "strips" : (P.out || P.down) ? "fan" : "strips";
  const sharp = style === "spikes" || P.sharp ? 0.12 : 0.5;   // (sharp: pointed feathers anyway)                      // (spikes: pointed feathers, the tail's too)
  const lift = (P.lift ?? (P.down ? -25 : P.out ? 30 : 62)) * Math.PI / 180, nf = Math.round(P.feathers ?? (style === "strips" ? 7 : 8)), rows = Math.round(P.rows ?? 1);
  // ---- THE HEADS' PLACES first: the wings are kept clear of them (heads, beaks, tongues, crowns -- a margin round them)
  let rise = 0;                                                      // (the necks lengthened, when a wing would cover a head)
  const neckTop = (h) => [h * (heads.length > 1 ? (P.necks ?? 0.1) : 0.035), -0.27 - rise - (P.neck ?? 0) - (heads.length > 1 ? Math.max(0, (P.necks ?? 0.1) - 0.1) * 0.6 : 0)];   // (necks n: two heads that far apart, the necks diverging up)
  const headZone = () => heads.flatMap((h) => { const [hx, hy] = neckTop(h), F = (u, v) => [hx + h * u, hy + v], m = Array.isArray(P.inner) && Array.isArray(P.outer) ? 0.004 : 0.022;   // (drawn wings: only a touch kept clear)
    const z = [arc(hx, hy, 0.068 + m, 0.058 + m, 0, 2 * Math.PI, 20), [F(0.02, -0.04 - m), F(0.125 + m, -0.03 - m), F(0.135 + m, 0.05 + m), F(0.02, 0.05 + m)]];
    if (P.tongue) z.push([F(0.06, -0.005 - m), F(0.175 + m, -0.01 - m), F(0.18 + m, 0.06 + m), F(0.06, 0.05 + m)]);
    if (P.crowns || (P.crown && heads.length === 1)) z.push([[hx - 0.06 - m, hy - 0.115 - m], [hx + 0.06 + m, hy - 0.115 - m], [hx + 0.06 + m, hy - 0.03], [hx - 0.06 - m, hy - 0.03]]);
    if (P.nimbus) z.push(arc(hx, hy, 0.1 + m, 0.1 + m, 0, 2 * Math.PI, 20));
    return z; });
  const inPoly = ([x, y], q) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const clash = (polys) => { const Z = headZone(); return polys.some((q) => Z.some((z) => q.some((p) => inPoly(p, z)) || z.some((p) => inPoly(p, q)))); };
  // a curve's point at a share of its length (the feathers' ends are spread evenly along an edge)
  const along = (pts) => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return (t) => { const L = t * c[c.length - 1]; let i = 1; while (i < c.length - 1 && c[i] < L) i++; const r = (L - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * r, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * r]; }; };
  const ray = (a, b) => [a, Math.atan2(b[1] - a[1], b[0] - a[0]), Math.hypot(b[0] - a[0], b[1] - a[1])];
  // ---- THE TAIL, from under the body: a fan (its feathers' ends on an arc), a trefoil, pointed, or spine: a middle
  // feather with a pointed end and pairs of feathers off it, slanting down and out, their ends on two straight lines
  const nt = Math.round(typeof P.tail === "number" ? P.tail : 5), spread = (typeof P.fan === "number" ? P.fan : 70) * Math.PI / 180, TL = P.long ?? 1;
  if (P.acanthus) { const np = Math.round(P.acanthus === true ? 3 : P.acanthus), top = P.tailtop ?? 0.12, L0 = 0.3 * TL, wq = 0.07 * (P.curlw ?? 1), stepY = L0 * (P.leafstep ?? 0.3);
    // (acanthus n: the tail a stem with n pairs of leaves down it -- broad, their ends scrolled up and outward, lobed --
    // the upper pairs out more level, the lower ones down; a flame-shaped leaf at its foot: Austria's)
    const yEnd = top + stepY * (np - 1) + L0 * 0.6;
    fill(band([[0, 0.05], [0, yEnd - L0 * 0.3]], 0.08, 0.05), body);   // (the stem)
    { const y0 = yEnd - L0 * 0.4, fl = L0 * 0.6 * (P.flame ?? 1),   // (flame k: the foot leaf that much as long)
      fw2 = wq * 1.5; { const wv = P.flamewave ?? 1; fill(band(smooth([[0, y0], [0.012 * wv, y0 + fl * 0.4], [-0.008 * wv, y0 + fl * 0.75], [0.004 * wv, y0 + fl]], 6), fw2, 0.004), body); }   // (flamewave k: its waving; 0 straight)   // (the flame leaf at its foot, waved)
      if (P.lines) lights.push([[-fw2 * 0.15, y0 + fl * 0.1], [0.005, y0 + fl * 0.45], [-0.012, y0 + fl * 0.8]]); }
    for (let k = 0; k < np; k++) { const f = np === 1 ? 0 : k / (np - 1), y = top + stepY * k, len = L0 * (P.leaflen ?? 1.15) * (1 - 0.35 * f), dn = ((P.leafdown ?? 38) + (P.leafsteep ?? 40) * f) * Math.PI / 180;   // (the top pairs longest and most outward, the lower ones hanging closer to the stem)   // (leafdown: the top pair's angle below level, degrees)
      for (const sd of [-1, 1]) { const a = sd > 0 ? dn : Math.PI - dn;
        const qs = leafCurl([sd * 0.02, y], a, len, wq * (1 - 0.15 * f), sd > 0 ? -1 : 1, P.roll ?? 1.1, 2);
        for (const q of qs) fill(q, body);
        if (P.lines) { flush(); o.push({ pts: qs[0].slice(4, -4), col: "#ffffff", w: 0.0035 }); } } }   // (lines: each leaf edged light, parting it from those under it)
    flush(); for (const q of lights.splice(0)) o.push({ pts: q, col: "#ffffff", w: 0.004 }); }
  else if (P.curls) { const n = Math.round(P.curls === true ? 9 : P.curls), sp = (typeof P.fan === "number" ? P.fan : 70) * Math.PI / 180, L0 = 0.3 * TL, wq = 0.06 * (P.curlw ?? 1);
    // (curls n: the tail leaves on a stem -- Austria's acanthus: rows of tapering leaves from points down the stem, the
    // outer ones out and down, their tips curled outward and down; the middle ones straight down; currows: how many rows)
    const rowsN = Math.round(P.currows ?? 2);
    fill(band([[0, 0.05], [0, (P.tailtop ?? 0.06) + L0 * 0.5]], 0.09, 0.04), body);   // (the stem)
    for (let row = 0; row < rowsN; row++) { const m = n - 2 * row; if (m < 1) break;
      for (let i = 0; i < m; i++) { const u = m === 1 ? 0.5 : i / (m - 1), off = (u - 0.5) * 2, a = Math.PI / 2 + off * sp / 2 * (1 - 0.25 * row), side = off < 0 ? 1 : -1;
        const base = [0, (P.tailtop ?? 0.06) + row * L0 * 0.22 + Math.abs(off) * 0.02],   // (tailtop: where the leaves start)
           len = L0 * (1 - 0.18 * row) * (1 - 0.25 * Math.abs(off));
        if (Math.abs(off) < 0.05) { const ln = len * (row ? 0.9 : 1.05); fill(band([base, [base[0] + 0.012, base[1] + ln * 0.5], [base[0], base[1] + ln]], wq * 1.6, 0.003), body);   // (the middle leaf, pointed)
          if (P.lines) lights.push([[base[0], base[1] + len * 0.2], [base[0], base[1] + len * 0.9]]); continue; }
        fill(curled(base, a, len, wq * (1 - 0.15 * row), side, P.roll ?? 0.55, 0.12), body); } }
    flush(); for (const q of lights.splice(0)) o.push({ pts: q, col: "#ffffff", w: 0.004 }); }   // (roll: how far the tips curl; the tail's light lines under what comes after)
  else if (P.flare) { const cw = P.stem ?? 0.06, yF = 0.1 + 0.2 * TL, fwid = typeof P.flare === "number" ? P.flare : 0.16, yB = yF + 0.17 * TL, lob = Math.max(1, nt);   // (flare: a column down from the body, then a short fan flaring to flare n half wide, its end in nt points -- the Bundesadler's)
    const bot = []; for (let i = 0; i <= 2 * lob; i++) { const x = fwid - 2 * fwid * i / (2 * lob), pt = i % 2 === 1; bot.push([x * (pt ? 1 : 0.92), yB + (pt ? 0.03 : -0.025) - 0.07 * (Math.abs(x) / fwid) ** 1.5]); }   // (the points on a curve, the middle lowest)
    const sideR = quad([cw, yF - 0.06], [cw, yF + 0.04], bot[0], 6);
    fill([[-cw, 0.05], [cw, 0.05], ...sideR, ...bot.slice(1, -1), ...sideR.slice().reverse().map(([x, y]) => [-x, y])], body); }
  else if (Array.isArray(P.tailshape)) { const t = P.tailshape; fill(smooth([...t, ...t.slice(0, -1).reverse().map(([x, y]) => [-x, y])], 4), body); }   // (tailshape x,y ...: the tail's outline, its right half top to bottom, mirrored; a point twice: a sharp corner -- Moravia's, Silesia's)
  else if (P.trefoil) for (const a of [-0.5, 0, 0.5]) ell(Math.sin(a) * 0.1, 0.25 + Math.cos(a) * 0.05, 0.06, 0.09, body, a);
  else if (P.pointed) fill([[-0.07, 0.12], [0.07, 0.12], [0.1, 0.3], [0, 0.42], [-0.1, 0.3]], body);
  else if (P.spine) { const pairs = Math.max(1, Math.floor((nt - 1) / 2)), y0 = 0.12, y1 = 0.12 + 0.32 * TL;
    const tb = P.tailbend ?? bend;                                  // (tailbend k: the tail's own bend -- minus: arched, the end hooked down)
    const side = (b, t, w, s) => { const L = Math.hypot(t[0] - b[0], t[1] - b[1]), up = upward(Math.atan2(t[1] - b[1], t[0] - b[0]));
      const c = quad(b, [b[0] + (t[0] - b[0]) * 0.6 - up[0] * L * tb, b[1] + (t[1] - b[1]) * 0.6 - up[1] * L * tb], t, 8);
      if (P.blunt) { const e = c[c.length - 1], p = c[c.length - 2], ea = Math.atan2(e[1] - p[1], e[0] - p[0]), bd = band(c, w * (P.clubbed ? 0.65 : 1), w * (P.clubbed ? 1.15 : 0.9)), cw = w * (P.clubbed ? 0.57 : 0.45);   // (blunt: as the wings' feathers)
        return [...bd.slice(0, c.length), ...arc(e[0], e[1], cw, cw, ea - Math.PI / 2, ea + Math.PI / 2, 8), ...bd.slice(c.length)]; }
      return [...c.map(([x, y]) => [x, y - w * 0.5]), [t[0] + s * w * 0.15, t[1] + w * 0.35], [t[0] - s * w * 0.5, t[1] + w * 0.15], ...c.slice(0, -1).reverse().map(([x, y]) => [x, y + w * 0.55])]; };
    const root = P.root ?? 0.19;                                    // (root y: where the side feathers leave the stem -- with blunt all from its end, fanned)
    const yd = y1 - 0.03, step = P.tailstep ?? (yd - 0.035 - root) / Math.max(1, pairs - 1);   // (tailstep: the side feathers that far apart)   // (blunt: from root down the column, evenly, above the diamond)
    for (let i = 0; i < pairs; i++) { const y = P.blunt ? root + step * i : 0.19 + (y1 - 0.21) * i / Math.max(1, pairs - 0.4), reach = P.blunt ? 0.175 - 0.022 * i ** 1.4 : 0.16 - 0.025 * i, w = (P.blunt ? 0.046 - 0.004 * i : 0.042) * (P.tailw ?? 1);   // (each lower one a little smaller; tailw: the side feathers that much as broad)
      const drop = reach * (P.droop ?? 0.95);
      for (const s of [-1, 1]) fill(side([s * 0.03, y], [s * reach, y + drop], w, s), body); }
    if (P.blunt) { const ws = P.stem ?? 0.05, W = P.kite ?? 0.085, tip = y1 + 0.075, yz = tip - (P.endl ?? 0.13), wz = ws * 0.9, yw = y0 + (yz - y0) * (P.kitey ?? 0.5), W2 = P.endw ?? 0.08;
      // (blunt: the tail's body a diamond -- stem: its half width at the body, kite: at its widest, kitey of the way down to
      // the waist --, the side feathers out of its sides; under a waist the end feather, a second diamond, endw wide)
      const half = [[ws * 1.6, y0 - 0.06], [ws, y0 + 0.02], [W, yw], [wz, yz], [W2, yz + 0.045], ...quad([W2, yz + 0.045], [W2 * 0.45, (yz + tip) / 2 + 0.03], [0, tip], 8).slice(1)];
      fill([...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])], body); }
    else { const w = 0.062; fill([[-w * 0.85, y0 - 0.04], [w * 0.85, y0 - 0.04], [w * 0.75, y1 - 0.06], [w * 1.35, y1 - 0.03], [0, y1 + 0.1], [-w * 1.35, y1 - 0.03], [-w * 0.75, y1 - 0.06]], body); } }
  else { const tips = along(arc(0, 0.1, 0.27 * TL, 0.27 * TL, Math.PI / 2 - spread / 2, Math.PI / 2 + spread / 2, 24));
    const ord = [...Array(nt).keys()]; if (P.tailout) ord.sort((a, b) => Math.abs(b - (nt - 1) / 2) - Math.abs(a - (nt - 1) / 2));   // (tailout: each feather outlined, the outer ones first, the middle on top -- Serbia's)
    const layers = Math.max(1, Math.round(P.tailrows ?? 1));   // (tailrows n: the fan in n layers, the longest under, each over it shorter and narrower -- Serbia's three)
    for (let k = 0; k < layers; k++) { const f = 1 - 0.24 * k, sp = spread * (1 - 0.18 * k), tk = along(arc(0, 0.1, 0.27 * TL * f, 0.27 * TL * f, Math.PI / 2 - sp / 2, Math.PI / 2 + sp / 2, 24)), n = Math.max(3, nt - k);
      const od = k ? [...Array(n).keys()].sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2)) : ord;
      for (const i of od) { fill(quill(...ray([0, 0.1], (k ? tk : tips)(n === 1 ? 0.5 : i / (n - 1))), (P.tailw2 ?? 1) * (style === "comb" ? 0.06 : 0.075), sharp), body); if (P.tailout) flush(); } } }
  // ---- THE WINGS: the bone from the shoulder out to the tip (raised by `lift`), the long quills hung from it, their
  // ends spread evenly along the wing's trailing edge (a curve: the edge reads as one line), then the coverts over the
  // bone's root. spikes (the Albanian's): the wing square -- level along the top, its feathers straight out to one
  // upright line, each end turned down there. A wing that would cover a head is moved out (`push`) until it does not.
  const wing = (s, push) => {
    const S = [s * 0.07, -0.1], R0 = 0.44, tipA = lift, out = [];
    const put = (pts, col = body, edge = lw) => out.push({ pts, col, edge });
    if (style === "spikes") {                                       // (square: the top level, the feathers' ends on an upright)
      const X = s * (0.44 + push * 0.6), top = -0.29, I = [s * (0.19 + push), top], Lo = [s * 0.13, 0.12], w = P.fw ?? 0.05, Xin = X - s * 0.15;
      // (the feathers from the inner curve to the outer, both given top to bottom for the right wing in the eagle's
      // own units -- the body ~0.23 wide about 0,0, y down --, mirrored for the left; by default two uprights, the
      // wing square at both ends of its upper feathers, the top level; the lowest from the body's side)
      const pts = (v, def, sh) => Array.isArray(v) && v.length >= 2 ? v.map(([x, y]) => [s * x + s * sh, y]) : def;
      const curve = (q) => along(q.length > 2 ? smooth(q, 8) : q);
      const inQ = pts(P.inner, [[Xin, top + w / 2], [Xin, -0.04], [s * 0.2, 0.15]], push * 0.6), inner = curve(inQ), outer = curve(pts(P.outer, [[X, top + w / 2], [X, 0.1], [X - s * 0.07, 0.3]], push * 0.6));
      const q0 = inQ[0], qn = inQ[inQ.length - 1], given = Array.isArray(P.inner);
      const deep = Array.from({ length: 25 }, (_, j) => { const u = j / 24, a = inner(u), b = outer(u); return [a[0] + (b[0] - a[0]) * 0.18, a[1] + (b[1] - a[1]) * 0.18]; });   // (the gaps between feathers end inside the wing: its mass a little out along each)
      const nc = [s * (P.notch ?? 0.13), -0.23], hole = arc(0, 0, 0.038, 0.05, Math.PI, 0, 12).map(([x, y]) => [nc[0] + s * x, nc[1] + y]);   // (the hole between neck and wing: round at its bottom, the neck sweeping into the body)
      put(given ? [[s * 0.02, 0.14], [s * 0.04, -0.15], ...hole, [nc[0] + s * 0.04, nc[1] - 0.02], [q0[0] - s * 0.03, q0[1] - w * 0.1], [q0[0] + s * 0.012, q0[1] - w * 0.5], ...deep, [deep[24][0], deep[24][1] + w / 2], [qn[0] - s * 0.06, P.under ? 0.06 : qn[1]], [s * 0.1, P.under ? 0.05 : 0.03]]   // (given: up to the inner curve, a notch left between it and the neck; below the last feather open)
        : [[s * 0.02, 0.14], S, [s * 0.1, -0.2], I, [inQ[0][0] + s * 0.012, top], ...inQ.slice(0, -1).map(([x, y], i) => [x + s * 0.012, i ? y : top]), [qn[0] + s * 0.012, qn[1] + w / 2], Lo]);   // (the wing's inner mass, up to the inner curve)
      for (let i = nf - 1; i >= 0; i--) { const u = i / Math.max(1, nf - 1), b0 = inner(u), b = [b0[0] - s * 0.03, b0[1]], t = outer(u), L = Math.hypot(t[0] - b[0], t[1] - b[1]);
        const a = Math.atan2(t[1] - b[1], Math.abs(t[0] - b[0])), h = w / 2 / Math.cos(a), up = upward(Math.atan2(t[1] - b[1], t[0] - b[0]));
        const c = quad(b, [b[0] + (t[0] - b[0]) * 0.6 - up[0] * L * bend, b[1] + (t[1] - b[1]) * 0.6 - up[1] * L * bend], t, 10);
        if (P.hooks) { const dn = 0.05 + 0.02 * (1 - u), n2 = [t[0] - s * w * 0.55, t[1]], lower = quad(b, [b[0] + (n2[0] - b[0]) * 0.6 - up[0] * L * bend, b[1] + (n2[1] - b[1]) * 0.6 - up[1] * L * bend], n2, 10);
          put([...c.map(([x, y]) => [x, y - h]), [t[0] + s * 0.012, t[1] + h + dn], ...lower.reverse().map(([x, y]) => [x, y + h])]); }   // (hooks: each end turned down)
        else if (P.blunt) { const e = c[c.length - 1], p = c[c.length - 2], ea = Math.atan2(e[1] - p[1], e[0] - p[0]), bd = band(c, w * (P.clubbed ? 0.65 : 1), w * (P.clubbed ? 1.12 : 0.9));   // (clubbed: thin at the root, broad at the end)   // (blunt: the end rounded, the band square to its curve)
          const cw = w * (P.clubbed ? 0.56 : 0.45); put([...bd.slice(0, c.length), ...arc(e[0], e[1], cw, cw, ea - Math.PI / 2, ea + Math.PI / 2, 8), ...bd.slice(c.length)]); }
        else put([...c.map(([x, y]) => [x, y - h]), ...c.reverse().map(([x, y]) => [x, y + h])]); }   // (the end cut square on the outer curve)
      // (under n: short feathers out of the wing's underside, hanging down and out, an open space below them)
      for (let i = 0; i < Math.round(P.under ?? 0); i++) { const b = [s * (0.14 + 0.075 * i), 0.04], t = [s * (0.2 + 0.08 * i), P.undery ?? 0.15], L = Math.hypot(t[0] - b[0], t[1] - b[1]);
        const up = upward(Math.atan2(t[1] - b[1], t[0] - b[0])), c = quad(b, [b[0] + (t[0] - b[0]) * 0.6 - up[0] * L * bend, b[1] + (t[1] - b[1]) * 0.6 - up[1] * L * bend], t, 8);
        const e = c[c.length - 1], p = c[c.length - 2], ea = Math.atan2(e[1] - p[1], e[0] - p[0]), bd = band(c, w * 0.95, w * 0.8);
        put([...bd.slice(0, c.length), ...arc(e[0], e[1], w * 0.4, w * 0.4, ea - Math.PI / 2, ea + Math.PI / 2, 8), ...bd.slice(c.length)]); }
      return out; }
    if (style === "comb" && Array.isArray(P.mass) && Array.isArray(P.roots) && Array.isArray(P.ends)) {
      // (comb, drawn -- the Bundesadler's: mass, the wing's outline, round from the shoulder; roots and ends, the
      // feathers' roots and ends, outermost first; all for the right wing in the eagle's units, mirrored for the left.
      // The feathers hang from the mass, their ends cut along the ends' line; fw: their width)
      const M = (q) => q.map(([x, y]) => [s * (x + push * 0.6), y]), mass = M(P.mass);
      put(smooth([...mass, mass[0], mass[1]], 6).slice(6));
      const hi = [], unit = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
      // (feather sets: roots/ends/feathers/fw, and roots2/ends2/feathers2/fw2, roots3...: groups drawn in turn, the later over the earlier -- Austria's shoulder, primaries, secondaries)
      const sets = [""].concat(["2", "3", "4"].filter((k) => Array.isArray(P["roots" + k]) && Array.isArray(P["ends" + k]))).reverse();
      let R, En, w, nf, rk;
      for (const key of sets) { R = along(M(P["roots" + key]).length > 2 ? smooth(M(P["roots" + key]), 8) : M(P["roots" + key])); { const Ecv = M(P["ends" + key]); En = along(Ecv.length > 2 ? smooth(Ecv, 8) : Ecv); }
        w = P["fw" + key] ?? P.fw ?? 0.055; nf = Math.round(P["feathers" + key] ?? P.feathers ?? 8); rk = P["roundk" + key] ?? P.roundk ?? 0.2;   // (roundk: the share of each feather rounded off at its end; roundk2... per set)
      const tiers = Math.max(1, Math.round(P.tiers ?? 1));
      for (let tier = 0; tier < tiers; tier++) for (let i = 0; i < nf - tier; i++) { const u = (nf - tier) === 1 ? 0.5 : (i + tier * 0.5) / (nf - 1), b = R(u), t0 = En(u), sh = 1 - 0.28 * tier, t = [b[0] + (t0[0] - b[0]) * sh, b[1] + (t0[1] - b[1]) * sh], d = unit([t[0] - b[0], t[1] - b[1]]), n = [-d[1], d[0]];
        const T = unit([En(Math.min(1, u + 0.01))[0] - En(Math.max(0, u - 0.01))[0], En(Math.min(1, u + 0.01))[1] - En(Math.max(0, u - 0.01))[1]]);
        const k = (w / 2) / Math.max(0.3, Math.abs(T[0] * n[0] + T[1] * n[1])), b0 = [b[0] - d[0] * 0.04, b[1] - d[1] * 0.04];   // (the end along the ends' line; the root up into the mass)
        if (P.sabre) { const L = Math.hypot(t[0] - b0[0], t[1] - b0[1]), bd = P.bend ?? 0.08, up = upward(Math.atan2(t[1] - b0[1], t[0] - b0[0])), c = quad(b0, [b0[0] + (t[0] - b0[0]) * 0.55 - up[0] * L * bd, b0[1] + (t[1] - b0[1]) * 0.55 - up[1] * L * bd], t, 10);   // (sabre: the feathers long, curved, tapering to a point -- Austria's)
          if (P.hook) { const piv = c[7], sg = Math.sign(d[0]) || 1;   // (hook k: the tip bent down, k radians over its last quarter)
            for (let j = 8; j < c.length; j++) { const an = P.hook * sg * (j - 7) / (c.length - 8), x = c[j][0] - piv[0], y = c[j][1] - piv[1]; c[j] = [piv[0] + x * Math.cos(an) - y * Math.sin(an), piv[1] + x * Math.sin(an) + y * Math.cos(an)]; } }
          { const L2 = [], R2 = []; for (let j = 0; j < c.length; j++) { const tt = j / (c.length - 1), a2 = c[Math.min(c.length - 1, j + 1)], a1 = c[Math.max(0, j - 1)], dd = unit([a2[0] - a1[0], a2[1] - a1[1]]), ww = w / 2 * (P.roundtip ? (tt < 1 - rk ? 1 : Math.sqrt(Math.max(0, 1 - ((tt - 1 + rk) / rk) ** 2))) : P.leafy ? (tt < 0.62 ? 0.35 + 0.65 * Math.sin(Math.PI / 2 * tt / 0.62) : Math.max(0, 1 - (tt - 0.62) / 0.38) ** 1.25) : tt < 0.35 ? 1 : Math.max(0, 1 - (tt - 0.35) / 0.65) ** 0.85);   // (leafy: narrow at the root, broadest two thirds out, then to a point)   // (a blade: broad most of its length, then to a point)
              L2.push([c[j][0] - dd[1] * ww, c[j][1] + dd[0] * ww]); R2.push([c[j][0] + dd[1] * ww, c[j][1] - dd[0] * ww]); }
            put([...L2, ...R2.slice().reverse()]); if (P.outlined) out.push({ pts: [...L2.slice(1), ...R2.slice(1).reverse()], col: ink, line: P.lineW ?? 0.006, inorder: true });   // (outlined: each feather edged in the outline's colour, over those under it -- Serbia's)
            if (P.lines) { const lowE = L2.reduce((a, p) => a + p[1], 0) > R2.reduce((a, p) => a + p[1], 0) ? L2 : R2;   // (lines: a light line inside the feather's lower edge)
              hi.push(lowE.slice(2, -2).map(([x, y], j) => [x + (c[j + 2][0] - x) * 0.3, y + (c[j + 2][1] - y) * 0.3])); } }
          if (P.ragged) { const m = c[6], q = c[9]; put(band(quad(m, [(m[0] + q[0]) / 2 + n[0] * w * 0.6, (m[1] + q[1]) / 2 + n[1] * w * 0.6], [q[0] + n[0] * w * 1.1, q[1] + n[1] * w * 1.1], 4), w * 0.45, 0.002)); }   // (ragged: a barb split off near the tip)
          continue; }
        put([[b0[0] + n[0] * w / 2, b0[1] + n[1] * w / 2], [t[0] + T[0] * k * Math.sign(T[0] * n[0] + T[1] * n[1] || 1), t[1] + T[1] * k * Math.sign(T[0] * n[0] + T[1] * n[1] || 1)], [t[0] - T[0] * k * Math.sign(T[0] * n[0] + T[1] * n[1] || 1), t[1] - T[1] * k * Math.sign(T[0] * n[0] + T[1] * n[1] || 1)], [b0[0] - n[0] * w / 2, b0[1] - n[1] * w / 2]]); } }
      if (Array.isArray(P.arm)) { const A = smooth(M(P.arm), 8), aw = P.armw ?? 0.07;   // (arm x,y ...: the wing's bone over the feathers' roots, from the shoulder to the wrist; armw: its width)
        const ab = band(A, aw, aw * 0.8); put(ab);
        if (P.inklines) { const n2 = ab.length / 2; out.push({ pts: ab.slice(2, n2), col: ink, line: P.lineW ?? 0.006 }); out.push({ pts: ab.slice(n2, -2), col: ink, line: P.lineW ?? 0.006 }); }   // (its two sides edged)
        if (P.knot) { const c = A[A.length - 1], r = (P.knot === true ? 1 : P.knot) * aw * 0.9, st = [];   // (knot k: a four-pointed star on the wrist, curled -- Poland's)
          for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3, lc = [c[0] + Math.cos(a) * r * 0.85, c[1] + Math.sin(a) * r * 0.85], lb = arc(lc[0], lc[1], r * 0.42, r * 0.42, 0, 2 * Math.PI, 14); put(lb); if (P.inklines) out.push({ pts: arc(lc[0], lc[1], r * 0.42, r * 0.42, a - 1.3, a + 1.3, 8), col: ink, line: P.lineW ?? 0.006 }); }   // (only their outer edges lined: the lines lie over all)   // (the knot lobed: curls round it)
          { const dk = arc(c[0], c[1], r * 0.95, r * 0.95, 0, 2 * Math.PI, 24); put(dk); }
          for (let i = 0; i < 8; i++) { const a = Math.PI / 4 + i * Math.PI / 4, rr = i % 2 ? r * 0.35 : r * 0.9; st.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr]); }
          put(st); if (P.inklines) out.push({ pts: [...st, st[0]], col: ink, line: P.lineW ?? 0.006 }); } }
      if (P.ruff) { const nr = Math.round(P.ruff === true ? 7 : P.ruff);   // (ruff n: small curled coverts down the wing's column, over the feathers' roots)
        for (let i = 0; i < nr; i++) { const u = 0.05 + 0.75 * i / Math.max(1, nr - 1), b = R(u), a = Math.atan2(1, s * 0.6);
          put(curled([b[0] - s * 0.03, b[1] - 0.02], a, 0.09, 0.04, s > 0 ? -1 : 1, 0.9)); } }
      for (const c of hi) out.push({ pts: c, col: P.inklines ? ink : "#ffffff", line: P.lineW ?? 0.006 });   // (inklines: the lines in the outline's colour -- for a light eagle)
      return out; }
    let W = [S[0] + s * Math.cos(tipA) * R0, S[1] - Math.sin(tipA) * R0];
    let E = [S[0] + s * R0 * 0.42, S[1] - Math.sin(tipA) * R0 * 0.62 - 0.1 * Math.cos(tipA)];   // (the elbow: the bone bowed up)
    if (style === "comb") { E = [S[0] + s * R0 * 0.6, S[1] - 0.05]; W = [S[0] + s * R0 * 0.66, S[1] - 0.05 - Math.sin(tipA) * R0 * 0.72]; }   // (out level, then the hand straight up)
    E = [E[0] + s * push * 0.7, E[1]]; W = [W[0] + s * push, W[1]];
    const bone = smooth([S, E, W], 6), at = (t) => { const f = t * (bone.length - 1), i = Math.min(bone.length - 2, Math.floor(f)), r = f - i; return [bone[i][0] + (bone[i + 1][0] - bone[i][0]) * r, bone[i][1] + (bone[i + 1][1] - bone[i][1]) * r]; };
    // (each style's quills at their own angles; their lengths then evened so the ends lie on one smooth curve through
    // the first, the middle and the last one's -- the trailing edge reads as a line, not a ragged row)
    const qs = [];
    for (let i = 0; i < nf; i++) { const u = i / Math.max(1, nf - 1), base = style === "comb" ? at(0.14 + 0.5 * u) : at(0.2 + 0.8 * u);
      let ang, len;
      if (style === "strips") { ang = Math.PI / 2 - s * (0.05 + 0.35 * u ** 1.4) * (P.down ? -0.5 : 1); len = 0.2 + 0.24 * u + (P.down ? 0 : 0.12 * Math.sin(tipA) * u); }
      else if (style === "comb") { ang = Math.PI / 2 + s * 0.03 * u; len = Math.max(0.1, (P.down ? 0.32 : (P.drop ?? 0.2)) - 0.05 * u - base[1]); }   // (straight down side by side, their ends near level)
      else if (style === "fan" && Array.isArray(P.span)) { const [lo, hi] = P.span[0], e = (lo + (hi - lo) * u) * Math.PI / 180; ang = s > 0 ? -e : Math.PI + e; len = (P.flen ?? 0.34) * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, u * 1.3))); }   // (span lo,hi: the feathers from lo to hi degrees above level, outward -- Austria's fan; flen: their length)
      else if (style === "fan") { const a0 = Math.PI / 2 - s * 0.1, a1 = Math.PI / 2 - s * (Math.PI / 2 + tipA * 0.9); ang = a0 + (a1 - a0) * u ** 1.1; len = 0.2 + 0.14 * u; }
      else { ang = Math.PI / 2 - s * (0.2 + 1.0 * u); len = 0.12 + 0.06 * u; }
      qs.push([base, ang, len]); }
    if (style !== "comb" && nf > 2) {
      const end = ([b, a, l]) => [b[0] + Math.cos(a) * l, b[1] + Math.sin(a) * l], m = (nf - 1) / 2, mid = (() => { const p = end(qs[Math.floor(m)]), q = end(qs[Math.ceil(m)]); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; })();
      const e0 = end(qs[0]), e1 = end(qs[nf - 1]), ext = (p, q) => [p[0] + (p[0] - q[0]) * 0.6, p[1] + (p[1] - q[1]) * 0.6];
      const edge = smooth([ext(e0, mid), e0, mid, e1, ext(e1, mid)], 10);
      for (const q of qs) { const [b, a] = q, dx = Math.cos(a), dy = Math.sin(a); let best = Infinity;
        for (let i = 1; i < edge.length; i++) { const [x1, y1] = edge[i - 1], [x2, y2] = edge[i], ex = x2 - x1, ey = y2 - y1, den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
          const t = ((x1 - b[0]) * ey - (y1 - b[1]) * ex) / den, v = ((x1 - b[0]) * dy - (y1 - b[1]) * dx) / den; if (t > 0.04 && v >= 0 && v <= 1) best = Math.min(best, t); }
        if (best < q[2] * 1.6) q[2] = best; } }
    const fw = style === "comb" ? 0.62 * R0 * 0.5 * 0.62 / Math.max(1, nf - 1) * (P.gap ?? 1) : style === "strips" ? 0.048 : style === "fan" ? 0.058 : 0.07;
    for (let i = nf - 1; i >= 0; i--) { put(quill(...qs[i], fw * (P.fwk ?? 1), sharp));   // (fwk: the quills that much as broad)
      if (P.ragged) { const [b, a, l] = qs[i]; for (const k of [0.5]) put(quill([b[0] + Math.cos(a) * l * k * 0.6, b[1] + Math.sin(a) * l * k * 0.6], a + s * 0.16 * (k > 0.5 ? 1 : -1) * (style === "fan" ? -1 : 1), l * (1 - k * 0.55), fw * (P.fwk ?? 1) * 0.55, 0.12)); } }   // (ragged: each feather split, barbs off its edge -- Austria's)   // (the outer quills first, the inner over them)
    put([...band(bone, 0.13, 0.06)]);                                  // (the bone, its coverts)
    for (let r = 0; r < rows; r++) for (let j = 0; j < 6; j++) { const t = 0.1 + 0.13 * j + 0.05 * r; if (t > 0.85) continue;
      const [x, y] = at(t); put(quill([x, y + 0.02 + r * 0.04], Math.PI / 2 - s * 0.25, 0.08, 0.06, 0.5)); }
    // (the wing's upper edge: a lobed tip at the end of the bone; curl: hooked over, out and down -- the Bundesadler's)
    if (P.curl) put(band(smooth([[W[0] - s * 0.04, W[1] + 0.03], [W[0], W[1] - 0.02], [W[0] + s * 0.06, W[1] - 0.01], [W[0] + s * 0.075, W[1] + 0.04], [W[0] + s * 0.045, W[1] + 0.065]], 5), 0.065, 0.035));
    else put(arc(W[0], W[1], 0.035, 0.03, 0, 2 * Math.PI, 24));
    return out; };
  let push = 0;                                                       // (the necks first lengthened, up to 0.08; then both
  const covered = () => [-1, 1].some((s) => clash(wing(s, push).map((q) => q.pts)));   //  wings moved out alike: the eagle stays symmetric)
  const drawn = (Array.isArray(P.inner) && Array.isArray(P.outer)) || Array.isArray(P.mass);   // (inner and outer given: the wing is where they say)
  while (!drawn && rise < 0.08 && covered()) rise += 0.01;           // (drawn: the necks as given -- neck, necks place the heads)
  while (!drawn && push < 0.3 && covered()) push += 0.01;
  const shafts = [];
  for (const s of [-1, 1]) for (const q of wing(s, push)) { if (q.line && q.inorder) { flush(); o.push({ pts: q.pts, col: q.col, w: q.line }); } else if (q.line) shafts.push(q); else fill(q.pts, q.col, q.edge); }   // (inorder: a line in its place among the feathers, hidden by those over it)
  if (shafts.length) { flush(); for (const q of shafts) o.push({ pts: q.pts, col: q.col, w: q.line }); }   // (the feathers' light shafts, over them)
  flush();
  // ---- THE LEGS, each joined to the next: the thigh from inside the body to the knee (feathered, its feathers' tips
  // round the knee), the shank in gilt from the knee to the foot, the toes from the foot, a claw on each toe's end
  const grips = {};
  const holdL = P.swap ? 1 : -1, feet = {}, spreadL = (P.legs ?? 35) * Math.PI / 180, armed = P.claws || P.armed;
  const HIP = P.hips ?? 0.07, THIGH = P.thigh ?? 0.16, SHANK = P.shank ?? 0.092, ANK = (P.ankle ?? 40.5) * Math.PI / 180;   // (ankle: the shank's angle out from straight down)   // (hips y: where the legs leave the body; thigh, shank: their lengths)
  const knee = (s) => [s * ((P.hipsx ?? 0.06) + Math.sin(spreadL) * THIGH), HIP + Math.cos(spreadL) * THIGH];
  for (const s of [-1, 1]) {
    const hip = [s * (P.hipsx ?? 0.06), HIP], k = knee(s), dir = Math.atan2(k[1] - hip[1], k[0] - hip[0]);
    const TL_ = Math.hypot(k[0] - hip[0], k[1] - hip[1]);             // (the thigh: a rounded lobe from inside the body to past the knee; thighw k: that much as wide)
    const tw = 0.1 * (P.thighw ?? 1.2), kx = [k[0] + Math.cos(dir) * 0.025, k[1] + Math.sin(dir) * 0.025], nx = -Math.sin(dir), ny = Math.cos(dir), pinch = P.pinch ?? 0.3;   // (the thigh: square-ended, as wide at the hip as at the knee, its sides hollowed in -- pinch: by that share)
    const h0 = [hip[0] - Math.cos(dir) * 0.06, hip[1] - Math.sin(dir) * 0.06];   // (its top end well inside the body)
    const side = (sg) => quad([h0[0] + sg * nx * tw / 2, h0[1] + sg * ny * tw / 2], [(h0[0] + kx[0]) / 2 + sg * nx * tw * (1 - 2 * pinch) / 2, (h0[1] + kx[1]) / 2 + sg * ny * tw * (1 - 2 * pinch) / 2], [kx[0] + sg * nx * tw / 2, kx[1] + sg * ny * tw / 2], 10);
    if (P.trousers) { const nt = Math.round(P.trousers === true ? 4 : P.trousers), dn = ny > 0 ? 1 : -1, ux = Math.cos(dir), uy = Math.sin(dir);
      // (trousers n: the thigh one feathered shape, tapering from the body to past the knee, its lower edge n pointed tufts hanging down -- Poland's, Serbia's)
      const tip = [kx[0] + ux * tw * 0.35, kx[1] + uy * tw * 0.35], up = [], lo = [];
      for (let j = 0; j <= 8; j++) { const u = j / 8, c = [h0[0] + (tip[0] - h0[0]) * u, h0[1] + (tip[1] - h0[1]) * u], hw = tw / 2 * (1 - 0.75 * u ** 1.5); up.push([c[0] - dn * nx * hw, c[1] - dn * ny * hw]); }
      for (let i = nt; i >= 0; i--) { const u = 0.2 + 0.8 * i / nt, c = [h0[0] + (tip[0] - h0[0]) * u, h0[1] + (tip[1] - h0[1]) * u], hw = tw / 2 * (1 - 0.75 * u ** 1.5), e = [c[0] + dn * nx * hw, c[1] + dn * ny * hw];
        if (i > 0) { const tl = tw * (P.tuft ?? 0.55) * (1 - 0.3 * u); lo.push(e, [e[0] + s * tl * 0.25 - ux * tl * 0.15, e[1] + tl]); }   // (a tuft: down, a little out)
        else lo.push(e); }
      lo.push([h0[0] + dn * nx * tw / 2, h0[1] + dn * ny * tw / 2]);
      fill([...up, ...lo], body); }
    else fill([...side(1), ...side(-1).reverse()], body);   // (the thigh: from inside the body to the knee)
    if (!P.smooth) for (let i = -1; i <= 1; i++) { const p = [k[0] - Math.cos(dir) * 0.025 - Math.sin(dir) * i * 0.026, k[1] - Math.sin(dir) * 0.025 + Math.cos(dir) * i * 0.026];
      fill(quill(p, (dir + Math.PI / 2) / 2 + i * 0.25, 0.065, 0.042), body); }   // (its feathers' tips over the knee, between the leg's way and down)
    feet[s] = [k[0] + s * Math.sin(ANK) * SHANK, k[1] + Math.cos(ANK) * SHANK];
  }
  flush();
  for (const s of [-1, 1]) {
    const k = knee(s), f = feet[s], legc = P.toesbody ? body : P.feettongue ? tonguec : gilt;   // (feettongue: the legs in the tongue's colour -- Silesia's red)   // (toesbody: the shanks and toes in the body's colour, only the claws gilt -- Poland's)
    fill(band([[k[0] - s * 0.01, k[1] - 0.015], f], 0.04 * (P.star ? (P.toew ?? 1) * 0.6 : 1), 0.032 * (P.star ? (P.toew ?? 1) * 0.75 : 1)), legc, lw * 0.7);   // (the shank: from under the knee's feathers)
    const th = Math.atan2(Math.cos(ANK), Math.sin(ANK)), R = (ang) => [s * Math.cos(ang), Math.sin(ang)];   // (the toes turned with the shank; right-wing frame, mirrored)
    if (P.star) { const TO = P.toe ?? 0.075, tw = 0.024 * (P.toew ?? 1);   // (star: four toes spread evenly round the foot, the shank the fifth arm; each claw bent square at its end -- the Bundesadler's)
      for (let i = 0; i < 4; i++) { const ar = th + (i - 1.5) * (P.starang ?? 72) * Math.PI / 180, [dx, dy] = R(ar), t = [f[0] + dx * TO, f[1] + dy * TO];
        fill(band([f, t], tw, tw * 0.9), legc, lw * 0.7);
        const [px, py] = R(ar + Math.PI / 2), cl = TO * (P.clawk ?? 0.38);   // (the claw: square off the toe's end, to one side, pointed)
        const Q = (a, b) => [t[0] + dx * a + px * b, t[1] + dy * a + py * b];   // (the claw a hook off the toe's end, curving to a sharp point)
        if (armed || !P.unarmed) fill([Q(-tw * 0.55, tw * 0.3), Q(tw * 0.45, tw * 0.3), Q(tw * 0.5, tw * 0.3 + cl * 0.55), Q(tw * 0.15, tw * 0.3 + cl * 1.05), Q(-tw * 0.1, tw * 0.3 + cl * 0.5)], armed ? tonguec : legc, lw * 0.5); }
      continue; }
    if (P.grip) { const g = P.grip === true ? 1 : P.grip, c = [f[0] + s * 0.035 * g, f[1] + 0.005];   // (grip: a fist round an upright handle -- the toes curled over it, the claws at the front)
      fill(smooth([[c[0] - 0.045 * g, c[1] - 0.04 * g], [c[0] + 0.03 * g, c[1] - 0.045 * g], [c[0] + 0.05 * g, c[1]], [c[0] + 0.035 * g, c[1] + 0.05 * g], [c[0] - 0.035 * g, c[1] + 0.05 * g], [c[0] - 0.05 * g, c[1]], [c[0] - 0.045 * g, c[1] - 0.04 * g]], 4), legc, lw * 0.7);
      for (let i = 0; i < 3; i++) { const y = c[1] - 0.028 * g + i * 0.028 * g; fill(band([[c[0] - s * 0.04 * g, y], [c[0] + s * 0.035 * g, y + 0.005]], 0.022 * g, 0.022 * g), legc, lw * 0.6);
        if (armed) fill([[c[0] + s * 0.035 * g, y - 0.008 * g], [c[0] + s * 0.06 * g, y + 0.012 * g], [c[0] + s * 0.03 * g, y + 0.01 * g]], tonguec, lw * 0.4); }
      if (P.cuff) fill(band([[c[0] - s * 0.07 * g, c[1] - 0.035 * g], [c[0] - s * 0.07 * g, c[1] + 0.03 * g]], 0.03 * g, 0.03 * g), leafc, lw * 0.6);   // (cuff: a band round the wrist, the chains' colour)
      grips[s] = c; continue; }
    for (let i = 0; i < 3; i++) { const ar = P.splay ? th + (i - 1) * (P.splay === true ? 0.62 : P.splay) + (P.tilt ?? 0) * Math.PI / 180 : th - 0.19 + i * 0.75,   // (splay k: the spread between toes; tilt: the fan turned, degrees)
        // (splay: spread evenly round the shank's way)
      [dx, dy] = R(ar), TO = P.toe ?? 0.075, t = [f[0] + dx * TO, f[1] + dy * TO * 0.87], a = Math.atan2(dy, dx);
      fill(band(quad(f, [(f[0] + t[0]) / 2, (f[1] + t[1]) / 2 - 0.01], t, 4), 0.024 * (P.toew ?? 1), 0.018 * (P.toew ?? 1)), legc, lw * 0.7);   // (toew k: the toes that much as thick)
      if (P.balls) { ell(t[0], t[1], 0.022, 0.014, legc, a, lw * 0.7); }   // (balls: a pad at the toe's end, long along it, the claw out of it)
      if (armed || !P.unarmed) { const [cx, cy] = R(ar + 0.6), c = [t[0] + cx * (P.balls ? 0.045 : 0.035), t[1] + cy * (P.balls ? 0.045 : 0.035)];
        if (P.balls || P.hooked) { const e = P.balls ? [t[0] + Math.cos(a) * 0.022, t[1] + Math.sin(a) * 0.022] : t;   // (hooked: the claw a hook, without the pad)
          const m = [e[0] + Math.cos(a) * 0.02, e[1] + Math.sin(a) * 0.02];
          fill(band(quad(e, m, [m[0] + Math.cos(a + s * 1.3) * 0.022, m[1] + Math.sin(a + s * 1.3) * 0.022], 6), 0.014 * (P.toew ?? 1), 0.002), armed ? tonguec : legc, lw * 0.5); }
        else if (false) { const e = [t[0] + Math.cos(a) * 0.022, t[1] + Math.sin(a) * 0.022], m = [e[0] + Math.cos(a) * 0.02, e[1] + Math.sin(a) * 0.02];   // (with balls: a hook, curving down)
          fill(band(quad(e, m, [m[0] + Math.cos(a + s * 1.3) * 0.022, m[1] + Math.sin(a + s * 1.3) * 0.022], 6), 0.014, 0.002), armed ? tonguec : legc, lw * 0.5); }
        else fill([[t[0] - Math.sin(a) * 0.009, t[1] + Math.cos(a) * 0.009], c, [t[0] + Math.sin(a) * 0.009, t[1] - Math.cos(a) * 0.009]], armed ? tonguec : legc, lw * 0.5); } }
    const HB = P.hind ?? 0.77, ah = th + (P.hindto ?? 162) * Math.PI / 180,   // (hindto: the hind toe's angle from the shank's way, degrees)
    [hx_, hy_] = R(ah), hb = [f[0] + hx_ * (P.toe ?? 0.075) * HB, f[1] + hy_ * (P.toe ?? 0.075) * 0.93 * HB];   // (the hind toe: hind k, its length of a front toe's)
    fill(band(quad(f, [(f[0] + hb[0]) / 2, (f[1] + hb[1]) / 2 - 0.01], hb, 4), (HB >= 0.95 ? 0.024 : 0.022) * (P.toew ?? 1), (HB >= 0.95 ? 0.018 : 0.016) * (P.toew ?? 1)), legc, lw * 0.7);
    if (P.balls) ell(hb[0], hb[1], 0.022, 0.014, legc, Math.atan2(hy_, hx_), lw * 0.7);
    if (armed || !P.unarmed) { const a = Math.atan2(hy_, hx_), [cx, cy] = R(ah - 0.6), cl = (P.balls ? 0.045 : 0.035) * Math.min(1, HB + 0.2), c = [hb[0] + cx * cl, hb[1] + cy * cl];
      fill([[hb[0] - Math.sin(a) * 0.009, hb[1] + Math.cos(a) * 0.009], c, [hb[0] + Math.sin(a) * 0.009, hb[1] - Math.cos(a) * 0.009]], armed ? tonguec : legc, lw * 0.5); }
  }
  flush();
  const L = feet[holdL], Rf = feet[-holdL], sL = holdL, sR = -holdL;
  if (P.olive) { const tip = [L[0] + sL * 0.26, L[1] - 0.12], st = quad([L[0] - sL * 0.03, L[1] - 0.04], [L[0] + sL * 0.12, L[1] + 0.02], tip, 12);
    pen(st, 0.016, darker(leafc, 0.7));
    for (let i = 2; i <= 12; i++) { const [x, y] = st[i], up = i % 2 ? -1 : 1, a = Math.atan2(tip[1] - L[1], tip[0] - L[0]) + up * 1.0;
      fill(quill([x, y], a, 0.085, 0.035), leafc, lw / 2); }
    flush(); for (const i of [5, 9]) ell(st[i][0], st[i][1] + 0.02, 0.012, 0.014, darker(leafc, 0.6), 0, 0); flush(); }
  if (P.sword) { const a = [L[0] - sL * 0.02, L[1] + 0.03], b = [L[0] + sL * 0.06, L[1] - 0.36]; fill(band([a, b], 0.03, 0.012), "#d8d8d8"); flush();
    pen([[L[0] - sL * 0.05, L[1] - 0.02], [L[0] + sL * 0.05, L[1] - 0.005]], 0.018, gear); }
  if (P.sceptre && P.regalia) { const K = P.regalia === true ? 1 : P.regalia, a = [L[0] - sL * 0.035 * K, L[1] + 0.11 * K], b = [L[0] + sL * 0.17 * K, L[1] - 0.36 * K], dx = (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]), dy = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    // (regalia k: the sceptre long, slanting out over the wing, a staff swelling to knobs, a cross on top; the orb a sphere in the fourth colour, banded, a cross on it -- Montenegro's, Russia's)
    const Pt = (t, v = 0) => [a[0] + (b[0] - a[0]) * t - dy * v, a[1] + (b[1] - a[1]) * t + dx * v];
    fill(band([Pt(0), Pt(0.3), Pt(0.85)], 0.016 * K, 0.026 * K), gear); for (const [t, r] of [[0.0, 0.024], [0.55, 0.03], [0.88, 0.022]]) ell(Pt(t)[0], Pt(t)[1], r * K, r * K, gear);   // (a foot knob, one knop, a collar under the cross)
    const c = Pt(1.0); fill(band([Pt(0.9), [c[0] + dx * 0.04 * K, c[1] + dy * 0.04 * K]], 0.014 * K, 0.014 * K), gear); fill(band([[c[0] - dy * 0.03 * K, c[1] + dx * 0.03 * K], [c[0] + dy * 0.03 * K, c[1] - dx * 0.03 * K]], 0.014 * K, 0.014 * K), gear); flush(); }
  else if (P.sceptre) { pen([[L[0] - sL * 0.02, L[1] + 0.1], [L[0] + sL * 0.05, L[1] - 0.3]], 0.018, gear); ell(L[0] + sL * 0.052, L[1] - 0.31, 0.022, 0.022, gear); flush(); }
  if (P.club) { fill(band([[L[0] - sL * 0.03, L[1] + 0.06], [L[0] + sL * 0.06, L[1] - 0.1], [L[0] + sL * 0.13, L[1] - 0.28]], 0.025, 0.07), gear); flush(); }
  if (P.arrows) { const n = Math.round(P.arrows === true ? 3 : P.arrows);
    for (let i = 0; i < n; i++) { const a = -Math.PI * (0.3 + (i - (n - 1) / 2) * 0.035), dx = Math.cos(a) * sR, dy = Math.sin(a), off = (i - (n - 1) / 2) * 0.035;
      const c = [Rf[0] - dy * off * sR, Rf[1] + dx * off * sR], b0 = [c[0] - dx * 0.14, c[1] - dy * 0.14], b1 = [c[0] + dx * 0.26, c[1] + dy * 0.26]; pen([b0, b1], 0.018, gear);
      fill([[b1[0] + dx * 0.08, b1[1] + dy * 0.08], [b1[0] - dy * 0.035, b1[1] + dx * 0.035], [b1[0] + dy * 0.035, b1[1] - dx * 0.035]], gear, 0); flush();
      for (const q of [-1, 1]) pen([[b0[0] + dx * 0.04, b0[1] + dy * 0.04], [b0[0] - q * dy * 0.04 - dx * 0.02, b0[1] + q * dx * 0.04 - dy * 0.02]], 0.014, gear); } }
  if (P.orb && P.regalia) { const K = P.regalia === true ? 1 : P.regalia, c = [Rf[0] + sR * 0.085 * K, Rf[1] - 0.01 * K], r = 0.07 * K;   // (held out, clear of the wing)
    ell(c[0], c[1], r, r, leafc); flush(); fill(band([[c[0] - r, c[1]], [c[0] + r, c[1]]], 0.016 * K, 0.016 * K), gear); fill(band([[c[0], c[1] - r], [c[0], c[1]]], 0.016 * K, 0.016 * K), gear);
    fill(band([[c[0], c[1] - r], [c[0], c[1] - r - 0.06 * K]], 0.016 * K, 0.016 * K), gear); fill(band([[c[0] - 0.025 * K, c[1] - r - 0.035 * K], [c[0] + 0.025 * K, c[1] - r - 0.035 * K]], 0.016 * K, 0.016 * K), gear); flush(); }
  else if (P.orb) { ell(Rf[0] + sR * 0.03, Rf[1] + 0.02, 0.045, 0.045, gear); flush(); pen([[Rf[0] + sR * 0.03, Rf[1] - 0.025], [Rf[0] + sR * 0.03, Rf[1] - 0.08]], 0.012, gear); pen([[Rf[0] + sR * 0.005, Rf[1] - 0.06], [Rf[0] + sR * 0.055, Rf[1] - 0.06]], 0.012, gear); }
  if (P.whisk) { const top = [Rf[0] + sR * 0.06, Rf[1] - 0.2]; pen([[Rf[0] - sR * 0.01, Rf[1] + 0.06], top], 0.016, gear);
    for (let i = -2; i <= 2; i++) pen(quad(top, [top[0] + sR * 0.04 + i * 0.012, top[1] - 0.04], [top[0] + sR * 0.1 + i * 0.02, top[1] + 0.04], 5), 0.008, gear); }
  // (sickle and hammer -- Austria's --, in what it holds' colour: the sickle in the hoist's foot, the hammer in the
  // other; local u is away from the body, v down)
  const at_ = (F0, sg) => ([u, v]) => [F0[0] + sg * u, F0[1] + v];
  const TK = P.tools ?? 1;                                           // (tools k: the held things that much larger)
  if (P.sickle && grips[sL]) { const g = grips[sL], X = (u, v) => [g[0] + sL * u * TK, g[1] + v * TK];   // (with grip: upright in the fist, the blade a crescent on top, its hollow toward the body)
    const hw = 0.024 * TK;                                          // (the handle slim; a collar under the blade, a knob at its foot)
    pen([X(0, 0.12), X(0, -0.15)], hw, gear); ell(X(0, 0.125)[0], X(0, 0.125)[1], hw * 0.9, hw * 0.9, gear); pen([X(-0.012, -0.1), X(0.012, -0.1)], hw * 1.2, gear);
    const cc = [-0.016, -0.235], R0 = 0.09, th0 = 0.046, blade = [];   // (a crescent of three quarters, thick at the heel, tapering to its point; its hollow toward the body)
    for (let j = 0; j <= 30; j++) { const t = j / 30, a = Math.PI * (0.55 + 1.45 * t); blade.push(X(cc[0] - Math.cos(a) * R0, cc[1] + Math.sin(a) * R0)); }
    for (let j = 30; j >= 0; j--) { const t = j / 30, a = Math.PI * (0.55 + 1.45 * t), r = R0 - th0 * (1 - t) ** 0.9; blade.push(X(cc[0] - Math.cos(a) * r, cc[1] + Math.sin(a) * r)); }
    fill(blade, gear, lw * 0.7); flush(); }
  else if (P.sickle) { const T = at_(L, sL); pen([T([-0.01, 0.05]), T([0.03, -0.07])], 0.022, gear);
    const c = [0.1, -0.12], blade = [...arc(c[0], c[1], 0.085, 0.09, 2.52, 2.52 + 1.4 * Math.PI, 20), ...arc(c[0] + 0.012, c[1] + 0.016, 0.066, 0.07, 2.52 + 1.4 * Math.PI, 2.62, 20)];
    fill(blade.map(T), gear, lw * 0.7); flush(); }
  if (P.hammer && grips[sR]) { const g = grips[sR], X = (u, v) => [g[0] + sR * u * TK, g[1] + v * TK];   // (with grip: upright in the fist, the head across its top)
    fill(band([X(0, 0.12), X(0, -0.2)], 0.026 * TK, 0.018 * TK), gear, lw * 0.7); fill([X(-0.035, -0.195), X(0.11, -0.195), X(0.11, -0.25), X(-0.035, -0.25)], gear, lw * 0.7); flush(); }   // (the head mostly outward)
  else if (P.hammer) { const T = at_(Rf, sR), top = [0.045, -0.15]; pen([T([-0.01, 0.05]), T(top)], 0.022, gear);
    const d = Math.hypot(0.055, 0.2), n = [0.2 / d, 0.055 / d];
    fill(band([T([top[0] - n[0] * 0.035, top[1] - n[1] * 0.035]), T([top[0] + n[0] * 0.06, top[1] + n[1] * 0.06])], 0.05, 0.045), gear, lw * 0.7); flush(); }
  if (P.chains) { flush();                                           // (broken chains: three links hanging from each ankle, the last open)
    const NL = Math.round(typeof P.chains === "number" ? P.chains : 3);   // (chains n: that many links, hanging from the ankle and swinging in)
    for (const s of [-1, 1]) { const f = grips[s] ? [grips[s][0] - s * 0.07, grips[s][1] + 0.02] : feet[s];
      for (let i = 0; i < NL; i++) { const cx = f[0] - s * (0.012 + (NL > 3 ? 0.004 * i + 0.0016 * i * i : 0.018 * i)), cy = f[1] - 0.035 + 0.036 * (i + 1), edge = i % 2 === 1;
        const pts = arc(0, 0, edge ? 0.009 : 0.017, 0.024, i === NL - 1 ? 0.5 : 0, i === NL - 1 ? 2 * Math.PI - 0.5 : 2 * Math.PI, 16).map(([x, y]) => [cx + x * Math.cos(0.35 * s) - y * Math.sin(0.35 * s), cy + x * Math.sin(0.35 * s) + y * Math.cos(0.35 * s)]);
        o.push({ pts, col: lw ? ink : leafc, w: 0.013 + lw * 2, ring: i !== NL - 1 }); o.push({ pts, col: leafc, w: 0.013, ring: i !== NL - 1 }); } } }
  // ---- THE BODY, the necks, the heads
  for (const h of heads) { const [hx, hy] = neckTop(h);
    if (P.nimbus) ell(hx, hy, 0.1, 0.1, gilt, 0); }
  flush();
  const bw = P.broad ?? 1;                                           // (broad n: the body that much wider -- the Bundesadler's)
  if (Array.isArray(P.torso)) { const t = P.torso; fill(smooth([...t.map(([x, y]) => [x, y]), ...t.slice(0, -1).reverse().map(([x, y]) => [-x, y])], 4), body); }   // (torso x,y ...: the body's right half, top to bottom, mirrored)
  else fill(smooth([[0, -0.21], [0.085, -0.17], [0.115, -0.06], [0.095, 0.06], [0.045, 0.15], [0, 0.17], [-0.045, 0.15], [-0.095, 0.06], [-0.115, -0.06], [-0.085, -0.17], [0, -0.21]].map(([x, y]) => [x * bw, y]), 4), body);
  for (const h of heads) { const [hx, hy] = neckTop(h), A = [h * 0.015, -0.12], B = [hx, hy + 0.02], K = P.curve ?? 0;   // (neck n: that much longer; curve k: bowed out -- minus: in -- that share of its length)
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), nx = -(B[1] - A[1]) / len * h, ny = (B[0] - A[0]) / len * h, sg = nx * h >= 0 ? 1 : -1;
    const path = K ? smooth([A, [A[0] + (B[0] - A[0]) * 0.3 + sg * nx * K * len * 0.7, A[1] + (B[1] - A[1]) * 0.3 + sg * ny * K * len * 0.7], [A[0] + (B[0] - A[0]) * 0.65 + sg * nx * K * len, A[1] + (B[1] - A[1]) * 0.65 + sg * ny * K * len], B], 5) : quad(A, [h * 0.02, -0.2], B, 6);
    fill(band(path, P.neckb ?? 0.12, P.neckw ?? 0.085), P.bald ? hc : body); }   // (neckb: its width at the body)
  const hs = P.head ?? 1;                                           // (head k: the head, beak, tongue and eye that much larger)
  if (P.beard) for (const h of heads) { const [hx, hy] = neckTop(h), nb = Math.round(P.beard === true ? 4 : P.beard);   // (beard n: curled feathers down the front of the neck, under the beak, rolled forward -- Austria's)
    for (let i = 0; i < nb; i++) { const b = [hx + h * (0.02 - 0.01 * i) * hs, hy + (0.05 + 0.035 * i) * hs], a = Math.atan2(1, h * (0.9 - 0.15 * i));
      fill(curled(b, a, (0.13 + 0.02 * i) * hs, 0.045 * hs, h > 0 ? -1 : 1, 1.0), hc); } }
  if (P.mane) for (const h of heads) { const [hx, hy] = neckTop(h), nm = Math.round(P.mane === true ? 5 : P.mane);   // (mane n: ragged curled feathers down the back of the neck, rolled back -- Austria's)
    for (let i = 0; i < nm; i++) { const b = [hx - h * (0.04 + 0.012 * i) * hs, hy + (0.0 + 0.04 * i) * hs], a = Math.atan2(1, -h * (1.1 - 0.12 * i));
      fill(curled(b, a, (0.11 + 0.012 * i) * hs, 0.04 * hs, h > 0 ? 1 : -1, 0.9), hc); } }
  for (const h of heads) { const [hx, hy] = neckTop(h), F = (u, v) => [hx + h * u * hs, hy + v * hs];
    const nc = Math.round(P.crest === true ? 3 : P.crest ?? 0);       // (crest n: small pointed feathers out of the back of the head)
    for (let i = 0; i < nc; i++) { const p = F(-0.045 - 0.012 * i, 0.012 + 0.03 * i);              // (straight back from the nape, one under another down the neck)
      fill(quill(p, Math.atan2(0.12 + 0.1 * i, -h), 0.07, 0.028, 0.12), hc); }
    if (P.wedge) fill(smooth([F(0.05, -0.05), F(0.0, -0.06), F(-0.07, -0.05), F(-0.115, -0.005), F(-0.07, 0.02), F(-0.05, 0.06), F(0.04, 0.055), F(0.07, 0.0), F(0.05, -0.05)], 3), hc);   // (wedge: the head angular -- a flat crown, the nape a point jutting back: the Bundesadler's)
    else ell(hx, hy, 0.068 * hs * (P.flat ? 1.1 : 1), 0.058 * hs * (P.flat ?? 1), hc);   // (flat k: the head that much as high -- long, low)
    // the beak: a hook from the brow forward and down; open: a lower mandible apart, the tongue between
    const fv = P.flat ?? 1, Fb = (u, v) => F(u, v * fv);             // (flat: the beak's hook shorter too)
    if (P.deep) fill(smooth([Fb(0.025, -0.04), Fb(0.07, -0.045), Fb(0.1, -0.025), Fb(0.108, 0.015), Fb(0.095, 0.045), Fb(0.088, 0.018), Fb(0.065, 0.01), Fb(0.04, 0.025), Fb(0.025, 0.02)], 3), gilt, lw * 0.8);   // (deep: the beak short and deep, hooked sharply down -- Poland's)
    else fill(smooth([Fb(0.03, -0.03), Fb(0.08, -0.035), Fb(0.115, -0.015), Fb(0.125, 0.02), Fb(0.105, 0.035), Fb(0.1, 0.012), Fb(0.07, 0.005), Fb(0.035, 0.012)], 3), gilt, lw * 0.8);
    if (P.tongue || P.open) fill(smooth([F(0.04, 0.02), F(0.09, 0.035), F(0.085, 0.05), F(0.035, 0.035)], 3), gilt, lw * 0.8);
  }
  flush();
  if (P.scales) { const nr = P.scales === true ? 4 : Math.round(P.scales), k = P.scalek ?? 1, y0 = P.scaley ?? -0.1;   // (scales n: rows of breast feathers; scalek: their size; scaley: the top row's height)
    for (let r = 0; r < nr; r++) for (let i = -4; i <= 4; i++) { const x = (i * 0.035 + (r % 2) * 0.0175) * k, y = y0 + r * 0.055 * k; if (Math.abs(x) > (P.scalew ?? (0.08 - r * 0.005) * Math.max(1, k * 0.9)) - (P.scalew ? r * 0.008 : 0)) continue;   // (scalew: the rows that wide each side)
      o.push({ pts: arc(x, y, 0.02 * k, 0.02 * k, 0.1, Math.PI - 0.1, 8), col: ink, w: 0.006 }); } }
  for (const h of heads) { const [hx, hy] = neckTop(h), F = (u, v) => [hx + h * u * hs, hy + v * hs];
    if (P.tongue) { const tl = typeof P.tongue === "number" ? P.tongue : 1, G = (u, v) => F(0.07 + (u - 0.07) * tl, 0.02 + (v - 0.02) * Math.min(1, tl * 1.3));   // (tongue k: that long)
      fill(smooth([G(0.07, 0.022), G(0.13, 0.035), G(0.16, 0.0), G(0.175, 0.015), G(0.15, 0.05), G(0.07, 0.03)], 3), tonguec, lw * 0.6); flush(); }
    if (P.veye) { o.push({ pts: [F(-0.005, -0.03), F(0.012, -0.012), F(0.03, -0.03)], col: "#ffffff", w: 0.009 * hs }); flush(); }   // (veye: the eye a small white V -- the Bundesadler's)
    else if (P.dot) { ell(F(0.012, -0.012)[0], hy - 0.012 * hs * (P.flat ?? 1), 0.015 * hs, 0.009 * hs, gear, 0, 0); flush(); }   // (a small long oval)   // (dot: the eye a plain round, no pupil, in what it holds' colour -- Albania's)
    else if (!P.noeye) { ell(F(0.012, -0.012)[0], hy - 0.012 * hs, 0.011 * hs, 0.011 * hs, "#ffffff", 0, lw * 0.6); flush(); ell(F(0.014, -0.012)[0], hy - 0.012 * hs, 0.0055 * hs, 0.0055 * hs, "#1a1a1a", 0, 0); flush(); }
    if (P.mural && (P.crowns || P.crown)) { const cy = hy - 0.06, x0 = hx - 0.058, x1 = hx + 0.058;   // (a mural crown: a wall, three towers on it)
      fill([[x0, cy + 0.02], [x1, cy + 0.02], [x1, cy - 0.015], [x0, cy - 0.015]], gilt);
      for (const tx of [-0.042, 0, 0.042]) { const a = hx + tx - 0.016, b = hx + tx + 0.016, t0 = cy - 0.015, t1 = cy - 0.06 - (tx ? 0 : 0.008), m = 0.012;
        fill([[a, t0], [a, t1], [a + m * 0.9, t1], [a + m * 0.9, t1 + m * 0.8], [b - m * 0.9, t1 + m * 0.8], [b - m * 0.9, t1], [b, t1], [b, t0]], gilt); }
      flush(); fill([[hx - 0.007, cy + 0.02], [hx - 0.007, cy - 0.025], [hx + 0.007, cy - 0.025], [hx + 0.007, cy + 0.02]], ink, 0); flush(); }
    if (P.brow) { o.push({ pts: [F(-0.02, -0.03), F(0.01, -0.035), F(0.04, -0.022)], col: ink, w: 0.008 * hs }); }   // (brow: a frowning ridge over the eye)
    if (P.crown5 && (P.crowns || (P.crown && heads.length === 1))) { const k = P.crown5 === true ? 1 : P.crown5, cy = hy - 0.062 * hs, C = (u, v) => [hx + u * k, cy + v * k];   // (crown5 k: a royal crown of five points on a band, k its size -- Poland's)
      const pts = [C(-0.06, 0.012), C(0.06, 0.012), C(0.065, -0.03)]; for (let i = 4; i >= 0; i--) { const x = -0.06 + i * 0.03; pts.push(C(x, -0.07 + (i % 2 ? 0.015 : 0))); if (i) pts.push(C(x - 0.015, -0.035)); } pts.push(C(-0.065, -0.03));
      fill(pts, gilt); for (let i = 0; i < 5; i++) ell(C(-0.06 + i * 0.03, 0)[0], C(0, -0.075 + (i % 2 ? 0.015 : 0))[1], 0.009 * k, 0.009 * k, gilt, 0, lw * 0.5); flush();
      o.push({ pts: [C(-0.06, -0.01), C(0.06, -0.01)], col: darker(gilt, 0.7), w: 0.004 * k }); }
    else if (P.crowns || (P.crown && heads.length === 1)) { const cy = hy - 0.065;
      fill([[hx - 0.05, cy + 0.02], [hx + 0.05, cy + 0.02], [hx + 0.055, cy - 0.03], [hx + 0.025, cy - 0.005], [hx, cy - 0.045], [hx - 0.025, cy - 0.005], [hx - 0.055, cy - 0.03]], gilt); flush(); } }
  if (P.crown && heads.length > 1) { const cy = -0.36;                // (one crown over both heads)
    fill([[-0.08, cy + 0.04], [0.08, cy + 0.04], [0.09, cy - 0.03], [0.045, cy], [0, cy - 0.06], [-0.045, cy], [-0.09, cy - 0.03]], gilt); flush(); }
  // ---- on the breast
  if (P.moon) { const r = P.moon === true ? 0.3 : P.moon, cy = P.moony ?? -0.38, c = "#ffffff", e = lw * 0.6;   // (moon r: Silesia's crescent -- across the breast and wings, r wide,
    fill([...arc(0, cy, r, r, 0, Math.PI, 40), ...arc(0, cy, r * 0.96, r - 0.075 * (P.moonw ?? 1), Math.PI, 0, 40)], c, e);   // (moonw: its band's width at the middle)   //  its middle cy+r, its horns ending in trefoils, a cross on its middle)
    for (const sx of [-1, 1]) { const x = sx * r * 0.95, y = cy - 0.012, k = 0.02 * (P.moonk ?? 1);
      fill(band([[x, y + 0.01], [x, y - 0.03 * (P.moonk ?? 1)]], 0.016, 0.016), c, e);
      for (const [u, v] of [[0, -2.2], [-1.15, -1.05], [1.15, -1.05]]) ell(x + u * k, y + v * k, k, k, c, 0, e); }
    const m = cy + r - 0.075 * (P.moonw ?? 1) - 0.055, a = 0.042;
    fill(band([[0, m - a], [0, m + a]], 0.022, 0.022), c, e); fill(band([[-a, m], [a, m]], 0.022, 0.022), c, e); flush(); }
  if (P.crescent) { const r1 = 0.075; fill([...arc(0, -0.02, r1, r1, 0, Math.PI, 16), ...arc(0, -0.045, r1 * 0.78, r1 * 0.72, Math.PI, 0, 16)], "#ffffff", lw * 0.6);
    fill(band([[0, -0.1], [0, 0.06]], 0.018, 0.018), "#ffffff", lw * 0.6); fill(band([[-0.035, -0.06], [0.035, -0.06]], 0.016, 0.016), "#ffffff", lw * 0.6); flush(); }
  if (P.shield || P.us || P.fess) { const x0 = -0.105, x1 = 0.105, y0 = -0.12, yc = -0.05, bot = (x) => 0.08 + 0.08 * Math.cos(x / x1 * Math.PI / 2) ** 0.7;
    const outline = [[x0, y0], [x1, y0], ...Array.from({ length: 13 }, (_, i) => { const x = x1 - (x1 - x0) * i / 12; return [x, bot(x)]; })];
    fill(outline, "#ffffff", lw); flush();
    if (P.fess) { o.push({ pts: [[x0, y0], [x1, y0], [x1, -0.048], [x0, -0.048]], col: tonguec, w: 0 });   // (fess: red, a white band across -- Austria's)
      o.push({ pts: [[x0, 0.015], [x1, 0.015], ...outline.slice(2).filter(([, y]) => y > 0.015)], col: tonguec, w: 0 }); o.push({ pts: outline, col: ink, w: lw * 2 || 0.006, ring: true }); }
    if (P.us) { o.push({ pts: [[x0, y0], [x1, y0], [x1, yc], [x0, yc]], col: "#1f3a93", w: 0 });
      for (let i = 0; i < 6; i++) { const a = x0 + (x1 - x0) * (2 * i + 1) / 13, b = x0 + (x1 - x0) * (2 * i + 2) / 13; o.push({ pts: [[a, yc], [b, yc], [b, bot(b)], [a, bot(a)]], col: "#c8102e", w: 0 }); }
      o.push({ pts: outline, col: darker(gilt, 0.7), w: 0.008, ring: true }); } }
  flush();
  for (const q of lights) o.push({ pts: q, col: "#ffffff", w: 0.004 });
  return fitArt(o, place);
}
// ---- A FIGURE of its parts (figure "pose": a person size high, at its middle): a head, a body, two arms of two parts
// each ending in a hand, two legs -- strokes and discs, not a traced outline. Colours: its clothes, its skin, its legs
// (trousers, boots), its hair or hat. The pose, words and numbers: la / ra the left / right upper arm's angle out from
// hanging (degrees; 90 straight out, 180 straight up), le / re the forearm's bend on from that (so la 30 le 60 holds the
// forearm level); ll / rl a leg's angle out; robe (a gown to the feet: no legs), skirt (to the knees), coat (to mid-shin);
// gown (a woman's: fitted, the skirt flaring; over: an overdress to the thigh, the skirt in the legs colour), bare (arms)
// hat, cap, helmet, hair, long (long hair); kneel (the right leg's knee down); left / right sets it facing (a nose
// shown); cape (a cloak behind, in the hair colour; with a robe in the legs colour). The left is the viewer's left.
function figure(pose, place, cloth, skin, legs, hair) {
  const P = {}, toks = String(pose || "").trim().split(/\s+/);
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (!t) continue; if (/^-?[\d.]+$/.test(toks[i + 1] ?? "")) P[t] = +toks[++i]; else P[t] = true; }
  const rad = (d) => d * Math.PI / 180, o = [];
  const limb = (x0, y0, s, a, e, L1, L2) => {                       // (from a shoulder or hip: s -1 left, 1 right; angles out from down)
    const k = [x0 + s * Math.sin(rad(a)) * L1, y0 + Math.cos(rad(a)) * L1], h = [k[0] + s * Math.sin(rad(a + e)) * L2, k[1] + Math.cos(rad(a + e)) * L2];
    return [[x0, y0], k, h];
  };
  const stroke = (pts, w, col) => o.push({ stroke: col, width: w * place.h, d: lineD(place(pts)), join: "round", cap: "round" });
  const disc = (x, y, rx, ry, col) => o.push({ fill: col, d: polyD(place(arc(x, y, rx, ry, 0, 2 * Math.PI, 28))) });
  const fill = (pts, col) => o.push({ fill: col, d: polyD(place(pts)) });
  const HY = -0.43, SH = -0.34, HIP = 0.02, LEG = 0.47, ARM1 = 0.17, ARM2 = 0.15;
  const ll = P.ll ?? 6, rl = P.rl ?? 6, la = P.la ?? 10, ra = P.ra ?? 10, le = P.le ?? 10, re = P.re ?? 10;
  const hc = hair || legs;
  if (P.long) fill([[-0.05, HY - 0.02], [0.05, HY - 0.02], [0.062, SH + 0.05], [-0.062, SH + 0.05]], hc);   // (long hair, behind)
  if (P.cape) fill([[-0.1, SH], [0.1, SH], [0.2, 0.42], [-0.2, 0.42]], P.robe ? legs : hair || legs);   // (a robe hides the legs: its cape in their colour)
  // (the legs: under a robe none; a kneeling right leg folds back)
  if (!P.robe && !P.gown) {
    const Ll = limb(-0.045, HIP, -1, ll, -ll * 0.6, LEG * 0.5, LEG * 0.5);
    const Rl = P.kneel ? [[0.045, HIP], [0.08, HIP + 0.22], [0.2, HIP + 0.24]] : limb(0.045, HIP, 1, rl, -rl * 0.6, LEG * 0.5, LEG * 0.5);
    for (const L of [Ll, Rl]) { stroke(L, 0.075, legs); const f = L[2]; disc(f[0] + (P.left ? -0.02 : P.right ? 0.02 : 0), f[1] + 0.005, 0.04, 0.02, legs); }
  }
  // (the body: shoulders to hips, or a gown flaring to the feet)
  const hem = P.robe ? 0.48 : P.coat ? 0.34 : P.skirt ? 0.24 : HIP + 0.03, flare = P.robe ? 0.17 : P.coat ? 0.13 : P.skirt ? 0.14 : 0.085;
  if (P.gown) {                                                      // (a woman's gown: a bodice, the waist in, the skirt flaring in folds)
    const W = -0.13, skirt = Array.from({ length: 9 }, (_, i) => [-0.16 + 0.04 * i, 0.48 + (i % 2 ? -0.012 : 0)]);
    fill([[-0.07, SH - 0.015], [0.07, SH - 0.015], [0.085, SH + 0.03], [0.055, W], [0.16, 0.48], ...skirt.reverse(), [-0.16, 0.48], [-0.055, W], [-0.085, SH + 0.03]], P.over ? legs : cloth);
    if (P.over) fill([[-0.07, SH - 0.015], [0.07, SH - 0.015], [0.085, SH + 0.03], [0.058, W], [0.12, 0.1], [0.03, 0.16], [-0.05, 0.12], [-0.12, 0.08], [-0.058, W], [-0.085, SH + 0.03]], cloth);
  } else fill([[-0.075, SH - 0.015], [0.075, SH - 0.015], [0.1, SH + 0.02], [0.09, HIP - 0.08], [flare, hem], [-flare, hem], [-0.09, HIP - 0.08], [-0.1, SH + 0.02]], cloth);
  // (the arms, sleeves to the wrist -- bare: no sleeves --, a hand at the end)
  for (const [s, a, e] of [[-1, la, le], [1, ra, re]]) { const A = limb(s * 0.085, SH + 0.025, s, a, e, ARM1, ARM2); stroke(A, P.bare ? 0.045 : 0.06, P.bare ? skin : cloth); disc(A[2][0], A[2][1], 0.03, 0.03, skin); }
  // (the head on its neck; hair or a hat over it)
  fill([[-0.022, SH - 0.02], [0.022, SH - 0.02], [0.02, HY + 0.04], [-0.02, HY + 0.04]], skin);
  disc(0, HY, 0.058, 0.068, skin);
  if (P.left || P.right) { const s = P.left ? -1 : 1; fill([[s * 0.05, HY - 0.01], [s * 0.075, HY + 0.02], [s * 0.05, HY + 0.025]], skin); }
  if (P.hair || P.long) o.push({ fill: hc, d: polyD(place(arc(0, HY - 0.005, 0.062, 0.07, Math.PI, 2 * Math.PI, 16))) });
  if (P.hat) { fill([[-0.1, HY - 0.04], [0.1, HY - 0.04], [0.1, HY - 0.055], [-0.1, HY - 0.055]], hc); fill([[-0.055, HY - 0.05], [0.055, HY - 0.05], [0.05, HY - 0.12], [-0.05, HY - 0.12]], hc); }
  if (P.cap) { o.push({ fill: hc, d: polyD(place(arc(0, HY - 0.02, 0.062, 0.06, Math.PI, 2 * Math.PI, 16))) }); fill([[0, HY - 0.035], [(P.left ? -1 : 1) * 0.1, HY - 0.025], [0, HY - 0.015]], hc); }
  if (P.helmet) { o.push({ fill: hc, d: polyD(place(arc(0, HY - 0.01, 0.07, 0.075, Math.PI, 2 * Math.PI, 16))) }); fill([[-0.012, HY - 0.085], [0.012, HY - 0.085], [0.006, HY - 0.13], [-0.006, HY - 0.13]], hc); }
  return o;
}
// ---- A LION as on arms (lion "words": size its height or length, the larger), of its parts -- a body, four legs each a
// band from thigh to paw, paws of toes and claws, a head in profile (or full face), a mane of locks, a tail -- facing the
// hoist (fly: the fly). The body: rampant (up on one hind leg, the forepaws raised -- the default), salient (leaping: both
// hind feet down, both forepaws up), passant (walking, a forepaw raised), statant (standing), sejant (sitting),
// erect (sejant erect: sitting up, forepaws raised), couchant (lying, the head up), coward (the tail between the legs).
// The head: guardant (full face to the viewer), regardant (looking back), open (the jaws open: the default with a tongue),
// shut. The tail: single (an S with a tuft: the default), forked (queue fourchée: two from the root), crossed (two crossed
// in saltire), nowed (knotted), down (hanging), tufts n (locks at its end). Paws: toes n (3 or 4, the default 4), claws
// (armed: the claws in their colour; none: plain paws). mane n (its locks, 0: none), crown (crowned: a coronet in its
// colour), tongue (langued: the tongue out in its colour), plain (no outline), edge K (the outline's width).
// Holding (in the raised forepaw): sword, axe (a Norwegian axe), sceptre, orb, cross. Colours: the coat, the claws, the
// tongue, the crown, the outline (a darker coat if none), what it holds.
function lion(pose, place, coat, clawc, tonguec, crownc, linec, gear) {
  const P = poseWords(pose), o = [], ink = linec || darker(coat, 0.45), lw = P.plain ? 0 : (P.edge ?? 0.011);
  const d = P.fly ? 1 : -1;                                          // (the head's side: -1 the hoist)
  const X = (p) => [-d * p[0], p[1]];                                // (drawn facing the hoist, then turned)
  // (the parts are drawn in groups -- the far legs, the body with its head, the near legs: a group's outlines first,
  //  twice as wide, then its fills over them, so a group shows one outline round all its parts and no seams)
  let G = [];
  const fill = (pts, col, edge = lw) => G.push({ pts: pts.map(X), col, edge });
  const flush = () => { for (const q of G) if (q.edge) o.push({ pts: q.pts, col: ink, w: q.edge * 2, ring: true });
    for (const q of G) o.push({ pts: q.pts, col: q.col, w: 0 }); G = []; };
  const pen = (pts, w, col) => { flush(); o.push({ pts: pts.map(X), col, w }); };
  const ell = (x, y, rx, ry, col, a = 0, edge = lw) => fill(arc(0, 0, rx, ry, 0, 2 * Math.PI, 28).map(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]), col, edge);
  // a smooth path through points (Catmull-Rom), k points a span
  const smooth = (pts, k = 8) => { const out = [];
    for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3))); } }
    out.push(pts[pts.length - 1]); return out; };
  // a band along a path, its widths given at the path's points (between: eased)
  const bandW = (pts, ws, k = 8) => { const path = smooth(pts, k), n = path.length, L = [], R = [];
    for (let i = 0; i < n; i++) { const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], dd = Math.hypot(dx, dy) || 1;
      const f = i / k, s = Math.min(ws.length - 2, Math.floor(f)), r = f - s, e = r * r * (3 - 2 * r), w = (ws[s] + (ws[s + 1] - ws[s]) * e) / 2;
      L.push([path[i][0] - dy / dd * w, path[i][1] + dx / dd * w]); R.push([path[i][0] + dy / dd * w, path[i][1] - dx / dd * w]); }
    const cap = (c, from, w) => { const t0 = Math.atan2(from[1] - c[1], from[0] - c[0]); return arc(c[0], c[1], w, w, t0, t0 - Math.PI, 8).slice(1, -1); };   // (round ends)
    return { out: [...L, ...cap(path[n - 1], L[n - 1], ws[ws.length - 1] / 2), ...R.reverse(), ...cap(path[0], R[R.length - 1], ws[0] / 2)], path }; };
  const toes = Math.max(2, Math.min(5, Math.round(P.toes ?? 4))), armed = !P.unarmed;
  // a paw at the end of a leg: a pad, its toes fanned forward along `ang`, a claw out of each
  const paw = (p, ang, r, col) => {
    const c = [p[0] + Math.cos(ang) * r * 0.15, p[1] + Math.sin(ang) * r * 0.15], spread = toes > 3 ? 1.55 : 1.2, tips = [];
    for (let i = 0; i < toes; i++) { const a = ang + (toes === 1 ? 0 : (i / (toes - 1) - 0.5) * spread); tips.push([[c[0] + Math.cos(a) * r * 0.6, c[1] + Math.sin(a) * r * 0.6], a]); }
    if (armed) for (const [q, a] of tips) {                          // (a claw: a thorn curving down out of the toe)
      const ck = P.clawk ?? 1, base = [q[0] + Math.cos(a) * r * 0.18, q[1] + Math.sin(a) * r * 0.18], n = [-Math.sin(a), Math.cos(a)], hw = r * 0.13 * Math.sqrt(ck);   // (clawk k: the claws k as long)
      const tip = [base[0] + Math.cos(a + 0.55) * r * 0.5 * ck, base[1] + Math.sin(a + 0.55) * r * 0.5 * ck], mid = [base[0] + Math.cos(a + 0.1) * r * 0.32 * ck, base[1] + Math.sin(a + 0.1) * r * 0.32 * ck];
      fill([[base[0] - n[0] * hw, base[1] - n[1] * hw], ...quad([base[0] - n[0] * hw, base[1] - n[1] * hw], [mid[0] - n[0] * hw * 0.8, mid[1] - n[1] * hw * 0.8], tip, 5).slice(1),
        ...quad(tip, [mid[0] + n[0] * hw * 0.3, mid[1] + n[1] * hw * 0.3], [base[0] + n[0] * hw, base[1] + n[1] * hw], 5).slice(1)], clawc, lw * 0.6); }
    ell(c[0], c[1], r * 0.62, r * 0.52, col, ang);
    for (const [q, a] of tips) ell(q[0], q[1], r * 0.3, r * 0.24, col, a);
  };
  // ---- THE POSES: each joint facing the hoist (x to the left negative, y down) -- the chest and hip, the head, the
  // legs (shoulder or hip, elbow or knee, wrist or hock, paw) and their paws' direction, near or far, the tail's root
  const POSES = {
    gothic: { chest: [-0.07, -0.15], hip: [0.06, 0.1], head: [-0.06, -0.33], tilt: -0.2,   // (rampant in the Gothic manner, slim, its legs spread wide: Bohemia's)
      legs: [{ far: 1, j: [[-0.08, -0.08], [-0.27, -0.02], [-0.46, 0.02]], ang: -3.0 }, { far: 1, j: [[0.03, 0.12], [-0.17, 0.15], [-0.23, 0.27], [-0.42, 0.26]], ang: 3.0, hind: 1 },
        { j: [[0.08, 0.12], [0.06, 0.28], [0.12, 0.38], [0.03, 0.46]], ang: 2.5, hind: 1 }, { j: [[-0.1, -0.15], [-0.25, -0.27], [-0.4, -0.45]], ang: -2.0 }],
      tail: [[0.13, 0.1], [0.3, 0.05], [0.25, -0.1], [0.33, -0.25], [0.26, -0.38]] },
    rampant: { chest: [-0.05, -0.13], hip: [0.13, 0.2], head: [-0.03, -0.39], tilt: -0.35,
      legs: [{ far: 1, j: [[-0.02, -0.05], [-0.22, 0.01], [-0.42, -0.04]], ang: -2.8 }, { far: 1, j: [[0.09, 0.17], [-0.1, 0.18], [-0.12, 0.32], [-0.3, 0.31]], ang: 3.0, hind: 1 },
        { j: [[0.15, 0.22], [0.04, 0.35], [0.17, 0.45], [0.07, 0.54]], ang: 2.8, hind: 1 }, { j: [[-0.08, -0.12], [-0.3, -0.15], [-0.43, -0.33]], ang: -2.2 }],
      tail: [[0.22, 0.18], [0.38, 0.12], [0.31, -0.05], [0.4, -0.21], [0.32, -0.36]] },
    salient: { chest: [-0.12, -0.08], hip: [0.1, 0.18], head: [-0.24, -0.28], tilt: -0.5,
      legs: [{ far: 1, j: [[-0.08, -0.04], [-0.25, 0.0], [-0.38, -0.08]], ang: -2.6 }, { far: 1, j: [[0.06, 0.17], [0.0, 0.32], [0.14, 0.42], [0.05, 0.5]], ang: 3.14, hind: 1 },
        { j: [[0.12, 0.2], [0.04, 0.33], [0.18, 0.42], [0.1, 0.5]], ang: 3.14, hind: 1 }, { j: [[-0.12, -0.1], [-0.3, -0.12], [-0.42, -0.24]], ang: -2.3 }],
      tail: [[0.17, 0.15], [0.32, 0.1], [0.3, -0.06], [0.4, -0.18], [0.34, -0.3]] },
    passant: { chest: [-0.2, -0.02], hip: [0.22, 0.0], head: [-0.38, -0.17], tilt: 0,
      legs: [{ far: 1, j: [[-0.17, 0.04], [-0.19, 0.22], [-0.17, 0.36], [-0.24, 0.41]], ang: 3.14 }, { far: 1, j: [[0.19, 0.04], [0.1, 0.2], [0.15, 0.35], [0.08, 0.41]], ang: 3.14, hind: 1 },
        { j: [[0.24, 0.04], [0.29, 0.2], [0.25, 0.35], [0.18, 0.41]], ang: 3.14, hind: 1 }, { j: [[-0.22, 0.04], [-0.33, 0.18], [-0.46, 0.16]], ang: -2.7 }],
      tail: [[0.32, -0.04], [0.46, -0.06], [0.48, -0.22], [0.36, -0.29], [0.25, -0.24]] },
    statant: { chest: [-0.2, -0.02], hip: [0.22, 0.0], head: [-0.38, -0.17], tilt: 0,
      legs: [{ far: 1, j: [[-0.17, 0.04], [-0.17, 0.22], [-0.18, 0.36], [-0.25, 0.41]], ang: 3.14 }, { far: 1, j: [[0.19, 0.04], [0.12, 0.2], [0.17, 0.35], [0.1, 0.41]], ang: 3.14, hind: 1 },
        { j: [[0.24, 0.04], [0.27, 0.2], [0.27, 0.35], [0.2, 0.41]], ang: 3.14, hind: 1 }, { j: [[-0.22, 0.04], [-0.24, 0.22], [-0.26, 0.36], [-0.33, 0.41]], ang: 3.14 }],
      tail: [[0.32, -0.04], [0.46, -0.06], [0.48, -0.22], [0.36, -0.29], [0.25, -0.24]] },
    sejant: { chest: [-0.06, -0.12], hip: [0.12, 0.2], head: [-0.15, -0.34], tilt: -0.3,
      legs: [{ far: 1, j: [[-0.04, -0.06], [-0.08, 0.12], [-0.1, 0.3], [-0.16, 0.34]], ang: 3.14 }, { far: 1, j: [[0.12, 0.2], [-0.04, 0.24], [0.04, 0.32], [-0.04, 0.34]], ang: 3.14, hind: 1 },
        { j: [[0.14, 0.22], [-0.02, 0.27], [0.08, 0.33], [0.0, 0.35]], ang: 3.14, hind: 1 }, { j: [[-0.08, -0.08], [-0.14, 0.1], [-0.16, 0.3], [-0.22, 0.34]], ang: 3.14 }],
      tail: [[0.22, 0.28], [0.36, 0.3], [0.38, 0.16], [0.3, 0.06]] },
    erect: { chest: [-0.06, -0.12], hip: [0.12, 0.2], head: [-0.15, -0.34], tilt: -0.3,
      legs: [{ far: 1, j: [[-0.03, -0.06], [-0.2, -0.04], [-0.32, -0.14]], ang: -2.5 }, { far: 1, j: [[0.12, 0.2], [-0.04, 0.24], [0.04, 0.32], [-0.04, 0.34]], ang: 3.14, hind: 1 },
        { j: [[0.14, 0.22], [-0.02, 0.27], [0.08, 0.33], [0.0, 0.35]], ang: 3.14, hind: 1 }, { j: [[-0.07, -0.12], [-0.25, -0.16], [-0.3, -0.34]], ang: -2.0 }],
      tail: [[0.22, 0.28], [0.36, 0.26], [0.36, 0.1], [0.42, -0.04], [0.36, -0.14]] },
    couchant: { chest: [-0.2, 0.06], hip: [0.22, 0.08], head: [-0.36, -0.1], tilt: 0,
      legs: [{ far: 1, j: [[-0.18, 0.12], [-0.26, 0.2], [-0.4, 0.21]], ang: 3.14 }, { far: 1, j: [[0.2, 0.12], [0.06, 0.18], [0.0, 0.21]], ang: 3.14, hind: 1 },
        { j: [[0.24, 0.12], [0.12, 0.19], [0.06, 0.22]], ang: 3.14, hind: 1 }, { j: [[-0.22, 0.12], [-0.3, 0.21], [-0.46, 0.22]], ang: 3.14 }],
      tail: [[0.32, 0.1], [0.44, 0.16], [0.5, 0.1], [0.54, 0.02]] },
  };
  const kind = ["gothic", "salient", "passant", "statant", "sejant", "erect", "couchant"].find((k) => P[k]) || "rampant", S0 = POSES[kind];
  // (the pose's joints given: chest x,y; hip x,y; headat x,y; legN x,y ... -- N 1 the far foreleg, 2 the far hind leg, 3 the near
  //  hind leg, 4 the near foreleg, shoulder or hip to the paw --; pawN D: that paw's heading, radians; tailpts x,y ...: the tail's path)
  const S = { ...S0, legs: S0.legs.map((L, i) => ({ ...L, j: Array.isArray(P["leg" + (i + 1)]) ? P["leg" + (i + 1)] : L.j, ang: typeof P["paw" + (i + 1)] === "number" ? P["paw" + (i + 1)] : L.ang })) };
  for (const [w, k] of [["chest", "chest"], ["hip", "hip"], ["headat", "head"]]) if (Array.isArray(P[w])) S[k] = P[w][0];
  if (Array.isArray(P.tailpts) && P.tailpts.length > 1) S.tail = P.tailpts;
  const level = kind === "passant" || kind === "statant" || kind === "couchant";
  const sl = P.slim ?? 1;                                            // (slim k: the body, neck and legs k as thick)
  const legW = (L) => (L.hind ? [0.2, 0.105, 0.07, 0.065] : [0.14, 0.085, 0.065, 0.065]).map((w, i) => (i < 2 ? w * sl : w) * (P.legw ?? 1));   // (legw k: the legs k as thick)
  const lock = (p, a, len, w) => { const tip = [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len], m = [p[0] + Math.cos(a + 0.6) * len * 0.7, p[1] + Math.sin(a + 0.6) * len * 0.7];
    fill([[p[0] - Math.sin(a) * w / 2, p[1] + Math.cos(a) * w / 2], ...quad(p, m, tip, 6).slice(1), [p[0] + Math.sin(a) * w / 2, p[1] - Math.cos(a) * w / 2]], coat); };
  const drawLeg = (L) => { const ws = legW(L).slice(0, L.j.length), b = bandW(L.j, ws); fill(b.out, coat);
    if (!P.smooth) { const k = L.j[1], u = L.j[0], v = L.j[2], a = Math.atan2(k[1] - u[1], k[0] - u[0]) + Math.atan2(k[1] - v[1], k[0] - v[0]);   // (a lock at the elbow or knee, pointing out of the bend)
      const bis = Math.atan2(Math.sin(Math.atan2(k[1] - u[1], k[0] - u[0])) + Math.sin(Math.atan2(k[1] - v[1], k[0] - v[0])), Math.cos(Math.atan2(k[1] - u[1], k[0] - u[0])) + Math.cos(Math.atan2(k[1] - v[1], k[0] - v[0])));
      lock(k, bis, 0.09, 0.05); }
    const e = b.path[b.path.length - 1], f = b.path[b.path.length - 4] || b.path[0], ang = L.ang ?? Math.atan2(e[1] - f[1], e[0] - f[0]);
    paw(e, ang, 0.095, coat); };
  // the tail: an S from the root, tufted; forked: two from the root; nowed: a loop in it; coward: between the legs
  const tufts = Math.round(P.tufts ?? 4);
  const tuft = (path) => { const e = path[path.length - 1], f = path[path.length - 3], a = Math.atan2(e[1] - f[1], e[0] - f[0]);
    for (let i = 0; i < tufts; i++) { const b = a + (i / Math.max(1, tufts - 1) - 0.5) * 1.5 * (P.tuftspread ?? 1), len = (0.13 - 0.025 * Math.abs(i - (tufts - 1) / 2)) * (P.tuftk ?? 1);
      lock([e[0] - Math.cos(a) * 0.02, e[1] - Math.sin(a) * 0.02], b, len, 0.05 * (P.tuftk ?? 1) ** 0.6); } };
  const tailOf = (pts, w = 0.032) => { const b = bandW(pts, pts.map((_, i) => w * (1 - 0.35 * i / (pts.length - 1)))); fill(b.out, coat); tuft(b.path); };
  const drawTail = () => {
    let T = S.tail.map((p) => p.slice());
    if (P.coward) T = [S.tail[0], [S.hip[0] + 0.02, S.hip[1] + 0.16], [S.hip[0] - 0.12, S.hip[1] + 0.12], [S.hip[0] - 0.18, S.hip[1] - 0.02]];
    else if (P.down) T = [S.tail[0], [S.tail[0][0] + 0.1, S.tail[0][1] + 0.1], [S.tail[0][0] + 0.1, S.tail[0][1] + 0.25], [S.tail[0][0] + 0.16, S.tail[0][1] + 0.32]];
    if (P.twined) {                                                  // (twined: Bohemia's -- two tails up from one root, twined
      const r = T[0], k = P.twined === true ? 1 : P.twined, d = P.fly ? -1 : 1, X = (u, v) => [r[0] + d * u * k, r[1] - v * k];   //  into a long loop, crossing again at its top, each
      const cr = (pts) => { const o = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];   //  ending in a great tuft turned out)
        for (let j = 0; j < 6; j++) { const t = j / 6, t2 = t * t, t3 = t2 * t; o.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3))); } }
        o.push(pts[pts.length - 1]); return o; };
      // (twinefoot u,v: where the loop starts, from the root (0.19,0.24); twinew, twineh k: the loop k as wide, as high;
      //  twineleaf: Gothic leaves -- one each side of the loop's foot, up along its strands, feathered on its outer edge,
      //  one at each strand's end for its tuft, a flame up inside the loop, a leaf down out of the foot; leafk k: their
      //  size; ring: a band round the loop's foot -- the Czech arms' lion)
      const F = Array.isArray(P.twinefoot) ? P.twinefoot[0] : [0.19, 0.24], tw = P.twinew ?? 1, th = P.twineh ?? 1, Y = (a, b) => X(F[0] + a * tw, F[1] + b * th);
      const foot = Array.isArray(P.twinefoot) ? [r, X(F[0] * 0.55, F[1] * 0.3), X(F[0] * 0.88, F[1] * 0.7), X(F[0], F[1])] : [r, X(0.1, 0.06), X(0.17, 0.16), X(0.19, 0.24)], top = Y(0.01, 0.42);
      const LEAF = [[-0.01, 0], [0.0, 0.08], [0.005, 0.17], [0.0, 0.24], [0.03, 0.28], [0.13, 0.3], [0.13, 0.3], [0.115, 0.25], [0.05, 0.205], [0.05, 0.205], [0.12, 0.19], [0.11, 0.17], [0.045, 0.145], [0.045, 0.145],
        [0.1, 0.12], [0.09, 0.1], [0.035, 0.085], [0.035, 0.085], [0.075, 0.055], [0.06, 0.04], [0.02, 0.03], [0.02, 0.03], [0.03, 0.006], [-0.01, 0]];   // (u out, v along: inner edge up, the tip, then the feathers' points down the outer edge)
      const leafAt = (b, ang, s, sc) => { const f = [Math.cos(ang), Math.sin(ang)], o = [-f[1] * d * s, f[0] * d * s], z = sc * k * (P.leafk ?? 1);
        fill(smooth(LEAF.map(([u, v]) => [b[0] + (o[0] * u + f[0] * v) * z, b[1] + (o[1] * u + f[1] * v) * z]), 4), coat); };
      const w0 = 0.03 * (P.tailw ?? 1), strand = (pts, s) => { const b = bandW(pts, pts.map((_, i) => w0 * (1 - 0.35 * i / (pts.length - 1)))); fill(b.out, coat);
        if (!P.twineleaf) return tuft(b.path); const e = b.path[b.path.length - 1]; leafAt(e, -Math.PI / 2 + d * s * 0.12, s, 0.8); };
      if (P.twineleaf) { flush(); for (const s of [-1, 1]) leafAt(Y(s * 0.1, 0.0), -Math.PI / 2, s, 1.1);
        leafAt(Y(0.0, -0.05), Math.PI / 2 - d * 1.0, -1, 0.6); fill(smooth([Y(-0.025, 0.02), Y(-0.03, 0.08), Y(-0.008, 0.14), Y(0.0, 0.19), Y(0.012, 0.12), Y(0.03, 0.06), Y(0.025, 0.02)], 4), coat); flush(); }
      const lf = P.twineleaf ? 0 : 1;                                // (with leaves, the strands end soon over the crossing, the leaves up from there)
      strand(cr([...foot, Y(-0.11, 0.14), Y(-0.09, 0.32), top, ...(lf ? [Y(0.11, 0.52), Y(0.17, 0.58)] : [Y(0.06, 0.48)])]), 1);
      strand(cr([...foot, Y(0.12, 0.14), Y(0.11, 0.32), top, ...(lf ? [Y(-0.09, 0.52), Y(-0.15, 0.6)] : [Y(-0.05, 0.48)])]), -1);
      if (P.ring) { flush(); fill([X(F[0] - 0.07, F[1] + 0.012), X(F[0] + 0.07, F[1] + 0.012), X(F[0] + 0.05, F[1] - 0.016), X(F[0] - 0.05, F[1] - 0.016)], coat); flush(); }
      return; }
    if (P.forked || P.crossed) { const r = T[1], sp = P.crossed ? -1 : 1;
      tailOf([T[0], r, ...T.slice(2).map(([x, y], i) => [x - 0.06 * sp * (i + 1) * 0.6, y])], 0.03);
      tailOf([T[0], r, ...T.slice(2).map(([x, y], i) => [x + 0.07 * sp * (i + 1) * 0.6, y + 0.02])], 0.03); return; }
    if (P.nowed) { const m = T[Math.floor(T.length / 2)];
      T = [...T.slice(0, Math.floor(T.length / 2)), [m[0] + 0.07, m[1] + 0.03], [m[0] + 0.09, m[1] - 0.06], [m[0] - 0.01, m[1] - 0.06], [m[0] + 0.03, m[1] + 0.04], ...T.slice(Math.floor(T.length / 2) + 1)]; }
    tailOf(T); };
  // ---- drawn back to front: the far legs and the tail; the body, the mane, the neck and the head; the head's details;
  // the near legs
  if (P.winged) {                                                    // (a wing raised from the back: the lion of St Mark)
    const w0 = [S.chest[0] * 0.6 + S.hip[0] * 0.4 + 0.04, S.chest[1] * 0.6 + S.hip[1] * 0.4 - 0.08], n = 6;
    fill([w0, [w0[0] + 0.12, w0[1] - 0.12], [w0[0] + 0.3, w0[1] - 0.42], [w0[0] + 0.4, w0[1] - 0.36], [w0[0] + 0.26, w0[1] - 0.05]], coat);
    for (let i = 0; i < n; i++) { const t = i / (n - 1), base = [w0[0] + 0.06 + 0.24 * t, w0[1] - 0.04 - 0.32 * t], a = -0.35 + 1.25 * (1 - t);
      lock(base, a, 0.2 + 0.08 * (1 - t), 0.07); }
  }
  for (const L of S.legs.filter((L) => L.far)) drawLeg(L);
  drawTail(); flush();
  const C = S.chest, H = S.hip, mid = [(C[0] + H[0]) / 2 + (level ? 0 : 0.03), (C[1] + H[1]) / 2 + (level ? 0.03 : 0)];
  const ext = (p, q, k) => [p[0] + (p[0] - q[0]) * k, p[1] + (p[1] - q[1]) * k];
  fill(bandW([ext(C, H, 0.15), C, mid, H, ext(H, C, 0.1)], [0.2, 0.3, 0.17, 0.24, 0.16].map((w) => w * sl * (P.bodyw ?? 1))).out, coat);   // (bodyw k: the body k as thick)
  const hd = S.head, regard = !!P.regardant, guard = !!P.guardant, K = P.big ?? 1.25;   // (the head's scale)
  // the neck, thick, from the chest to the head
  fill(bandW([C, [(C[0] + hd[0]) / 2 + 0.03, (C[1] + hd[1]) / 2], [hd[0] + 0.05 * (regard ? -1 : 1), hd[1] + 0.03]], [0.24, 0.19, 0.15].map((w) => w * sl * (P.neckw ?? 1))).out, coat);   // (neckw k: the neck k as thick)
  if (P.shag && !guard) {                                            // (shag n: n locks down the chest's front, from under the jaw to the belly)
    const fr = smooth([[hd[0] + 0.01, hd[1] + 0.1], [C[0] - 0.08 * sl, C[1] - 0.02], [mid[0] - 0.06 * sl, mid[1] + 0.02]], 6), ns = Math.round(P.shag === true ? 7 : P.shag);
    for (let i = 0; i < ns; i++) { const t = i / Math.max(1, ns - 1), p = fr[Math.min(fr.length - 1, Math.round(t * (fr.length - 1)))];
      lock(p, 2.0 - 0.5 * t, 0.1 + 0.04 * Math.sin(Math.PI * t), 0.06); } }
  // the mane: locks from behind the head down the neck to the chest, each a flame curling back
  const nm = Math.round(P.mane ?? 11);
  if (nm > 0 && !guard) {
    const sd = regard ? -1 : 1, neck = [[hd[0] + sd * 0.08, hd[1] - 0.08], [hd[0] + sd * 0.14, hd[1] + 0.03], [C[0] + 0.08, C[1] - 0.02], [C[0] + 0.02, C[1] + 0.08]];
    const sp = smooth(neck, 6), at = (t) => sp[Math.min(sp.length - 1, Math.round(t * (sp.length - 1)))];
    for (let i = nm - 1; i >= 0; i--) { const t = i / Math.max(1, nm - 1), p = at(t), q = at(Math.min(1, t + 0.1)), a = Math.atan2(q[1] - p[1], q[0] - p[0]) - 1.1;
      const len = (0.13 + 0.06 * Math.sin(Math.PI * t)) * (P.manek ?? 1), w = 0.085 * (P.manek ?? 1) ** 0.6, tip = [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len], m = [p[0] + Math.cos(a + 0.7) * len * 0.75, p[1] + Math.sin(a + 0.7) * len * 0.75];
      fill([[p[0] - Math.sin(a) * w / 2, p[1] + Math.cos(a) * w / 2], ...quad(p, m, tip, 6).slice(1), [p[0] + Math.sin(a) * w / 2, p[1] - Math.cos(a) * w / 2]], coat); }
  }
  // the head: a profile (an ear, the skull and brow, the upper jaw, the lower jaw -- apart when open) or a full face in its
  // ring of locks; then its details: the tongue, teeth, the nose, the eye
  const [x, y] = hd, r = regard ? -1 : 1, Q = (u, v) => [x + r * u * K, y + v * K], details = [];
  if (guard && P.face) {                                             // (face: the full face drawn out -- a long face edged inside a ring of broad
    const F = (u, v) => [x + u * K, y + v * K];                      //  locks, brows over almond eyes, a broad nose, the jaws open, the tongue hanging: England's)
    for (let i = 0; i < 18; i++) { const a = i / 18 * 2 * Math.PI, p = F(Math.cos(a) * 0.055, Math.sin(a) * 0.075), tip = F(Math.cos(a + 0.35) * 0.15, Math.sin(a + 0.35) * 0.17), w = 0.07 * K;
      const bl = [p[0] - Math.sin(a) * w, p[1] + Math.cos(a) * w], br = [p[0] + Math.sin(a) * w, p[1] - Math.cos(a) * w], m = F(Math.cos(a + 0.12) * 0.12, Math.sin(a + 0.12) * 0.135);
      fill([bl, ...quad(bl, [m[0] - Math.sin(a) * w * 0.4, m[1] + Math.cos(a) * w * 0.4], tip, 6).slice(1), ...quad(tip, [m[0] + Math.sin(a) * w * 0.3, m[1] - Math.cos(a) * w * 0.3], br, 6).slice(1)], coat); }
    for (const s of [-1, 1]) fill([F(s * 0.04, -0.065), F(s * 0.085, -0.115), F(s * 0.09, -0.05)], coat);
    flush();
    fill(smooth([F(0, -0.085), F(0.06, -0.075), F(0.075, -0.02), F(0.055, 0.05), F(0.04, 0.1), F(0, 0.115), F(-0.04, 0.1), F(-0.055, 0.05), F(-0.075, -0.02), F(-0.06, -0.075), F(0, -0.085)], 4), coat);
    flush();
    for (const s of [-1, 1]) { ell(x + s * 0.03 * K, y - 0.025 * K, 0.019 * K, 0.011 * K, "#ffffff", s * 0.25, lw * 0.5); ell(x + s * 0.028 * K, y - 0.024 * K, 0.007 * K, 0.007 * K, ink, 0, 0);
      flush(); pen([F(s * 0.01, -0.04), F(s * 0.035, -0.05), F(s * 0.058, -0.04)], (lw || 0.008) * 0.9, ink); }
    fill([F(-0.022, 0.03), F(0.022, 0.03), F(0.008, 0.052), F(-0.008, 0.052)], ink, 0);
    pen([F(0, 0.052), F(0, 0.066)], (lw || 0.008) * 0.7, ink);
    if (!P.shut) { fill(arc(x, y + 0.08 * K, 0.026 * K, 0.014 * K, 0, 2 * Math.PI, 16), ink, 0);
      if (P.tongue) { flush(); fill([...quad(F(-0.013, 0.078), F(-0.01, 0.15), F(0, 0.175), 6), ...quad(F(0, 0.175), F(0.01, 0.15), F(0.013, 0.078), 6).slice(1)], tonguec, lw * 0.5); } }
    flush();
  } else if (guard) {
    const F = (u, v) => [x + u * K, y + v * K];
    for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * Math.PI, p = F(Math.cos(a) * 0.07, Math.sin(a) * 0.075), tip = F(Math.cos(a + 0.3) * 0.145, Math.sin(a + 0.3) * 0.15);
      fill([[p[0] - Math.sin(a) * 0.05 * K, p[1] + Math.cos(a) * 0.05 * K], ...quad(p, F(Math.cos(a + 0.05) * 0.13, Math.sin(a + 0.05) * 0.13), tip, 5).slice(1), [p[0] + Math.sin(a) * 0.05 * K, p[1] - Math.cos(a) * 0.05 * K]], coat); }
    for (const s of [-1, 1]) fill([F(s * 0.045, -0.06), F(s * 0.075, -0.105), F(s * 0.085, -0.05)], coat);
    fill(arc(x, y, 0.085 * K, 0.09 * K, 0, 2 * Math.PI, 28), coat);
    fill(arc(x, y + 0.04 * K, 0.045 * K, 0.035 * K, 0, 2 * Math.PI, 20), coat);
    flush();
    for (const s of [-1, 1]) { ell(x + s * 0.032 * K, y - 0.018 * K, 0.014 * K, 0.01 * K, "#ffffff", 0, lw * 0.5); ell(x + s * 0.032 * K, y - 0.018 * K, 0.006 * K, 0.006 * K, ink, 0, 0); }
    fill([F(-0.016, 0.018), F(0.016, 0.018), F(0, 0.034)], ink, 0);
    if (!P.shut) { fill([F(-0.025, 0.06), F(0.025, 0.06), F(0.012, 0.075), F(-0.012, 0.075)], ink, 0);
      if (P.tongue) fill(quad(F(-0.012, 0.068), F(0, 0.12), F(0.012, 0.068), 6), tonguec, lw * 0.5); }
    flush();
  } else {
    const open = !P.shut, g = open ? 0.04 : 0;
    fill([Q(0.03, -0.05), Q(0.075, -0.115), Q(0.09, -0.035)], coat);                                   // (the ear)
    fill([Q(0.09, 0.03), ...smooth([Q(0.09, -0.03), Q(0.03, -0.085), Q(-0.05, -0.08), Q(-0.1, -0.045), Q(-0.14, -0.02), Q(-0.15, 0.005)], 5),
      Q(-0.14, 0.025), Q(-0.08, 0.03), Q(-0.01, 0.035), Q(0.05, 0.06)], coat);                             // (the skull, the upper jaw)
    fill([Q(0.05, 0.06), Q(-0.01, 0.035 + g * 0.6), Q(-0.09, 0.035 + g), Q(-0.115, 0.05 + g), Q(-0.08, 0.075 + g * 0.7), Q(0.0, 0.09), Q(0.04, 0.08)], coat);   // (the lower jaw)
    flush();
    if (open && P.tongue) {                                          // (the tongue, curling out of the open jaws)
      fill([...quad(Q(-0.04, 0.04 + g / 2), Q(-0.14, 0.11), Q(-0.2, 0.0), 8), ...quad(Q(-0.2, 0.0), Q(-0.14, 0.06), Q(-0.04, 0.035 + g / 2), 8).slice(1)], tonguec, lw * 0.6);
      flush(); }
    if (open) for (const u of [-0.115, -0.085]) { fill([Q(u, 0.028), Q(u + 0.016, 0.028), Q(u + 0.008, 0.046)], "#ffffff", lw * 0.4); fill([Q(u + 0.01, 0.034 + g), Q(u + 0.024, 0.034 + g), Q(u + 0.017, 0.018 + g)], "#ffffff", lw * 0.4); }
    flush();
    ell(...Q(-0.145, -0.012), 0.012 * K, 0.01 * K, ink, 0, 0);
    ell(...Q(-0.045, -0.045), 0.017 * K, 0.011 * K, "#ffffff", 0, lw * 0.5); flush(); ell(...Q(-0.05, -0.045), 0.007 * K, 0.007 * K, ink, 0, 0);
    flush(); pen([Q(-0.075, -0.064), Q(-0.015, -0.073)], (lw || 0.008) * 0.9, ink);
  }
  // a crown on the head
  if (P.crown || P.crowned) { const [cx, cy] = guard ? [x, y - 0.13 * K] : Q(0.0, -0.11), w = 0.075 * K, cc = crownc;
    fill([[cx - w, cy + 0.03 * K], [cx + w, cy + 0.03 * K], [cx + w * 1.1, cy - 0.045 * K], [cx + w * 0.55, cy - 0.005 * K], [cx, cy - 0.06 * K], [cx - w * 0.55, cy - 0.005 * K], [cx - w * 1.1, cy - 0.045 * K]], cc);
    flush(); for (const u of [-1.1, 0, 1.1]) ell(cx + u * w, cy - (u ? 0.05 : 0.065) * K, 0.012 * K, 0.012 * K, cc, 0, lw * 0.6); flush(); }
  for (const L of S.legs.filter((L) => !L.far)) drawLeg(L);
  flush();
  // in the raised forepaw: a sword, an axe, a sceptre, an orb, a cross
  const up = S.legs.filter((L) => !L.far && !L.hind)[0], tipP = bandW(up.j, [0, 0, 0]).path, hp = tipP[tipP.length - 1];
  if (P.sword) { const a = [hp[0] + 0.06, hp[1] + 0.12], b = [hp[0] - 0.08, hp[1] - 0.32]; fill(band([a, b], 0.03, 0.012), "#e8e8e8");
    fill(band([[hp[0] - 0.05, hp[1] + 0.03], [hp[0] + 0.06, hp[1] + 0.06]], 0.022, 0.022), gear); }
  if (P.axe) { const a = [hp[0] + 0.1, hp[1] + 0.34], b = [hp[0] - 0.05, hp[1] - 0.16]; fill(band([a, b], 0.026, 0.026), gear);
    fill([[b[0] - 0.01, b[1] + 0.02], [b[0] - 0.12, b[1] - 0.02], [b[0] - 0.15, b[1] + 0.07], [b[0] - 0.1, b[1] + 0.14], [b[0] + 0.0, b[1] + 0.08]], "#e8e8e8"); }
  if (P.sceptre) { fill(band([[hp[0] + 0.05, hp[1] + 0.12], [hp[0] - 0.05, hp[1] - 0.22]], 0.022, 0.022), gear); ell(hp[0] - 0.055, hp[1] - 0.24, 0.025, 0.025, gear); }
  if (P.orb) { ell(hp[0] - 0.04, hp[1] - 0.05, 0.05, 0.05, gear); pen([[hp[0] - 0.04, hp[1] - 0.1], [hp[0] - 0.04, hp[1] - 0.16]], 0.016, gear); pen([[hp[0] - 0.065, hp[1] - 0.135], [hp[0] - 0.015, hp[1] - 0.135]], 0.016, gear); }
  if (P.cross) { fill(band([[hp[0] + 0.03, hp[1] + 0.12], [hp[0] - 0.05, hp[1] - 0.26]], 0.024, 0.024), gear); fill(band([[hp[0] - 0.11, hp[1] - 0.16], [hp[0] + 0.03, hp[1] - 0.12]], 0.024, 0.024), gear); }
  flush();
  return fitArt(o, place);
}
// ---- A BEAST of its parts (beast "pose": a four-legged animal size long, facing the fly; flip faces it the hoist): a
// body, a neck, a head, four legs, a tail -- the far legs darker. Colours: its coat, then its hooves, horns, mane (the
// coat darkened if none). The pose: horns, antlers, hump (a bison's, its head low), mane, long (a horse's neck and
// head), graze (head down), lie (legs folded), walk (legs apart), short (a dog's or a fox's snout, a bushy tail), ears,
// lion (a mane about the head in the second colour, the tail raised with a tuft).
function beast(pose, place, coat, dark) {
  const P = {}; for (const t of String(pose || "").trim().split(/\s+/)) if (t) P[t] = true;
  const o = [], stroke = (pts, w, col) => o.push({ stroke: col, width: w * place.h, d: lineD(place(pts)), join: "round", cap: "round" });
  const fill = (pts, col) => o.push({ fill: col, d: polyD(place(pts)) });
  const ell = (x, y, rx, ry, col, a = 0) => fill(arc(0, 0, rx, ry, 0, 2 * Math.PI, 28).map(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]), col);
  const far = darker(coat, 0.8), L = P.lie ? 0.08 : P.long ? 0.3 : 0.26, spread = P.walk ? 0.05 : 0;
  const leg = (x, d, col) => { if (P.lie) { stroke([[x, 0.1], [x + 0.1, 0.16]], 0.055, col); return; }
    stroke([[x, 0.05], [x + d * 0.6, 0.05 + L * 0.5], [x + d, 0.05 + L]], 0.05, col); fill([[x + d - 0.028, 0.04 + L], [x + d + 0.028, 0.04 + L], [x + d + 0.03, 0.07 + L], [x + d - 0.03, 0.07 + L]], dark); };
  const by = P.lie ? 0.1 : 0;
  // (the far legs, the tail, the body, the near legs)
  leg(-0.2, spread, far); leg(0.21, -spread, far);
  if (P.lion) { stroke([[-0.3, -0.04], [-0.42, -0.1], [-0.44, -0.26], [-0.38, -0.32]], 0.03, coat); ell(-0.37, -0.34, 0.035, 0.05, dark, 0.5); }
  else stroke(P.short ? [[-0.3, -0.04], [-0.42, 0.02], [-0.47, 0.1]] : [[-0.31, -0.06 + by], [-0.36, 0.04 + by], [-0.37, 0.16 + by]], P.short ? 0.07 : 0.025, P.short ? coat : dark);
  ell(-0.03, by, 0.3, P.long ? 0.13 : 0.15, coat);
  if (P.hump) ell(0.12, -0.1 + by, 0.17, 0.13, P.mane ? dark : coat);
  leg(-0.26, -spread, coat); leg(0.15, spread, coat);
  // (the neck and the head: up and forward, or low for a bison, down for grazing)
  const hx = P.hump ? 0.33 : P.long ? 0.36 : 0.33, hy = (P.graze ? 0.14 : P.hump ? 0.05 : P.long ? -0.24 : -0.15) + by;
  fill([[0.06, -0.13 + by], [0.22, -0.02 + by], [hx + 0.04, hy + 0.04], [hx - 0.04, hy - 0.05]], coat);
  if (P.lion) ell(hx + 0.02, hy + 0.02, 0.11, 0.12, dark);
  const ha = P.graze ? 1.2 : P.long ? 0.9 : P.hump ? 0.9 : 0.6, hl = P.long ? 0.15 : P.short ? 0.1 : 0.13;
  ell(hx + Math.cos(ha) * hl * 0.5, hy + Math.sin(ha) * hl * 0.5, hl * 0.62, P.long ? 0.05 : 0.06, coat, ha);
  if (P.mane && !P.hump) stroke([[0.15, -0.14 + by], [hx - 0.04, hy - 0.06]], 0.04, dark);
  if (P.ears || P.short) fill([[hx - 0.03, hy - 0.04], [hx - 0.02, hy - 0.11], [hx + 0.02, hy - 0.04]], coat);
  if (P.horns) for (const s of [-1, 1]) stroke([[hx + s * 0.01, hy - 0.04], [hx - 0.05 + s * 0.02, hy - 0.08], [hx - 0.02 + s * 0.04, hy - 0.13]], 0.022, dark);
  if (P.antlers) for (const s of [-1, 1]) { const b = [hx - 0.02 + s * 0.015, hy - 0.04];
    stroke([b, [b[0] - 0.03 + s * 0.04, b[1] - 0.14], [b[0] - 0.12 + s * 0.06, b[1] - 0.24]], 0.02, dark);
    for (const t of [0.4, 0.75]) { const q = [b[0] + (-0.12 + s * 0.06) * t, b[1] - 0.24 * t + 0.03]; stroke([q, [q[0] + 0.07, q[1] - 0.08]], 0.015, dark); } }
  ell(hx + Math.cos(ha) * hl * 0.3 + Math.sin(ha) * 0.025, hy + Math.sin(ha) * hl * 0.3 - Math.cos(ha) * 0.025, 0.012, 0.012, dark);
  return o;
}
// ---- A BIRD of its parts (bird "pose": size its span or length): spread (displayed, as on arms: wings up and out, the
// head turned to the fly -- left: to the hoist), perch (seen from the side, wings folded, on its feet), fly (from the side,
// wings raised), glide (a frigatebird's long bent wings, forked tail; left: to the hoist), dive. Colours: its body and wings, its head and tail (a bald eagle's white), its beak and feet. long: a
// long beak (a pelican, a heron), crest, low (the head bowed: a pelican feeding her young).
function bird(pose, place, body, head, beak) {
  const P = {}; for (const t of String(pose || "").trim().split(/\s+/)) if (t) P[t] = true;
  const o = [], fill = (pts, col) => o.push({ fill: col, d: polyD(place(pts)) });
  const stroke = (pts, w, col) => o.push({ stroke: col, width: w * place.h, d: lineD(place(pts)), join: "round", cap: "round" });
  const ell = (x, y, rx, ry, col, a = 0) => fill(arc(0, 0, rx, ry, 0, 2 * Math.PI, 28).map(([u, v]) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]), col);
  const wing = (s, up) => {                                          // (from the shoulder out to the tip, back along five fingers)
    const q = [[s * 0.07, -0.06], [s * 0.16, -0.16 * up], [s * 0.32, -0.3 * up], [s * 0.5, -0.36 * up]];
    for (let i = 0; i < 5; i++) { const t = i / 4; q.push([s * (0.5 - 0.3 * t + 0.03), -0.36 * up + 0.14 + 0.08 * t], [s * (0.47 - 0.3 * t - 0.02), -0.36 * up + 0.12 + 0.1 * t]); }
    q.push([s * 0.12, 0.08]); return q; };
  if (P.spread) {
    const d = P.left ? -1 : 1;
    fill([[-0.07, 0.14], [0.07, 0.14], [0.13, 0.36], [0.06, 0.33], [0, 0.37], [-0.06, 0.33], [-0.13, 0.36]], head);
    fill(wing(-1, 1), body); fill(wing(1, 1), body);
    for (const s of [-1, 1]) { stroke([[s * 0.04, 0.16], [s * 0.06, 0.25]], 0.03, beak); stroke([[s * 0.06, 0.25], [s * 0.1, 0.27]], 0.015, beak); stroke([[s * 0.06, 0.25], [s * 0.03, 0.28]], 0.015, beak); }
    ell(0, 0.03, 0.1, 0.17, body);
    fill([[-0.04, -0.12], [0.04, -0.12], [0.05, -0.05], [-0.05, -0.05]], head);
    if (P.low) {                                                    // (the head bowed to the breast, a long beak down along it)
      ell(d * 0.05, -0.13, 0.06, 0.055, head); fill([[d * 0.09, -0.15], [d * 0.04, 0.08], [d * 0.0, -0.1]], beak); ell(d * 0.07, -0.145, 0.009, 0.009, "#1a1a1a");
      return o;
    }
    ell(d * 0.015, -0.18, 0.065, 0.06, head);
    if (P.long) fill([[d * 0.05, -0.2], [d * 0.24, -0.15], [d * 0.05, -0.14]], beak);
    else fill([[d * 0.06, -0.2], [d * 0.13, -0.18], [d * 0.1, -0.15], [d * 0.06, -0.15]], beak);
    ell(d * 0.035, -0.195, 0.009, 0.009, "#1a1a1a");
    return o;
  }
  if (P.glide) {                                                    // (a frigatebird's: long narrow wings bent at the wrist, swept
    const m = P.left ? -1 : 1, F = (pts) => pts.map(([x, y]) => [m * x, y]);   //  back, a forked tail, a long hooked beak)
    fill(F([[0.02, -0.02], [0.12, -0.1], [0.44, -0.12], [0.2, -0.06], [0.1, 0.0]]), darker(body, 0.85));
    fill(F([[-0.16, 0.0], [-0.5, -0.04], [-0.22, 0.03], [-0.48, 0.07], [-0.15, 0.05]]), head === body ? darker(body, 0.9) : head);
    ell(0, 0.02, 0.2, 0.05, body, m * -0.08);
    fill(F([[0.07, 0.0], [-0.02, -0.12], [-0.22, -0.17], [-0.46, -0.24], [-0.14, -0.08], [-0.07, 0.03]]), body);
    ell(m * 0.21, -0.02, 0.05, 0.042, head);
    fill(F([[0.24, -0.04], [0.4, -0.02], [0.41, 0.01], [0.39, 0.0], [0.24, 0.0]]), beak);
    ell(m * 0.225, -0.03, 0.008, 0.008, "#1a1a1a");
    return o;
  }
  // (from the side, facing the fly: tail, legs, body, the far wing raised when flying, the near wing, the head)
  const lift = P.fly ? 1 : 0, low = P.low ? 1 : 0;
  fill([[-0.2, -0.02], [-0.42, 0.06 - lift * 0.06], [-0.4, 0.12 - lift * 0.04], [-0.18, 0.08]], head === body ? darker(body, 0.85) : head);
  if (!P.fly) for (const x of [-0.03, 0.04]) { stroke([[x, 0.1], [x, 0.25]], 0.022, beak); stroke([[x - 0.03, 0.26], [x + 0.05, 0.26]], 0.014, beak); }
  if (P.fly) fill([[-0.06, -0.06], [0.0, -0.3], [-0.16, -0.48], [-0.12, -0.3], [-0.12, -0.06]], darker(body, 0.8));
  ell(0, 0.02, 0.22, 0.11, body, P.fly ? 0 : -0.2);
  if (P.fly) fill([[0.02, -0.04], [0.1, -0.28], [0.0, -0.46], [-0.05, -0.28], [-0.08, -0.04]], body);
  else ell(-0.04, 0.02, 0.16, 0.07, darker(body, 0.85), -0.15);
  const hx = low ? 0.2 : 0.2, hy = low ? 0.02 : -0.14;
  fill([[0.1, -0.06], [0.18, -0.04], [hx + 0.02, hy + 0.04], [hx - 0.04, hy - 0.02]], head);
  ell(hx, hy, 0.065, 0.055, head);
  if (P.crest) fill([[hx - 0.05, hy - 0.03], [hx - 0.12, hy - 0.08], [hx - 0.03, hy - 0.06]], head);
  const bl = P.long ? 0.24 : 0.09, ba = low ? 1.1 : 0.15;
  fill([[hx + 0.04, hy - 0.02], [hx + 0.04 + Math.cos(ba) * bl, hy + Math.sin(ba) * bl], [hx + 0.03, hy + 0.025]], beak);
  if (P.long) fill([[hx + 0.04, hy + 0.02], [hx + 0.04 + Math.cos(ba) * bl * 0.85, hy + Math.sin(ba) * bl * 0.85 + 0.02], [hx + 0.05 + Math.cos(ba) * bl * 0.3, hy + Math.sin(ba) * bl * 0.3 + 0.06]], beak);
  ell(hx + 0.02, hy - 0.015, 0.01, 0.01, "#1a1a1a");
  return o;
}
// (cross: the four rays up, down and across at full length, the others that share of it -- the Marshall Islands' star)
function star(p, inner, cross) {
  const k = inner ?? (p <= 6 ? Math.cos(2 * Math.PI / p) / Math.cos(Math.PI / p) : 0.5), out = [];
  for (let i = 0; i < 2 * p; i++) { const a = -Math.PI / 2 + i * Math.PI / p, tip = cross != null && (i / 2) % (p / 4) !== 0 ? cross : 1;
    const r = i % 2 ? 0.5 * k : 0.5 * tip; out.push([r * Math.cos(a), r * Math.sin(a)]); }
  return out;
}
// ---- letters: each a few strokes on a grid 4 wide, 6 high (y down); ~ a stroke drawn as a curve through its points
// (x,y! a corner in it), o closed. Enough for a motto on a ribbon (the Dominican Republic's) -- not a typeface.
const GLYPHS = {
  A: "0,6 2,0 4,6|.7,4 3.3,4", B: "0,0 0,6|~0,0 2.6,0 3.7,1.5 2.6,3 0,3|~0,3 2.9,3 4,4.5 2.9,6 0,6", C: "~4,1 2.2,0 0,3 2.2,6 4,5",
  D: "0,0 0,6|~0,0 1.8,0 4,3 1.8,6 0,6", E: "4,0 0,0 0,6 4,6|0,3 3,3", F: "4,0 0,0 0,6|0,3 3,3", G: "~4,1 2.2,0 0,3 2.2,6 4,4.6|4,6 4,3.4 2.3,3.4",
  H: "0,0 0,6|4,0 4,6|0,3 4,3", I: "0,0 0,6", J: "~3,0 3,4.5 1.5,6 0,4.8", K: "0,0 0,6|4,0 0,3.6|1.3,2.6 4,6", L: "0,0 0,6 3.6,6",
  M: "0,6 0,0 2,4 4,0 4,6", N: "0,6 0,0 4,6 4,0", O: "~o2,0 4,3 2,6 0,3", P: "0,6 0,0|~0,0 2.7,0 4,1.6 2.7,3.2 0,3.2",
  Q: "~o2,0 4,3 2,6 0,3|2.6,4.6 4.2,6.2", R: "0,6 0,0|~0,0 2.7,0 4,1.6 2.7,3.2 0,3.2|2,3.2 4,6", S: "~4,.9 2,0 .2,1.5 2,3 3.8,4.5 2,6 0,5.1",
  T: "0,0 4,0|2,0 2,6", U: "~0,0 0,4.2 2,6 4,4.2 4,0", V: "0,0 2,6 4,0", W: "0,0 1,6 2,2 3,6 4,0", X: "0,0 4,6|4,0 0,6",
  Y: "0,0 2,3 4,0|2,3 2,6", Z: "0,0 4,0 0,6 4,6", "0": "~o2,0 4,3 2,6 0,3", "1": "1,1 2.5,0 2.5,6", "2": "~0,1.2 2,0 3.8,1.5 0,6!|0,6 4,6",
  "3": "~0,.6 2,0 3.6,1.4 1.6,2.8|~1.6,2.8 3.8,4.2 2,6 0,5.3", "4": "3,6 3,0 0,4.2 4,4.2", "5": "3.8,0 .4,0 0,2.8|~0,2.8 2.2,2.4 4,4.2 2,6 0,5.4",
  "6": "~3.6,.4 1.6,.6 0,4 2,6 4,4.4 2,2.8 0,4", "7": "0,0 4,0 1.4,6", "8": "~o2,0 3.4,1.5 2,3 .6,1.5|~o2,3 4,4.5 2,6 0,4.5", "9": "~.4,5.6 2.4,5.4 4,2 2,0 0,1.6 2,3.2 4,2",
  ".": "2,5.8 2,6", "-": ".6,3.4 3.4,3.4", "'": "2,0 1.6,1.6", ",": "2,5.4 1.3,7",
};
const GLYPH = {};                                                   // (each letter's strokes as points, and its width)
for (const [k, v] of Object.entries(GLYPHS)) { let x1 = 0;
  const strokes = v.split("|").map((t) => { const smooth = t[0] === "~", closed = smooth && t[1] === "o";
    const pts = t.replace(/^~o?/, "").split(" ").map((q) => { const c = q.endsWith("!"), [x, y] = q.replace("!", "").split(",").map(Number); x1 = Math.max(x1, x); return c ? [x, y, true] : [x, y]; });
    return { smooth, closed, pts }; });
  GLYPH[k] = { strokes, w: x1 }; }
// a line bent round a circle of radius r through (cx, cy) -- r > 0 bowed up (its middle highest), r < 0 down, 0 straight:
// (u along it, v up from it) to the field, by `place`'s turn and flips
function bender(r, cx, cy, place) {
  const P = (x, y) => place([[(x - cx) / place.w, (y - cy) / place.h]])[0];
  if (!r) return (u, v) => P(cx + u, cy - v);
  return (u, v) => { const a = u / Math.abs(r), k = Math.abs(r) + (r > 0 ? v : -v);
    return r > 0 ? P(cx + k * Math.sin(a), cy + r - k * Math.cos(a)) : P(cx + k * Math.sin(a), cy - Math.abs(r) + k * Math.cos(a)); };
}
// words as stroke path data: letters H high, their middles on the line (bent by r), centred on (cx, cy); squeezed to fit `fit`
function words(text, H, r, cx, cy, place, fit, gap = 1.5) {   // (gap: between letters, in sixths of their height: `space`)
  const s = H / 6, chars = [...text.normalize("NFD")], lay = [];
  let x = 0;
  for (let i = 0; i < chars.length; i++) { const c = chars[i].toUpperCase();
    if (c === " ") { x += 3; continue; }
    if (/[\u0300-\u036f]/.test(c)) { if (lay.length) lay[lay.length - 1].mark = c; continue; }
    const g = GLYPH[c] || GLYPH["-"]; lay.push({ g, x }); x += g.w + gap; }
  const total = Math.max(0, x - gap), k = fit && total * s > fit ? fit / (total * s) : 1, bend = bender(r, cx, cy, place);
  const at = (u, v) => bend((u - total / 2) * s * k, (3 - v) * s);
  let d = "";
  for (const { g, x: x0, mark } of lay) {
    for (const st of g.strokes) { const q = st.pts.map(([u, v, c]) => [...at(x0 + u, v), c]);
      d += st.smooth ? curveD(q, st.closed) : lineD(q); }
    const m = g.w / 2 + x0;
    if (mark === "\u0301") d += lineD([at(m - 0.4, -0.7), at(m + 0.8, -2)]);
    else if (mark === "\u0300") d += lineD([at(m + 0.4, -0.7), at(m - 0.8, -2)]);
    else if (mark === "\u0308") d += lineD([at(m - 1, -1.2), at(m - 1, -1)]) + lineD([at(m + 1, -1.2), at(m + 1, -1)]);
    else if (mark === "\u0303") d += curveD([at(m - 1.5, -1), at(m - 0.5, -1.7), at(m + 0.5, -1), at(m + 1.5, -1.7)], false);
  }
  return d;
}

// where n stars go: a ring (r: its radius, of the height), a row or line (from x,y to x,y, else spread round `at`), an
// arc (r, span degrees, over the top), or a grid r,c (every other place of r rows and c columns: the US 9,11)
function starPlaces(n, m, R, cx, cy, sh) {
  const out = [];
  if (m.grid) {
    const [rows, cols] = m.grid, mx = sh * 0.9, my = sh * 0.75;
    for (let i = 0; i < rows && out.length < n; i++) for (let j = 0; j < cols && out.length < n; j++)
      if ((i + j) % 2 === 0) out.push([R.x + mx + j * (R.w - 2 * mx) / Math.max(1, cols - 1), R.y + my + i * (R.h - 2 * my) / Math.max(1, rows - 1)]);
    return out;
  }
  if (m.from || m.to || m.row) {
    const a = m.from ? [R.x + m.from[0] * R.w, R.y + m.from[1] * R.h] : [cx - (n - 1) * sh * 0.75, cy];
    const b = m.to ? [R.x + m.to[0] * R.w, R.y + m.to[1] * R.h] : [cx + (n - 1) * sh * 0.75, cy];
    for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    return out;
  }
  const r = (m.r ?? 0.33) * R.h;
  if (m.arc) {                                                    // (centred at the top; tilt: turned that many degrees clockwise)
    const span = (m.span ?? 180) * Math.PI / 180;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (m.tilt ?? 0) * Math.PI / 180 - span / 2 + span * (n === 1 ? 0.5 : i / (n - 1)); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out;
  }
  for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}

// ---- output ------------------------------------------------------------------------------------------------------
let clipN = 0;
function toSvg(ops, W, H, opts = {}) {
  const defs = [], body = [];
  const walk = (list) => list.map((o) => {
    if (o.clip) { const id = `fc${++clipN}`; defs.push(`<clipPath id="${id}"><path d="${o.clip}"/></clipPath>`); return `<g clip-path="url(#${id})">${walk(o.ops)}</g>`; }
    if (o.turn) return `<g transform="translate(${f2(o.cx)} ${f2(o.cy)}) rotate(${f2(o.rot)}) scale(${o.sx} ${o.sy}) translate(${f2(-o.cx)} ${f2(-o.cy)})">${walk(o.ops)}</g>`;
    if (o.fill) return `<path d="${o.d}" fill="${o.fill}"${o.eo ? ' fill-rule="evenodd"' : ""}/>`;
    return `<path d="${o.d}" fill="none" stroke="${o.stroke}" stroke-width="${f2(o.width)}"${o.join ? ` stroke-linejoin="${o.join}"` : ""}${o.cap ? ` stroke-linecap="${o.cap}"` : ""}/>`;
  }).join("");
  body.push(walk(ops));
  const w = opts.width ?? (opts.height ? opts.height * W / H : W), h = opts.height ?? (opts.width ? opts.width * H / W : H);
  const title = opts.title ? `<title>${String(opts.title).replace(/[<&]/g, (c) => c === "<" ? "&lt;" : "&amp;")}</title>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f2(W)} ${f2(H)}" width="${f2(w)}" height="${f2(h)}"${opts.cls ? ` class="${opts.cls}"` : ""}>${title}<defs>${defs.join("")}</defs>${body.join("")}</svg>`;
}
function toCanvas(ctx, ops) {
  for (const o of ops) {
    if (o.clip) { ctx.save(); ctx.clip(new Path2D(o.clip)); toCanvas(ctx, o.ops); ctx.restore(); }
    else if (o.turn) { ctx.save(); ctx.translate(o.cx, o.cy); ctx.rotate(o.rot * Math.PI / 180); ctx.scale(o.sx, o.sy); ctx.translate(-o.cx, -o.cy); toCanvas(ctx, o.ops); ctx.restore(); }
    else if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(new Path2D(o.d), o.eo ? "evenodd" : "nonzero"); }
    else { ctx.strokeStyle = o.stroke; ctx.lineWidth = o.width; ctx.lineJoin = o.join || "miter"; ctx.lineCap = o.cap || "butt"; ctx.stroke(new Path2D(o.d)); }
  }
}
const UNIT = 100;                                                   // (a flag is drawn 100 units high; svg scales it)
function frame(def, opts) {                                         // (its outline: a thin line round a flag, so white shows on white)
  if (opts.outline === false || def.motif) return [];
  return [{ stroke: opts.outline || "#00000040", width: UNIT * 0.012, d: outlineD(def.shape, 0, 0, UNIT / def.ratio, UNIT, def.cut) }];
}

// ---- a library: the definitions file -----------------------------------------------------------------------------
// `CODE Name: definition` a line (the name optional: `FR France: blue | white | red`); a line starting with a space goes
// on with the one before; # and a space start a comment
const MAX_DEF = 5000;                                              // (a definition longer than this is reported: traced emblems kept rough)
function library(text = "") {
  const defs = new Map(), src = new Map(), names = new Map(), errors = [], gaps = [], cache = new Map();
  const lines = text.split("\n"), rows = [];
  lines.forEach((l, i) => {
    const s = l.replace(/^\s*#.*$|\s#(\s.*)?$/, "").trimEnd();      // (# and a space: a comment; #ff0000 a colour)
    if (!s.trim()) return;
    if (/^\s/.test(s) && rows.length) rows[rows.length - 1].text += " " + s.trim();
    else rows.push({ text: s, line: i + 1 });
  });
  const colours = new Set();                                      // (the colour lines first: the definitions name them)
  for (const r of rows) { const c = COLOR_LINE.exec(r.text.trim()); if (!c) continue; r.colour = true;
    if (colours.has(c[1])) errors.push({ line: r.line, code: c[1], msg: "a colour named twice (the last counts)" });
    colours.add(c[1]); COLORS[c[1].toLowerCase()] = c[2].toLowerCase(); }
  for (const r of rows) {
    if (r.colour) continue;
    const m = /^\s*([\w.-]+)(?:\s+([^:]*?))?\s*:\s*(.*)$/.exec(r.text);
    if (!m) { errors.push({ line: r.line, msg: "not `CODE Name: definition`" }); continue; }
    if (defs.has(m[1]) || src.has(m[1])) errors.push({ line: r.line, code: m[1], msg: "defined twice (the last counts)" });
    if (m[2]) names.set(m[1], m[2]);
    src.set(m[1], m[3]);
    if (m[3] === "-") { gaps.push(m[1]); continue; }                // (`-`: no flag shown, e.g. a gap in a state's history)
    if (m[3].length > MAX_DEF) errors.push({ line: r.line, code: m[1], msg: `${m[3].length} characters: more than ${MAX_DEF} (simplify it, or build it of parts)` });
    try { defs.set(m[1], parse(m[3])); } catch (e) { errors.push({ line: r.line, code: m[1], msg: e.message }); }
  }
  const lib = {
    codes: [...defs.keys()], gaps, errors, names,
    def: (code) => defs.get(code),
    source: (code) => src.get(code),
    has: (code) => defs.has(code),
    ratio: (code) => { const d = get(code); return d.ratio; },
    shape: (code) => get(code).shape,
    motif: (code) => !!get(code).motif,                           // (charges alone: drawn on nothing)
    svg: (code, opts = {}) => render(get(code), opts),
    draw: (ctx, code, x, y, w, h, opts = {}) => paint(ctx, get(code), x, y, w, h, opts),
    image(code, height, opts = {}) {                                // a canvas of it, for drawImage (kept by code and size)
      const key = `${code}|${height}|${opts.outline}`;
      if (cache.has(key)) return cache.get(key);
      const d = get(code), dpr = opts.dpr || (typeof devicePixelRatio === "number" ? devicePixelRatio : 1);
      const cv = document.createElement("canvas"), w = height / d.ratio;
      cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(height * dpr);
      const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); paint(ctx, d, 0, 0, w, height, opts);
      cv.cssWidth = w; cv.cssHeight = height;
      cache.set(key, cv); return cv;
    },
  };
  function get(code) {
    if (typeof code !== "string") return code;
    const d = defs.get(code); if (!d) throw new FlagError(`no flag "${code}"`); return d;
  }
  function render(d, opts) { const W = UNIT / d.ratio; return toSvg([...compile(d, lib, 0, 0, W, UNIT), ...frame(d, opts)], W, UNIT, opts); }
  function paint(ctx, d, x, y, w, h, opts) {
    if (w == null) w = h / d.ratio; if (h == null) h = w * d.ratio;
    ctx.save(); ctx.translate(x, y); ctx.scale(w / (UNIT / d.ratio), h / UNIT);
    toCanvas(ctx, [...compile(d, lib, 0, 0, UNIT / d.ratio, UNIT), ...frame(d, opts)]);
    ctx.restore();
  }
  lib.render = render; lib.paint = paint;
  return lib;
}

// one definition alone (it may name others of `lib`)
const Flags = {
  COLORS, FlagError, parse, library, isArms: (shape) => ARMS.has(shape),
  FILES: ["colors", "components", "crowns", "countries", "dependencies", "states", "unions", "arms"],
  CROWN_WORDS, LION_WORDS, EAGLE_WORDS,                            // (the crown language: [word, sample, what it does])   // (data/flags/NAME.txt, joined in this order)
  charges: Object.keys(CHARGES), divisions: [...DIVISIONS],
  svg: (text, opts = {}, lib = library()) => lib.render(parse(text), opts),
  draw: (ctx, text, x, y, w, h, opts = {}, lib = library()) => lib.paint(ctx, parse(text), x, y, w, h, opts),
};
root.Flags = Flags;
if (typeof module === "object" && module.exports) module.exports = Flags;
})(typeof self !== "undefined" ? self : this);
