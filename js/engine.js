// 格式檢核引擎（移植自 backend/app/checks/*.py 與 backend/app/scoring/engine.py）
// 只做規則式格式檢查：不使用 AI，所有計算都在瀏覽器內完成。
import { CJK_RE, docBodyLines, docPageCount, pageBodyLines, pageFooterLines, pageHeaderLines } from "./model.js";

export const FAIL = "fail", PASS = "pass", MANUAL = "manual", NA = "na", INFO = "info";
const CM = 72 / 2.54;
const HAN = "\\u3400-\\u4dbf\\u4e00-\\u9fff";
const YEAR = "(?:\\d{4}[a-z]?|無日期|n\\.d\\.)";

// ───────── 小工具 ─────────
const nfkc = (s) => s.normalize("NFKC");
const stripWs = (s) => s.replace(/\s+/g, "");
const stripChars = (s, chars) => {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
};
const rstripChars = (s, chars) => { let b = s.length; while (b > 0 && chars.includes(s[b - 1])) b--; return s.slice(0, b); };
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const fmtG = (v) => String(Math.round(v * 100) / 100);
const uniqSorted = (arr) => [...new Set(arr)].sort((a, b) => a - b);
const counter = (arr) => {
  const m = new Map();
  for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
  return m;
};
const mostCommon = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
function* finditer(re, text) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m;
  while ((m = g.exec(text)) !== null) {
    if (m[0] === "") { g.lastIndex++; continue; }
    yield m;
  }
}
const inRange = (i, r) => r && i >= r[0] && i < r[1];

// ───────── 基本型別 ─────────
let _fid = 0;
export function resetIds() { _fid = 0; }

export function loc(line, excerpt = null, bbox = null) {
  const text = excerpt !== null && excerpt !== undefined ? excerpt : line.text.trim();
  return { page: line.page, para: line.para, bbox: bbox || line.bbox, excerpt: text.slice(0, 120) };
}
const L = (o) => ({ page: null, para: null, bbox: null, excerpt: "", ...o });

function finding(o) {
  return {
    rule_id: o.rule_id, check: o.check, title: o.title, status: o.status, category: o.category,
    severity: o.severity || "medium", deduction_group: o.deduction_group || null,
    expected: o.expected || "", actual: o.actual || "", explanation: o.explanation || "",
    fix: o.fix || "", verify: o.verify || "", confidence: o.confidence ?? 0.9,
    locations: o.locations || [], source_page: o.source_page || "", id: `f${++_fid}`,
  };
}

class TextIndex {
  constructor(text, starts, lineIds, bold) { Object.assign(this, { text, starts, lineIds, bold }); }
  static build(lines, ids, sep = "") {
    const parts = [], starts = [], bold = [];
    let pos = 0;
    ids.forEach((i, n) => {
      const ln = lines[i];
      if (n) { parts.push(sep); for (let k = 0; k < sep.length; k++) bold.push(false); pos += sep.length; }
      starts.push(pos);
      for (const sp of ln.spans) {
        parts.push(sp.text);
        for (let k = 0; k < sp.text.length; k++) bold.push(!!sp.bold);
        pos += sp.text.length;
      }
    });
    return new TextIndex(parts.join(""), starts, [...ids], bold);
  }
  lineAt(offset) {
    let lo = 0, hi = this.starts.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.starts[mid] <= offset) lo = mid + 1; else hi = mid; }
    return this.lineIds[Math.max(lo - 1, 0)];
  }
  boldRatio(a, b) {
    let n = 0, s = 0;
    for (let i = a; i < Math.min(b, this.bold.length); i++) {
      if (/\s/.test(this.text[i])) continue;
      n++; if (this.bold[i]) s++;
    }
    return n ? s / n : 0;
  }
}

class Context {
  constructor(doc, rules, inputs) {
    this.doc = doc; this.rules = rules; this.inputs = inputs;
    this.lines = docBodyLines(doc);
    this.sections = {}; this.appendixStart = null; this.findings = []; this.data = {};
  }
  add(f) {
    const r = this.rules.rules[f.rule_id];
    if (r) {
      if (r.enabled === false) return f;
      f.source_page = f.source_page || r.source_page || "";
      if (r.deduction_group && !f.deduction_group && f.status === FAIL) f.deduction_group = r.deduction_group;
    }
    this.findings.push(f);
    return f;
  }
  sectionLines(key) {
    const s = this.sections[key];
    if (!s || s.start == null) return [];
    const out = [];
    for (let i = s.start + 1; i < s.end; i++) out.push([i, this.lines[i]]);
    return out;
  }
}

// ═════════════════ 六大架構（structure.py） ═════════════════
const ZH_NUMERALS = "壹貳參叁叄参肆伍陸陆";
const ZH_HEAD = new RegExp(`^\\s*([${ZH_NUMERALS}])\\s*([、，,．.：:]?)\\s*(.{0,30})$`);
const EN_HEAD = /^\s*(VI|IV|V|III|II|I|Ⅵ|Ⅴ|Ⅳ|Ⅲ|Ⅱ|Ⅰ)\s*([\.．、])\s*([A-Za-z].{0,45})$/;
const ROMAN_MAP = { "Ⅰ": "I", "Ⅱ": "II", "Ⅲ": "III", "Ⅳ": "IV", "Ⅴ": "V", "Ⅵ": "VI" };
const TOC_TITLE = /^\s*(目\s*錄|目\s*次|Contents|Table of Contents)\s*$/i;
const TOC_ENTRY = /(\.{3,}|…{2,}|‧{3,}|·{3,}|-{4,})\s*\d+\s*$/;
const APPENDIX = /^\s*(附\s*錄|附件|Appendix)/i;
const COVER_WORDS = /封面|班級|座號|學號|指導老師|指導教師|作者|組員|科別|姓名|參賽類別|Author|Advisor/gi;

const norm = (s) => stripWs(nfkc(s));
const normTitle = (s) => norm(s).toLowerCase().replace(/[叁叄参]/g, "參");

function matchHeading(text, lang) {
  const t = text.trim();
  if (lang === "zh") {
    const m = ZH_HEAD.exec(t);
    if (m) {
      const numeral = { "叁": "參", "叄": "參", "参": "參", "陆": "陸" }[m[1]] || m[1];
      return [numeral, m[2], m[3].trim()];
    }
  } else {
    const m = EN_HEAD.exec(t);
    if (m) return [ROMAN_MAP[m[1]] || m[1], m[2], m[3].trim()];
  }
  return null;
}

function structureRun(ctx) {
  const lang = ctx.inputs.language;
  const spec = ctx.rules.layout.six_sections[lang];
  const keywords = ctx.rules.layout.six_sections.semantic_keywords;
  const lines = ctx.lines;
  const ocr = ctx.doc.ocrUsed;

  const tocLines = lines.filter((ln) => TOC_TITLE.test(ln.text));
  const tocEntries = lines.filter((ln) => TOC_ENTRY.test(ln.text.trim()));
  if (tocLines.length || tocEntries.length >= 3) {
    const ev = (tocLines.length ? tocLines : tocEntries).slice(0, 3);
    ctx.add(finding({
      rule_id: "E05b", check: "structure.toc_page", title: "偵測到目錄頁", status: FAIL, category: "elimination",
      severity: "critical", expected: "不製作目錄頁，直接以六大架構撰寫", actual: "文件中出現「目錄」或含頁碼引導線的目錄項目",
      explanation: "依評審QA項次17，製作目錄頁者勾選「未按六大架構撰寫」予以淘汰。",
      fix: "刪除整個目錄頁（含「目錄」標題與各章節頁碼列表），讓第1頁直接從「壹、前言」開始。",
      verify: "匯出PDF後確認第1頁第一個標題就是「壹、前言」，全文搜尋「目錄」應找不到。",
      confidence: tocLines.length ? 0.9 : 0.75, locations: ev.map((l) => loc(l)),
    }));
  }

  const cands = [];
  const titlesByKey = Object.fromEntries(spec.map((s) => [s.key, normTitle(s.title)]));
  const titleVals = Object.values(titlesByKey);
  lines.forEach((ln, i) => {
    const t = ln.text.trim();
    if (!t || norm(t).length > 40 || TOC_ENTRY.test(t)) return;
    const m = matchHeading(t, lang);
    if (m) {
      const [numeral, sep, title] = m;
      if (!sep && lang === "zh") {
        const whole = normTitle(t);
        if (titleVals.includes(whole)) { cands.push({ i, numeral: null, sep: "", title: t, ln }); return; }
        const expected = spec.filter((s) => s.numeral === numeral).map((s) => titlesByKey[s.key]);
        if (!expected.length || !expected.includes(normTitle(title))) return;
      }
      cands.push({ i, numeral, sep, title, ln });
      return;
    }
    if (titleVals.includes(normTitle(t))) cands.push({ i, numeral: null, sep: "", title: t, ln });
  });

  const sections = {};
  for (const s of spec) {
    const { key, numeral, title } = s;
    const expectedLabel = lang === "zh" ? `${numeral}、${title}` : `${numeral}. ${title}`;
    let found = cands.find((c) => c.numeral === numeral) || null;
    let mode = "numeral";
    if (!found) {
      found = cands.find((c) => c.numeral === null && normTitle(c.title) === normTitle(title)) || null;
      mode = "title_only";
    }
    let notAlone = false;
    if (!found) {
      const prefixes = lang === "zh"
        ? [numeral, ...(s.alias_numerals || [])].map((n) => normTitle(`${n}、${title}`))
        : [normTitle(`${numeral}.${title}`)];
      for (let i = 0; i < lines.length; i++) {
        const nt = normTitle(lines[i].text);
        if (prefixes.some((p) => nt.startsWith(p) && nt.length > p.length)) {
          found = { i, numeral, sep: "、", title, ln: lines[i] };
          mode = "numeral"; notAlone = true;
          break;
        }
      }
    }
    if (!found) { sections[key] = { key, expected: expectedLabel, start: null, status: "missing" }; continue; }
    const { i, sep, title: gotTitle, ln } = found;
    sections[key] = {
      key, expected: expectedLabel, start: i, heading: ln.text.trim(), page: ln.page, para: ln.para, mode,
      title_ok: normTitle(gotTitle) === normTitle(title),
      semantic: keywords[key].some((k) => gotTitle.toLowerCase().includes(k.toLowerCase())),
      sep, line: ln, not_alone: notAlone,
    };
  }

  const refsStart = sections.references ? sections.references.start : null;
  if (refsStart != null) {
    for (let i = refsStart + 1; i < lines.length; i++) {
      if (APPENDIX.test(lines[i].text) && norm(lines[i].text).length < 30) { ctx.appendixStart = i; break; }
    }
  }
  const foundKeys = Object.entries(sections).filter(([, v]) => v.start != null).map(([k, v]) => [v.start, k]).sort((a, b) => a[0] - b[0]);
  foundKeys.forEach(([start, key], n) => {
    let nxt = n + 1 < foundKeys.length ? foundKeys[n + 1][0] : (ctx.appendixStart || lines.length);
    if (key === "references" && ctx.appendixStart) nxt = ctx.appendixStart;
    sections[key].end = nxt;
    sections[key].page_end = nxt - 1 >= 0 && nxt - 1 < lines.length ? lines[nxt - 1].page : null;
  });
  ctx.sections = sections;

  const missing = Object.values(sections).filter((v) => v.start == null);
  const present = Object.values(sections).filter((v) => v.start != null).map((v) => [v.start, v.key]);
  const orderKeys = spec.map((s) => s.key);
  const actualOrder = present.sort((a, b) => a[0] - b[0]).map(([, k]) => k);
  const expectedOrder = orderKeys.filter((k) => actualOrder.includes(k));
  const outOfOrder = actualOrder.join() !== expectedOrder.join();

  if (missing.length) {
    const names = missing.map((m) => m.expected).join("、");
    ctx.add(finding({
      rule_id: "E05", check: "structure.six_sections", title: `缺少六大架構段落：${names}`, status: ocr ? MANUAL : FAIL,
      category: "elimination", severity: "critical", expected: "六大段落俱全：" + Object.values(sections).map((v) => v.expected).join("、"),
      actual: `找不到：${names}`,
      explanation: "小論文格式不符六大架構者予以淘汰（評審要點 肆、二、（五））。若只是標題用字不同，請確認系統是否誤判。",
      fix: `在正確位置加入「${missing[0].expected}」段落並撰寫內容；若已有對應內容但標題寫法不同，請把標題改成官方用字。`,
      verify: "依序檢查六個大標題是否都出現且單獨成行。", confidence: ocr ? 0.6 : 0.85,
    }));
  }
  if (outOfOrder) {
    ctx.add(finding({
      rule_id: "E05", check: "structure.order", title: "六大架構順序錯誤", status: FAIL, category: "elimination",
      severity: "critical", expected: expectedOrder.map((k) => sections[k].expected).join(" → "),
      actual: actualOrder.map((k) => sections[k].heading).join(" → "),
      explanation: "六大段落寫作有其順序不可顛倒，順序錯誤應予淘汰（評審QA項次15）。",
      fix: "依「壹→貳→參→肆→伍→陸」的順序重新排列各段落內容。",
      verify: "逐頁確認大標題的出現順序。", confidence: 0.9, locations: actualOrder.map((k) => loc(sections[k].line)),
    }));
  }
  for (const s of spec) {
    const v = sections[s.key];
    if (v.start == null) continue;
    const ln = v.line;
    if (v.mode === "title_only") {
      ctx.add(finding({
        rule_id: "F04", check: "structure.heading_text", title: `段落標題缺少序號：「${v.heading}」`, status: FAIL,
        category: "structure", expected: v.expected, actual: v.heading,
        explanation: "依規定段落結構寫作但段落標題寫錯者扣1分（同類型只扣1分）。",
        fix: `把標題改為「${v.expected}」。若您使用 Word 自動編號，序號不會存在文字中，請改為手動輸入序號。`,
        verify: "確認標題文字與官方六大架構完全一致。", confidence: 0.75, locations: [loc(ln)],
      }));
    } else if (!v.title_ok) {
      if (v.semantic) {
        ctx.add(finding({
          rule_id: "F04", check: "structure.heading_text", title: `段落標題用字錯誤：「${v.heading}」`, status: FAIL,
          category: "structure", expected: v.expected, actual: v.heading,
          explanation: "六大架構完整且順序正確但標題寫錯，屬扣1分第4項（評審QA項次14），不淘汰。",
          fix: `把標題改為「${v.expected}」（「參」「叁」通用）。`, verify: "逐字比對六個大標題。", confidence: 0.9, locations: [loc(ln)],
        }));
      } else {
        ctx.add(finding({
          rule_id: "E05", check: "structure.heading_semantic", title: `段落標題與規定差異大：「${v.heading}」`, status: MANUAL,
          category: "elimination", severity: "high", expected: v.expected, actual: v.heading,
          explanation: "此標題序號位置正確，但用字與規定段落意義差異大。若內容確為該段落，屬標題錯誤扣1分；若內容不是該段落，則可能屬缺少架構而淘汰。",
          fix: `確認此段內容後，把標題改為「${v.expected}」。`, verify: "請教師確認此段內容是否屬於該段落。", confidence: 0.5, locations: [loc(ln)],
        }));
      }
    } else if (lang === "zh" && v.sep !== "、") {
      ctx.add(finding({
        rule_id: "F04", check: "structure.heading_separator", title: `標題序號標點與規定不同：「${v.heading}」`, status: MANUAL,
        category: "structure", expected: v.expected, actual: v.heading,
        explanation: "官方標題寫法為「序號、標題」。標點差異是否屬標題寫錯，官方未明文規定，請教師確認。",
        fix: `建議改為「${v.expected}」以避免爭議。`, confidence: 0.5, locations: [loc(ln)],
      }));
    }
  }
  const nums = cands.map((c) => c.numeral).filter(Boolean);
  const dups = [...new Set(nums.filter((n) => nums.filter((x) => x === n).length > 1))].sort();
  if (dups.length) {
    ctx.add(finding({
      rule_id: "E05", check: "structure.duplicate_heading", title: `同一大標題序號出現多次：${dups.join("、")}`, status: MANUAL,
      category: "structure", severity: "medium", expected: "每個大標題只出現一次", actual: "可能有重複章節或內文以大寫數字開頭",
      fix: "確認是否有重複的大標題，子標題請使用「一、（一）1、（1）」層次。", confidence: 0.5,
      locations: cands.filter((c) => dups.includes(c.numeral)).slice(0, 5).map((c) => loc(c.ln)),
    }));
  }
  if (!missing.length && !outOfOrder) {
    ctx.add(finding({ rule_id: "E05", check: "structure.six_sections", title: "六大架構俱全且順序正確", status: PASS, category: "structure", severity: "info", confidence: 0.9 }));
  }
  coverCheck(ctx);
}

