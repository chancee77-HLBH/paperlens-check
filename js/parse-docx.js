// DOCX 解析（撰寫階段預檢；移植自 backend/app/parsing/docx_parser.py）
// DOCX 可取得精確設定（邊界、紙張、字型、行距），但沒有可靠分頁，頁數為 Word 儲存時的估計值。
import { CJK_RE, Line, normalizeFont } from "./model.js";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

const child = (el, name, ns = W) => {
  if (!el) return null;
  for (const c of el.children) if (c.localName === name && c.namespaceURI === ns) return c;
  return null;
};
const children = (el, name, ns = W) => (el ? [...el.children].filter((c) => c.localName === name && c.namespaceURI === ns) : []);
const wattr = (el, name) => (el ? el.getAttributeNS(W, name) || el.getAttribute("w:" + name) : null);
const desc = (el, name, ns = W) => (el ? [...el.getElementsByTagNameNS(ns, name)] : []);

function onOff(el, tag) {
  const x = child(el, tag);
  if (!x) return null;
  const v = wattr(x, "val");
  return !["0", "false", "off"].includes(v || "");
}

class StyleResolver {
  constructor(stylesDoc, themeDoc) {
    this.styles = new Map();
    this.defaultParaStyle = null;
    const root = stylesDoc ? stylesDoc.documentElement : null;
    for (const s of children(root, "style")) {
      this.styles.set(wattr(s, "styleId"), s);
      if (wattr(s, "type") === "paragraph" && ["1", "true", "on"].includes(wattr(s, "default"))) this.defaultParaStyle = wattr(s, "styleId");
    }
    const dd = child(root, "docDefaults");
    this.defaultRpr = child(child(dd, "rPrDefault"), "rPr");
    this.defaultPpr = child(child(dd, "pPrDefault"), "pPr");
    this.theme = {};
    if (themeDoc) {
      for (const kind of ["minor", "major"]) {
        const f = desc(themeDoc.documentElement, kind + "Font", A)[0];
        if (!f) continue;
        const lat = child(f, "latin", A);
        this.theme[kind + "_latin"] = lat ? lat.getAttribute("typeface") : null;
        const ea = child(f, "ea", A);
        let eav = ea ? ea.getAttribute("typeface") : "";
        if (!eav) for (const fn of children(f, "font", A)) if (fn.getAttribute("script") === "Hant") eav = fn.getAttribute("typeface");
        this.theme[kind + "_ea"] = eav || null;
      }
    }
  }
  *chain(styleId) {
    let seen = 0;
    while (styleId && this.styles.has(styleId) && seen < 20) {
      const s = this.styles.get(styleId);
      yield s;
      const b = child(s, "basedOn");
      styleId = b ? wattr(b, "val") : null;
      seen++;
    }
  }
  rprs(runEl, paraStyle, charStyle) {
    const out = [child(runEl, "rPr")];
    for (const s of this.chain(charStyle)) out.push(child(s, "rPr"));
    for (const s of this.chain(paraStyle || this.defaultParaStyle)) out.push(child(s, "rPr"));
    out.push(this.defaultRpr);
    return out.filter(Boolean);
  }
  fontAttr(rprs, attr, themeAttr) {
    for (const r of rprs) {
      const f = child(r, "rFonts");
      if (!f) continue;
      const v = wattr(f, attr);
      if (v) return v;
      const t = wattr(f, themeAttr);
      if (t) {
        const kind = t.toLowerCase().includes("major") ? "major" : "minor";
        const key = t.includes("EastAsia") || themeAttr.includes("eastAsia") ? "_ea" : "_latin";
        return this.theme[kind + key] || `theme:${t}`;
      }
    }
    return null;
  }
  runProps(runEl, paraStyle) {
    const rs = child(runEl, "rPr");
    const cs = child(rs, "rStyle");
    const rprs = this.rprs(runEl, paraStyle, cs ? wattr(cs, "val") : null);
    const p = {
      eaFont: this.fontAttr(rprs, "eastAsia", "eastAsiaTheme"),
      latinFont: this.fontAttr(rprs, "ascii", "asciiTheme"),
      size: null, bold: false, italic: false, underline: false, color: 0,
    };
    for (const r of rprs) {
      const sz = child(r, "sz");
      if (sz && wattr(sz, "val")) { p.size = parseInt(wattr(sz, "val"), 10) / 2; break; }
    }
    for (const [key, tag] of [["bold", "b"], ["italic", "i"]]) {
      for (const r of rprs) {
        const v = onOff(r, tag);
        if (v !== null) { p[key] = v; break; }
      }
    }
    for (const r of rprs) {
      const u = child(r, "u");
      if (u) { const v = wattr(u, "val"); p.underline = !!v && v !== "none"; break; }
    }
    for (const r of rprs) {
      const c = child(r, "color");
      if (c && wattr(c, "val")) {
        const v = wattr(c, "val");
        p.color = v.toLowerCase() === "auto" ? 0 : /^[0-9A-Fa-f]{6}$/.test(v) ? parseInt(v, 16) : null;
        break;
      }
    }
    return p;
  }
  paraProps(pEl, paraStyle) {
    const pprs = [child(pEl, "pPr"), ...[...this.chain(paraStyle || this.defaultParaStyle)].map((s) => child(s, "pPr")), this.defaultPpr].filter(Boolean);
    let spacing = null, jc = null;
    for (const p of pprs) {
      const sp = child(p, "spacing");
      if (sp && wattr(sp, "line") && spacing === null) spacing = [wattr(sp, "line"), wattr(sp, "lineRule") || "auto"];
      const j = child(p, "jc");
      if (j && jc === null) jc = wattr(j, "val");
    }
    let ls;
    if (spacing === null) ls = "single";
    else {
      const [val, rule] = spacing;
      if (rule === "auto") {
        const mult = parseInt(val, 10) / 240;
        ls = Math.abs(mult - 1) < 0.01 ? "single" : `multiple:${mult.toFixed(2)}`;
      } else ls = `${rule}:${(parseInt(val, 10) / 20).toFixed(1)}pt`;
    }
    if (jc === "both" || jc === "distribute") jc = jc; // 左右對齊仍視為非置中
    return [ls, jc];
  }
}

