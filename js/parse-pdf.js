// PDF 解析（以 pdf.js 取代 PyMuPDF；移植自 backend/app/parsing/pdf_parser.py）
// 取得每段文字的字型、字級、顏色、粗斜體、座標，以及圖片、表格、細橫線（底線）位置。
import { Line, normalizeFont } from "./model.js";

const CM = 72 / 2.54;
const PDFJS_VER = "3.11.174";
const DIST = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}`;
const CDN = `${DIST}/build`;

export class PdfOpenError extends Error {}

function lib() {
  const p = window.pdfjsLib;
  if (!p) throw new Error("pdf.js 尚未載入，請確認網路連線後重新整理頁面。");
  if (!p.GlobalWorkerOptions.workerSrc) p.GlobalWorkerOptions.workerSrc = `${CDN}/pdf.worker.min.js`;
  return p;
}

const mul = (m1, m2) => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function boxThrough(m, x0, y0, x1, y1) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function parseColor(args) {
  if (!args) return null;
  if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) return parseInt(args[0].slice(1), 16);
  if (typeof args === "string" && /^#[0-9a-f]{6}$/i.test(args)) return parseInt(args.slice(1), 16);
  if (args.length >= 3 && [0, 1, 2].every((i) => typeof args[i] === "number")) {
    const [r, g, b] = [args[0], args[1], args[2]].map((v) => Math.max(0, Math.min(255, Math.round(v))));
    return (r << 16) | (g << 8) | b;
  }
  return null;
}

function mergeBoxes(boxes, gap = 6, minW = 30, minH = 20) {
  const merged = [];
  for (const b of [...boxes].sort((a, c) => a[1] - c[1] || a[0] - c[0])) {
    const m = merged.find((m) => b[0] <= m[2] + gap && b[2] >= m[0] - gap && b[1] <= m[3] + gap && b[3] >= m[1] - gap);
    if (m) {
      m[0] = Math.min(m[0], b[0]); m[1] = Math.min(m[1], b[1]);
      m[2] = Math.max(m[2], b[2]); m[3] = Math.max(m[3], b[3]);
      m.n = (m.n || 1) + 1;
    } else merged.push(Object.assign([...b], { n: 1 }));
  }
  return merged.filter((m) => m[2] - m[0] > minW && m[3] - m[1] > minH);
}

/** 依 pdf.js 指令清單取得：字元屬性串流、圖片、繪圖路徑 */
function walkOperators(opList, OPS, pageH, viewX0) {
  const chars = []; // {ch, color, mode, fontId}
  const images = [], paths = [];
  let st = { ctm: [1, 0, 0, 1, 0, 0], color: 0, mode: 0, fontId: null };
  const stack = [];
  let pending = null;
  const toTop = (b) => [b[0] - viewX0, pageH - b[3], b[2] - viewX0, pageH - b[1]];
  const { fnArray, argsArray } = opList;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    switch (fn) {
      case OPS.save: stack.push({ ...st }); break;
      case OPS.restore: if (stack.length) st = stack.pop(); break;
      case OPS.transform: st.ctm = mul(st.ctm, args); break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...st });
        if (args && args[0]) st.ctm = mul(st.ctm, args[0]);
        break;
      case OPS.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case OPS.setFillRGBColor: st.color = parseColor(args); break;
      case OPS.setFillGray: st.color = parseColor([args[0] * 255, args[0] * 255, args[0] * 255]); break;
      case OPS.setFillCMYKColor: {
        const [c, m, y, k] = args;
        st.color = parseColor([255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k)]);
        break;
      }
      case OPS.setFillColor: case OPS.setFillColorN: case OPS.setFillColorSpace:
        if (fn !== OPS.setFillColorSpace) st.color = parseColor(args);
        break;
      case OPS.setTextRenderingMode: st.mode = args[0]; break;
      case OPS.setFont: st.fontId = args[0]; break;
      case OPS.showText: case OPS.showSpacedText: case OPS.nextLineShowText: case OPS.nextLineSetSpacingShowText: {
        const glyphs = fn === OPS.nextLineSetSpacingShowText ? args[2] : args[0];
        if (!glyphs) break;
        for (const g of glyphs) {
          if (!g || typeof g === "number" || !g.unicode) continue;
          for (const ch of g.unicode) if (!/\s/.test(ch)) chars.push({ ch, color: st.color, mode: st.mode, fontId: st.fontId });
        }
        break;
      }
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject:
      case OPS.paintJpegXObject: case OPS.paintImageXObjectRepeat: case OPS.paintSolidColorImageMask:
        images.push(toTop(boxThrough(st.ctm, 0, 0, 1, 1)));
        break;
      case OPS.constructPath: {
        const mm = args && args[2];
        if (mm && mm.length === 4 && isFinite(mm[0])) pending = toTop(boxThrough(st.ctm, mm[0], mm[1], mm[2], mm[3]));
        break;
      }
      case OPS.stroke: case OPS.closeStroke: case OPS.fill: case OPS.eoFill: case OPS.fillStroke:
      case OPS.eoFillStroke: case OPS.closeFillStroke: case OPS.closeEOFillStroke:
        if (pending) { paths.push(pending); pending = null; }
        break;
      case OPS.endPath: pending = null; break;
      default: break;
    }
  }
  return { chars, images, paths };
}

function underlined(bb, hlines, tables) {
  const [x0, y0, x1, y1] = bb;
  for (const tb of tables) if (x0 >= tb[0] - 1 && x1 <= tb[2] + 1 && y0 >= tb[1] - 1 && y1 <= tb[3] + 1) return false;
  const w = Math.max(x1 - x0, 1);
  for (const [hx0, hy0, hx1] of hlines) {
    if (y1 - 3 <= hy0 && hy0 <= y1 + 3) {
      const overlap = Math.min(x1, hx1) - Math.max(x0, hx0);
      if (overlap / w > 0.7 && hx1 - hx0 < w * 3) return true;
    }
  }
  return false;
}

function groupLines(spans) {
  // 依基線把文字段合併成視覺行
  const sorted = [...spans].sort((a, b) => a.baseline - b.baseline || a.bbox[0] - b.bbox[0]);
  const groups = [];
  for (const s of sorted) {
    const h = Math.max(s.bbox[3] - s.bbox[1], 1);
    const g = groups.length ? groups[groups.length - 1] : null;
    if (g && Math.abs(g.baseline - s.baseline) < Math.max(g.h, h) * 0.35) {
      g.spans.push(s);
      g.h = Math.max(g.h, h);
    } else groups.push({ baseline: s.baseline, h, spans: [s] });
  }
  return groups.map((g) => {
    g.spans.sort((a, b) => a.bbox[0] - b.bbox[0]);
    // 英文字之間依間距補空白
    const out = [];
    for (const s of g.spans) {
      const prev = out[out.length - 1];
      if (prev && !/\s$/.test(prev.text) && !/^\s/.test(s.text) && /[A-Za-z0-9.,;:)]$/.test(prev.text) && /^[A-Za-z0-9(]/.test(s.text)
        && s.bbox[0] - prev.bbox[2] > (s.size || 10) * 0.2) {
        out.push({ ...prev, text: " ", bbox: [prev.bbox[2], prev.bbox[1], s.bbox[0], prev.bbox[3]] });
      }
      out.push(s);
    }
    const bbox = [Math.min(...out.map((s) => s.bbox[0])), Math.min(...out.map((s) => s.bbox[1])),
      Math.max(...out.map((s) => s.bbox[2])), Math.max(...out.map((s) => s.bbox[3]))];
    return new Line({ spans: out.map(({ baseline, ...rest }) => rest), page: out[0].page, bbox });
  });
}

const loose = (a, b) => a === b || a.normalize("NFKC") === b.normalize("NFKC");

export async function parsePdf(data, { headerZoneCm = 2.0 } = {}) {
  const pdfjs = lib();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({
      data, cMapUrl: `${DIST}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${DIST}/standard_fonts/`,
      disableFontFace: true, isEvalSupported: false,
    }).promise;
  } catch (e) {
    if (e && e.name === "PasswordException") throw new PdfOpenError("PDF 受密碼保護，無法開啟");
    throw new PdfOpenError(e && e.message ? e.message : String(e));
  }
  if (pdf.numPages === 0) throw new PdfOpenError("PDF 沒有任何頁面");
  const OPS = pdfjs.OPS;
  const doc = { kind: "pdf", fileSize: data.byteLength, pages: [], body: [], docx: null, scanned: false, ocrUsed: false, warnings: [] };
  const zone = headerZoneCm * CM;
  let scannedPages = 0;
  for (let pno = 1; pno <= pdf.numPages; pno++) {
    const page = await pdf.getPage(pno);
    const [vx0, vy0, vx1, vy1] = page.view;
    const width = vx1 - vx0, height = vy1 - vy0;
    const pg = { number: pno, width, height, rotation: page.rotate || 0, lines: [], images: [], tables: [], hlines: [], graphics: [], scanned: false };
    const opList = await page.getOperatorList();
    const { chars, images, paths } = walkOperators(opList, OPS, vy1, vx0);
    pg.images = images.filter((b) => b[2] - b[0] > 2 && b[3] - b[1] > 2);
    const ruleBoxes = [];
    const areaBoxes = [];
    for (const r of paths) {
      const w = r[2] - r[0], h = r[3] - r[1];
      if (h <= 1.6 && w >= 4) pg.hlines.push(r);
      if ((h <= 1.6 && w >= 4) || (w <= 1.6 && h >= 4)) ruleBoxes.push(r);
      if (w * h > 40) areaBoxes.push(r);
    }
    pg.graphics = mergeBoxes(areaBoxes);
    // 表格：細線群聚（至少 4 條框線）且範圍夠大
    pg.tables = mergeBoxes(ruleBoxes, 3, 60, 25).filter((m) => m.n >= 4);

    const tc = await page.getTextContent();
    let cp = 0;
    const rawSpans = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const t = it.transform;
      const size = Math.round(Math.hypot(t[2], t[3]) * 100) / 100 || Math.abs(it.height) || null;
      let fontObj = null;
      try { if (page.commonObjs.has(it.fontName)) fontObj = page.commonObjs.get(it.fontName); } catch (e) { fontObj = null; }
      const fontRaw = (fontObj && fontObj.name) || (tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || "";
      const [fam, ok, bHint, iHint] = normalizeFont(fontRaw);
      const fBold = !!(fontObj && (fontObj.bold || fontObj.black));
      const fItalic = !!(fontObj && fontObj.italic);
      const skew = size ? Math.abs(t[2]) / size > 0.12 && Math.abs(t[1]) < 0.01 : false;
      const asc = fontObj && fontObj.ascent && fontObj.ascent > 0.5 && fontObj.ascent < 1.3 ? fontObj.ascent : 0.88;
      const desc = fontObj && fontObj.descent && fontObj.descent < 0 && fontObj.descent > -0.5 ? fontObj.descent : -0.12;
      // 對齊指令串流，取得每個字的顏色與描邊（Word 模擬粗體）資訊
      const attrs = [];
      for (const ch of it.str) {
        if (/\s/.test(ch)) { attrs.push(null); continue; }
        let found = -1;
        for (let k = cp; k < Math.min(chars.length, cp + 60); k++) if (loose(chars[k].ch, ch)) { found = k; break; }
        if (found >= 0) { attrs.push(chars[found]); cp = found + 1; } else attrs.push(undefined);
      }
      // 依屬性切成子片段
      const runs = [];
      const strArr = [...it.str];
      const keyOf = (a) => (a ? `${a.color}|${a.mode === 2 || a.mode === 6 ? 1 : 0}` : a === null ? "ws" : "u");
      for (let k = 0; k < strArr.length; k++) {
        const a = attrs[k];
        let key = keyOf(a);
        const last = runs[runs.length - 1];
        if (key === "ws" && last) key = last.key; // 空白併入前一段
        if (last && last.key === key) { last.text += strArr[k]; last.attrs.push(a); } else runs.push({ key, text: strArr[k], attrs: [a] });
      }
      const total = strArr.length || 1;
      let offset = 0;
      const x0 = t[4] - vx0, w = it.width;
      const top = vy1 - (t[5] + asc * size), bottom = vy1 - (t[5] + desc * size);
      for (const r of runs) {
        const n = [...r.text].length;
        const known = r.attrs.filter((a) => a);
        const color = known.length ? known[0].color : null;
        const stroke = known.length ? (known[0].mode === 2 || known[0].mode === 6) : false;
        const bx0 = x0 + (w * offset) / total, bx1 = x0 + (w * (offset + n)) / total;
        offset += n;
        rawSpans.push({
          text: r.text, fontRaw, font: fam, fontDecoded: ok, size,
          color: known.length ? color : null, bold: fBold || bHint || stroke, italic: fItalic || iHint || skew,
          underline: false, bbox: [bx0, top, bx1, bottom], page: pno, baseline: vy1 - t[5],
        });
      }
    }
    let lines = groupLines(rawSpans).filter((l) => l.text.trim());
    const charCount = lines.reduce((a, l) => a + l.text.trim().length, 0);
    const imgArea = pg.images.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
    if (charCount < 15 && imgArea > 0.4 * width * height) {
      pg.scanned = true;
      scannedPages++;
    }
    for (const ln of lines) {
      for (const sp of ln.spans) if (sp.bbox && pg.hlines.length) sp.underline = underlined(sp.bbox, pg.hlines, pg.tables);
      const [, y0, , y1] = ln.bbox;
      if (y1 <= zone + 2) ln.zone = "header";
      else if (y0 >= height - zone - 2) ln.zone = "footer";
    }
    pg.lines = lines;
    doc.pages.push(pg);
    page.cleanup();
  }
  doc.scanned = scannedPages > 0 && scannedPages >= doc.pages.length / 2;
  doc.scannedPages = scannedPages;
  if (scannedPages) doc.warnings.push(`偵測到 ${scannedPages} 頁為掃描影像；本網站無法辨識影像中的文字，請上傳由 Word「另存 PDF」直接匯出的檔案。`);
  await pdf.destroy();
  return doc;
}
