# 小論文格式檢查（簡易版）

全國高級中等學校小論文寫作比賽的格式自我檢查網站。學生上傳 PDF 或 Word（.docx），網站立即列出：

- **淘汰風險**：封面、目錄頁、頁首、頁首篇名、六大架構與順序、頁數、有效參考文獻、作者身分資料、檔案大小
- **格式分數**（評分細項「符合主辦單位所訂格式」，1–5 分）與扣分明細（F01–F07）
- **修改清單**：每一項的規定、出現頁數、Word 操作方式、改完如何確認

所有檢查都在瀏覽器內完成，**檔案不會上傳到任何伺服器**，也不使用 AI。研究內容的評審（其餘 14 個評分細項）請另由老師進行。

## 檔案

| 路徑 | 內容 |
|---|---|
| `index.html`、`css/style.css` | 網頁介面 |
| `js/app.js` | 上傳、顯示結果 |
| `js/parse-pdf.js` | 以 pdf.js 解析 PDF 字型、字級、顏色、座標 |
| `js/parse-docx.js` | 解析 Word 樣式、邊界、頁首頁尾 |
| `js/engine.js` | 格式規則與計分（移植自 PaperLens 平台的規則引擎） |
| `js/rules.js` | 規則資料（由 `data/rules/115/*.yaml` 自動產生） |

## 部署到 GitHub Pages

把這個資料夾的內容放在 repo 根目錄 → Settings → Pages → Source 選「Deploy from a branch」→ `main` / `(root)` → Save。

## 更新規則（新學年度）

在 PaperLens 專案中修改 `data/rules/<學年度>/*.yaml` 後執行：

```
python lite-dev/gen_rules.py 116
```

再把新的 `js/rules.js` 上傳即可。

> 本工具為學習輔助，非主辦單位正式評審成績；系統判讀可能有誤，標示「待確認」的項目請與老師確認。
