// Page templates (Cornell, to-do, two columns, music staff, week planner).
// One list of lines/boxes drives the page on screen, thumbnails, PNG and the PDF.
export const TEMPLATES = ['cornell', 'todo', 'twocol', 'staff', 'week'];
export const isTemplate = (s) => TEMPLATES.includes(s);

const LINE = '#c5d3e2', RULE = '#93a9c2', FAINT = '#dbe3ec';

// returns { lines: [[x1, y1, x2, y2, width, color]], boxes: [[x, y, w, h, width, color]] } in page units
export function template(style, w, h) {
  const L = [], B = [];
  const ruled = (y0, y1, x0 = 0, x1 = w, gap = 22) => { for (let y = y0; y < y1; y += gap) L.push([x0, y, x1, y, 0.6, LINE]); };
  const m = Math.round(w * 0.06);
  if (style === 'cornell') {
    const top = 70, sum = Math.round(h * 0.79), cue = Math.round(w * 0.3);
    L.push([0, top, w, top, 1.2, RULE]);
    ruled(top + 22, sum - 4);
    L.push([cue, top, cue, sum, 1.2, RULE]);
    L.push([0, sum, w, sum, 1.2, RULE]);
    ruled(sum + 24, h - 10);
  } else if (style === 'todo') {
    L.push([m, 62, w - m, 62, 1.2, RULE]);
    for (let y = 100; y < h - 24; y += 32) {
      B.push([m, y - 15, 13, 13, 1, RULE]);
      L.push([m + 24, y, w - m, y, 0.6, LINE]);
    }
  } else if (style === 'twocol') {
    ruled(43.5, h);
    L.push([w / 2, 30, w / 2, h - 20, 1, RULE]);
  } else if (style === 'staff') {
    for (let y = 60; y + 28 < h - 20; y += 64) for (let k = 0; k < 5; k++) L.push([m, y + k * 7, w - m, y + k * 7, 0.7, '#8a9bb0']);
  } else if (style === 'week') {
    const top = 64, cols = 2, rows = 4, gw = (w - m * 2 - 12) / cols, gh = (h - top - 30 - 12 * (rows - 1)) / rows;
    L.push([m, top - 14, w - m, top - 14, 1.2, RULE]);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = m + c * (gw + 12), y = top + r * (gh + 12);
      B.push([x, y, gw, gh, 1, RULE]);
      L.push([x, y + 24, x + gw, y + 24, 0.8, RULE]);
      for (let yy = y + 46; yy < y + gh - 6; yy += 22) L.push([x + 8, yy, x + gw - 8, yy, 0.5, FAINT]);
    }
  }
  return { lines: L, boxes: B };
}

export function templateSVG(style, w, h) {
  const { lines, boxes } = template(style, w, h);
  return lines.map(([a, b, c, d, sw, col]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${col}" stroke-width="${sw}"/>`).join('')
    + boxes.map(([x, y, bw, bh, sw, col]) => `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="2" fill="none" stroke="${col}" stroke-width="${sw}"/>`).join('');
}

export function drawTemplate(ctx, style, w, h, k) {
  const { lines, boxes } = template(style, w, h);
  for (const [a, b, c, d, sw, col] of lines) { ctx.strokeStyle = col; ctx.lineWidth = sw * k; ctx.beginPath(); ctx.moveTo(a * k, b * k); ctx.lineTo(c * k, d * k); ctx.stroke(); }
  for (const [x, y, bw, bh, sw, col] of boxes) { ctx.strokeStyle = col; ctx.lineWidth = sw * k; ctx.strokeRect(x * k, y * k, bw * k, bh * k); }
}

export function pdfTemplate(page, style, w, h, rgbOf, opacity) {
  const { lines, boxes } = template(style, w, h);
  for (const [a, b, c, d, sw, col] of lines) page.drawLine({ start: { x: a, y: h - b }, end: { x: c, y: h - d }, thickness: sw, color: rgbOf(col), opacity });
  for (const [x, y, bw, bh, sw, col] of boxes) page.drawRectangle({ x, y: h - y - bh, width: bw, height: bh, borderWidth: sw, borderColor: rgbOf(col), borderOpacity: opacity });
}