function segments(text) {
  const out = [];
  for (const ch of text) {
    const c = /\s/.test(ch) ? (out.length ? out[out.length - 1][0] : false) : CJK_RE.test(ch);
    if (out.length && out[out.length - 1][0] === c) out[out.length - 1][1] += ch;
    else out.push([c, ch]);
  }
  return out;
}

function paraLines(paragraphs, resolver, start = 0) {
  const lines = [];
  paragraphs.forEach((pEl, idx) => {
    const ps = child(child(pEl, "pPr"), "pStyle");
    const paraStyle = ps ? wattr(ps, "val") : null;
    const spans = [];
    for (const rEl of desc(pEl, "r")) {
      let text = desc(rEl, "t").map((t) => t.textContent || "").join("");
      if (child(rEl, "tab")) text = "\t" + text;
      if (!text) continue;
      const pr = resolver.runProps(rEl, paraStyle);
      for (const [isCjk, chunk] of segments(text)) {
        const raw = (isCjk ? pr.eaFont : pr.latinFont) || "";
        const [fam, ok] = raw && !raw.startsWith("theme:") ? normalizeFont(raw) : ["?", false];
        spans.push({ text: chunk, fontRaw: raw, font: fam, fontDecoded: ok, size: pr.size, color: pr.color,
          bold: pr.bold, italic: pr.italic, underline: pr.underline, bbox: null, page: null });
      }
    }
    const [ls, jc] = resolver.paraProps(pEl, paraStyle);
    if (spans.length && spans.map((s) => s.text).join("").trim()) {
      lines.push(new Line({ spans, page: null, bbox: null, para: start + idx, align: jc, lineSpacing: ls, style: paraStyle }));
    }
  });
  return lines;
}

const parseXml = (s) => (s ? new DOMParser().parseFromString(s, "application/xml") : null);