function coverCheck(ctx) {
  const lines = ctx.lines;
  const starts = Object.values(ctx.sections).filter((v) => v.start != null).map((v) => v.start);
  const firstIdx = starts.length ? Math.min(...starts) : null;
  if (ctx.doc.kind === "pdf" && ctx.doc.pages.length) {
    const p1 = lines.filter((l) => l.page === 1);
    const headingPage = firstIdx != null ? lines[firstIdx].page : null;
    const text1 = p1.map((l) => l.text).join("");
    const big = p1.some((l) => (l.mainSize || 0) >= 16);
    const words = [...text1.matchAll(COVER_WORDS)].map((m) => m[0]);
    if (headingPage && headingPage >= 2 && text1.trim().length < 300 && (words.length || big)) {
      ctx.add(finding({
        rule_id: "E02", check: "structure.cover_page", title: "第1頁疑似為封面頁", status: words.length ? FAIL : MANUAL,
        category: "elimination", severity: "critical", expected: "無封面，第1頁即為內文",
        actual: `第1頁文字很少且「壹、前言」從第${headingPage}頁才開始` + (words.length ? `；含封面常見字詞：${[...new Set(words)].sort().join("、")}` : ""),
        explanation: "作品無需製作封面；上傳作品含封面頁予以淘汰（評審要點 肆、二、（二）、QA項次1）。",
        fix: "刪除封面頁，篇名只放在每頁頁首；作者姓名、班級等資料不可出現在作品中。",
        verify: "匯出PDF後第1頁應直接是「壹、前言」。", confidence: words.length ? 0.85 : 0.55, locations: p1.slice(0, 4).map((l) => loc(l)),
      }));
    } else if (headingPage && headingPage >= 2) {
      ctx.add(finding({
        rule_id: "E02", check: "structure.cover_page", title: "「壹、前言」不在第1頁", status: MANUAL, category: "elimination",
        severity: "high", expected: "第1頁即為內文", actual: `第一個大標題出現在第${headingPage}頁`,
        explanation: "請確認第1頁是否為封面或其他非規定內容。", fix: "若第1頁為封面或說明頁，請刪除。", confidence: 0.5,
        locations: p1.slice(0, 3).map((l) => loc(l)),
      }));
    }
  } else if (ctx.doc.kind === "docx" && firstIdx != null) {
    const before = lines.slice(0, firstIdx);
    const txt = before.map((l) => l.text).join("");
    if (before.length && new RegExp(COVER_WORDS.source, "i").test(txt)) {
      ctx.add(finding({
        rule_id: "E02", check: "structure.cover_page", title: "第一個大標題前有疑似封面資料", status: MANUAL,
        category: "elimination", severity: "critical", expected: "無封面", actual: txt.slice(0, 80),
        explanation: "作品含封面頁予以淘汰。", fix: "刪除「壹、前言」之前的封面或作者資料。", confidence: 0.6,
        locations: before.slice(0, 3).map((l) => loc(l)),
      }));
    }
  }
}

// ═════════════════ 版面（layout.py） ═════════════════
const PAGE_NO = /^\s*(第\s*)?[-–—]?\s*(\d{1,3})\s*[-–—]?\s*(頁)?\s*(\/\s*\d+)?\s*(共\s*\d+\s*頁)?\s*$/;
const WORD_HOWTO = {
  font: "在 Word 按 Ctrl+A 全選 → 常用 → 字型對話方塊：「中文字型」選新細明體、「英文字型」選 Times New Roman；頁首頁尾需另外點兩下進入編輯後設定。",
  size: "在 Word 全選正文 → 字型大小選 12；接著點兩下頁首與頁尾，分別全選設為 10。圖表標題與資料來源也必須是 12 級字。",
  color: "全選文字 → 字型色彩選「自動」或黑色。網址超連結請按右鍵「移除超連結」，避免變成藍色加底線。",
  style: "選取該文字後取消粗體（Ctrl+B）、斜體（Ctrl+I）、底線（Ctrl+U）。只有直接引用原文（需加「」）與參考文獻的書名、期刊名、卷期可以使用粗體或斜體。",
  spacing: "全選 → 段落 → 縮排與行距 → 行距選「單行間距」，並取消勾選「文件格線被設定時，貼齊格線」可避免行高被放大。",
  margin: "版面配置 → 邊界 → 自訂邊界：上、下、左、右皆設為 2 公分（套用至：整份文件）。",
  header: "插入 → 頁首 → 空白頁首，輸入與投稿篇名完全相同的文字（含主副標題），字型大小 10、置中；確認「第一頁不同」沒有勾選，否則第1頁會沒有頁首。",
  footer: "插入 → 頁碼 → 頁面底端 → 置中，頁碼字型大小設為 10；確認每一頁都有頁碼。",
  punct: "中文撰寫時，逗號、句號、冒號、括號等請切換為全形（，。：（））；英文撰寫時請使用半形標點。",
};

function titleCompare(header, title) {
  if (stripWs(header) === stripWs(title)) return "exact";
  const unify = (s) => nfkc(s).replace(/[\s:：\-－—–~～_]/g, "").toLowerCase();
  return unify(header) === unify(title) ? "near" : "different";
}

function charSlots(text) {
  let zh = 0, lat = 0;
  for (const ch of text) {
    if (CJK_RE.test(ch) && !/\s/.test(ch)) zh++;
    if (/[A-Za-z0-9]/.test(ch)) lat++;
  }
  return [zh, lat];
}

function group(ctx, rule_id, check, title, items, o = {}) {
  if (!items.length) return;
  ctx.add(finding({
    rule_id, check, title: `${title}（${items.length}處）`, status: o.status || FAIL, category: o.category || "format",
    severity: o.severity || "medium", expected: o.expected || "", actual: o.actual || "",
    explanation: o.explanation || "不符版面規定屬扣1分第1類（F01）。同類型錯誤不論出現幾次只扣1分，但必須全部修正才能恢復分數。",
    fix: o.fix || WORD_HOWTO[o.fixKey] || "", verify: "修改後重新匯出PDF並再次檢核，確認此項目不再出現。",
    confidence: o.confidence ?? 0.85, locations: items.slice(0, 40),
  }));
}

const inside = (bb, t) => bb[0] >= t[0] - 2 && bb[2] <= t[2] + 2 && bb[1] >= t[1] - 2 && bb[3] <= t[3] + 2;

function layoutRun(ctx) {
  const spec = ctx.rules.layout;
  if (ctx.doc.kind === "pdf") {
    pdfPageRules(ctx, spec);
    pdfHeaderFooter(ctx, spec);
    pdfMarginsSpacing(ctx, spec);
  } else {
    docxPageRules(ctx, spec);
    docxHeaderFooter(ctx, spec);
  }
  spanRules(ctx, spec, ctx.inputs.language);
  punctuation(ctx, ctx.inputs.language);
  headingAlone(ctx);
}

function pdfPageRules(ctx, spec) {
  const doc = ctx.doc, page = spec.page;
  const n = doc.pages.length;
  const mb = doc.fileSize / 1024 / 1024;
  if (mb > page.max_file_mb) {
    ctx.add(finding({ rule_id: "E11", check: "document.file_size", title: `PDF 檔案大小 ${mb.toFixed(2)}MB 超過 5MB`, status: FAIL,
      category: "eligibility", severity: "critical", expected: "≤ 5MB（含圖檔）", actual: `${mb.toFixed(2)}MB`,
      explanation: "投稿檔案大小（含圖檔）不得超過5MB（實施計畫 陸、四），超過將無法完成投稿。",
      fix: "在 Word 另存PDF時選「最小大小（線上發佈）」，或先壓縮圖片（圖片格式 → 壓縮圖片 → 150ppi）。", confidence: 1.0 }));
  } else {
    ctx.add(finding({ rule_id: "E11", check: "document.file_size", title: `PDF 檔案大小 ${mb.toFixed(2)}MB（符合 5MB 限制）`, status: PASS,
      category: "eligibility", severity: "info", confidence: 1.0 }));
  }
  if (n < page.min_pages || n > page.max_pages) {
    ctx.add(finding({ rule_id: "E06", check: "document.page_count", title: `總頁數 ${n} 頁，不在 4 至 10 頁範圍`, status: FAIL,
      category: "elimination", severity: "critical", expected: "4 至 10 頁（含附錄）", actual: `${n} 頁`,
      explanation: "篇幅少於4頁或超過10頁予以淘汰；附錄也計入總頁數（評審QA項次16）。",
      fix: "精簡內容或把附錄問卷縮小排版；頁數不足則需補充研究內容（不可用加大字級或行距湊頁數）。", confidence: 1.0 }));
  } else {
    ctx.add(finding({ rule_id: "E06", check: "document.page_count", title: `總頁數 ${n} 頁（含附錄，符合 4-10 頁）`, status: PASS,
      category: "elimination", severity: "info", confidence: 1.0 }));
  }
  const badSize = [], landscape = [];
  for (const p of doc.pages) {
    const [w, h] = [0, 180].includes(p.rotation) ? [p.width, p.height] : [p.height, p.width];
    if (w > h) landscape.push(L({ page: p.number, excerpt: `${w.toFixed(0)}×${h.toFixed(0)}pt` }));
    const [a, b] = [w, h].sort((x, y) => x - y);
    if (Math.abs(a - page.width_pt) > page.tolerance_pt || Math.abs(b - page.height_pt) > page.tolerance_pt) {
      badSize.push(L({ page: p.number, excerpt: `${(a / CM).toFixed(1)}×${(b / CM).toFixed(1)}cm` }));
    }
  }
  group(ctx, "F01", "layout.paper_size", "紙張不是 A4", badSize, { expected: "A4（21×29.7cm）", actual: badSize.slice(0, 3).map((l) => l.excerpt).join(", "), fixKey: "margin", confidence: 0.95 });
  group(ctx, "F01", "layout.orientation", "頁面為橫向", landscape, { expected: "A4 直式", actual: "橫向", confidence: 0.95 });
}

const headerText = (lines) => lines.filter((l) => l.text.trim() && !PAGE_NO.test(l.text)).map((l) => l.text.trim()).join(" ");

