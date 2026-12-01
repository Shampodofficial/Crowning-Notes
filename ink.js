// Stroke geometry: smooth outlines, hit testing, erasing, shapes.
import { getStroke } from './vendor/perfect-freehand.mjs';

// Tool look. Sizes are in page units (an A4 page is 595 units wide).
export const TOOLS = {
  pen:    { thinning: 0.5,  smoothing: 0.55, streamline: 0.32, taperS: 0,  taperE: 0,  alpha: 1 },
  fpen:   { thinning: 0.78, smoothing: 0.6,  streamline: 0.36, taperS: 4,  taperE: 10, alpha: 1 },
  pencil: { thinning: 0.3,  smoothing: 0.5,  streamline: 0.28, taperS: 2,  taperE: 2,  alpha: 0.82 },
  hl:     { thinning: 0,    smoothing: 0.6,  streamline: 0.45, taperS: 0,  taperE: 0,  alpha: 0.38 },
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function toPts(p) {
  const out = new Array(p.length / 3);
  for (let i = 0, j = 0; i < p.length; i += 3, j++) out[j] = [p[i], p[i + 1], p[i + 2]];
  return out;
}

export function outline(s, last = true) {
  const cfg = TOOLS[s.t] || TOOLS.pen;
  const uniform = !!s.u || s.t === 'hl';
  return getStroke(toPts(s.p), {
    size: s.w,
    thinning: uniform ? 0 : cfg.thinning,
    smoothing: cfg.smoothing,
    streamline: s.u ? 0 : cfg.streamline,
    simulatePressure: !uniform && !!s.s,
    last,
    start: { taper: uniform ? 0 : cfg.taperS, cap: true },
    end: { taper: uniform ? 0 : cfg.taperE, cap: true },
  });
}

const f2 = (n) => Math.round(n * 100) / 100;
export function polyToD(poly, map) {
  const n = poly.length;
  if (!n) return '';
  const P = map ? poly.map(map) : poly;
  if (n < 3) {
    const [x, y] = P[0];
    return `M${f2(x - 0.5)} ${f2(y)}a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0Z`;
  }
  let d = `M${f2(P[0][0])} ${f2(P[0][1])}Q`;
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    d += `${f2(a[0])} ${f2(a[1])} ${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)} `;
  }
  return d + 'Z';
}

export function drawPoly(ctx, poly) {
  const n = poly.length;
  if (!n) return;
  ctx.beginPath();
  if (n < 3) { ctx.arc(poly[0][0], poly[0][1], 0.6, 0, 6.3); ctx.fill(); return; }
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  ctx.closePath();
  ctx.fill();
}

const dCache = new WeakMap();
export function strokeD(s) {
  let d = dCache.get(s);
  if (!d) { d = polyToD(outline(s)); dCache.set(s, d); }
  return d;
}
export function forget(s) { dCache.delete(s); }

export function bbox(s) {
  if (s._bb) return s._bb;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < s.p.length; i += 3) {
    const x = s.p[i], y = s.p[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const r = s.w / 2 + 1;
  return (s._bb = [x0 - r, y0 - r, x1 + r, y1 + r]);
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return x * x + y * y;
}

// Does the eraser segment (a->b, radius r) touch stroke s?
export function hits(s, ax, ay, bx, by, r) {
  const bb = bbox(s);
  const minx = Math.min(ax, bx) - r, maxx = Math.max(ax, bx) + r, miny = Math.min(ay, by) - r, maxy = Math.max(ay, by) + r;
  if (bb[2] < minx || bb[0] > maxx || bb[3] < miny || bb[1] > maxy) return false;
  const rr = (r + s.w / 2) ** 2;
  const p = s.p;
  if (p.length === 3) return segDist2(p[0], p[1], ax, ay, bx, by) <= rr;
  for (let i = 0; i + 3 < p.length; i += 3) {
    // the whole eraser path (not just its ends) against each piece of the stroke, so a fast swipe misses nothing
    if (segSeg2(ax, ay, bx, by, p[i], p[i + 1], p[i + 3], p[i + 4]) <= rr) return true;
  }
  return false;
}
// squared distance between two line segments (0 when they cross)
function segSeg2(ax, ay, bx, by, cx, cy, dx, dy) {
  const cr = (ux, uy, vx, vy) => ux * vy - uy * vx;
  const d1 = cr(bx - ax, by - ay, cx - ax, cy - ay), d2 = cr(bx - ax, by - ay, dx - ax, dy - ay);
  const d3 = cr(dx - cx, dy - cy, ax - cx, ay - cy), d4 = cr(dx - cx, dy - cy, bx - cx, by - cy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(segDist2(ax, ay, cx, cy, dx, dy), segDist2(bx, by, cx, cy, dx, dy), segDist2(cx, cy, ax, ay, bx, by), segDist2(dx, dy, ax, ay, bx, by));
}

// Make points evenly spaced so partial erasing cuts cleanly.
function densify(p, step) {
  const out = [p[0], p[1], p[2]];
  for (let i = 3; i < p.length; i += 3) {
    const ax = out[out.length - 3], ay = out[out.length - 2], ap = out[out.length - 1];
    const bx = p[i], by = p[i + 1], bp = p[i + 2];
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.floor(d / step);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t);
    }
    out.push(bx, by, bp);
  }
  return out;
}

