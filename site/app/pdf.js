"use strict";
// A small PDF writer for "Download the story": A4 pages, text that wraps, lines and JPEG photos, in the two standard
// Helvetica faces every reader has. Made on the device: nothing is sent anywhere. No page here (tested as it is).

// The characters beyond ASCII that the standard faces have (WinAnsi), at their own codes.
const WIN = { 0x20ac: 128, 0x201a: 130, 0x201e: 132, 0x2026: 133, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x2122: 153, 0x160: 138, 0x161: 154, 0x152: 140, 0x153: 156, 0x17d: 142, 0x17e: 158, 0x178: 159 };
// Their widths, from character 32 on, in thousandths of the size.
const WIDTHS = {
  F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
};

/** Text as the faces' codes: an accent they lack is dropped, any other unknown character becomes "?". */
function codes(text) {
  const one = (ch) => { const c = ch.codePointAt(0); return c >= 32 && c < 127 ? c : c >= 160 && c < 256 ? c : WIN[c] || null; };
  const out = [];
  for (const ch of String(text).normalize("NFC")) {
    if (/\s/.test(ch) && ch !== "\u00a0") { out.push(32); continue; }
    const c = one(ch) || one(ch.normalize("NFD")[0]);
    out.push(c || 63);
  }
  return out;
}
const widthOf = (list, font, size) => list.reduce((s, c) => s + (WIDTHS[font][c - 32] || 556), 0) * size / 1000;
const hex = (list) => "<" + list.map((c) => c.toString(16).padStart(2, "0")).join("") + ">";

