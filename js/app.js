import { RULESET } from "./rules.js";
import { parsePdf, PdfOpenError } from "./parse-pdf.js";
import { parseDocx } from "./parse-docx.js";
import { analyze, detectLanguage, FAIL, MANUAL, PASS, ONE_POINT, FOUR_POINT, GROUP_LABELS, PRIORITY_LABELS } from "./engine.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SAVE_KEY = "paperlens-lite-form";

$("year-label").textContent = RULESET.academic_year;
$("rule-version").textContent = RULESET.version;

let file = null;

function loadForm() {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}");
    if (v.title) $("title").value = v.title;
    if (v.language) $("language").value = v.language;
  } catch (e) { /* 無法使用瀏覽器儲存空間時略過 */ }
}
function saveForm() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ title: $("title").value, language: $("language").value })); } catch (e) { /* ignore */ }
}
loadForm();

function setFile(f) {
  if (!f) return;
  const ok = /\.(pdf|docx)$/i.test(f.name);
  if (!ok) { status("請選擇 PDF 或 .docx 檔案（舊版 .doc 請先另存為 .docx 或 PDF）。", true); return; }
  file = f;
  $("file-name").textContent = `已選擇：${f.name}（${(f.size / 1024 / 1024).toFixed(2)} MB）`;
  $("run-btn").disabled = false;
  status("");
}
function status(msg, error = false) {
  const el = $("status");
  el.textContent = msg;
  el.classList.toggle("error", error);
}

$("file").addEventListener("change", (e) => setFile(e.target.files[0]));
const drop = $("drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));

$("check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!file) return;
  saveForm();
  $("run-btn").disabled = true;
  $("results").hidden = true;
  try {
    status("讀取檔案中…");
    const buf = await file.arrayBuffer();
    const isPdf = /\.pdf$/i.test(file.name);
    status(isPdf ? "解析 PDF 版面中（頁數多時約需數秒）…" : "解析 Word 檔中…");
    let doc;
    try {
      doc = isPdf ? await parsePdf(new Uint8Array(buf)) : await parseDocx(buf);
    } catch (err) {
      if (err instanceof PdfOpenError) {
        renderFatal("PDF 無法開啟", `檔案可能已損毀或受密碼保護（${err.message}）。依實施計畫，無法開啟的作品會被淘汰，請重新由 Word「另存為 PDF」後再試。`);
        status("");
        return;
      }
      throw err;
    }
    if (isPdf && doc.scanned) {
      renderFatal("這是掃描或圖片形式的 PDF", "檔案裡幾乎沒有可選取的文字，無法判斷字型、字級與內容。請在 Word 選「檔案 → 另存新檔 → PDF」重新產生，不要用掃描、拍照或列印成圖片的方式。");
      status("");
      return;
    }
    const langSel = $("language").value;
    const inputs = {
      title: $("title").value.trim(),
      language: langSel === "auto" ? detectLanguage(doc) : langSel,
      memberNames: $("names").value.split(/[,，、;；\s]+/).map((s) => s.trim()).filter(Boolean),
    };
    status("套用比賽規則檢查中…");
    const result = analyze(doc, RULESET, inputs);
    result.fileName = file.name;
    render(result);
    status("檢查完成。");
    $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    console.error(err);
    status(`檢查時發生錯誤：${err && err.message ? err.message : err}。請確認檔案可以正常開啟，或改用 PDF 再試一次。`, true);
  } finally {
    $("run-btn").disabled = false;
  }
});

function renderFatal(title, msg) {
  const el = $("results");
  el.innerHTML = `<div class="verdict bad"><h2>${esc(title)}</h2><p>${esc(msg)}</p></div>`;
  el.hidden = false;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}

const STATUS_LABEL = { fail: "未通過", manual: "待確認", pass: "通過", info: "提醒", na: "不適用" };
const badge = (s) => `<span class="badge ${s === "na" ? "info" : s}">${STATUS_LABEL[s] || s}</span>`;