// Cut out the part of the stroke within the eraser circle. Returns null if untouched,
// otherwise an array of remaining pieces (possibly empty).
export function cut(s, ax, ay, bx, by, r) {
  if (!hits(s, ax, ay, bx, by, r)) return null;
  const p = s.p.length > 3 ? densify(s.p, Math.max(0.8, r / 3)) : s.p;
  const rr = (r + s.w * 0.35) ** 2;
  const pieces = [];
  let cur = [];
  for (let i = 0; i < p.length; i += 3) {
    const inside = segDist2(p[i], p[i + 1], ax, ay, bx, by) <= rr;
    if (inside) { if (cur.length >= 6) pieces.push(cur); cur = []; }
    else cur.push(p[i], p[i + 1], p[i + 2]);
  }
  if (cur.length >= 6) pieces.push(cur);
  return pieces.map((pp) => ({ ...strip(s), id: uid(), p: pp }));
}

export function strip(s) {
  const o = { id: s.id, t: s.t, c: s.c, w: s.w, p: s.p };
  if (s.s) o.s = 1;
  if (s.u) o.u = 1;
  if (s.lo) o.lo = 1; // covered by a picture that sits over the writing
  if (s.a) o.a = s.a;
  if (s.f) o.f = 1;     // filled shape   // [recording id, ms]: when it was written during a recording
  return o;
}

export function transform(s, fn, scaleW = 1) {
  const p = s.p.slice();
  for (let i = 0; i < p.length; i += 3) {
    const [x, y] = fn(p[i], p[i + 1]);
    p[i] = Math.round(x * 100) / 100; p[i + 1] = Math.round(y * 100) / 100;
  }
  return { ...strip(s), p, w: Math.round(s.w * scaleW * 100) / 100 };
}

export function inPoly(x, y, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// ---------- Shape recognition (hold the pen still at the end of a stroke) ----------
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, idx = 0;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist2(pts[i][0], pts[i][1], ax, ay, bx, by);
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (Math.sqrt(dmax) > eps) {
    const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps);
    return l.slice(0, -1).concat(r);
  }
  return [pts[0], pts[pts.length - 1]];
}

function lineTo(out, ax, ay, bx, by, step = 2) {
  const d = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(d / step));
  for (let k = out.length ? 1 : 0; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, 0.5);
}

export function linePts(ax, ay, bx, by) { const o = []; lineTo(o, ax, ay, bx, by); return o; }

export function recognize(p) {
  const pts = toPts(p).map((q) => [q[0], q[1]]);
  if (pts.length < 6) return null;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (len < 12) return null;
  const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
  const gap = Math.hypot(ex - sx, ey - sy);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const diag = Math.hypot(x1 - x0, y1 - y0);
  // Straight line
  if (gap / len > 0.88) {
    let ax = sx, ay = sy, bx = ex, by = ey;
    const ang = Math.atan2(by - ay, bx - ax);
    const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - snap) < 0.07) { const L = Math.hypot(bx - ax, by - ay); bx = ax + Math.cos(snap) * L; by = ay + Math.sin(snap) * L; }
    return { kind: 'line', p: linePts(ax, ay, bx, by), a: [ax, ay] };
  }
  if (gap > diag * 0.35) return null; // open curve, leave it
  const closed = pts.concat([pts[0]]);
  let corners = rdp(closed, diag * 0.09);
  if (corners.length > 2 && Math.hypot(corners[0][0] - corners[corners.length - 1][0], corners[0][1] - corners[corners.length - 1][1]) < diag * 0.15) corners = corners.slice(0, -1);
  const out = [];
  if (corners.length === 3) {
    for (let i = 0; i < 3; i++) { const a = corners[i], b = corners[(i + 1) % 3]; lineTo(out, a[0], a[1], b[0], b[1]); }
    return { kind: 'tri', p: out };
  }
  if (corners.length === 4) {
    // near axis-aligned? use the box
    const angs = corners.map((c, i) => { const n = corners[(i + 1) % 4]; return Math.atan2(n[1] - c[1], n[0] - c[0]); });
    const aligned = angs.every((a) => Math.abs(Math.sin(2 * a)) < 0.35);
    const q = aligned ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] : corners;
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; lineTo(out, a[0], a[1], b[0], b[1]); }
    return { kind: 'rect', p: out };
  }
  // ellipse / circle
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.12) rx = ry = (rx + ry) / 2;
  const n = Math.max(40, Math.round((rx + ry) / 1.5));
  for (let k = 0; k <= n; k++) { const t = (k / n) * Math.PI * 2 - Math.PI / 2; out.push(cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, 0.5); }
  return { kind: 'ellipse', p: out };
}