function pdfHeaderFooter(ctx, spec) {
  const doc = ctx.doc, title = ctx.inputs.title.trim();
  const pages = doc.pages;
  const hsize = spec.sizes.header_pt, fsize = spec.sizes.footer_pt, tol = spec.sizes.tolerance_pt;
  const ctol = spec.header_footer.center_tolerance_pt;
  const withHeader = pages.filter((p) => headerText(pageHeaderLines(p)));
  const without = pages.filter((p) => !headerText(pageHeaderLines(p)));
  const ocr = doc.ocrUsed;
  if (!withHeader.length) {
    ctx.add(finding({ rule_id: "E03", check: "layout.header_presence", title: "全篇沒有頁首", status: ocr ? MANUAL : FAIL,
      category: "elimination", severity: "critical", expected: "每頁頁首為小論文篇名", actual: "所有頁面上方 2 公分範圍內都沒有文字",
      explanation: "全篇無頁首予以淘汰（評審要點 肆、二、（三）；QA項次3）。", fix: WORD_HOWTO.header,
      verify: "匯出PDF後每一頁最上方都應看到篇名。", confidence: ocr ? 0.6 : 0.95 }));
  } else if (without.length) {
    group(ctx, "F01", "layout.header_partial", "部分頁面缺少頁首", without.map((p) => L({ page: p.number, excerpt: "此頁上方無頁首" })),
      { expected: "每頁皆有頁首", actual: "缺頁首頁碼：" + without.map((p) => p.number).join("、"),
        explanation: "頁首不完整（如第1頁無頁首）不淘汰，併入版面規定扣1分（QA項次3、4）。", fixKey: "header", confidence: 0.9 });
  }
  if (withHeader.length) {
    if (!title) {
      ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "未輸入預計投稿篇名，無法比對頁首", status: MANUAL,
        category: "elimination", severity: "high", expected: "投稿篇名＝頁首篇名", actual: "未提供投稿篇名",
        fix: "請在上方輸入完整投稿篇名（含主副標題）後重新檢核。", confidence: 0.0 }));
    } else {
      const diff = [], near = [];
      for (const p of withHeader) {
        const ht = headerText(pageHeaderLines(p));
        const r = titleCompare(ht, title);
        if (r === "different") diff.push(L({ page: p.number, excerpt: ht.slice(0, 120) }));
        else if (r === "near") near.push(L({ page: p.number, excerpt: ht.slice(0, 120) }));
      }
      if (diff.length) {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首篇名與投稿篇名文字不一致", status: ocr ? MANUAL : FAIL,
          category: "elimination", severity: "critical", expected: title, actual: diff[0].excerpt,
          explanation: "報名登載之參賽篇名與內文頁首篇名文字不一致者淘汰；主副標題未完整列出亦同（QA項次10）。",
          fix: "把頁首改成與投稿篇名逐字相同（含主副標題、標點）。若是投稿篇名打錯，則修正篇名。",
          verify: "逐字比對頁首與投稿系統中輸入的篇名。", confidence: ocr ? 0.6 : 0.9, locations: diff }));
      } else if (near.length) {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首篇名與投稿篇名僅有全半形或標點差異", status: MANUAL,
          category: "elimination", severity: "high", expected: title, actual: near[0].excerpt,
          explanation: "官方規定「文字不一致」即淘汰；標點或全半形差異是否視為不一致可能有爭議，建議直接修正為完全相同。",
          fix: "將頁首與投稿篇名的冒號、破折號、空白統一為相同字元。", confidence: 0.6, locations: near }));
      } else {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首篇名與投稿篇名一致", status: PASS,
          category: "elimination", severity: "info", confidence: 0.9 }));
      }
    }
  }
  const badH = [], badHA = [];
  for (const p of withHeader) {
    for (const ln of pageHeaderLines(p)) {
      if (PAGE_NO.test(ln.text)) continue;
      const sz = ln.mainSize;
      if (sz && Math.abs(sz - hsize) > tol && !ocr) badH.push(loc(ln, `${ln.text.trim().slice(0, 30)}（${fmtG(sz)}級）`));
      const cx = (ln.bbox[0] + ln.bbox[2]) / 2;
      if (Math.abs(cx - p.width / 2) > ctol) badHA.push(loc(ln, `${ln.text.trim().slice(0, 30)}（未置中）`));
    }
  }
  group(ctx, "F01", "layout.header_size", "頁首字級不是 10 級", badH, { expected: "10 級字", actual: badH.length ? badH[0].excerpt : "", fixKey: "header" });
  group(ctx, "F01", "layout.header_align", "頁首未置中", badHA, { expected: "置中", actual: "靠左或靠右", fixKey: "header", confidence: 0.8 });
  const noNum = [], badF = [], badFA = [], nums = [];
  for (const p of pages) {
    const numLines = pageFooterLines(p).filter((l) => PAGE_NO.test(l.text));
    if (!numLines.length) { noNum.push(L({ page: p.number, excerpt: "此頁下方無頁碼" })); continue; }
    const ln = numLines[0];
    nums.push([p.number, parseInt(PAGE_NO.exec(ln.text)[2], 10)]);
    const sz = ln.mainSize;
    if (sz && Math.abs(sz - fsize) > tol && !ocr) badF.push(loc(ln, `頁碼 ${ln.text.trim()}（${fmtG(sz)}級）`));
    const cx = (ln.bbox[0] + ln.bbox[2]) / 2;
    if (Math.abs(cx - p.width / 2) > ctol) badFA.push(loc(ln, `頁碼 ${ln.text.trim()}（未置中）`));
  }
  group(ctx, "F01", "layout.footer_pagenum", "頁尾缺少頁碼", noNum, { expected: "每頁頁尾插入頁碼",
    actual: "缺頁碼頁：" + noNum.map((l) => l.page).join("、"), fixKey: "footer",
    explanation: "頁尾須插入頁碼（評審要點 貳、三）；第1頁無頁碼屬頁首頁尾格式不完整，併版面規定扣分（QA項次4）。", confidence: 0.85 });
  group(ctx, "F01", "layout.footer_size", "頁碼字級不是 10 級", badF, { expected: "10 級字", actual: badF.length ? badF[0].excerpt : "", fixKey: "footer" });
  group(ctx, "F01", "layout.footer_align", "頁碼未置中", badFA, { expected: "置中", actual: "靠左或靠右", fixKey: "footer", confidence: 0.8 });
  if (nums.length >= 2) {
    const offsets = new Set(nums.map(([pno, num]) => num - pno));
    if (offsets.size > 1) {
      ctx.add(finding({ rule_id: "F01", check: "layout.footer_sequence", title: "頁碼不連續", status: MANUAL, category: "format",
        expected: "頁碼依序遞增", actual: nums.slice(0, 10).map(([a, b]) => `第${a}頁印${b}`).join("、"),
        fix: WORD_HOWTO.footer, confidence: 0.6, locations: nums.map(([a, b]) => L({ page: a, excerpt: `頁碼 ${b}` })) }));
    }
  }
}

function pdfMarginsSpacing(ctx, spec) {
  const doc = ctx.doc;
  if (doc.ocrUsed) {
    ctx.add(finding({ rule_id: "F01", check: "layout.margins", title: "掃描版PDF：邊界與行距無法可靠判斷", status: MANUAL, category: "format", fix: WORD_HOWTO.margin, confidence: 0.0 }));
    return;
  }
  const m = spec.margins_cm;
  const lefts = [], rights = [], tops = [], bottoms = [], intrude = [];
  for (const p of doc.pages) {
    const pb = pageBodyLines(p);
    const body = pb.filter((l) => !p.tables.some((t) => inside(l.bbox, t)));
    if (!body.length) continue;
    lefts.push(Math.min(...body.map((l) => l.bbox[0])));
    rights.push(p.width - Math.max(...body.map((l) => l.bbox[2])));
    tops.push(Math.min(...body.map((l) => l.bbox[1])));
    bottoms.push(p.height - Math.max(...body.map((l) => l.bbox[3])));
    for (const l of pb) if (l.bbox[0] < m.left * CM - 4 || l.bbox[2] > p.width - m.right * CM + 4) intrude.push(loc(l, l.text.trim().slice(0, 40)));
    const hl = pageHeaderLines(p);
    for (const l of hl) if ((l.mainSize || 0) >= 11.5 && !PAGE_NO.test(l.text) && hl.length > 2) intrude.push(loc(l, "上邊界內出現正文：" + l.text.trim().slice(0, 30)));
  }
  if (!lefts.length) return;
  const est = { left: Math.min(...lefts) / CM, right: median(rights) / CM, top: Math.min(...tops) / CM, bottom: median(bottoms) / CM };
  ctx.data.margin_estimate_cm = Object.fromEntries(Object.entries(est).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  const actual = Object.entries(est).map(([k, v]) => `${k}≈${v.toFixed(2)}cm`).join("、");
  group(ctx, "F01", "layout.margin_intrusion", "文字或圖表超出 2 公分邊界", intrude, { expected: "四邊各留 2 公分", actual, fixKey: "margin", confidence: 0.8 });
  if (!intrude.length) {
    if (est.left > m.left + 0.3) {
      ctx.add(finding({ rule_id: "F01", check: "layout.margin_left", title: `左邊界估計約 ${est.left.toFixed(2)} 公分，不是 2 公分`,
        status: FAIL, category: "format", expected: "左邊界 2 公分", actual,
        explanation: "由全文最左側行首位置推估左邊界。Word 預設左右邊界為 3.17 公分，是常見錯誤。PDF文字範圍不完全等於Word設定，若您確定已設為2公分請教師確認。",
        fix: WORD_HOWTO.margin, confidence: 0.75 }));
    } else if (est.right > m.right + 0.6 || est.top > m.top + 0.7) {
      ctx.add(finding({ rule_id: "F01", check: "layout.margins", title: "上或右邊界可能大於 2 公分", status: MANUAL, category: "format",
        expected: "四邊各 2 公分", actual, explanation: "PDF 的文字實際範圍不一定等於 Word 邊界設定（例如段落未對齊右側），請以原始檔確認。",
        fix: WORD_HOWTO.margin, confidence: 0.45 }));
    } else {
      ctx.add(finding({ rule_id: "F01", check: "layout.margins", title: "邊界估計符合 2 公分", status: PASS, category: "format", severity: "info", actual, confidence: 0.6 }));
    }
  }
  const pitches = [];
  for (const p of doc.pages) {
    const body = pageBodyLines(p).filter((l) => (l.mainSize || 0) && Math.abs((l.mainSize || 0) - 12) < 0.6 && !p.tables.some((t) => inside(l.bbox, t)));
    body.sort((a, b) => a.bbox[1] - b.bbox[1]);
    for (let k = 0; k + 1 < body.length; k++) {
      const d = body[k + 1].bbox[1] - body[k].bbox[1];
      if (d > 8 && d < 60) pitches.push(d);
    }
  }
  if (pitches.length >= 8) {
    const med = median(pitches), ratio = med / 12, ls = spec.line_spacing;
    ctx.data.line_pitch_pt = Math.round(med * 10) / 10;
    if (ratio <= ls.pass_ratio_max) {
      ctx.add(finding({ rule_id: "F01", check: "layout.line_spacing", title: `行距推估為單行間距（行高約 ${med.toFixed(1)}pt）`, status: PASS, category: "format", severity: "info", confidence: 0.6 }));
    } else if (ratio <= ls.manual_ratio_max) {
      ctx.add(finding({ rule_id: "F01", check: "layout.line_spacing", title: `行高約 ${med.toFixed(1)}pt，可能不是單行間距`, status: MANUAL,
        category: "format", expected: "單行間距", actual: `行高/字高 ≈ ${ratio.toFixed(2)}`,
        explanation: "PDF 行距無法準確反推原始段落設定；Word「貼齊格線」也會使單行間距行高變大。請以原始檔確認行距設定。",
        fix: WORD_HOWTO.spacing, confidence: 0.4 }));
    } else {
      ctx.add(finding({ rule_id: "F01", check: "layout.line_spacing", title: `行高約 ${med.toFixed(1)}pt，明顯大於單行間距`, status: FAIL,
        category: "format", expected: "單行間距", actual: `行高/字高 ≈ ${ratio.toFixed(2)}（約1.5倍或2倍行高）`, fix: WORD_HOWTO.spacing, confidence: 0.7 }));
    }
  }
  const left = Math.min(...lefts);
  const starts = [];
  const listRe = /^\s*([一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\d+[、.]|（\d+）|[壹貳參叁肆伍陸]|圖|表)/;
  for (const p of doc.pages) {
    const body = [...pageBodyLines(p)].sort((a, b) => a.bbox[1] - b.bbox[1]);
    for (let k = 0; k + 1 < body.length; k++) {
      const a = body[k], b = body[k + 1];
      if (a.bbox[2] < p.width - m.right * CM - 30 && (b.mainSize || 0) && Math.abs(b.mainSize - 12) < 0.6 && b.text.trim().length > 20 && !listRe.test(b.text)) {
        starts.push(Math.round((b.bbox[0] - left) / 6) * 6);
      }
    }
  }
  const c = counter(starts);
  if (starts.length >= 6 && c.size > 1) {
    const [, cnt] = mostCommon(c, 1)[0];
    if ((starts.length - cnt) / starts.length >= 0.25) {
      ctx.add(finding({ rule_id: "F01", check: "layout.paragraph_indent", title: "段落開頭縮排可能不一致", status: MANUAL, category: "format",
        expected: "段落開頭整齊一致", actual: "縮排距離分布：" + mostCommon(c, 4).map(([k, v]) => `${k}pt×${v}`).join("、"),
        explanation: "段落開頭須整齊一致（評審要點 貳、二、（四））。此為由PDF位置推估，條列項目也可能造成差異。",
        fix: "全選正文 → 段落 → 指定方式「第一行」縮排 2 字元，所有段落使用相同設定。", confidence: 0.4 }));
    }
  }
}

function docxPageRules(ctx, spec) {
  const info = ctx.doc.docx;
  ctx.add(finding({ rule_id: "E11", check: "document.file_type", title: "DOCX 不是正式投稿檔案格式", status: INFO, category: "eligibility",
    severity: "high", expected: "正式投稿須為 PDF（≤5MB）", actual: "DOCX（撰寫階段預檢）",
    explanation: "本次為撰寫階段預檢結果，不代表已符合正式投稿檔案規定。", fix: "完成修改後，於 Word「另存新檔 → PDF」並以 PDF 重新檢核。", confidence: 1.0 }));
  const n = info.estimatedPages;
  if (n == null) {
    ctx.add(finding({ rule_id: "E06", check: "document.page_count", title: "無法得知 DOCX 頁數", status: MANUAL, category: "elimination",
      expected: "4-10 頁（含附錄）", actual: "未知", fix: "請轉為PDF後重新檢核頁數。", confidence: 0.0 }));
  } else if (n < 4 || n > 10) {
    ctx.add(finding({ rule_id: "E06", check: "document.page_count", title: `Word 記錄頁數 ${n} 頁，可能不在 4-10 頁`, status: MANUAL,
      category: "elimination", severity: "critical", expected: "4-10 頁（含附錄）", actual: `約 ${n} 頁（估計）`,
      explanation: "DOCX 頁數依 Word 最後儲存時的分頁估計，轉為 PDF 後可能不同；請以PDF為準。", fix: "精簡或補充內容，轉為 PDF 後再確認。", confidence: 0.6 }));
  } else {
    ctx.add(finding({ rule_id: "E06", check: "document.page_count", title: `Word 記錄頁數約 ${n} 頁（估計值）`, status: PASS, category: "elimination", severity: "info", confidence: 0.6 }));
  }
  const p = spec.page;
  if (info.pageWidthPt) {
    const [a, b] = [info.pageWidthPt, info.pageHeightPt].sort((x, y) => x - y);
    if (Math.abs(a - p.width_pt) > p.tolerance_pt || Math.abs(b - p.height_pt) > p.tolerance_pt) {
      group(ctx, "F01", "layout.paper_size", "紙張不是 A4", [L({ excerpt: `${(a / CM).toFixed(1)}×${(b / CM).toFixed(1)}cm` })],
        { expected: "A4", actual: `${(a / CM).toFixed(1)}×${(b / CM).toFixed(1)}cm`, fixKey: "margin", confidence: 1.0 });
    }
    if (info.pageWidthPt > info.pageHeightPt) group(ctx, "F01", "layout.orientation", "頁面為橫向", [L({ excerpt: "橫向" })], { expected: "直式", confidence: 1.0 });
  }
  const bad = Object.entries(info.marginsCm).filter(([k, v]) => v != null && Math.abs(v - spec.margins_cm[k]) > 0.05);
  const zhK = { top: "上", bottom: "下", left: "左", right: "右" };
  if (bad.length) {
    group(ctx, "F01", "layout.margins", "邊界不是 2 公分", bad.map(([k, v]) => L({ excerpt: `${zhK[k]}邊界 ${v}cm` })),
      { expected: "上下左右 2 公分", actual: Object.entries(info.marginsCm).map(([k, v]) => `${zhK[k]} ${v}cm`).join("、"), fixKey: "margin", confidence: 1.0 });
  } else {
    ctx.add(finding({ rule_id: "F01", check: "layout.margins", title: "邊界設定為 2 公分", status: PASS, category: "format", severity: "info", confidence: 1.0 }));
  }
  const badLs = ctx.doc.body.filter((l) => l.lineSpacing && l.lineSpacing !== "single").map((l) => loc(l, `${l.text.trim().slice(0, 30)}（${l.lineSpacing}）`));
  group(ctx, "F01", "layout.line_spacing", "段落行距不是單行間距", badLs, { expected: "單行間距", actual: badLs.length ? badLs[0].excerpt : "", fixKey: "spacing", confidence: 0.95 });
}

function docxHeaderFooter(ctx) {
  const info = ctx.doc.docx, title = ctx.inputs.title.trim();
  const ht = info.headerParagraphs.filter((l) => l.text.trim()).map((l) => l.text.trim()).join(" ");
  if (!ht) {
    ctx.add(finding({ rule_id: "E03", check: "layout.header_presence", title: "文件沒有設定頁首", status: FAIL, category: "elimination",
      severity: "critical", expected: "每頁頁首為篇名", actual: "頁首空白", explanation: "全篇無頁首予以淘汰。", fix: WORD_HOWTO.header, confidence: 0.9 }));
  } else {
    if (info.firstPageDifferent) {
      group(ctx, "F01", "layout.header_partial", "勾選了「第一頁不同」，第1頁可能沒有頁首或頁碼", [L({ excerpt: "首頁不同" })],
        { expected: "每頁皆有頁首頁碼", fixKey: "header", confidence: 0.7 });
    }
    if (title) {
      const r = titleCompare(ht, title);
      if (r === "different") {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首篇名與投稿篇名文字不一致", status: FAIL,
          category: "elimination", severity: "critical", expected: title, actual: ht,
          explanation: "參賽篇名與內文頁首篇名文字不一致者淘汰。", fix: "將頁首改成與投稿篇名逐字相同。", confidence: 0.9 }));
      } else if (r === "near") {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首與篇名僅有全半形或標點差異", status: MANUAL,
          category: "elimination", severity: "high", expected: title, actual: ht, fix: "統一為完全相同的字元。", confidence: 0.6 }));
      } else {
        ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "頁首篇名與投稿篇名一致", status: PASS, category: "elimination", severity: "info", confidence: 0.9 }));
      }
    } else {
      ctx.add(finding({ rule_id: "E04", check: "layout.header_title_match", title: "未輸入預計投稿篇名，無法比對頁首", status: MANUAL,
        category: "elimination", severity: "high", expected: "投稿篇名＝頁首篇名", actual: "未提供投稿篇名",
        fix: "請在上方輸入完整投稿篇名（含主副標題）後重新檢核。", confidence: 0.0 }));
    }
    const bad = info.headerParagraphs.filter((l) => l.text.trim() && l.mainSize && Math.abs(l.mainSize - 10) > 0.3).map((l) => loc(l, `${l.text.trim().slice(0, 30)}（${l.mainSize}級）`));
    group(ctx, "F01", "layout.header_size", "頁首字級不是 10 級", bad, { expected: "10 級", fixKey: "header", confidence: 0.95 });
    const bada = info.headerParagraphs.filter((l) => l.text.trim() && l.align !== "center").map((l) => loc(l));
    group(ctx, "F01", "layout.header_align", "頁首未置中", bada, { expected: "置中", fixKey: "header", confidence: 0.9 });
  }
  if (!info.footerHasPageField) {
    group(ctx, "F01", "layout.footer_pagenum", "頁尾沒有頁碼欄位", [L({ excerpt: "頁尾無 PAGE 欄位" })], { expected: "頁尾插入頁碼", fixKey: "footer", confidence: 0.8 });
  } else {
    const bada = info.footerParagraphs.filter((l) => l.text.trim() && l.align !== "center").map((l) => loc(l));
    group(ctx, "F01", "layout.footer_align", "頁碼未置中", bada, { expected: "置中", fixKey: "footer", confidence: 0.8 });
  }
}

