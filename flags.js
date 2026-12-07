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
//   modifier := at x,y | size s | size w,h | w s | n k | rot deg | points k | r s | span deg | t s | from x,y | to x,y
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
const MODS_NUM = new Set(["size", "w", "n", "rot", "points", "r", "span", "t", "inner", "k", "d", "turn", "tilt", "repeat", "cross", "edge", "big", "small", "space", "out", "back", "hole"]);
const MODS_PAIR = new Set(["at", "from", "to", "grid", "by", "aim"]);
const WORDS = new Set(["text", "ribbon", "figure", "beast", "bird", "crown", "crux", "tree", "ship", "wreath", "eagle", "castle", "helm", "anchor", "vine", "spray"]);   // (the charges that take "words"; a figure or beast its pose)
const OPTIONAL_WORDS = new Set(["anchor", "helm", "vine", "spray"]);                     // (these take words if given: a plain anchor)
const MODS_FLAG = new Set(["ring", "row", "arc", "flip", "flipv", "outline", "smooth", "mirror", "grain", "taper", "oval", "blunt", "radial"]);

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
           if (shape === "iberian") cut = 0;
           if ((shape === "slant" || shape === "iberian") && peek().t === "num" && peek(1).t !== ":") cut = num();   // ([slant 0.73]: where the cut fly meets the foot, of the width; [iberian 0.25]: the foot a half ellipse that deep, of the height)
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
const darker = (c, k = 0.6) => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c;   // (a colour's shade: a beast's far legs, its hooves)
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
  if (shape === "french") return `M${f2(x)} ${f2(y)}H${f2(x + w)}V${f2(y + h * 0.8)}Q${f2(x + w)} ${f2(y + h * 0.9)} ${f2(x + w * 0.64)} ${f2(y + h * 0.91)}` +   // (square, a point at the foot)
                                 `Q${f2(x + w * 0.54)} ${f2(y + h * 0.92)} ${f2(x + w / 2)} ${f2(y + h)}Q${f2(x + w * 0.46)} ${f2(y + h * 0.92)} ${f2(x + w * 0.36)} ${f2(y + h * 0.91)}` +
                                 `Q${f2(x)} ${f2(y + h * 0.9)} ${f2(x)} ${f2(y + h * 0.8)}Z`;
  if (shape === "round") return polyD(arc(x + w / 2, y + h / 2, w / 2, h / 2, 0, 2 * Math.PI, 48));
  if (shape === "sling") return `M${f2(x + w / 2)} ${f2(y)}C${f2(x + w * 0.8)} ${f2(y + h * 0.12)} ${f2(x + w)} ${f2(y + h * 0.3)} ${f2(x + w)} ${f2(y + h * 0.52)}` +   // (a sling stone, pointed at both ends: Guam's seal)
                               `C${f2(x + w)} ${f2(y + h * 0.74)} ${f2(x + w * 0.78)} ${f2(y + h * 0.9)} ${f2(x + w / 2)} ${f2(y + h)}C${f2(x + w * 0.22)} ${f2(y + h * 0.9)} ${f2(x)} ${f2(y + h * 0.74)} ${f2(x)} ${f2(y + h * 0.52)}` +
                               `C${f2(x)} ${f2(y + h * 0.3)} ${f2(x + w * 0.2)} ${f2(y + h * 0.12)} ${f2(x + w / 2)} ${f2(y)}Z`;
  if (shape === "burgee") return polyD([[x, y], [x + w, y + h * 3 / 16], [x + w * 10 / 13, y + h / 2], [x + w, y + h * 13 / 16], [x, y + h]]);   // (swallow-tailed: Ohio's)
  if (shape === "pennant") return polyD([[x, y], [x + w, y + h * 0.45], [x + w * 0.38, y + h * 0.45], [x + w, y + h], [x, y + h]]);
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
  square: { size: 0.5 }, diamond: { size: [0.86, 0.8] }, sun: { size: 0.5 }, wheel: { size: 0.5 }, taegeuk: { size: 0.5 },
  triangle: { size: 0.5 }, poly: {}, line: { w: 0.02 }, quills: { w: 0.03 }, branch: { size: 0.08, w: 0.012 }, steps: {}, text: { size: 0.1 }, ribbon: { size: [0.6, 0.08] }, script: { size: [0.55, 0.22] }, triskele: { size: 0.7 }, trigram: { size: 0.25 }, figure: { size: 0.8 }, beast: { size: 0.6 }, bird: { size: 0.6 }, crown: { size: 0.3 }, tree: { size: 0.6 }, ship: { size: 0.6 }, wreath: { size: 0.6 }, eagle: { size: 0.6 }, castle: { size: 0.6 }, helm: { size: 0.6 }, anchor: { size: 0.3 }, vine: { size: 0.3 }, spray: { size: 0.15 }, crux: { size: 0.6667 }, strings: { w: 0.01 }, arch: { size: [0.8, 0.4] }, volute: { size: 0.1, w: 0.008 },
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
      case "ring": return [{ stroke: c0, width: m.w != null ? lw : sh * 0.12, d: polyD(place(arc(0, 0, 0.5, 0.5, 0, 2 * Math.PI, 64))) }];   // (size w,h an ellipse; rot turns it)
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
          for (let i = 0; i <= 16; i++) { const s = i <= 8 ? i / 8 : (16 - i) / 8, e = (i <= 8 ? 1 : -1) * W / 2 * Math.sin(Math.PI * s);
            o.push([x0 + s * L * Math.cos(g) - e * Math.sin(g), y0 + s * L * Math.sin(g) + e * Math.cos(g)]); }
          return o; };
        for (let i = 0; i < n; i++) { const t = n > 1 ? 0.12 + 0.76 * i / (n - 1) : 0.5, p = at_(t), g = dir(t);
          leaves.push(leaf(p, g - off), leaf(p, g + off)); }
        leaves.push(leaf(b, dir(1)));
        return [{ stroke: c0, width: lw, d: lineD(Array.from({ length: 49 }, (_, i) => at_(i / 48))) }, fillP(leaves)];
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
          const rd = rin * 0.82, r0 = rd * 1.16, wd = Math.PI * r0 / n * 0.72, q = [];   //  times round, clear of the disc: Kazakhstan)
          const k = [[r0, -wd], [r0 + (r - r0) * 0.62, -wd], [r, 0], [r0 + (r - r0) * 0.62, wd], [r0, wd]];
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
      fill([...lc, [-0.055, 0.52]].map(([x, y]) => [sx * x, y]), capc);
      if (P.hatched) for (let x = -0.08; x > -0.38; x -= 0.032) o.push({ w: 0, col: metal, pts: [[x, lineY(x) + 0.02], [x - 0.015, lineY(x - 0.015) + 0.02], [x - 0.015, 0.52], [x, 0.52]].map(([u, v]) => [sx * u, v]) });   // (no rim: they'd drown in it)
      pen(lc.map(([x, y]) => [sx * x, y]), 0.028, metal);
      const out = curvePts(L([[-45, 262], [-200, 260], [-330, 272], [-410, 320], [-445, 420], [-438, 500]]), false, 20);
      const len = [0]; for (let i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
      for (let j = 0; j < 12; j++) { const g = len[len.length - 1] * j / 11; let i = 1; while (i < out.length - 1 && len[i] < g) i++; ball(sx * out[i][0], out[i][1], 0.02, metal); } }
    // (the middle arch: two bars, pearls between)
    fill(L([[-55, 300], [55, 300], [45, 520], [-45, 520]]), capc);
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
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; if (!t) continue; if (/^-?[\d.]+$/.test(toks[i + 1] ?? "")) P[t] = +toks[++i]; else P[t] = true; }
  return P;
}
function fitArt(o, place) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of o) for (const [x, y] of q.pts) { x0 = Math.min(x0, x - q.w / 2); x1 = Math.max(x1, x + q.w / 2); y0 = Math.min(y0, y - q.w / 2); y1 = Math.max(y1, y + q.w / 2); }
  const k = 1 / Math.max(x1 - x0, y1 - y0), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, fit = (pts) => place(pts.map(([x, y]) => [(x - mx) * k, (y - my) * k]));
  return o.map((q) => q.w === 0 ? { fill: q.col, d: polyD(fit(q.pts)) }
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
// ---- AN EAGLE as on arms (eagle "words": size its span or height, the larger): displayed -- the body upright, the
// wings spread each side, the head turned to the hoist (fly: to the fly). Wings: up (raised, the tips over the head, the
// default), out (half raised, a seal's eagle), down (lowered); lift n: degrees. feathers n: the long quills a wing,
// rows n: rows of short feathers along each wing, tail n: its feathers, fan: their spread in degrees. heads 2: a
// two-headed eagle; crown: a crown over the head (crowns: over each), tongue: red tongues out; bald: the head in the
// third colour. In its claws: olive (a branch, to the hoist), sword, sceptre, club (a war club); arrows n (to the fly),
// orb, whisk; swap: hands changed. shield: a plain shield on the breast, us: the United States' shield; plain: no
// edges drawn. Colours: body and wings, beak and feet (gold), the head, the olive's leaves, what it holds, the tongue.
function eagle(pose, place, body, gilt, headc, leafc, gear, tonguec) {
  const P = poseWords(pose), o = [], line = darker(body, 0.55), lw = P.plain ? 0 : 0.008;
  const fill = (pts, col, edge = lw) => { o.push({ pts, col, w: 0 }); if (edge) o.push({ pts, col: col === body ? line : darker(col, 0.6), w: edge, ring: true }); };
  const pen = (pts, w, col) => o.push({ pts, col, w });
  const ell = (x, y, rx, ry, col, edge) => fill(arc(x, y, rx, ry, 0, 2 * Math.PI, 24), col, edge);
  const quill = (a, ang, len, w) => {                                 // (a long feather from a, its end rounded)
    const b = [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len], m = [(a[0] + b[0]) / 2 + Math.cos(ang + 1.57) * len * 0.06, (a[1] + b[1]) / 2 + Math.sin(ang + 1.57) * len * 0.06];
    const s = band(quad(a, m, b, 8), w, w * 0.8), tip = arc(b[0], b[1], w * 0.4, w * 0.4, ang - Math.PI / 2, ang + Math.PI / 2, 8);
    return [...s.slice(0, 9), ...tip, ...s.slice(9)]; };
  const d = P.fly ? 1 : -1, heads = P.heads === 2 ? [-1, 1] : [d], hc = P.bald ? (headc || "#ffffff") : body;
  const lift = (P.lift ?? (P.down ? -20 : P.out ? 36 : 58)) * Math.PI / 180, nf = Math.round(P.feathers ?? 8), rows = Math.round(P.rows ?? 2);
  // the tail, fanned under the body
  const nt = Math.round(P.tail ?? 7), fan = (P.fan ?? 64) * Math.PI / 180;
  for (let i = 0; i < nt; i++) { const a = Math.PI / 2 + (nt === 1 ? 0 : (i / (nt - 1) - 0.5) * fan); fill(quill([0, 0.14], a, 0.26, 0.07), body); }
  // the wings: a backing, the long quills hung from the arm (fanned from down by the body to along the arm at the
  // tip), then rows of short feathers over the arm
  for (const s of [-1, 1]) {
    const S = [s * 0.09, -0.06], R = 0.42, Wr = [S[0] + s * Math.cos(lift) * R, S[1] - Math.sin(lift) * R], M = [S[0] + s * R * 0.5, S[1] - Math.sin(lift) * R * 0.3 - 0.08];
    const arm = quad(S, M, Wr, 12), at = (t) => arm[Math.round(t * 12)], qs = [];
    for (let i = 0; i < nf; i++) { const u = i / Math.max(1, nf - 1), base = at(0.22 + 0.78 * u), dirA = -Math.PI / 2 - 0.35 + (lift + Math.PI / 2 + 0.05) * u ** 1.1;
      qs.push([base, s > 0 ? -dirA : Math.PI + dirA, 0.2 + 0.12 * u]); }
    fill([S, ...arm, ...qs.slice().reverse().map(([b, a, l]) => [b[0] + Math.cos(a) * l * 0.9, b[1] + Math.sin(a) * l * 0.9]), [s * 0.08, 0.1]], body, 0);
    for (let i = nf - 1; i >= 0; i--) fill(quill(...qs[i], 0.075), body);   // (the outer quills first, the inner over them)
    fill(band(arm, 0.12, 0.07), body);
    for (let r = rows - 1; r >= 0; r--) for (let j = 6; j >= 0; j--) { const t = 0.08 + 0.12 * j - 0.04 * r; if (t > 0.92 - 0.12 * r) continue;
      const [x, y] = at(Math.max(0, t)); fill(arc(x + s * 0.01 * r, y + 0.035 + r * 0.05, 0.045, 0.05, 0, Math.PI, 10), body); }
  }
  // legs: feathered thighs, gold shanks, talons; then what the claws hold
  const holdL = P.swap ? 1 : -1, feet = {};
  for (const s of [-1, 1]) { const k = [s * 0.15, 0.27], f = [s * 0.19, 0.31];
    ell(s * 0.09, 0.16, 0.07, 0.085, body); pen([[s * 0.11, 0.21], k], 0.035, gilt);
    for (const a of [-0.6, 0, 0.6, 2.6]) { const t = [f[0] + s * Math.cos(a) * 0.06, f[1] + Math.sin(a) * 0.04 + 0.01]; pen(quad(k, [(k[0] + t[0]) / 2, (k[1] + t[1]) / 2 - 0.015], t, 4), 0.02, gilt); }
    feet[s] = f; }
  const L = feet[holdL], Rf = feet[-holdL], sL = holdL, sR = -holdL;
  if (P.olive) { const tip = [L[0] + sL * 0.26, L[1] - 0.12], st = quad([L[0] - sL * 0.03, L[1] - 0.04], [L[0] + sL * 0.12, L[1] + 0.02], tip, 12);
    pen(st, 0.016, darker(leafc, 0.7));
    for (let i = 2; i <= 12; i++) { const [x, y] = st[i], up = i % 2 ? -1 : 1, a = Math.atan2(tip[1] - L[1], tip[0] - L[0]) + up * 1.0;
      fill(quill([x, y], a, 0.085, 0.035), leafc, lw / 2); }
    for (const i of [5, 9]) ell(st[i][0], st[i][1] + 0.02, 0.012, 0.014, darker(leafc, 0.6), 0); }
  if (P.sword) { const a = [L[0] - sL * 0.02, L[1] + 0.03], b = [L[0] + sL * 0.06, L[1] - 0.36]; fill(band([a, b], 0.03, 0.012), "#d8d8d8");
    pen([[L[0] - sL * 0.05, L[1] - 0.02], [L[0] + sL * 0.05, L[1] - 0.005]], 0.018, gear); }
  if (P.sceptre) { pen([[L[0] - sL * 0.02, L[1] + 0.1], [L[0] + sL * 0.05, L[1] - 0.3]], 0.018, gear); ell(L[0] + sL * 0.052, L[1] - 0.31, 0.022, 0.022, gear); }
  if (P.club) fill(band([[L[0] - sL * 0.03, L[1] + 0.06], [L[0] + sL * 0.06, L[1] - 0.1], [L[0] + sL * 0.13, L[1] - 0.28]], 0.025, 0.07), gear);
  if (P.arrows) { const n = Math.round(P.arrows === true ? 3 : P.arrows);
    for (let i = 0; i < n; i++) { const a = -Math.PI * (0.3 + (i - (n - 1) / 2) * 0.035), dx = Math.cos(a) * sR, dy = Math.sin(a), off = (i - (n - 1) / 2) * 0.035;
      const c = [Rf[0] - dy * off * sR, Rf[1] + dx * off * sR], b0 = [c[0] - dx * 0.14, c[1] - dy * 0.14], b1 = [c[0] + dx * 0.26, c[1] + dy * 0.26]; pen([b0, b1], 0.018, gear);
      fill([[b1[0] + dx * 0.08, b1[1] + dy * 0.08], [b1[0] - dy * 0.035, b1[1] + dx * 0.035], [b1[0] + dy * 0.035, b1[1] - dx * 0.035]], gear, 0);
      for (const q of [-1, 1]) pen([[b0[0] + dx * 0.04, b0[1] + dy * 0.04], [b0[0] - q * dy * 0.04 - dx * 0.02, b0[1] + q * dx * 0.04 - dy * 0.02]], 0.014, gear); } }
  if (P.orb) { ell(Rf[0] + sR * 0.03, Rf[1] + 0.02, 0.045, 0.045, gear); pen([[Rf[0] + sR * 0.03, Rf[1] - 0.025], [Rf[0] + sR * 0.03, Rf[1] - 0.08]], 0.012, gear); pen([[Rf[0] + sR * 0.005, Rf[1] - 0.06], [Rf[0] + sR * 0.055, Rf[1] - 0.06]], 0.012, gear); }
  if (P.whisk) { const top = [Rf[0] + sR * 0.06, Rf[1] - 0.2]; pen([[Rf[0] - sR * 0.01, Rf[1] + 0.06], top], 0.016, gear);
    for (let i = -2; i <= 2; i++) pen(quad(top, [top[0] + sR * 0.04 + i * 0.012, top[1] - 0.04], [top[0] + sR * 0.1 + i * 0.02, top[1] + 0.04], 5), 0.008, gear); }
  // body, breast shield, necks, heads
  fill([[-0.1, -0.1], [0.1, -0.1], [0.12, 0.05], [0.07, 0.2], [-0.07, 0.2], [-0.12, 0.05]], body);
  if (P.shield || P.us) { const x0 = -0.135, x1 = 0.135, y0 = -0.13, yc = -0.04, bot = (x) => 0.12 + 0.11 * Math.cos(x / x1 * Math.PI / 2) ** 0.7;
    const outline = [[x0, y0], [x1, y0], ...Array.from({ length: 13 }, (_, i) => { const x = x1 - (x1 - x0) * i / 12; return [x, bot(x)]; })];
    fill(outline, P.us ? "#ffffff" : "#ffffff", lw);
    if (P.us) { fill([[x0, y0], [x1, y0], [x1, yc], [x0, yc]], "#1f3a93", 0);
      for (let i = 0; i < 6; i++) { const a = x0 + (x1 - x0) * (2 * i + 1) / 13, b = x0 + (x1 - x0) * (2 * i + 2) / 13; fill([[a, yc], [b, yc], [b, bot(b)], [a, bot(a)]], "#c8102e", 0); }
      o.push({ pts: outline, col: darker(gilt, 0.7), w: 0.008, ring: true }); } }
  for (const h of heads) { const hx = h * (heads.length > 1 ? 0.11 : 0.04), hy = -0.27;
    fill(band(quad([h * 0.02, -0.08], [h * 0.02, -0.18], [hx, hy], 6), 0.14, 0.1), P.bald ? hc : body);
    ell(hx, hy, 0.07, 0.06, hc);
    fill([[hx + h * 0.04, hy - 0.025], [hx + h * 0.1, hy - 0.018], [hx + h * 0.125, hy + 0.01], [hx + h * 0.11, hy + 0.035], [hx + h * 0.1, hy + 0.012], [hx + h * 0.045, hy + 0.02]], gilt);
    if (P.tongue) pen(quad([hx + h * 0.1, hy + 0.015], [hx + h * 0.14, hy + 0.02], [hx + h * 0.16, hy - 0.005], 5), 0.012, tonguec);
    ell(hx + h * 0.02, hy - 0.012, 0.011, 0.011, "#1a1a1a", 0);
    if (P.crowns || (P.crown && heads.length === 1)) { const cy = hy - 0.065;
      fill([[hx - 0.05, cy + 0.02], [hx + 0.05, cy + 0.02], [hx + 0.055, cy - 0.03], [hx + 0.025, cy - 0.005], [hx, cy - 0.045], [hx - 0.025, cy - 0.005], [hx - 0.055, cy - 0.03]], gilt); } }
  if (P.crown && heads.length > 1) { const cy = -0.34;                // (one crown over both heads)
    fill([[-0.08, cy + 0.04], [0.08, cy + 0.04], [0.09, cy - 0.03], [0.045, cy], [0, cy - 0.06], [-0.045, cy], [-0.09, cy - 0.03]], gilt); }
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
  CROWN_WORDS,                                                     // (the crown language: [word, sample, what it does])   // (data/flags/NAME.txt, joined in this order)
  charges: Object.keys(CHARGES), divisions: [...DIVISIONS],
  svg: (text, opts = {}, lib = library()) => lib.render(parse(text), opts),
  draw: (ctx, text, x, y, w, h, opts = {}, lib = library()) => lib.paint(ctx, parse(text), x, y, w, h, opts),
};
root.Flags = Flags;
if (typeof module === "object" && module.exports) module.exports = Flags;
})(typeof self !== "undefined" ? self : this);
