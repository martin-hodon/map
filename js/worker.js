// worker.js -- a painter (paint.js starts a few): its own copy of the geometry core (mapgeo.wasm) and of the lines the
// main thread has, painting the chunk of a frame's operations it is given onto an OffscreenCanvas, the bitmap sent back.
let W, scratch = { ptr: 0, bytes: 0 }, canvas, ctx, ready, projKey = "";
const lines = new Map(), rows = new Map();                          // (the main thread's ids -> the module's)
const taken = (ptr, bytes) => { if (!ptr && bytes) throw new Error(`out of memory: ${bytes} bytes`); return ptr; };   // (the allocator gives 0 when the memory cannot grow -- a phone)
const give = (arr) => { const bytes = arr.byteLength, ptr = taken(W.alloc(bytes), bytes); new Uint8Array(W.memory.buffer, ptr, bytes).set(new Uint8Array(arr.buffer, arr.byteOffset, bytes)); return [ptr, bytes]; };
const scratchFor = (arr) => {
  if (scratch.bytes < arr.byteLength) { if (scratch.bytes) W.dealloc(scratch.ptr, scratch.bytes); scratch = { ptr: taken(W.alloc(arr.byteLength * 2), arr.byteLength * 2), bytes: arr.byteLength * 2 }; }
  new Uint8Array(W.memory.buffer, scratch.ptr, arr.byteLength).set(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
  return scratch.ptr;
};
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
function replay(n) {
  const o = new Float32Array(W.memory.buffer, W.out_ptr(), n);
  for (let k = 0; k < n; k += 3) { const c = o[k]; if (c === 1) ctx.lineTo(o[k + 1], o[k + 2]); else if (c === 0) ctx.moveTo(o[k + 1], o[k + 2]); else ctx.closePath(); }
}
function paint(m) {
  const t0 = performance.now();
  const cw = Math.round(m.W * m.dpr), ch = Math.round(m.H * m.dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0); ctx.clearRect(0, 0, m.W, m.H); ctx.lineJoin = "miter";
  const key = m.proj.join(","); if (key !== projKey) { W.proj_set(...m.proj); projKey = key; }
  for (const op of m.ops) {
    ctx.beginPath();
    if (op.arcs) replay(W.trace_arcs(lines.get(op.lid), scratchFor(op.arcs), op.arcs.length));
    else replay(W.trace_rows(rows.get(op.pid), scratchFor(op.rows), op.rows.length));
    ctx.globalAlpha = op.alpha; ctx.setLineDash(op.dash);
    if (op.fill) { ctx.fillStyle = fillOf(ctx, op.color); ctx.fill(); } else { ctx.strokeStyle = op.color; ctx.lineWidth = op.width; ctx.stroke(); }
  }
  const t1 = performance.now(), bitmap = canvas.transferToImageBitmap();
  postMessage({ t: "bitmap", frame: m.frame, chunk: m.chunk, bitmap, paint: t1 - t0, ms: performance.now() - t0 }, [bitmap]);
}
// (anything that goes wrong -- the module not instantiated, its memory not growing, a trap in a trace -- is told to the main
//  thread as `fail`, which gives the painters up and draws on one thread (paint.js); swallowed, it left a frame waiting for ever)
onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === "init") { ready = WebAssembly.instantiate(m.module, {}).then((inst) => { W = inst.exports; canvas = new OffscreenCanvas(1, 1); ctx = canvas.getContext("2d"); }); await ready; return; }
    await ready;                                                    // (in the order they came)
    if (m.t === "lines") lines.set(m.lid, W.lines_new(...give(m.xy), ...give(m.at)));
    else if (m.t === "rows") rows.set(m.pid, W.rows_new(lines.get(m.lid), ...give(m.start), ...give(m.refs), m.polygon));
    else if (m.t === "free") { for (const p of m.pids) if (rows.has(p)) { W.rows_free(rows.get(p)); rows.delete(p); } for (const l of m.lids) if (lines.has(l)) { W.lines_free(lines.get(l)); lines.delete(l); } }
    else if (m.t === "paint") paint(m);
  } catch (err) { postMessage({ t: "fail", frame: m.frame, error: `${m.t}: ${err && err.message || err}` }); }
};