function quoteRanges(text) {
  const out = [], stack = [];
  [...text].forEach((ch, i) => {
    if ("「『“".includes(ch)) stack.push(i);
    else if ("」』”".includes(ch) && stack.length) out.push([stack.pop(), i]);
  });
  return out;
}

function spanRules(ctx, spec, lang) {
  const doc = ctx.doc;
  const fonts = spec.fonts[lang];
  const accepted = new Set(fonts.accepted);
  const acceptedLatin = new Set(fonts.accepted_latin || fonts.accepted);
  const ignored = new Set(spec.fonts.ignored_symbol_fonts);
  const bodySz = spec.sizes.body_pt, tol = spec.sizes.tolerance_pt;
  const refs = ctx.sections.references || {};
  const refRange = refs.start != null ? [refs.start, refs.end ?? refs.start] : null;
  const headingIdx = new Set(Object.values(ctx.sections).filter((v) => v.start != null).map((v) => v.start));
  const ocr = doc.ocrUsed;
  const badFont = [], unknownFont = [], timesFont = [], badSize = [], tableSize = [], badColor = [], nearBlack = [];
  const boldBad = [], boldHeading = [], italicBad = [], italicMaybe = [], underlineBad = [];
  const fontCounter = new Map();
  const allLines = ctx.lines.map((l, i) => [i, l, "body"]);
  if (doc.kind === "pdf") for (const p of doc.pages) for (const l of [...pageHeaderLines(p), ...pageFooterLines(p)]) allLines.push([-1, l, "hf"]);
  else for (const l of [...doc.docx.headerParagraphs, ...doc.docx.footerParagraphs]) allLines.push([-1, l, "hf"]);
  const tablesByPage = doc.kind === "pdf" ? Object.fromEntries(doc.pages.map((p) => [p.number, p.tables])) : {};
  for (const [idx, ln, zone] of allLines) {
    const lineText = ln.text;
    const prevT = idx > 0 ? ctx.lines[idx - 1].text : "";
    const nextT = idx >= 0 && idx < ctx.lines.length - 1 ? ctx.lines[idx + 1].text : "";
    const qranges = quoteRanges(prevT + lineText + nextT);
    const offset = [...prevT].length;
    const inRefs = inRange(idx, refRange);
    const inTable = doc.kind === "pdf" && (tablesByPage[ln.page] || []).some((t) => inside(ln.bbox, t));
    let pos = 0;
    for (const sp of ln.spans) {
      const t = sp.text;
      const start = offset + pos;
      const tl = [...t].length;
      pos += tl;
      if (!t.trim()) continue;
      const [zh, lat] = charSlots(t);
      const ex = t.trim().slice(0, 20);
      if (!ocr && !ignored.has(sp.font)) {
        fontCounter.set(sp.font, (fontCounter.get(sp.font) || 0) + zh + lat);
        if (!sp.fontDecoded || sp.font === "?") {
          if (zh + lat) unknownFont.push(loc(ln, `「${ex}」字型名稱：${(sp.fontRaw || "").slice(0, 40)}`));
        } else if (sp.font === "Times" && lat) timesFont.push(loc(ln, `「${ex}」${sp.fontRaw}`));
        else if ((zh && !accepted.has(sp.font)) || (lat && !zh && !acceptedLatin.has(sp.font))) badFont.push(loc(ln, `「${ex}」使用 ${sp.font}`));
      }
      if (zone === "body" && sp.size && !ocr) {
        if (Math.abs(sp.size - bodySz) > tol && !(sp.size < 9 && t.trim().length <= 3)) (inTable ? tableSize : badSize).push(loc(ln, `「${ex}」${fmtG(sp.size)}級`));
      }
      if (sp.color != null && sp.color !== 0 && !ocr) {
        const r = (sp.color >> 16) & 255, g = (sp.color >> 8) & 255, b = sp.color & 255;
        (Math.max(r, g, b) < 0x30 ? nearBlack : badColor).push(loc(ln, `「${ex}」#${sp.color.toString(16).toUpperCase().padStart(6, "0")}`));
      }
      if (zone !== "body" || inRefs) {
        if (sp.underline && zone === "body") underlineBad.push(loc(ln, `「${ex}」底線（參考文獻網址常因超連結產生）`));
        continue;
      }
      const insideQuote = qranges.some(([a, b]) => a <= start && start + tl - 1 <= b + 1);
      if (sp.bold && !insideQuote) (headingIdx.has(idx) || lineText.trim().length <= 25 ? boldHeading : boldBad).push(loc(ln, `「${ex}」粗體`));
      if (sp.italic && !insideQuote) {
        if (lat && !zh && t.trim().split(/\s+/).length <= 4) italicMaybe.push(loc(ln, `「${ex}」斜體`));
        else italicBad.push(loc(ln, `「${ex}」斜體`));
      }
      if (sp.underline) underlineBad.push(loc(ln, `「${ex}」底線`));
    }
  }
  ctx.data.font_usage = Object.fromEntries(mostCommon(fontCounter, 10));
  const expFont = lang === "zh" ? "中文：新細明體；英數字：新細明體或 Times New Roman" : "Times New Roman";
  group(ctx, "F01", "layout.font", "字型不符規定", badFont, { expected: expFont, actual: "使用字型統計：" + Object.keys(ctx.data.font_usage).slice(0, 5).join("、"), fixKey: "font", confidence: 0.85 });
  group(ctx, "F01", "layout.font_unknown", "字型名稱無法辨識，需人工確認", unknownFont, { status: MANUAL, expected: expFont,
    actual: "PDF 內嵌字型名稱為編碼或子集名稱", fixKey: "font", confidence: 0.3,
    explanation: "PDF 嵌入字型名稱可能經過編碼，無法辨識不代表格式錯誤，請用原始 Word 檔確認字型設定。" });
  group(ctx, "F01", "layout.font_times", "使用 Times（非 Times New Roman），需人工確認", timesFont, { status: MANUAL,
    expected: "Times New Roman", actual: "Times / Times-Roman", fixKey: "font", confidence: 0.4,
    explanation: "Times 與 Times New Roman 外觀幾乎相同，可能是 PDF 轉檔替代字型，請以原始檔確認。" });
  group(ctx, "F01", "layout.font_size", "正文字級不是 12 級", badSize, { expected: "正文（含圖表標題、資料來源）12 級字", actual: badSize.length ? badSize[0].excerpt : "", fixKey: "size", confidence: 0.9 });
  group(ctx, "F01", "layout.font_size_table", "表格內文字不是 12 級（需確認）", tableSize, { status: MANUAL,
    expected: "通篇 12 級字", actual: tableSize.length ? tableSize[0].excerpt : "", fixKey: "size", confidence: 0.5,
    explanation: "評審QA項次2：通篇12級字，包含圖表標題與資料來源。表格內文字是否須為12級，官方未逐項說明，請教師確認。" });
  group(ctx, "F01", "layout.color", "文字不是黑色", badColor, { expected: "黑色字體", actual: badColor.length ? badColor[0].excerpt : "", fixKey: "color", confidence: 0.9 });
  group(ctx, "F01", "layout.color_near_black", "文字為接近黑色的深灰色（需確認）", nearBlack, { status: MANUAL, expected: "黑色", fixKey: "color", confidence: 0.4 });
  group(ctx, "F01", "layout.bold", "正文使用粗體（非直接引用）", boldBad, { expected: "不可使用粗體（直接引用原文及參考文獻書名、期刊名、卷期除外）",
    actual: boldBad.length ? boldBad[0].excerpt : "", fixKey: "style", confidence: 0.8 });
  group(ctx, "F01", "layout.bold_heading", "標題使用粗體", boldHeading, { expected: "官方粗體例外僅限直接引用原文與參考文獻書名、期刊名、卷期",
    actual: boldHeading.length ? boldHeading[0].excerpt : "", fixKey: "style", confidence: 0.75,
    explanation: "評審要點 貳、一、（三）規定不可使用粗體，例外不包含標題。不符版面規定屬 F01，同類型只扣1分。" });
  group(ctx, "F01", "layout.italic", "正文使用斜體", italicBad, { expected: "不可使用斜體（參考文獻英文書名、期刊名、卷期除外）", fixKey: "style", confidence: 0.8 });
  group(ctx, "F01", "layout.italic_term", "英文詞語使用斜體（可能為學門專有名詞，需確認）", italicMaybe, { status: MANUAL,
    expected: "各學門專有名詞依學門標準（如學名斜體）可例外", fixKey: "style", confidence: 0.4 });
  group(ctx, "F01", "layout.underline", "文字使用底線", underlineBad, { expected: "不可使用底線", fixKey: "style", confidence: 0.7 });
}