/** Text in lines no wider than `max`; a word longer than a line is cut. */
function wrap(text, font, size, max) {
  const lines = [];
  for (const para of String(text).split(/\r?\n/)) {
    let line = [];
    for (const word of para.split(/[ \t]+/).filter(Boolean)) {
      let w = codes(word);
      const joined = line.length ? [...line, 32, ...w] : w;
      if (widthOf(joined, font, size) <= max) { line = joined; continue; }
      if (line.length) lines.push(line);
      while (widthOf(w, font, size) > max) {
        let n = w.length - 1;
        while (n > 1 && widthOf(w.slice(0, n), font, size) > max) n--;
        lines.push(w.slice(0, n)); w = w.slice(n);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

const PAGE = { w: 595, h: 842, x: 48, top: 54, bottom: 58 };
const INK = "0.07 0.09 0.11", DIM = "0.38 0.43 0.47", BRAND = "0.05 0.45 0.52", RULE = "0.82 0.85 0.87";
const n2 = (v) => String(Math.round(v * 100) / 100);

/** A document written from top to bottom; finish() gives its bytes. */
function createPdf({ title = "", footer = "", pageOf = (a, b) => `${a} / ${b}` } = {}) {
  const pages = [], images = [];
  let page = null, y = 0;
  const width = PAGE.w - 2 * PAGE.x;
  const newPage = () => { page = { ops: [], images: new Set() }; pages.push(page); y = PAGE.h - PAGE.top; };
  const need = (h) => { if (!page || y - h < PAGE.bottom) newPage(); };
  const put = (list, x, at, font, size, color) => page.ops.push(`BT /${font} ${size} Tf ${color} rg 1 0 0 1 ${n2(x)} ${n2(at)} Tm ${hex(list)} Tj ET`);

  const doc = {
    width,
    /** A paragraph: { bold, size, dim, brand, indent, gap (after it), strike }. */
    text(text, { bold = false, size = 10.5, dim = false, brand = false, indent = 0, gap = 3, strike = false } = {}) {
      const font = bold ? "F2" : "F1", step = size * 1.35, color = brand ? BRAND : dim ? DIM : INK;
      for (const line of wrap(text, font, size, width - indent)) {
        need(step);
        y -= step;
        put(line, PAGE.x + indent, y + size * 0.3, font, size, color);
        if (strike) page.ops.push(`${color} RG 0.6 w ${n2(PAGE.x + indent)} ${n2(y + size * 0.58)} m ${n2(PAGE.x + indent + widthOf(line, font, size))} ${n2(y + size * 0.58)} l S`);
      }
      y -= gap;
      return doc;
    },
    /** A line with something at its right end (an entry's kind and its date). */
    split(left, right, { bold = true, size = 11.5 } = {}) {
      const r = codes(right), rw = widthOf(r, "F1", 10), font = bold ? "F2" : "F1", step = size * 1.35;
      const lines = wrap(left, font, size, width - rw - 14);
      lines.forEach((line, i) => {
        need(step);
        y -= step;
        put(line, PAGE.x, y + size * 0.3, font, size, INK);
        if (!i) put(r, PAGE.x + width - rw, y + size * 0.3, "F1", 10, DIM);
      });
      y -= 2;
      return doc;
    },
    /** A name and its value, side by side. */
    pair(name, value, { left = 170, size = 10.5 } = {}) {
      const step = size * 1.35, a = wrap(name, "F1", size, left - 12), b = wrap(value, "F1", size, width - left);
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        need(step);
        y -= step;
        if (a[i]) put(a[i], PAGE.x, y + size * 0.3, "F1", size, DIM);
        if (b[i]) put(b[i], PAGE.x + left, y + size * 0.3, "F1", size, INK);
      }
      y -= 2;
      return doc;
    },
    rule(gap = 8) { need(gap * 2); y -= gap; page.ops.push(`${RULE} RG 0.7 w ${PAGE.x} ${n2(y)} m ${PAGE.x + width} ${n2(y)} l S`); y -= gap; return doc; },
    space(h) { need(h); y -= h; return doc; },
    /** Keeps what follows together: a new page when less than `h` is left. */
    keep(h) { need(h); return doc; },
    /** JPEG photos in a row, at most three, each { bytes, w, h }. */
    photos(list, boxW = 158, boxH = 190) {
      const shown = list.slice(0, 3).map((p) => { const k = Math.min(boxW / p.w, boxH / p.h, 1); return { ...p, dw: p.w * k, dh: p.h * k }; });
      if (!shown.length) return doc;
      const tall = Math.max(...shown.map((p) => p.dh));
      need(tall + 10);
      y -= tall + 4;
      let x = PAGE.x;
      for (const p of shown) {
        images.push(p);
        const name = `I${images.length}`;
        page.images.add(images.length);
        page.ops.push(`q ${n2(p.dw)} 0 0 ${n2(p.dh)} ${n2(x)} ${n2(y + tall - p.dh)} cm /${name} Do Q`);
        x += boxW + 12;
      }
      y -= 6;
      return doc;
    },
    finish() {
      if (!page) newPage();
      const parts = [], offsets = [];
      let size = 0;
      const enc = new TextEncoder();
      const push = (v) => { const b = typeof v === "string" ? enc.encode(v) : v; parts.push(b); size += b.length; };
      const object = (n, head, stream) => {
        offsets[n] = size;
        push(`${n} 0 obj\n`);
        if (stream) { push(`${head.slice(0, -2)} /Length ${stream.length} >>\nstream\n`); push(stream); push("\nendstream"); } else push(head);
        push("\nendobj\n");
      };
      // 1 catalog, 2 pages, 3 and 4 the faces, 5 the title; then the photos; then each page and its content.
      const firstImage = 6, firstPage = firstImage + images.length;
      push("%PDF-1.4\n"); push(new Uint8Array([37, 226, 227, 207, 211, 10]));
      object(1, "<< /Type /Catalog /Pages 2 0 R >>");
      object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${firstPage + 2 * i} 0 R`).join(" ")}] >>`);
      object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      object(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      object(5, `<< /Title ${hex(codes(title))} /Producer (CarTrace) >>`);
      images.forEach((p, i) => object(firstImage + i, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>`, p.bytes));
      pages.forEach((p, i) => {
        const n = firstPage + 2 * i, r = codes(pageOf(i + 1, pages.length));
        page = p;
        wrap(footer, "F1", 8, width - 60).slice(0, 2).forEach((line, k) => put(line, PAGE.x, 36 - k * 10, "F1", 8, DIM));
        put(r, PAGE.x + width - widthOf(r, "F1", 8), 36, "F1", 8, DIM);
        const xobjects = [...p.images].map((k) => `/I${k} ${firstImage + k - 1} 0 R`).join(" ");
        object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ""} >> /Contents ${n + 1} 0 R >>`);
        object(n + 1, "<< >>", enc.encode(p.ops.join("\n")));
      });
      const count = firstPage + 2 * pages.length, start = size;
      push(`xref\n0 ${count}\n0000000000 65535 f \n`);
      for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
      push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`);
      const out = new Uint8Array(size);
      let at = 0;
      for (const b of parts) { out.set(b, at); at += b.length; }
      return out;
    },
  };
  return doc;
}

module.exports = { createPdf, wrap, codes };
