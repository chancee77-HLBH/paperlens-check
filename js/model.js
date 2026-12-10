// 統一文件模型（移植自 backend/app/parsing/model.py、fonts.py）

export const CJK_RE = /[㐀-鿿豈-﫿　-〿＀-￯]/;
export const isSpace = (ch) => /\s/.test(ch);

export class Line {
  constructor({ spans, page = null, bbox = null, zone = "body", para = null, align = null, lineSpacing = null, style = null }) {
    this.spans = spans;
    this.page = page;
    this.bbox = bbox;
    this.zone = zone;
    this.para = para;
    this.align = align;
    this.lineSpacing = lineSpacing;
    this.style = style;
  }
  get text() {
    return this.spans.map((s) => s.text).join("");
  }
  get mainSize() {
    const sizes = new Map();
    for (const s of this.spans) {
      if (s.size) {
        const k = Math.round(s.size * 10) / 10;
        sizes.set(k, (sizes.get(k) || 0) + s.text.trim().length);
      }
    }
    if (!sizes.size) return null;
    let best = null, bv = -1;
    for (const [k, v] of sizes) if (v > bv) { best = k; bv = v; }
    return best;
  }
}

export function pageBodyLines(p) { return p.lines.filter((l) => l.zone === "body"); }
export function pageHeaderLines(p) { return p.lines.filter((l) => l.zone === "header"); }
export function pageFooterLines(p) { return p.lines.filter((l) => l.zone === "footer"); }

export function docBodyLines(doc) {
  if (doc.kind === "pdf") return doc.pages.flatMap(pageBodyLines);
  return doc.body;
}

export function docPageCount(doc) {
  if (doc.kind === "pdf") return doc.pages.length;
  return doc.docx ? doc.docx.estimatedPages : null;
}

// ───────── 字型名稱正規化 ─────────
const SUBSET_RE = /^[A-Z]{6}\+/;
const ALIASES = [
  [/pmingliu|新細明體|新细明体|pming/i, "PMingLiU"],
  [/^mingliu|細明體|细明体/i, "MingLiU"],
  [/timesnewroman|times new roman/i, "TimesNewRoman"],
  [/^times(-roman|roman)?$|^times(-bold|-italic|-bolditalic)?$/i, "Times"],
  [/標楷體|dfkai|kaiu/i, "DFKai-SB"],
  [/微軟正黑|microsoftjhenghei|msjh/i, "MicrosoftJhengHei"],
  [/calibri/i, "Calibri"],
  [/cambriamath/i, "CambriaMath"],
  [/cambria/i, "Cambria"],
  [/arial/i, "Arial"],
  [/symbol/i, "Symbol"],
  [/wingdings/i, "Wingdings"],
];
const STYLE_SUFFIX = /[,\-](bold|italic|bolditalic|regular|oblique|boldmt|psmt|mt|ps)+$/i;

function decodeBytes(name) {
  // PDF 名稱中的 #XX 或高位元字元（pdf.js 已把 #XX 轉成字元）視為系統字碼頁的位元組
  const bytes = [];
  let hasHigh = false;
  for (let i = 0; i < name.length; i++) {
    const m = /^#([0-9A-Fa-f]{2})/.exec(name.slice(i));
    if (m) {
      bytes.push(parseInt(m[1], 16));
      hasHigh = true;
      i += 2;
      continue;
    }
    const c = name.charCodeAt(i);
    if (c > 0xff) return [name, true]; // 已是 Unicode
    if (c >= 0x80) hasHigh = true;
    bytes.push(c);
  }
  if (!hasHigh) return [name, true];
  const arr = new Uint8Array(bytes);
  for (const enc of ["big5", "utf-8", "gbk"]) {
    try {
      return [new TextDecoder(enc, { fatal: true }).decode(arr), true];
    } catch (e) { /* try next */ }
  }
  return [name, false];
}

function isPrintable(s) {
  return !/[\u0000-\u001f\u007f-\u009f�]/.test(s);
}

/** 回傳 [family, decodedOk, boldHint, italicHint] */
export function normalizeFont(raw) {
  if (!raw) return ["?", false, false, false];
  let name = raw.replace(SUBSET_RE, "");
  let ok;
  [name, ok] = decodeBytes(name);
  const lowered = name.toLowerCase();
  const bold = lowered.includes("bold") || lowered.includes("black") || lowered.includes("heavy");
  const italic = lowered.includes("italic") || lowered.includes("oblique");
  let base = name;
  for (let i = 0; i < 3; i++) base = base.replace(STYLE_SUFFIX, "");
  const compact = base.replace(/[\s_\-]/g, "");
  for (const [pat, fam] of ALIASES) {
    if (pat.test(compact) || pat.test(base)) return [fam, ok, bold, italic];
  }
  if (!ok || !isPrintable(name)) return ["?", false, bold, italic];
  return [compact || "?", true, bold, italic];
}