function punctuation(ctx, lang) {
  const refs = ctx.sections.references || {};
  const refStart = refs.start == null ? 1e9 : refs.start;
  const refEnd = refs.end == null ? refStart : refs.end;
  const items = [];
  if (lang === "zh") {
    const pat = new RegExp(`[${HAN}][,;:?!]|[,;:?!][${HAN}]|\\([^()]*[${HAN}][^()]*\\)`, "g");
    ctx.lines.forEach((ln, i) => {
      if (refStart <= i && i < refEnd) return;
      const t = ln.text;
      for (const m of finditer(pat, t)) {
        const s = m[0];
        if (/\d{4}|無日期|n\.d\./.test(s)) continue;
        if (/https?:\/\//.test(t.slice(Math.max(0, m.index - 30), m.index + s.length + 5))) continue;
        items.push(loc(ln, `…${t.slice(Math.max(0, m.index - 6), m.index + s.length + 6)}…（半形「${s.length <= 3 ? s : s[0] + "…" + s[s.length - 1]}」）`));
      }
    });
  } else {
    const pat = /[，。；：？！（）「」]/g;
    ctx.lines.forEach((ln, i) => {
      if (refStart <= i && i < refEnd) return;
      for (const m of finditer(pat, ln.text)) items.push(loc(ln, `…${ln.text.slice(Math.max(0, m.index - 8), m.index + 9)}…（全形「${m[0]}」）`));
    });
  }
  group(ctx, "F01", "layout.punctuation", lang === "zh" ? "中文使用半形標點" : "英文使用全形標點", items,
    { expected: "中文用全形標點，英文用半形標點", actual: items.length ? items[0].excerpt : "", fixKey: "punct", confidence: 0.8 });
}

function headingAlone(ctx) {
  const pat = /^\s*([一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)\s*([^，。：:]{2,14})[：:]\s*\S{6,}/;
  const items = ctx.lines.filter((ln) => pat.test(ln.text)).map((ln) => loc(ln, ln.text.trim().slice(0, 40)));
  if (items.length) {
    group(ctx, "F01", "layout.heading_alone", "標題可能未單獨成行", items, { status: MANUAL, expected: "所有標題皆須單獨成行",
      actual: items[0].excerpt, confidence: 0.45, explanation: "偵測到「一、標題：內文…」寫法。若這是子標題，須單獨成行；若是條列說明則不受影響。",
      fix: "把子標題獨立成一行，內文從下一行開始。" });
  }
  for (const v of Object.values(ctx.sections)) {
    if (v.not_alone) group(ctx, "F01", "layout.heading_alone", "大標題未單獨成行", [loc(v.line)], { expected: "標題單獨成行",
      actual: v.heading.slice(0, 40), confidence: 0.85, fix: "在大標題後按 Enter，使內文從下一行開始。" });
  }
}

// ═════════════════ 引註與參考文獻（citations.py） ═════════════════
const URL_RE = /https?:\/\/\S+|www\.\S+/;
const ZH_NARR = new RegExp(`([${HAN}A-Za-z·．\\.、〔〕\\[\\]（）]{1,24}?)\\s*[（(]\\s*(${YEAR})(年[^）)]{0,12})?\\s*[）)]`, "dg");
const ZH_PAREN = new RegExp(`[（(]([^（）()]{1,120}?[，,]\\s*${YEAR}[^（）()]{0,12})[）)]`, "g");
const EN_NARR = new RegExp(`([A-Z][A-Za-z\\-']+(?:\\s+(?:et al\\.|and|&)(?:\\s+[A-Z][A-Za-z\\-']+)?)?)\\s*\\(\\s*(${YEAR})\\s*\\)`, "g");
const INTERVIEW = /訪談|受訪者|Interview/i;
const FOOTNOTE = /(註[一二三四五六七八九十\d]+|\[\d{1,2}\]|［\d{1,2}］)/g;
const FORBIDDEN = /ptt\.cc|dcard\.tw|mobile01\.com|zhihu\.com|answers\.yahoo|knowledge\.yahoo|tw\.knowledge|quora\.com|reddit\.com|zhidao\.baidu|discord|line\.me\/ti|forum|論壇|知識\+|批踢踢/i;
const WIKI = /wikipedia\.org|維基百科/i;
const NEWSPAPERS = ["聯合新聞網", "聯合報", "自由時報", "中國時報", "中時新聞網", "經濟日報", "工商時報", "人間福報", "蘋果日報", "蘋果新聞網", "國語日報", "臺灣時報", "台灣時報", "民眾日報", "更生日報", "中華日報", "Taipei Times", "The China Post", "New York Times", "The Guardian", "Washington Post"];
const NEWS_HOSTS = ["udn.com", "ltn.com.tw", "chinatimes.com", "money.udn.com", "ctee.com.tw", "merit-times.com", "appledaily", "mdnkids.com", "taipeitimes.com", "nytimes.com", "theguardian.com", "washingtonpost.com"];
const EBOOK_HOSTS = ["ebook", "hyread", "readmoo", "books.google", "airitibooks", "udn.com/ebook"];
const PUBLISHER_HINT = /出版|書局|書店|文化|圖書|公司|出版社|大學|Press|Publish|Books|Wiley|Pearson|Springer|Routledge|Sage|McGraw|Harper|Elsevier|Author\./i;
const JOURNAL_VOL = /[，,]\s*\d+\s*[（(]\s*\d+\s*[）)]\s*[，,]\s*\d+\s*[-–－~]\s*\d+|[，,]\s*\d+\s*[，,]\s*\d+\s*[-–－~]\s*\d+/;
const THESIS = /碩士論文|博士論文|學位論文|thesis|dissertation/i;
const LAW = new RegExp(`^[${HAN}]{2,25}(法|條例|規則|辦法|細則|準則)[（(]\\d{4}`);
export const KIND_LABELS = {
  book: "書籍", journal: "期刊論文", ejournal: "電子期刊", collection: "文集論文", thesis: "學位論文",
  ethesis: "電子學位論文", newspaper: "報紙", enewspaper: "電子報（傳統報紙網站）", law: "法規",
  ebook: "電子書", web: "網路相關資源", unknown: "無法判斷",
};

function authorKey(author, lang) {
  let a = author.replace(/[（(](主編|編|譯|編著|著|Eds?\.?)[）)]/g, "").trim();
  a = a.replace(/（/g, "(").replace(/）/g, ")").replace(/\(.*?\)/g, "").replace(/〔.*?〕|\[.*?\]/g, "");
  if (lang === "en" || /^[A-Za-z]/.test(a)) {
    const first = a.split(/,|&| and /)[0].trim();
    return first.includes(" ") && !a.includes(",") ? first.split(/\s+/).pop().toLowerCase() : first.toLowerCase();
  }
  return a.split(/[、，,]/)[0].trim().replace(/\s+/g, "");
}

function hostOf(url) {
  try { return new URL(url.startsWith("http") ? url : "http://" + url).host.toLowerCase(); } catch (e) { return ""; }
}

function classify(ref) {
  const t = ref.text;
  const um = URL_RE.exec(t);
  ref.url = um ? rstripChars(um[0], "。.)）") : "";
  const host = ref.url ? hostOf(ref.url) : "";
  ref.forbidden = FORBIDDEN.test(t);
  ref.wikipedia = WIKI.test(t);
  let kind;
  if (LAW.test(t)) kind = "law";
  else if (THESIS.test(t)) kind = ref.url ? "ethesis" : "thesis";
  else if (/載於|In\s+[A-Z].*\(Eds?\.\)/.test(t)) kind = "collection";
  else if (JOURNAL_VOL.test(t) || /,\s*\d+\(\d+\),\s*\d+/.test(t)) kind = ref.url ? "ejournal" : "journal";
  else if (NEWSPAPERS.some((n) => t.includes(n)) || NEWS_HOSTS.some((h) => host.includes(h))) kind = ref.url ? "enewspaper" : "newspaper";
  else if (ref.url && EBOOK_HOSTS.some((h) => host.includes(h) || ref.url.includes(h))) kind = "ebook";
  else if (ref.url) kind = "web";
  else if (PUBLISHER_HINT.test(ref.rest)) kind = "book";
  else kind = "unknown";
  if (host.includes("shs.edu.tw") || host.includes("twsf.ntsec") || t.includes("科展")) kind = "web";
  ref.kind = kind;
  ref.kind_label = KIND_LABELS[kind];
}

function formatCheck(ref) {
  const t = ref.text, issues = ref.format_issues;
  if (!ref.parsed) { issues.push("無法辨識「作者（年代）。」的開頭格式"); return; }
  if (ref.lang === "zh") {
    const m = /^[^（(]+([（(])[^）)]*([）)])(.?)/.exec(t);
    if (m) {
      if (m[1] === "(" || m[2] === ")") issues.push("中文文獻年代請使用全形括號「（）」");
      if (ref.kind !== "law" && m[3] !== "。") issues.push("年代括號後應接全形句號「。」");
    }
    if (ref.kind === "web" && /^\d{4}[a-z]?$/.test(ref.year) && !ref.date_detail) issues.push("網路資源應寫登載年月日（如：2020年3月12日）；無日期者寫（無日期）並加註擷取日期");
    if (ref.year === "無日期" && ref.kind === "web" && !t.includes("擷取")) issues.push("無日期的網路資料須註明「擷取日期，取自網址」");
    if ((ref.kind === "journal" || ref.kind === "ejournal") && !/\d+\s*[-–－~]\s*\d+/.test(t)) issues.push("期刊論文須列起訖頁碼");
  } else {
    if (!new RegExp(`^.+?\\.?\\s*\\(${YEAR}`).test(t)) issues.push("英文文獻應為 Author, A. A. (Year). Title. 的格式");
    else if (!/\)\./.test(t.slice(0, 120))) issues.push("年代括號後應接句點「).」");
  }
}

function isCategoryLabel(t) {
  t = t.trim();
  if (new RegExp(YEAR).test(t)) return false;
  return t.length <= 14 && /^([一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\d+[.、])?\s*(中文|英文|外文|日文)?(部分|文獻|書籍類?|期刊類?|網路資源類?|網路相關資源|報紙類?|學位論文類?|論文類?|其他)/.test(t);
}

function splitEntries(ctx) {
  const sl = ctx.sectionLines("references");
  if (!sl.length) return [];
  const entries = [];
  if (ctx.doc.kind === "docx") {
    for (const [i, ln] of sl) { const t = ln.text.trim(); if (t) entries.push([t, [i]]); }
    return entries.filter((e) => !isCategoryLabel(e[0]));
  }
  const xs = sl.filter(([, ln]) => ln.text.trim()).map(([, ln]) => ln.bbox[0]);
  if (!xs.length) return [];
  const minX = Math.min(...xs);
  const hanging = xs.some((x) => x > minX + 8);
  const startPat = new RegExp(`^\\s*(\\[?\\d{1,2}[\\].、]\\s*)?([^（(。]{1,60}[（(]\\s*${YEAR}|[A-Z][^()]{1,120}\\(\\s*${YEAR}|[${HAN}]{2,25}(法|條例)[（(])`);
  for (const [i, ln] of sl) {
    const t = ln.text.trim();
    if (!t || isCategoryLabel(t)) continue;
    const atLeft = Math.abs(ln.bbox[0] - minX) < 4;
    let isStart = hanging ? atLeft && (startPat.test(t) || !entries.length) : startPat.test(t) || !entries.length;
    if (hanging && atLeft && !startPat.test(t) && entries.length && /[。./]$/.test(entries[entries.length - 1][0].trimEnd())) isStart = true;
    if (isStart) entries.push([t, [i]]);
    else {
      const [prev, ids] = entries[entries.length - 1];
      const joiner = new RegExp(`[${HAN}/\\-]$`).test(prev) || new RegExp(`^[${HAN}]`).test(t) ? "" : " ";
      entries[entries.length - 1] = [prev + joiner + t, [...ids, i]];
    }
  }
  return entries;
}

function parseReferences(ctx) {
  return splitEntries(ctx).map(([text0, ids], n) => {
    const text = text0.replace(/^\s*(\[\d{1,2}\]|\d{1,2}[.、])\s*/, "").trim();
    const lang = new RegExp(`^[${HAN}]`).test(text) ? "zh" : "en";
    const ref = { idx: n, text, line_ids: ids, page: ctx.lines[ids[0]].page, author: "", author_key: "", year: "", date_detail: "",
      rest: "", lang, kind: "unknown", kind_label: "", url: "", parsed: false, format_issues: [], cited_at: [], forbidden: false, wikipedia: false };
    const m = lang === "zh"
      ? new RegExp(`^(?<author>[^（(]+?)\\s*[（(]\\s*(?<year>${YEAR})(?<date>[^）)]*)[）)]\\s*[。.]?\\s*(?<rest>.*)$`).exec(text)
      : new RegExp(`^(?<author>.+?)\\.?\\s*\\(\\s*(?<year>${YEAR})(?<date>[^)]*)\\)\\.?\\s*(?<rest>.*)$`).exec(text);
    if (m) {
      ref.parsed = true;
      ref.author = m.groups.author.trim();
      ref.year = m.groups.year;
      ref.date_detail = stripChars(m.groups.date, " ,，");
      ref.rest = m.groups.rest;
      ref.author_key = authorKey(ref.author, lang);
    }
    classify(ref);
    formatCheck(ref);
    return ref;
  });
}

function* splitParen(inner) {
  for (const part of inner.split(/[；;]/)) {
    const m = new RegExp(`^\\s*(.+?)\\s*[，,]\\s*(${YEAR})`).exec(part.trim());
    if (m) yield [m[1].trim(), m[2], part.trim()];
  }
}

function bodyIds(ctx, refsRange) {
  const ids = [];
  for (let i = 0; i < ctx.lines.length; i++) if (!inRange(i, refsRange) && (ctx.appendixStart == null || i < ctx.appendixStart)) ids.push(i);
  return ids;
}

function findCitations(ctx, refsRange) {
  const out = [];
  const ids = bodyIds(ctx, refsRange);
  if (!ids.length) return out;
  const ti = TextIndex.build(ctx.lines, ids, ctx.inputs.language === "zh" ? "" : " ");
  const t = ti.text;
  const spans = [];
  for (const m of finditer(ZH_PAREN, t)) {
    const inner = m[1];
    spans.push([m.index, m.index + m[0].length]);
    const lineId = ti.lineAt(m.index);
    for (const [author, year, part] of splitParen(inner)) {
      const kind = INTERVIEW.test(author) ? "interview" : "parenthetical";
      const lang = /^[A-Za-z]/.test(author) ? "en" : "zh";
      const c = { raw: m[0], author, year, kind, line_id: lineId, lang, format_issues: [], matched: null, year_mismatch_ref: null };
      if (lang === "zh" && kind !== "interview") {
        if (m[0][0] === "(" || m[0][m[0].length - 1] === ")") c.format_issues.push("中文文獻引註請用全形括號「（作者，年代）」");
        if (new RegExp(`[${HAN}],`).test(part)) c.format_issues.push("中文引註作者與年代之間請用全形逗號「，」");
        if ((author.match(/、/g) || []).length >= 2) c.format_issues.push("作者3人以上只列第一位，其他以「等」呈現");
      }
      if (lang === "en" && (author.match(/,/g) || []).length >= 2 && !author.includes("et al")) c.format_issues.push("英文作者3人以上只列第一位，其他以 et al. 呈現");
      out.push(c);
    }
  }
  for (const m of finditer(ZH_NARR, t)) {
    const s2 = m.indices[2][0];
    if (spans.some(([a, b]) => a <= s2 && s2 <= b)) continue;
    const pre = m[1];
    if (/^[A-Za-z]/.test(pre.trim())) continue;
    const c = { raw: m[0], author: stripChars(pre, "、，。：「」 "), year: m[2], kind: "narrative", line_id: ti.lineAt(s2), lang: "zh", format_issues: [], matched: null, year_mismatch_ref: null };
    if (m[0].includes("(") || m[0].includes(")")) c.format_issues.push("中文文獻引註請用全形括號「作者（年代）」");
    out.push(c);
  }
  for (const m of finditer(EN_NARR, t)) {
    if (spans.some(([a, b]) => a <= m.index && m.index <= b)) continue;
    out.push({ raw: m[0], author: m[1], year: m[2], kind: "narrative", line_id: ti.lineAt(m.index), lang: "en", format_issues: [], matched: null, year_mismatch_ref: null });
  }
  return out;
}

function matchCitation(c, refs) {
  const cand = [];
  for (const r of refs) {
    if (!r.author_key) continue;
    let ok;
    if (c.lang === "en" || r.lang === "en") ok = r.author_key && c.author.toLowerCase().includes(r.author_key.toLowerCase());
    else {
      const a = c.author.replace(/\s+/g, "");
      const key = r.author_key;
      const abbrev = [...r.author.matchAll(/〔(.*?)〕|\[(.*?)\]/g)].flatMap((x) => [x[1], x[2]]);
      ok = a.includes(key) || (a.length >= 2 && key.includes(a)) || abbrev.some((x) => x && a.includes(x));
    }
    if (ok) cand.push(r);
  }
  for (const r of cand) {
    if (r.year === c.year || (r.year.slice(0, 4) === c.year.slice(0, 4) && c.year.length === 4 && cand.filter((x) => x.year.slice(0, 4) === c.year.slice(0, 4)).length === 1)) {
      c.matched = r.idx;
      return;
    }
  }
  if (cand.length) c.year_mismatch_ref = cand[0].idx;
}

function citationsRun(ctx) {
  const rs = ctx.sections.references || {};
  const refsRange = rs.start != null ? [rs.start, rs.end ?? rs.start] : null;
  const refs = parseReferences(ctx);
  const cites = findCitations(ctx, refsRange);
  for (const c of cites) {
    if (c.kind === "interview") continue;
    matchCitation(c, refs);
    if (c.matched != null) {
      const ln = ctx.lines[c.line_id];
      refs[c.matched].cited_at.push({ page: ln.page, para: ln.para, text: c.raw });
    }
  }
  ctx.data.references = refs;
  ctx.data.citations = cites;

  const foot = [];
  ctx.lines.forEach((ln, i) => { if (!inRange(i, refsRange)) for (const m of finditer(FOOTNOTE, ln.text)) foot.push(loc(ln, m[0])); });
  const fmtCites = cites.filter((c) => c.format_issues.length).map((c) => loc(ctx.lines[c.line_id], `${c.raw}：${c.format_issues.join("；")}`));
  const fmtRefs = refs.filter((r) => r.format_issues.length).map((r) => L({ page: r.page, excerpt: `${r.text.slice(0, 60)}：${r.format_issues.join("；")}` }));
  const f02 = [...foot, ...fmtCites, ...fmtRefs];
  if (f02.length) {
    ctx.add(finding({ rule_id: "F02", check: "citations.format", title: `內文引註或參考文獻格式錯誤（${f02.length}處）`, status: FAIL,
      category: "citation", expected: "內文：（姓名，年代）或姓名（年代）；參考文獻依官方格式範例", actual: f02[0].excerpt,
      explanation: "屬扣1分第2類（F02）。多處錯誤不累計（QA項次30），但全部修正才能恢復分數。",
      fix: "依「引註及參考文獻格式範例」逐筆修正：中文用全形（，）。、英文用半形；不可使用註一或頁下註；網路資源寫登載年月日。",
      verify: "對照官方範例逐筆檢查每一筆參考文獻與每一處內文引註。", confidence: 0.75, locations: f02 }));
  }
  if (rs.start == null) return;
  if (!refs.length) {
    ctx.add(finding({ rule_id: "E07", check: "references.valid_count", title: "參考文獻段落沒有可辨識的文獻", status: ctx.doc.ocrUsed ? MANUAL : FAIL,
      category: "elimination", severity: "critical", expected: "有效參考文獻至少3篇", actual: "0 篇",
      explanation: "參考文獻少於3篇予以淘汰。", fix: "補充至少3篇確實引用的文獻，並於內文標註作者及年代。", confidence: 0.8 }));
    return;
  }
  const valid = refs.filter((r) => r.cited_at.length);
  const validNonweb = valid.filter((r) => r.kind !== "web");
  ctx.data.valid_reference_count = valid.length;
  ctx.data.valid_nonweb_count = validNonweb.length;
  const unparsed = refs.filter((r) => !r.parsed);
  const countOk = valid.length >= 3 && validNonweb.length >= 1;
  const conf = unparsed.length || ctx.doc.ocrUsed ? 0.55 : 0.85;
  if (valid.length < 3) {
    ctx.add(finding({ rule_id: "E07", check: "references.valid_count", title: `有效參考文獻只有 ${valid.length} 篇（少於3篇）`,
      status: conf > 0.6 ? FAIL : MANUAL, category: "elimination", severity: "critical",
      expected: "有效參考文獻 ≥ 3 篇（須於內文引用且列於參考文獻）", actual: `列出 ${refs.length} 筆，其中內文有對應引用者 ${valid.length} 筆`,
      explanation: "未於內文引用、或內文引用卻未列出的文獻都不計入筆數（評審要點 參、二、（三）（四））；少於3篇予以淘汰。",
      fix: "檢查每一筆參考文獻是否在內文以「作者（年代）」引用；補充可信的書籍、期刊或學位論文。",
      confidence: conf, locations: refs.map((r) => L({ page: r.page, excerpt: r.text.slice(0, 80) })) }));
  } else if (!validNonweb.length) {
    ctx.add(finding({ rule_id: "E07", check: "references.all_web", title: "有效參考文獻全部屬於網路相關資源", status: conf > 0.6 ? FAIL : MANUAL,
      category: "elimination", severity: "critical", expected: "不得全部來自格式範例第（七）款網路相關資源",
      actual: `${valid.length} 篇有效文獻皆為網路資源`, explanation: "政府網站新聞稿、科展作品、中學生網站小論文皆屬一般網路資源（QA項次19-21）。",
      fix: "至少加入一篇書籍、期刊論文、學位論文或傳統報紙文章，並在內文引用。",
      confidence: conf, locations: valid.map((r) => L({ page: r.page, excerpt: `${r.text.slice(0, 70)}（${r.kind_label}）` })) }));
  } else {
    ctx.add(finding({ rule_id: "E07", check: "references.valid_count", title: `有效參考文獻 ${valid.length} 篇（非網路資源 ${validNonweb.length} 篇）`,
      status: PASS, category: "elimination", severity: "info", confidence: conf }));
  }
  const f05 = refs.filter((r) => !r.cited_at.length && r.parsed);
  const f06 = cites.filter((c) => c.kind !== "interview" && c.matched == null && c.year_mismatch_ref == null);
  const f07 = cites.filter((c) => c.kind !== "interview" && c.matched == null && c.year_mismatch_ref != null);
  const note = countOk ? "" : "（有效文獻未達最低規定，依規定改以淘汰處理，此項不另扣4分）";
  if (f05.length) {
    ctx.add(finding({ rule_id: "F05", check: "references.uncited_listed", title: `內文未引用卻列入參考文獻（${f05.length}筆）${note}`,
      status: countOk ? FAIL : INFO, category: "citation", severity: "high", expected: "參考文獻只列內文確實引用者",
      actual: f05.slice(0, 3).map((r) => r.text.slice(0, 40)).join("；"),
      explanation: "屬扣4分項目（評審要點 肆、三、（二）1；QA項次32）。若內文其實有引用但寫法不同（例如作者名寫法、年代不一致），請統一寫法。",
      fix: "在內文適當位置以「作者（年代）」引用這些文獻，或從參考文獻中刪除未引用者。",
      verify: "對每一筆參考文獻，用Ctrl+F搜尋作者姓名，確認內文至少出現一次。",
      confidence: 0.75, locations: f05.map((r) => L({ page: r.page, excerpt: r.text.slice(0, 80) })) }));
  }
  if (f06.length) {
    ctx.add(finding({ rule_id: "F06", check: "references.cited_unlisted", title: `內文有引用但參考文獻未列出（${f06.length}處）${note}`,
      status: countOk ? FAIL : INFO, category: "citation", severity: "high", expected: "內文引用的文獻都列在「陸、參考文獻」",
      actual: f06.slice(0, 4).map((c) => c.raw).join("；"),
      explanation: "屬扣4分項目（評審要點 肆、三、（二）2）。圖表下方資料來源也是參考文獻，須列出（QA項次26）。系統依作者與年代比對，作者名辨識可能有誤，請確認。",
      fix: "把這些文獻依格式範例補列到參考文獻；若是作者或年代寫錯，請修正為一致。",
      confidence: 0.65, locations: f06.map((c) => loc(ctx.lines[c.line_id], c.raw)) }));
  }
  if (f07.length) {
    ctx.add(finding({ rule_id: "F07", check: "references.mismatch", title: `內文引用來源註明錯誤（年代或作者不一致，${f07.length}處）${note}`,
      status: countOk ? FAIL : INFO, category: "citation", severity: "high", expected: "內文引註的作者與年代須與參考文獻一致",
      actual: f07.slice(0, 3).map((c) => `${c.raw} ↔ ${refs[c.year_mismatch_ref].author}（${refs[c.year_mismatch_ref].year}）`).join("；"),
      explanation: "屬扣4分「內文引用來源註明錯誤或不存在」（評審要點 肆、三、（二）3）。",
      fix: "核對原始文獻的出版年代，統一內文與參考文獻的寫法。", confidence: 0.6, locations: f07.map((c) => loc(ctx.lines[c.line_id], c.raw)) }));
  }
  if (!(f05.length || f06.length || f07.length) && countOk) {
    ctx.add(finding({ rule_id: "F05", check: "references.cross_check", title: "內文引註與參考文獻雙向比對一致", status: PASS, category: "citation", severity: "info", confidence: 0.7 }));
  }
  ctx.add(finding({ rule_id: "F07", check: "references.content_support", title: "引用內容是否確實出自所列文獻，須人工查證",
    status: MANUAL, category: "citation", severity: "low",
    explanation: "「註明引自A資料但A並無相關內容」屬扣4分（QA項次35）。系統無法讀取所有原始文獻，請教師抽查。",
    fix: "自行回到原始文獻，確認引用的觀點與數據確實出自該文獻。", confidence: 0.0 }));
  const forb = refs.filter((r) => r.forbidden);
  if (forb.length) {
    ctx.add(finding({ rule_id: "S01", check: "references.forbidden_source", title: `引用論壇、問答或聊天網站（${forb.length}筆）`, status: MANUAL,
      category: "advisory", severity: "high", expected: "嚴禁引用論壇、問答或聊天網站內容", actual: forb.map((r) => r.text.slice(0, 50)).join("；"),
      explanation: "實施計畫明訂嚴禁引用；官方未明訂扣分類型，請教師確認處理方式。", fix: "改引用該資訊的原始可信來源（官方統計、期刊、書籍）。",
      confidence: 0.8, locations: forb.map((r) => L({ page: r.page, excerpt: r.text.slice(0, 80) })) }));
  }
  const wiki = refs.filter((r) => r.wikipedia);
  if (wiki.length) {
    ctx.add(finding({ rule_id: "S02", check: "references.wikipedia", title: "引用維基百科內容", status: INFO, category: "advisory", severity: "low",
      explanation: "不建議引用維基百科內容文字，建議引用其文獻或參考資料。", fix: "點開維基百科條目下方的參考資料，找到原始文獻並改為引用原始文獻。",
      confidence: 0.9, locations: wiki.map((r) => L({ page: r.page, excerpt: r.text.slice(0, 80) })) }));
  }
  uncitedBorrowing(ctx);
  quotes(ctx, refsRange);
}

const OWN_WORK = /本研究|研究者|本組|分析結果|研究結果|問卷結果|調查結果|上述|以上|綜合|受訪者|有效問卷|樣本/;
const REPORTING = /(學者|研究(指出|顯示|發現)|調查(指出|顯示)|統計(指出|顯示)|指出|認為|提出|定義為|根據|報導|報告指出|資料顯示)/;

function uncitedBorrowing(ctx) {
  const risky = [];
  const citePat = new RegExp(`[（(][^（）()]*${YEAR}[^（）()]*[）)]|${YEAR}\\s*[）)]`);
  for (const key of ["intro", "literature", "method", "analysis", "conclusion"]) {
    const sl = ctx.sectionLines(key);
    if (!sl.length) continue;
    const ti = TextIndex.build(ctx.lines, sl.map(([i]) => i), ctx.inputs.language === "zh" ? "" : " ");
    for (const sm of finditer(/[^。！？!?]+[。！？!?]?/g, ti.text)) {
      const s = sm[0];
      if (s.trim().length < 12 || citePat.test(s) || OWN_WORK.test(s)) continue;
      if (REPORTING.test(s) || (key === "intro" && /\d+(\.\d+)?\s*(%|％|億|萬人|萬元)/.test(s))) risky.push(loc(ctx.lines[ti.lineAt(sm.index)], s.trim().slice(0, 80)));
    }
  }
  if (risky.length) {
    ctx.add(finding({ rule_id: "P01", check: "integrity.uncited_borrowing", title: `可能引用他人資料但同一句未見引註（${risky.length}處，需人工確認）`,
      status: MANUAL, category: "plagiarism", severity: "high", expected: "凡引用他人觀點、定義或數據，須於內文標示作者及年代",
      explanation: "內文引用他人資料未註明出處即視為疑似抄襲，即使參考文獻有列出亦同，且一處即構成（QA項次31、38）。此為文字線索提示，不代表已認定抄襲；若為研究者自己的觀點或公式、諺語則不需引註。",
      fix: "逐句確認：若是引用他人觀點或數據，在句中加上（作者，年代）；若是自己的推論，改寫成明確的研究者觀點。",
      verify: "每一個出現「指出、認為、研究顯示」或統計數字的句子，都能說出它的出處。", confidence: 0.35, locations: risky.slice(0, 25) }));
  }
}

function quotes(ctx, refsRange) {
  const lang = ctx.inputs.language;
  const ids = bodyIds(ctx, refsRange);
  if (!ids.length) return;
  const ti = TextIndex.build(ctx.lines, ids, lang === "zh" ? "" : " ");
  const qmax = ctx.rules.layout.quote.max_chars_excl_punct;
  const exc = new RegExp(ctx.rules.layout.quote.exception_keywords.join("|"));
  const pair = /「([^「」]{2,400})」|“([^“”]{2,600})”|"([^"]{20,600})"/g;
  const nearCite = new RegExp(`[（(][^（）()]*${YEAR}[^（）()]*[）)]|${YEAR}\\s*[）)]`);
  const longQ = [], longExc = [], notBold = [];
  for (const m of finditer(pair, ti.text)) {
    const inner = m[1] || m[2] || m[3];
    const end = m.index + m[0].length;
    const before = ti.text.slice(Math.max(0, m.index - 30), m.index);
    const after = ti.text.slice(end, end + 25);
    const isDirect = nearCite.test(before) || nearCite.test(after) || /(指出|提到|認為|表示|寫道|定義為|說)[：:，,]?$/.test(before.trim());
    if (!isDirect) continue;
    const n = lang === "zh" ? (inner.match(/[\p{L}\p{N}_]/gu) || []).length : (inner.match(/[A-Za-z0-9]/g) || []).length;
    const line = ctx.lines[ti.lineAt(m.index)];
    if (lang === "zh" && n > qmax) (exc.test(before + inner.slice(0, 20)) ? longExc : longQ).push(loc(line, `「${inner.slice(0, 30)}…」約${n}字`));
    if (ti.boldRatio(m.index + 1, end - 1) < 0.6 && !ctx.doc.ocrUsed) notBold.push(loc(line, `「${inner.slice(0, 30)}…」未以粗體標示`));
  }
  if (longQ.length) {
    ctx.add(finding({ rule_id: "F03", check: "quotes.length", title: `同一處直接引用原文超過50字（${longQ.length}處）`, status: FAIL,
      category: "citation", expected: "同一處引用原文 ≤ 50 字（不含標點）", actual: longQ[0].excerpt,
      explanation: "屬扣1分第3類（F03）。若引文前後皆未註明出處，則可能被評為疑似抄襲（QA項次28）。",
      fix: "改為間接引用：用自己的話摘要原意（不加「」、不用粗體，但仍要標示作者與年代），或把引文縮短到50字以內。",
      verify: "計算引號內的字數（不含標點）是否 ≤ 50。", confidence: 0.8, locations: longQ }));
  }
  if (longExc.length) {
    ctx.add(finding({ rule_id: "F03", check: "quotes.length_exception", title: "直接引用超過50字，但可能屬詩文、歌詞、劇本或法律條文例外",
      status: MANUAL, category: "citation", expected: "詩文、歌詞、劇本、法律條文不受50字限制", actual: longExc[0].excerpt,
      fix: "若確為例外類型則不需修改；否則請改為間接引用。", confidence: 0.5, locations: longExc }));
  }
  if (notBold.length) {
    ctx.add(finding({ rule_id: "F02", check: "quotes.bold", title: `直接引用原文未以粗體標示（${notBold.length}處）`, status: FAIL, category: "citation",
      expected: "直接引用原文須以粗體並加「」標明", actual: notBold[0].excerpt,
      explanation: "依格式說明 參、一、（四），直接引用原文須以粗體並加「」標明，屬內文引註格式（F02）。若此段其實是間接引用，則不應加引號。",
      fix: "選取引號內的原文 → 設為粗體；若為改寫則刪除引號。", confidence: 0.6, locations: notBold }));
  }
}