function locLabel(l) {
  if (l.page != null) return `第${l.page}頁`;
  if (l.para != null) return `第${l.para + 1}段`;
  return "";
}

const SOURCE_NAMES = { EVAL: "格式說明暨評審要點", PLAN: "實施計畫", CITE: "引註及參考文獻格式範例", QA: "評審常見問題QA", SLIDE: "評審說明會簡報" };
const sourceLabel = (s) => s.replace(/\b(EVAL|PLAN|CITE|QA|SLIDE)\b ?/g, (m, k) => SOURCE_NAMES[k] + " ").replace(/\s*\(PDF \d+(-\d+)?\)/g, "");

function taskHtml(t) {
  const f = t.finding;
  const locs = f.locations.slice(0, 12).map((l) => `<li>${esc(locLabel(l))}${locLabel(l) && l.excerpt ? "：" : ""}${esc(l.excerpt)}</li>`).join("");
  const more = f.locations.length > 12 ? `<li class="muted">…另有 ${f.locations.length - 12} 處</li>` : "";
  const pages = [...new Set(f.locations.map((l) => l.page).filter((p) => p != null))].sort((a, b) => a - b);
  const meta = [t.impact, pages.length ? `第 ${pages.slice(0, 6).join("、")}${pages.length > 6 ? "…" : ""} 頁` : ""].filter(Boolean).join(" · ");
  return `<details class="task">
    <summary>${badge(f.status)}<span class="task-title">${esc(t.title)}</span><span class="task-meta">${esc(meta)}</span></summary>
    <div class="task-body">
      <dl>
        ${f.expected ? `<dt>規定</dt><dd>${esc(f.expected)}</dd>` : ""}
        ${f.actual ? `<dt>目前</dt><dd>${esc(f.actual)}</dd>` : ""}
        <dt>影響</dt><dd>${esc(t.impact)}</dd>
        ${f.explanation ? `<dt>說明</dt><dd>${esc(f.explanation)}</dd>` : ""}
        ${f.source_page ? `<dt>依據</dt><dd>${esc(sourceLabel(f.source_page))}</dd>` : ""}
      </dl>
      ${f.fix ? `<div class="fix"><b>怎麼改</b>${esc(f.fix)}</div>` : ""}
      ${f.verify ? `<p class="muted">✔ 改完怎麼確認：${esc(f.verify)}</p>` : ""}
      ${locs ? `<b>出現位置</b><ul class="locs">${locs}${more}</ul>` : ""}
    </div>
  </details>`;
}