// ---------- neater handwriting ----------
// Gently averages each point with its neighbours (ends stay put). level 0-3.
export function smoothPts(p, level) {
  const n = p.length / 3;
  if (!level || n < 5) return p;
  const win = [0, 1, 2, 3][level];
  let cur = p.slice();
  const passes = level >= 3 ? 2 : 1;
  for (let pass = 0; pass < passes; pass++) {
    const out = cur.slice();
    for (let i = 1; i < n - 1; i++) {
      const k = Math.min(win, i, n - 1 - i);
      let sx = 0, sy = 0, c = 0;
      for (let j = -k; j <= k; j++) { const wgt = k + 1 - Math.abs(j); sx += cur[(i + j) * 3] * wgt; sy += cur[(i + j) * 3 + 1] * wgt; c += wgt; }
      out[i * 3] = Math.round((sx / c) * 100) / 100;
      out[i * 3 + 1] = Math.round((sy / c) * 100) / 100;
    }
    cur = out;
  }
  return cur;
}

// ---------- shapes drawn by dragging from a to b ----------
export function snapAngle(ax, ay, bx, by, tol = 0.07) {
  const ang = Math.atan2(by - ay, bx - ax);
  const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
  if (Math.abs(ang - snap) < tol) { const L = Math.hypot(bx - ax, by - ay); return [ax + Math.cos(snap) * L, ay + Math.sin(snap) * L]; }
  return [bx, by];
}
export function shapePts(kind, ax, ay, bx, by) {
  const out = [];
  if (kind === 'line') { lineTo(out, ax, ay, bx, by); return out; }
  if (kind === 'arrow') {
    lineTo(out, ax, ay, bx, by);
    const L = Math.hypot(bx - ax, by - ay) || 1;
    const hl = Math.min(18, L * 0.35), ang = Math.atan2(by - ay, bx - ax);
    const h1 = [bx - hl * Math.cos(ang - 0.45), by - hl * Math.sin(ang - 0.45)];
    const h2 = [bx - hl * Math.cos(ang + 0.45), by - hl * Math.sin(ang + 0.45)];
    lineTo(out, bx, by, h1[0], h1[1]); lineTo(out, h1[0], h1[1], bx, by); lineTo(out, bx, by, h2[0], h2[1]);
    return out;
  }
  const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
  if (kind === 'rect') {
    const q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    for (let i = 0; i < 4; i++) lineTo(out, q[i][0], q[i][1], q[i + 1][0], q[i + 1][1]);
    return out;
  }
  if (kind === 'tri') {
    const q = [[(x0 + x1) / 2, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, y0]];
    for (let i = 0; i < 3; i++) lineTo(out, q[i][0], q[i][1], q[i + 1][0], q[i + 1][1]);
    return out;
  }
  // ellipse
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(0.5, (x1 - x0) / 2), ry = Math.max(0.5, (y1 - y0) / 2);
  const n = Math.max(40, Math.round((rx + ry) / 1.5));
  for (let k = 0; k <= n; k++) { const tt = (k / n) * Math.PI * 2 - Math.PI / 2; out.push(cx + Math.cos(tt) * rx, cy + Math.sin(tt) * ry, 0.5); }
  return out;
}

// Make a wobbly stroke neat: the shape it most looks like, otherwise a straight line end to end.
export function straighten(s) {
  const r = recognize(s.p);
  const p = r ? r.p : linePts(s.p[0], s.p[1], s.p[s.p.length - 3], s.p[s.p.length - 2]);
  return { ...strip(s), id: uid(), p: p.map((v, i) => (i % 3 === 2 ? v : Math.round(v * 100) / 100)), u: 1 };
}
export function strokeLen(p) {
  let L = 0;
  for (let i = 3; i < p.length; i += 3) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]);
  return L;
}

// The inside of a filled shape, as an SVG path (page units)
export function fillD(s) {
  const p = s.p;
  let d = '';
  for (let k = 0; k < p.length; k += 3) d += (k ? 'L' : 'M') + (Math.round(p[k] * 100) / 100) + ' ' + (Math.round(p[k + 1] * 100) / 100);
  return d + 'Z';
}
export function fillPoly(s) { const out = []; for (let k = 0; k < s.p.length; k += 3) out.push([s.p[k], s.p[k + 1]]); return out; }