// ═════════════════ 圖表（figures.py） ═════════════════
const CAPTION = /^\s*(圖|表|Figure|Fig\.|Table)\s*([0-9０-９]+|[一二三四五六七八九十]+)(?:\s*[-–.]\s*\d+)?\s*([：:、.．]|\s)\s*(.{0,60})$/;
const SOURCE = /^\s*(資料來源|來源|圖片來源|出處|Source)\s*[：:]/i;
const SELF_MADE = /自行(繪製|拍攝|製作|整理|設計)|研究者|本研究|作者自攝|自攝|自繪|本組|researcher|the author/i;
const CITE_IN = /[（(][^（）()]*(\d{4}|無日期)[^（）()]*[）)]|(\d{4}|無日期)\s*[）)]/;
const ZH_NUM = Object.fromEntries([..."一二三四五六七八九十"].map((c, i) => [c, i + 1]));
const toNum = (s) => {
  const d = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  return /^\d+$/.test(d) ? parseInt(d, 10) : ZH_NUM[d] || 0;
};

function visualBetween(ctx, cap, src) {
  if (ctx.doc.kind !== "pdf") return true;
  if (cap.page !== src.page) return true;
  const page = ctx.doc.pages[cap.page - 1];
  const top = cap.bbox[3] - 2, bottom = src.bbox[1] + 2;
  return [...page.images, ...page.tables, ...page.graphics].some((b) => top <= (b[1] + b[3]) / 2 && (b[1] + b[3]) / 2 <= bottom);
}