function render(r) {
  const el = $("results");
  const e = r.eligibility;
  const vClass = e.status === "eligible" ? "good" : e.status === "pending" ? "warn" : "bad";
  const fails = r.findings.filter((f) => f.status === FAIL);
  const manual = r.findings.filter((f) => f.status === MANUAL);
  const elimCount = r.findings.filter((f) => ["elimination", "eligibility", "plagiarism"].includes(f.category) && f.status === FAIL).length;
  const verdictText = {
    eligible: "目前沒有發現會被淘汰的問題。接著把下方的格式扣分項目改完，就能拿到格式滿分。",
    pending: "沒有確定的淘汰項目，但有幾項淘汰風險需要你和老師確認（見下方「淘汰風險」）。",
    ineligible: `發現 ${elimCount} 個淘汰項目，這些一定要先改，否則作品不會被評分。`,
    suspected_plagiarism: "發現疑似抄襲的情形，請立即和老師討論。",
  }[e.status];
  const docKind = r.document.kind === "pdf" ? "PDF" : "Word（預檢）";
  const pageNote = r.document.kind === "docx" ? "Word 估計值，以 PDF 為準" : "規定 4–10 頁（含附錄）";

  const groupRows = [...ONE_POINT, ...FOUR_POINT].map((g) => {
    const info = r.groups[g];
    const pts = ONE_POINT.includes(g) ? 1 : 4;
    let st;
    if (info.triggered && FOUR_POINT.includes(g) && !r.four_point_applicable) st = `<span class="badge info">改依淘汰處理</span>`;
    else if (info.triggered) st = `<span class="badge fail">扣 ${pts} 分</span>`;
    else if (info.pending_ids.length) st = `<span class="badge manual">待確認</span>`;
    else st = `<span class="badge pass">未扣分</span>`;
    return `<tr><td class="num">${g}</td><td>${esc(GROUP_LABELS[g])}</td><td class="num">${pts} 分</td><td>${st}</td><td class="num">${info.triggered ? info.occurrences + " 處" : ""}</td></tr>`;
  }).join("");

  const tasks = r.tasks;
  const byPr = {};
  for (const t of tasks) (byPr[t.priority] = byPr[t.priority] || []).push(t);
  const taskSections = Object.keys(PRIORITY_LABELS).filter((p) => byPr[p]).map((p) =>
    `<div class="group-title"><h3>${esc(PRIORITY_LABELS[p])}</h3><span class="count">${byPr[p].length} 項</span></div>${byPr[p].map(taskHtml).join("")}`).join("");

  const secHtml = Object.values(r.sections).map((s) => {
    const cls = s.status === "missing" ? "missing" : s.title_ok ? "found" : "warn";
    const txt = s.status === "missing" ? `${s.expected}：找不到` : `${s.heading}${s.page ? `（第${s.page}頁）` : ""}${s.title_ok ? "" : ` → 應為「${s.expected}」`}`;
    return `<div class="sec ${cls}"><span class="dot"></span><span>${esc(txt)}</span></div>`;
  }).join("");

  const refRows = r.references.map((ref, i) => {
    const cited = ref.cited_at.length ? `<span class="badge pass">有引用</span>` : `<span class="badge fail">內文未引用</span>`;
    const fmt = ref.format_issues.length ? `<span class="badge manual">格式待修</span><div class="muted">${esc(ref.format_issues.join("；"))}</div>` : `<span class="badge pass">格式OK</span>`;
    return `<tr><td class="num">${i + 1}</td><td>${esc(ref.text)}</td><td>${esc(ref.kind_label)}</td><td>${cited}</td><td>${fmt}</td></tr>`;
  }).join("");

  el.innerHTML = `
    <div class="verdict ${vClass}">
      <h2>${esc(e.label)}</h2>
      <p>${esc(verdictText)}</p>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">格式分數（F2 細項）</div><div class="v">${r.f2.score}<small> / 5</small></div><div class="s">${r.f2.raw_deduction ? `共扣 ${r.f2.raw_deduction} 分${r.f2.floor_applied ? "（最低 1 分）" : ""}` : "沒有扣分"}</div></div>
      <div class="stat"><div class="k">未通過 / 待確認</div><div class="v">${fails.length}<small> / ${manual.length}</small></div><div class="s">項目數</div></div>
      <div class="stat"><div class="k">頁數</div><div class="v">${r.document.pages ?? "?"}<small> 頁</small></div><div class="s">${esc(pageNote)}</div></div>
      <div class="stat"><div class="k">有效參考文獻</div><div class="v">${r.valid_reference_count}<small> 篇</small></div><div class="s">非網路資源 ${r.valid_nonweb_count} 篇（至少 3 篇）</div></div>
    </div>
    <div class="toolbar">
      <button class="ghost" id="print-btn" type="button">🖨 列印／存成 PDF</button>
      <button class="ghost" id="expand-btn" type="button">全部展開</button>
      <button class="ghost" id="copy-btn" type="button">📋 複製文字摘要</button>
    </div>
    ${r.document.warnings.length ? `<div class="card"><b>注意</b><ul class="plain">${r.document.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}

    <section class="card">
      <h2>2. 修改清單（依重要程度排序）</h2>
      <p class="muted">點開每一項可看到規定、出現位置與 Word 操作方式。<b>同一類扣分不論出現幾次只扣 1 分，但要全部改完才能拿回這 1 分。</b></p>
      ${taskSections || `<p class="empty">太好了，沒有需要修改的項目。</p>`}
    </section>

    <section class="card">
      <h2>3. 格式分數扣分明細</h2>
      <p class="muted">對應評分表「參考文獻及論文格式」向度中的「符合主辦單位所訂格式」細項：從 5 分起扣，最低 1 分。扣 4 分項目只在有效文獻已達 3 篇時適用。</p>
      <div class="table-scroll"><table>
        <thead><tr><th>代碼</th><th>扣分類型</th><th>每類扣</th><th>結果</th><th>出現</th></tr></thead>
        <tbody>${groupRows}</tbody>
      </table></div>
    </section>

    <section class="card">
      <h2>4. 六大架構</h2>
      <div class="sections">${secHtml}</div>
    </section>

    <section class="card">
      <h2>5. 參考文獻比對（共 ${r.references.length} 筆）</h2>
      ${r.references.length ? `<div class="table-scroll"><table>
        <thead><tr><th>#</th><th>文獻</th><th>類型</th><th>內文引用</th><th>格式</th></tr></thead>
        <tbody>${refRows}</tbody></table></div>` : `<p class="empty">找不到可辨識的參考文獻。</p>`}
    </section>

    <section class="card note">
      <h2>交給老師前，請和老師確認</h2>
      <ul class="plain">
        <li>作品未曾在校外出版、全文發表或得獎，也沒有一稿多投、一人投兩篇。</li>
        <li>小組最多 3 人，且同校同年級；已簽切結書。</li>
        <li>文章內容（含摘要、圖表）不是由 AI 工具生成；保留草稿與原始資料以便老師確認。</li>
        <li>引用的內容確實出自所列文獻（系統只比對作者與年代，無法讀原始文獻）。</li>
      </ul>
      <p class="muted">檔案：${esc(r.fileName)}（${docKind}） · 規則版本 ${esc(r.rule_version)} · 本結果為學習輔助，非正式評審成績。</p>
    </section>`;
  el.hidden = false;

  $("print-btn").onclick = () => window.print();
  $("expand-btn").onclick = (ev) => {
    const all = el.querySelectorAll("details.task");
    const open = ev.target.textContent === "全部展開";
    all.forEach((d) => (d.open = open));
    ev.target.textContent = open ? "全部收合" : "全部展開";
  };
  $("copy-btn").onclick = async () => {
    try {
      await navigator.clipboard.writeText(summaryText(r));
      $("copy-btn").textContent = "✅ 已複製";
    } catch (err) {
      $("copy-btn").textContent = "無法複製";
    }
    setTimeout(() => ($("copy-btn").textContent = "📋 複製文字摘要"), 2000);
  };
}

window.addEventListener("beforeprint", () => document.querySelectorAll("details.task").forEach((d) => (d.open = true)));

function summaryText(r) {
  const lines = [
    `小論文格式檢查結果（${r.fileName}）`,
    `資格判定：${r.eligibility.label}`,
    `格式分數（F2）：${r.f2.score}/5`,
    `頁數：${r.document.pages ?? "?"}；有效參考文獻：${r.valid_reference_count} 篇`,
    "",
    "需要修改：",
  ];
  for (const t of r.tasks) {
    const pages = [...new Set(t.finding.locations.map((l) => l.page).filter((p) => p != null))];
    lines.push(`- [${t.priority_label}] ${t.title}${pages.length ? `（第 ${pages.join("、")} 頁）` : ""}`);
  }
  if (!r.tasks.length) lines.push("（無）");
  lines.push("", "※ 本結果為學習輔助，非主辦單位正式評審成績。");
  return lines.join("\n");
}