export async function parseDocx(data) {
  const JSZip = window.JSZip;
  if (!JSZip) throw new Error("JSZip 尚未載入，請確認網路連線後重新整理頁面。");
  const zip = await JSZip.loadAsync(data);
  const read = async (p) => (zip.file(p) ? zip.file(p).async("string") : null);
  const docXml = await read("word/document.xml");
  if (!docXml) throw new Error("找不到 word/document.xml，這可能不是 Word 檔");
  const dom = parseXml(docXml);
  const resolver = new StyleResolver(parseXml(await read("word/styles.xml")), parseXml(await read("word/theme/theme1.xml")));
  const relsDom = parseXml(await read("word/_rels/document.xml.rels"));
  const rels = new Map();
  if (relsDom) for (const r of relsDom.getElementsByTagNameNS(PKG_REL, "Relationship")) rels.set(r.getAttribute("Id"), r.getAttribute("Target"));

  const body = desc(dom.documentElement, "body")[0];
  const sectPrs = [...children(body, "p").map((p) => child(child(p, "pPr"), "sectPr")).filter(Boolean), ...children(body, "sectPr")];
  const sec = sectPrs[0] || null;
  const info = { pageWidthPt: null, pageHeightPt: null, marginsCm: {}, headerParagraphs: [], footerParagraphs: [],
    footerHasPageField: false, firstPageDifferent: false, estimatedPages: null, hasTocField: false, imageCount: 0, paragraphCount: 0 };
  const pgSz = child(sec, "pgSz");
  if (pgSz && wattr(pgSz, "w")) { info.pageWidthPt = parseInt(wattr(pgSz, "w"), 10) / 20; info.pageHeightPt = parseInt(wattr(pgSz, "h"), 10) / 20; }
  const pgMar = child(sec, "pgMar");
  for (const k of ["top", "bottom", "left", "right"]) {
    const v = pgMar ? wattr(pgMar, k) : null;
    info.marginsCm[k] = v != null && v !== "" ? Math.round((Math.abs(parseInt(v, 10)) * 2.54 / 1440) * 100) / 100 : null;
  }
  info.firstPageDifferent = !!onOff(sec, "titlePg");
  const refOf = (tag) => {
    const r = children(sec, tag).find((x) => wattr(x, "type") === "default");
    return r ? rels.get(r.getAttributeNS(R, "id") || r.getAttribute("r:id")) : null;
  };
  const hfPart = async (tag) => {
    const target = refOf(tag);
    if (!target) return { xml: "", paras: [] };
    const xml = (await read("word/" + target.replace(/^\/?word\//, ""))) || "";
    const d = parseXml(xml);
    return { xml, paras: d ? paraLines(children(d.documentElement, "p").concat(desc(d.documentElement, "tbl").flatMap((t) => desc(t, "p"))), resolver) : [] };
  };
  const hdr = await hfPart("headerReference");
  const ftr = await hfPart("footerReference");
  info.headerParagraphs = hdr.paras;
  info.footerParagraphs = ftr.paras;
  info.footerHasPageField = /PAGE\b/.test(ftr.xml) && /fldSimple|instrText|fldChar/.test(ftr.xml);
  info.hasTocField = /instrText[^>]*>\s*TOC\b/.test(docXml) || docXml.includes("Table of Contents");
  info.imageCount = (docXml.match(/<a:blip /g) || []).length;
  const app = await read("docProps/app.xml");
  const m = app && /<Pages>(\d+)<\/Pages>/.exec(app);
  if (m) info.estimatedPages = parseInt(m[1], 10);

  const paragraphs = [];
  for (const c of body.children) {
    if (c.namespaceURI !== W) continue;
    if (c.localName === "p") paragraphs.push(c);
    else if (c.localName === "tbl") paragraphs.push(...desc(c, "p"));
  }
  info.paragraphCount = paragraphs.length;
  const doc = { kind: "docx", fileSize: data.byteLength, pages: [], body: paraLines(paragraphs, resolver), docx: info, scanned: false, ocrUsed: false, warnings: [] };
  doc.warnings.push("DOCX 為撰寫階段預檢格式：正式投稿須為 PDF。頁數依 Word 儲存時的估計值，實際分頁可能不同。");
  if (info.estimatedPages == null) doc.warnings.push("此 DOCX 未記錄頁數資訊，頁數檢查列為待人工確認。");
  return doc;
}