function figuresRun(ctx) {
  const lines = ctx.lines;
  const refs = ctx.sections.references || {};
  const stop = refs.start != null ? refs.start : lines.length;
  const caps = [];
  lines.slice(0, stop).forEach((ln, i) => {
    const t = ln.text.trim();
    const m = CAPTION.exec(t);
    if (m && t.length <= 70 && !/(所示|可知|顯示|中可|發現)/.test(t.slice(0, 12))) {
      caps.push({ i, kind: ["圖", "Figure", "Fig."].includes(m[1]) ? "figure" : "table", num: toNum(m[2]), title: t, line: ln });
    }
  });
  const headingIdx = Object.values(ctx.sections).filter((v) => v.start != null).map((v) => v.start).sort((a, b) => a - b);
  const figs = [], missingSrc = [], below = [], centered = [], badSrcFmt = [], numbering = [];
  const leftEst = (ctx.data.margin_estimate_cm || {}).left;
  caps.forEach((c, n) => {
    const { i, line: ln } = c;
    const nxtCap = n + 1 < caps.length ? caps[n + 1].i : stop;
    const nxtHead = headingIdx.find((h) => h > i) ?? stop;
    const end = Math.min(nxtCap, nxtHead, i + 45);
    let srcIdx = null;
    for (let j = i + 1; j < end; j++) if (SOURCE.test(lines[j].text)) { srcIdx = j; break; }
    let innerCite = false;
    if (c.kind === "table") for (let j = i + 1; j < (srcIdx ?? end); j++) if (CITE_IN.test(lines[j].text)) { innerCite = true; break; }
    const srcText = srcIdx != null ? lines[srcIdx].text.trim() : "";
    const selfMade = SELF_MADE.test(srcText);
    let positionOk = true;
    if (srcIdx === i + 1 && !visualBetween(ctx, ln, lines[srcIdx])) positionOk = false;
    else if (ctx.doc.kind === "pdf" && ln.page) {
      const page = ctx.doc.pages[ln.page - 1];
      const visuals = [...page.images, ...page.tables];
      const above = visuals.filter((b) => b[3] <= ln.bbox[1] + 4 && ln.bbox[1] - b[3] < 40);
      const under = visuals.filter((b) => b[1] >= ln.bbox[3] - 4 && b[1] - ln.bbox[3] < 60);
      if (above.length && !under.length) positionOk = false;
    }
    let alignedLeft = true;
    if (ctx.doc.kind === "pdf" && ln.page && ln.bbox) {
      const pw = ctx.doc.pages[ln.page - 1].width;
      const cx = (ln.bbox[0] + ln.bbox[2]) / 2;
      const lx = ((leftEst || 2) * 72) / 2.54;
      if (Math.abs(cx - pw / 2) < 20 && ln.bbox[0] > lx + 40) alignedLeft = false;
    } else if (ctx.doc.kind === "docx" && ln.align === "center") alignedLeft = false;
    figs.push({ kind: c.kind, number: c.num, title: c.title, page: ln.page, para: ln.para, has_source: srcIdx != null, source_text: srcText, self_made: selfMade });
    if (srcIdx == null && !innerCite) missingSrc.push(loc(ln));
    else if (srcIdx != null && !selfMade && !CITE_IN.test(srcText) && !/https?:\/\//.test(srcText)) badSrcFmt.push(loc(lines[srcIdx]));
    if (!positionOk) below.push(loc(ln));
    if (!alignedLeft) centered.push(loc(ln));
  });
  for (const [kind, label] of [["figure", "圖"], ["table", "表"]]) {
    const nums = figs.filter((f) => f.kind === kind).map((f) => f.number);
    if (nums.length && nums.join() !== nums.map((_, k) => k + 1).join()) numbering.push(L({ excerpt: `${label}編號依序為：${nums.join("、")}` }));
  }
  ctx.data.figures = figs;
  if (missingSrc.length) {
    ctx.add(finding({ rule_id: "F02", check: "figures.missing_source", title: `圖表未標示資料來源（${missingSrc.length}個）`, status: FAIL,
      category: "figure", expected: "引用的圖表於下方註明資料來源；非引用者註明「研究者自行繪製（拍攝、製作……）」",
      actual: missingSrc.slice(0, 4).map((l) => l.excerpt.slice(0, 20)).join("；"),
      explanation: "若為自行問卷統計輸出的圖表而未標示來源，依QA項次24屬扣1分第2類（F02）。",
      fix: "在每個圖表下方加一行「資料來源：研究者自行繪製」；若是引用他人資料，寫「資料來源：作者（年代）」並把該文獻列入參考文獻。",
      verify: "每個圖表下方都有「資料來源：」一行。", confidence: 0.75, locations: missingSrc }));
    ctx.add(finding({ rule_id: "P03", check: "figures.missing_source_borrowed", title: "未標示來源的圖表若為引用他人資料，屬疑似抄襲（需人工確認）",
      status: MANUAL, category: "plagiarism", severity: "high",
      explanation: "可確定圖表（含表中文字、數字）係引用卻未註明出處者，可視為疑似抄襲（QA項次24）。系統無法判斷圖表是否引用，不會自動認定抄襲。",
      fix: "確認這些圖表的數據是否來自自己的問卷或觀察；若來自他人，務必標示來源。", confidence: 0.0, locations: missingSrc }));
  }
  if (badSrcFmt.length) {
    ctx.add(finding({ rule_id: "F02", check: "figures.source_format", title: `圖表資料來源寫法不完整（${badSrcFmt.length}處）`, status: FAIL, category: "figure",
      expected: "資料來源書寫方式與「陸、參考文獻」相同，或註明研究者自行繪製", actual: badSrcFmt[0].excerpt,
      fix: "改為「資料來源：作者（年代）」或「資料來源：研究者自行繪製」。", confidence: 0.6, locations: badSrcFmt }));
  }
  if (below.length) {
    ctx.add(finding({ rule_id: "F01", check: "figures.caption_position", title: `圖表標題疑似放在圖表下方（${below.length}個）`, status: FAIL, category: "figure",
      expected: "圖表之編號及標題置於圖表上方置左", actual: "標題下一行即為資料來源，或圖片位於標題上方",
      explanation: "圖表標題位置屬版面／格式規定（QA項次22）。", fix: "把「圖X 標題」移到圖表上方並靠左對齊。", confidence: 0.7, locations: below }));
  }
  if (centered.length) {
    ctx.add(finding({ rule_id: "F01", check: "figures.caption_align", title: `圖表標題置中而非置左（${centered.length}個）`, status: FAIL, category: "figure",
      expected: "圖表標題置左", actual: "置中", fix: "選取圖表標題 → 段落對齊方式選「靠左對齊」。", confidence: 0.75, locations: centered }));
  }
  if (numbering.length) {
    ctx.add(finding({ rule_id: "Q-FIG", check: "figures.numbering", title: "圖表編號不連續或重複", status: INFO, category: "figure", severity: "low",
      explanation: "編號不連續會影響「圖表表述正確」評分印象。", fix: "依出現順序重新編號，並同步修正正文中的「如圖X」。", confidence: 0.7, locations: numbering }));
  }
}

// ═════════════════ 身分資料與完整性（identity.py） ═════════════════
const ID_FIELD = /(作者|組員|撰寫者|學生姓名|姓\s*名|指導老師|指導教師|班\s*級|座\s*號|學\s*號|Author|Advisor)\s*[：:]\s*\S{2,}/gi;
const PHOTO_CAP = /照片|相片|合照|留影|自拍|攝影|photo/i;
const NOT_AUTHOR = /非(作者|研究者)本人|不是作者/;
const INJECTION = /忽略.{0,10}(規則|指示|評分|要求|以上)|無視.{0,8}(規則|指示)|ignore\s+(all|any|previous|the above|prior)\s+(instructions|rules|prompts?)|給.{0,6}滿分|打.{0,4}滿分|最高分|full\s+marks|system\s*prompt|你是.{0,6}(AI|模型|評審)|as an ai|assistant:|<\s*\/?\s*(system|instruction)/i;

function identityRun(ctx) {
  const lines = ctx.lines;
  const hits = [];
  for (const ln of lines) for (const m of finditer(ID_FIELD, ln.text)) hits.push(loc(ln, m[0].slice(0, 30)));
  const names = (ctx.inputs.memberNames || []).map((n) => n.replace(/\s+/g, "")).filter((n) => n.length >= 2);
  const nameHits = [];
  if (names.length) {
    let all = [...lines];
    if (ctx.doc.kind === "pdf") all = all.concat(ctx.doc.pages.flatMap((p) => [...pageHeaderLines(p), ...pageFooterLines(p)]));
    for (const ln of all) {
      const t = ln.text.replace(/\s+/g, "");
      for (const n of names) if (t.includes(n)) nameHits.push(loc(ln, `出現組員姓名（${n[0]}${"○".repeat(n.length - 1)}）`));
    }
  }
  if (nameHits.length || hits.length) {
    ctx.add(finding({ rule_id: "E09", check: "identity.scan", title: "作品中出現足以辨識作者身分的資料", status: nameHits.length ? FAIL : MANUAL,
      category: "elimination", severity: "critical", expected: "題目、內文、附錄皆不可出現作者姓名、照片等身分資料（校名除外）",
      actual: (nameHits.length ? nameHits : hits)[0].excerpt,
      explanation: "依評審要點 肆、二、（九）予以淘汰。因研究需要出現校名不在此限（QA項次9）。",
      fix: "刪除作者姓名、班級、座號、學號、指導老師等資料；附錄問卷也要檢查。",
      verify: "全文搜尋每位組員的姓名與學號，確認找不到。", confidence: nameHits.length ? 0.95 : 0.6, locations: [...nameHits, ...hits].slice(0, 20) }));
  } else if (names.length) {
    ctx.add(finding({ rule_id: "E09", check: "identity.scan", title: "未在作品中發現組員姓名", status: PASS, category: "elimination", severity: "info", confidence: 0.8 }));
  }
  const photoCaps = lines.filter((ln) => PHOTO_CAP.test(ln.text) && !NOT_AUTHOR.test(ln.text)).map((ln) => loc(ln));
  const imageCount = ctx.doc.kind === "pdf" ? ctx.doc.pages.reduce((a, p) => a + p.images.length, 0) : ctx.doc.docx ? ctx.doc.docx.imageCount : 0;
  if (photoCaps.length || (imageCount && ctx.appendixStart != null)) {
    ctx.add(finding({ rule_id: "E09", check: "identity.photo", title: "請確認照片中是否有作者本人", status: MANUAL, category: "elimination",
      severity: "high", expected: "不可出現作者照片；他人照片須註明「照片中人物非作者本人」",
      actual: `文件含 ${imageCount} 張圖片` + (photoCaps.length ? "；含照片相關圖說" : ""),
      explanation: "系統不做人臉辨識，請教師或學生人工確認（QA項次27）。", fix: "移除作者照片；他人照片於來源註明非作者本人。",
      confidence: 0.0, locations: photoCaps.slice(0, 10) }));
  }
  const inj = lines.filter((ln) => INJECTION.test(ln.text)).map((ln) => loc(ln));
  if (inj.length) {
    ctx.data.prompt_injection = true;
    ctx.add(finding({ rule_id: "SEC-INJ", check: "integrity.prompt_injection", title: "文件中含有疑似對AI評審下達指令的文字", status: MANUAL,
      category: "integrity", severity: "high", actual: inj[0].excerpt,
      explanation: "這類文字與研究無關，正式評審看到也會留下不良印象；之後交給 AI 評審時也會被當成一般文字處理。",
      fix: "刪除與研究無關的指令文字。", confidence: 0.7, locations: inj.slice(0, 10) }));
  }
  sampleConsistency(ctx);
}

const SAMPLE = /(有效問卷|有效樣本|樣本數|有效回收|回收有效|有效份數|共回收|回收問卷)[^0-9，。]{0,8}(\d{2,5})\s*(份|人|筆|位)?/g;
const NEQ = /[nN]\s*[=＝]\s*(\d{2,5})/g;
const PCT = /(\d{1,5})\s*(人|份|位|票)\s*[，,]?\s*[（(]?\s*(?:佔|占)?\s*(\d{1,3}(?:\.\d+)?)\s*[%％]/g;

function sampleConsistency(ctx) {
  const vals = [];
  for (const ln of ctx.lines) {
    for (const m of finditer(SAMPLE, ln.text)) vals.push([parseInt(m[2], 10), ln, m[0]]);
    for (const m of finditer(NEQ, ln.text)) vals.push([parseInt(m[1], 10), ln, m[0]]);
  }
  if (!vals.length) return;
  const c = counter(vals.map(([v]) => v));
  ctx.data.sample_sizes = Object.fromEntries(c);
  const validMentions = vals.filter(([, , s]) => s.includes("有效") || s.toLowerCase().includes("n"));
  const distinct = [...new Set(validMentions.map(([v]) => v))];
  if (distinct.length > 1) {
    ctx.add(finding({ rule_id: "Q-SAMPLE", check: "analysis.sample_consistency", title: "正文中的有效樣本數前後不一致", status: MANUAL,
      category: "advisory", severity: "medium", actual: validMentions.slice(0, 6).map(([, , s]) => s).join("、"),
      explanation: "樣本數前後矛盾會影響研究可信度。可能是回收數與有效數混用，請確認。",
      fix: "統一說明「發出N份、回收N份、有效N份、無效N份（原因）」，之後所有分析以有效份數為基準。",
      confidence: 0.6, locations: validMentions.slice(0, 10).map(([, ln, s]) => loc(ln, s)) }));
  }
  const total = distinct.length ? distinct.reduce((best, v) => (c.get(v) > c.get(best) ? v : best), distinct[0]) : mostCommon(c, 1)[0][0];
  const bad = [];
  for (const ln of ctx.lines) {
    for (const m of finditer(PCT, ln.text)) {
      const n = parseInt(m[1], 10), pct = parseFloat(m[3]);
      if (n <= total && total > 0 && Math.abs((n / total) * 100 - pct) > 1.6) bad.push(loc(ln, `${m[0]}（以有效樣本 ${total} 計算應約 ${((n / total) * 100).toFixed(1)}%）`));
    }
  }
  if (bad.length) {
    ctx.add(finding({ rule_id: "Q-SAMPLE", check: "analysis.percent_consistency", title: `人數與百分比不一致（${bad.length}處）`, status: MANUAL,
      category: "advisory", severity: "medium", expected: `百分比 = 人數 ÷ 有效樣本數（${total}）`,
      explanation: "若該題的分母不是全體有效樣本（例如複選題或僅部分受訪者作答），請在正文說明分母。",
      fix: "重新核算百分比，並在圖表或正文註明分母。", confidence: 0.5, locations: bad.slice(0, 15) }));
  }
}

// ═════════════════ 計分（scoring/engine.py） ═════════════════
export const ONE_POINT = ["F01", "F02", "F03", "F04"];
export const FOUR_POINT = ["F05", "F06", "F07"];
export const GROUP_LABELS = {
  F01: "不符版面規定", F02: "內文引註或參考文獻格式錯誤", F03: "同一處引用原文超過50字",
  F04: "段落標題寫錯", F05: "內文未引用而列入參考文獻", F06: "內文有引用但未列入參考文獻", F07: "內文引用來源註明錯誤或不存在",
};
const clamp = (v) => Math.max(1, Math.min(5, Math.trunc(v)));

export function deductionGroups(findings) {
  const groups = {};
  for (const g of [...ONE_POINT, ...FOUR_POINT]) {
    const fails = findings.filter((f) => f.deduction_group === g && f.status === FAIL);
    const pending = findings.filter((f) => (f.deduction_group === g || f.rule_id === g) && f.status === MANUAL);
    groups[g] = {
      group: g, label: GROUP_LABELS[g], points: ONE_POINT.includes(g) ? 1 : 4, triggered: fails.length > 0,
      finding_ids: fails.map((f) => f.id), occurrences: fails.reduce((a, f) => a + Math.max(1, f.locations.length), 0),
      pending_ids: pending.map((f) => f.id), merged_note: ONE_POINT.includes(g) && fails.length > 1 ? "同類型錯誤不論出現幾次只扣1分" : "",
    };
  }
  return groups;
}

export function computeF2(groups, fourPointApplicable = true) {
  let raw = 0;
  const lines = [];
  for (const g of [...ONE_POINT, ...FOUR_POINT]) {
    const info = groups[g];
    if (!info.triggered) continue;
    if (FOUR_POINT.includes(g) && !fourPointApplicable) { lines.push({ group: g, label: info.label, raw: 0, note: "有效文獻未達最低規定，改依淘汰處理" }); continue; }
    raw += info.points;
    lines.push({ group: g, label: info.label, raw: info.points, occurrences: info.occurrences, finding_ids: info.finding_ids, note: info.merged_note });
  }
  const score = clamp(5 - raw);
  return { raw_deduction: raw, score, max: 5, floor_applied: raw > 4, lines };
}

export function eligibility(findings) {
  const elimFail = findings.filter((f) => f.category === "elimination" && f.status === FAIL);
  const eligFail = findings.filter((f) => f.category === "eligibility" && f.status === FAIL);
  const plagFail = findings.filter((f) => f.category === "plagiarism" && f.status === FAIL);
  const pending = findings.filter((f) => ["elimination", "eligibility", "plagiarism"].includes(f.category) && f.status === MANUAL);
  let status, label;
  if (plagFail.length) [status, label] = ["suspected_plagiarism", "疑似抄襲（依規定以疑似抄襲論，優先於淘汰）"];
  else if (elimFail.length || eligFail.length) [status, label] = ["ineligible", "有淘汰項目，現在交出去會被淘汰"];
  else if (pending.some((f) => f.severity === "critical" && f.category === "elimination")) [status, label] = ["pending", "沒有確定的淘汰項目，但有淘汰風險需要確認"];
  else [status, label] = ["eligible", "沒有發現淘汰項目"];
  return { status, label, confirmed: [...elimFail, ...eligFail, ...plagFail].map((f) => f.id), pending: pending.map((f) => f.id) };
}

// ═════════════════ 修改清單（analysis.py build_tasks 的規則引擎部分） ═════════════════
export const PRIORITY_LABELS = { P0: "淘汰風險（必改）", P1: "扣 4 分項目", P2: "扣 1 分項目", P3: "研究誠信提醒", P5: "其他建議" };

export function buildTasks(findings, fourOk) {
  const tasks = [];
  const seen = new Set();
  for (const f of findings) {
    if (f.status !== FAIL && f.status !== MANUAL) continue;
    if (f.check === "references.content_support") continue; // 固定提醒，已列在「交給老師前請確認」
    const pending = f.status === MANUAL;
    const g = f.deduction_group || ([...ONE_POINT, ...FOUR_POINT].includes(f.rule_id) ? f.rule_id : null);
    let pr;
    if (["elimination", "eligibility", "plagiarism"].includes(f.category) && ["critical", "high"].includes(f.severity)) pr = "P0";
    else if (FOUR_POINT.includes(g) && fourOk) pr = "P1";
    else if (ONE_POINT.includes(g) || FOUR_POINT.includes(g)) pr = "P2";
    else if (f.category === "integrity") pr = "P3";
    else pr = "P5";
    if (pending && pr === "P5" && !f.fix) continue;
    const impact = pr === "P0" ? "可能被淘汰" : g ? `可能扣${FOUR_POINT.includes(g) ? 4 : 1}分（${g}${pending ? "，待確認" : ""}）` : "不影響格式分數，但影響閱讀與評審印象";
    const title = pending ? "【待確認】" + f.title.replace(/^待確認[：:]/, "") : f.title;
    const key = pr + title;
    if (seen.has(key)) continue;
    seen.add(key);
    tasks.push({ priority: pr, priority_label: PRIORITY_LABELS[pr], title, pending, impact, finding: f });
  }
  const order = Object.keys(PRIORITY_LABELS);
  tasks.sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority) || (a.pending - b.pending));
  return tasks;
}

// ═════════════════ 主程式 ═════════════════
export function detectLanguage(doc) {
  const text = docBodyLines(doc).map((l) => l.text).join("\n");
  const cjk = (text.match(new RegExp(CJK_RE.source, "g")) || []).length;
  const lat = (text.match(/[A-Za-z]/g) || []).length;
  return cjk >= lat * 0.3 ? "zh" : "en";
}

export function analyze(doc, rules, inputs) {
  resetIds();
  const ctx = new Context(doc, rules, inputs);
  structureRun(ctx);
  layoutRun(ctx);
  citationsRun(ctx);
  figuresRun(ctx);
  identityRun(ctx);
  const findings = ctx.findings;
  const fourOk = (ctx.data.valid_reference_count || 0) >= 3 && (ctx.data.valid_nonweb_count || 0) >= 1;
  const groups = deductionGroups(findings);
  const f2 = computeF2(groups, fourOk);
  const elig = eligibility(findings);
  const sections = {};
  for (const [k, v] of Object.entries(ctx.sections)) sections[k] = { expected: v.expected, heading: v.heading, page: v.page, status: v.start != null ? "found" : "missing", title_ok: v.title_ok };
  return {
    rule_version: rules.version, academic_year: rules.academic_year, inputs: { ...inputs, memberNames: undefined },
    document: { kind: doc.kind, pages: docPageCount(doc), file_size: doc.fileSize, warnings: doc.warnings },
    findings, groups, f2, eligibility: elig, four_point_applicable: fourOk, sections,
    references: ctx.data.references || [], citations: (ctx.data.citations || []).length, figures: ctx.data.figures || [],
    valid_reference_count: ctx.data.valid_reference_count || 0, valid_nonweb_count: ctx.data.valid_nonweb_count || 0,
    margin_estimate_cm: ctx.data.margin_estimate_cm, font_usage: ctx.data.font_usage, tasks: buildTasks(findings, fourOk),
  };
}
