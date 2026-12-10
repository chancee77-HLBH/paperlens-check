// 由 lite-dev/gen_rules.py 從 data/rules/115/*.yaml 自動產生，請勿手動修改。
export const RULESET = {
 "academic_year": 115,
 "version": "115.1.0",
 "rules": {
  "E01": {
   "name": "作品無法開啟",
   "category": "elimination",
   "source_page": "EVAL p.4 (PDF 19)；PLAN p.4",
   "description": "無法開啟之作品予以淘汰。",
   "deduction_group": null,
   "enabled": true
  },
  "E02": {
   "name": "上傳作品含封面頁",
   "category": "elimination",
   "source_page": "EVAL p.4 (PDF 19)；PLAN p.1、p.4；QA #1",
   "description": "作品無需製作封面，上傳作品含封面頁者予以淘汰。",
   "deduction_group": null,
   "enabled": true
  },
  "E03": {
   "name": "全篇無頁首",
   "category": "elimination",
   "source_page": "EVAL p.4 (PDF 19)；QA #3、#4",
   "description": "全篇無頁首者淘汰；頁首不完整（如第1頁無頁首）併版面規定扣分（F01）。",
   "deduction_group": null,
   "enabled": true
  },
  "E04": {
   "name": "參賽篇名與內文頁首篇名文字不一致",
   "category": "elimination",
   "source_page": "EVAL p.4 (PDF 19)；QA #10、#11",
   "description": "報名時登載之參賽篇名與內文頁首篇名文字不一致者淘汰；主副標題未完整列於頁首亦屬不一致。",
   "deduction_group": null,
   "enabled": true
  },
  "E05": {
   "name": "不符六大架構或未按順序書寫",
   "category": "elimination",
   "source_page": "EVAL p.4 (PDF 19)；EVAL p.1-2 參、格式說明；QA #12、#15、#17",
   "description": "須具「壹、前言」「貳、文獻探討」「參、研究方法」「肆、研究分析與結果」「伍、研究結論與建議」「陸、參考文獻」並依序書寫；缺漏、順序顛倒或另製作目錄頁皆淘汰。",
   "deduction_group": null,
   "enabled": true
  },
  "E05b": {
   "name": "額外製作目錄頁",
   "category": "elimination",
   "source_page": "QA #17",
   "description": "製作目錄頁者勾選「未按六大架構撰寫」予以淘汰。",
   "deduction_group": null,
   "enabled": true
  },
  "E06": {
   "name": "篇幅少於4頁或超過10頁（含附錄）",
   "category": "elimination",
   "source_page": "EVAL p.1 (PDF 16) 壹、篇幅規定；EVAL p.5 (PDF 20)；PLAN p.1；QA #16",
   "description": "篇幅以A4直式4至10頁為限（含附錄）。",
   "deduction_group": null,
   "enabled": true
  },
  "E07": {
   "name": "有效參考文獻少於3篇或全部屬網路相關資源",
   "category": "elimination",
   "source_page": "EVAL p.3 (PDF 18) 二、（三）-（五）；EVAL p.5 (PDF 20)；CITE p.4-5 (PDF 14-15)",
   "description": "有效參考文獻至少3篇，且不得全部來自格式範例第貳條第二項第（七）款網路相關資源。未於內文引用、或內文引用未列於參考文獻者，不計入筆數。",
   "deduction_group": null,
   "enabled": true
  },
  "E08": {
   "name": "已於校外出版、全文發表或獲獎",
   "category": "eligibility",
   "source_page": "EVAL p.5 (PDF 20)；PLAN p.3 玖、一；QA #44",
   "description": "參賽作品限未曾在校外出版、全文發表、獲獎或一稿多投。延續性研究可參賽，但引用前篇仍須引註。",
   "deduction_group": null,
   "enabled": true
  },
  "E09": {
   "name": "題目、內文或附錄出現足以辨識作者身分之資料",
   "category": "elimination",
   "source_page": "EVAL p.5 (PDF 20)；EVAL p.2 (PDF 17)；QA #9、#16、#27",
   "description": "含作者姓名、照片等；照片人物若為他人須註明非作者本人。校名不在此範圍。",
   "deduction_group": null,
   "enabled": true
  },
  "E10": {
   "name": "一稿多投／一人投稿二篇以上／相同作品投不同類別",
   "category": "eligibility",
   "source_page": "PLAN p.1 陸、三；PLAN p.4 附件1 二、（8）（11）",
   "description": "每人每次限投稿1篇；相同作品投稿不同類別或一稿多投不符規定。",
   "deduction_group": null,
   "enabled": true
  },
  "E11": {
   "name": "正式投稿檔案須為PDF且不超過5MB",
   "category": "eligibility",
   "source_page": "PLAN p.1 陸、四",
   "description": "以PDF檔上傳投稿，檔案大小（含圖檔）不得超過5MB。",
   "deduction_group": null,
   "enabled": true
  },
  "E12": {
   "name": "小組人數與同校同年級",
   "category": "eligibility",
   "source_page": "PLAN p.2 陸、五；PLAN p.4 附件1 二、（2）（3）",
   "description": "個人或小組參賽皆可，小組成員須同校同年級（可不同班），最多3人。",
   "deduction_group": null,
   "enabled": true
  },
  "E13": {
   "name": "切結書與投稿篇數",
   "category": "eligibility",
   "source_page": "PLAN p.1 陸、二、三；PLAN p.2 柒、四",
   "description": "須簽立切結書；學校投稿篇數以高中職班級數為上限。",
   "deduction_group": null,
   "enabled": true
  },
  "E14": {
   "name": "文章內容由AI工具生成",
   "category": "eligibility",
   "source_page": "PLAN p.2 陸、七；PLAN p.3 玖、三；PLAN p.4 附件1（12）；EVAL p.3、p.4；QA #39",
   "description": "可用AI進行主題發想，但文章內容（含摘要、改寫、圖表）不得以AI工具生成。目前無百分之百可正確判讀之軟體，須慎重，勿以直覺判斷。",
   "deduction_group": null,
   "enabled": true
  },
  "P01": {
   "name": "內文引用他人資料未註明出處",
   "category": "plagiarism",
   "source_page": "EVAL p.5 (PDF 20) 四、（一）；QA #24、#28、#31、#33、#38",
   "description": "內文引用他人資料（直接或間接），未於內文標示作者及年代，視為疑似抄襲；即使參考文獻有列出亦同。只一處亦同。",
   "deduction_group": null,
   "enabled": true
  },
  "P02": {
   "name": "引用本人已校外出版、公開或獲獎資料未註明出處",
   "category": "plagiarism",
   "source_page": "EVAL p.5-6 (PDF 20-21) 四、（二）",
   "description": "引用本人已於校外出版、公開或獲獎資料，未標示作者及年代，視為疑似抄襲。",
   "deduction_group": null,
   "enabled": true
  },
  "P03": {
   "name": "確定引用他人圖表未註明來源",
   "category": "plagiarism",
   "source_page": "QA #24",
   "description": "可確定圖表為引用（含表中文字、數字來源）但未註明出處者，可視為疑似抄襲。",
   "deduction_group": null,
   "enabled": true
  },
  "P00": {
   "name": "兼具淘汰及疑似抄襲以疑似抄襲論",
   "category": "plagiarism",
   "source_page": "EVAL p.6 (PDF 21) 五；QA #42",
   "description": "文章若兼具淘汰及疑似抄襲者，以疑似抄襲論。",
   "deduction_group": null,
   "enabled": true
  },
  "F01": {
   "name": "不符版面規定",
   "category": "deduct_1",
   "source_page": "EVAL p.1 (PDF 16) 貳、版面規定；EVAL p.5 (PDF 20) 三、（一）1；QA #2、#3、#4、#29",
   "description": "字型（中文新細明體／英文Times New Roman）、12級字、黑色、不可底線斜體粗體（原文引用及參考文獻書名期刊名卷期除外）、全形/半形標點、單行間距、四邊2公分、標題單獨成行、段落開頭整齊、頁首篇名頁尾頁碼10級字置中。圖表標題與來源亦用12級字。",
   "deduction_group": "F01",
   "enabled": true
  },
  "F02": {
   "name": "內文引註或參考文獻格式錯誤",
   "category": "deduct_1",
   "source_page": "EVAL p.5 (PDF 20) 三、（一）2；CITE p.1-5 (PDF 11-15)；QA #24、#30",
   "description": "內文引註須用（姓名，年代）或姓名（年代），不用註一、頁下註；參考文獻依格式範例；圖表來源格式；自行繪製圖表未註明「研究者自行繪製」者亦屬此類。多處錯誤不累計。",
   "deduction_group": "F02",
   "enabled": true
  },
  "F03": {
   "name": "同一處引用原文超過50字（不含標點）",
   "category": "deduct_1",
   "source_page": "EVAL p.2 (PDF 17) 一、（五）；EVAL p.5 (PDF 20) 三、（一）3；QA #28",
   "description": "同一處引用參考資料之原文不得超過50字（不含標點符號）；詩文、歌詞、劇本、法律條文不在此限。",
   "deduction_group": "F03",
   "enabled": true
  },
  "F04": {
   "name": "依規定段落結構寫作但段落標題寫錯",
   "category": "deduct_1",
   "source_page": "EVAL p.5 (PDF 20) 三、（一）4；QA #13、#14",
   "description": "如研究結論與建議寫成結論、參考文獻寫成引註資料、少了「與」字等。",
   "deduction_group": "F04",
   "enabled": true
  },
  "F05": {
   "name": "內文未引用而列入參考文獻",
   "category": "deduct_4",
   "source_page": "EVAL p.5 (PDF 20) 三、（二）1；CITE p.2 (PDF 12)；QA #32",
   "description": "參考文獻筆數已符合規定，而有內文未引用卻列入參考文獻者，扣4分。",
   "deduction_group": "F05",
   "enabled": true
  },
  "F06": {
   "name": "內文有正確引註但未列入參考文獻",
   "category": "deduct_4",
   "source_page": "EVAL p.5 (PDF 20) 三、（二）2；QA #26",
   "description": "內文有引用且依規定註明出處（作者及年代），但未於「陸、參考文獻」列出者，扣4分。圖表來源亦屬參考文獻須列出。",
   "deduction_group": "F06",
   "enabled": true
  },
  "F07": {
   "name": "內文引用來源註明錯誤或不存在",
   "category": "deduct_4",
   "source_page": "EVAL p.5 (PDF 20) 三、（二）3；QA #35",
   "description": "引用來源註明錯誤或不存在；註明引自A資料但A並無相關內容亦屬此類（以引用錯誤論，不以抄襲論）。",
   "deduction_group": "F07",
   "enabled": true
  },
  "S01": {
   "name": "引用論壇、問答或聊天網站內容",
   "category": "advisory",
   "source_page": "PLAN p.2 陸、六；EVAL p.3 (PDF 18) 二、（六）",
   "description": "嚴禁引用論壇、問答或聊天網站內容，建議引用其有效之資料來源。官方未明訂此情形之扣分類型，標示為高風險並由教師確認。",
   "deduction_group": null,
   "enabled": true
  },
  "S02": {
   "name": "直接引用維基百科內容文字",
   "category": "advisory",
   "source_page": "PLAN p.2 陸、六；EVAL p.3 (PDF 18)",
   "description": "引用維基百科時建議引用其文獻或參考資料，不建議引用維基百科內容文字。",
   "deduction_group": null,
   "enabled": true
  },
  "S03": {
   "name": "無字數上下限",
   "category": "advisory",
   "source_page": "SLIDE p.6 #33（官方文件亦無字數規定）",
   "description": "未規定字數上下限，系統不得自行設定字數門檻。",
   "deduction_group": null,
   "enabled": true
  },
  "S04": {
   "name": "問卷樣本數無最低規定",
   "category": "advisory",
   "source_page": "SLIDE p.6 #36",
   "description": "未規定最低樣本數，但樣本應具代表性並說明施測對象、抽樣方式與調查過程。系統不得設定樣本數淘汰門檻。",
   "deduction_group": null,
   "enabled": true
  },
  "R01": {
   "name": "重審條件",
   "category": "review_process",
   "source_page": "PLAN p.5 附件1 六；QA #41",
   "description": "「參考文獻及論文格式」差距4分以上，或疑似抄襲、淘汰作品評分不一致者，兩校評審須討論一致。",
   "deduction_group": null,
   "enabled": true
  },
  "R02": {
   "name": "每一向度最低1分",
   "category": "review_process",
   "source_page": "QA #40",
   "description": "每一評分細項最低1分，不會出現零分或負分。",
   "deduction_group": null,
   "enabled": true
  },
  "R03": {
   "name": "得獎標準",
   "category": "review_process",
   "source_page": "EVAL p.6 (PDF 21) 得獎標準說明；PLAN p.3 捌、二",
   "description": "依年級評分；總得獎率不超過50%，比例依梯次分數分布訂定；特優及優等須在六大向度中，同一向度未有二位評審均評為1分之項目。",
   "deduction_group": null,
   "enabled": true
  },
  "R04": {
   "name": "類別不符",
   "category": "review_process",
   "source_page": "QA #6",
   "description": "明顯投錯類別（如史地內容投至化學類）各向度均給1分；跨領域相關請正常評審。",
   "deduction_group": null,
   "enabled": true
  }
 },
 "layout": {
  "layout_version": "115.1.0",
  "page": {
   "size_name": "A4",
   "width_pt": 595.28,
   "height_pt": 841.89,
   "tolerance_pt": 6,
   "orientation": "portrait",
   "min_pages": 4,
   "max_pages": 10,
   "max_file_mb": 5
  },
  "margins_cm": {
   "top": 2,
   "bottom": 2,
   "left": 2,
   "right": 2
  },
  "fonts": {
   "zh": {
    "accepted": [
     "PMingLiU",
     "新細明體"
    ],
    "accepted_latin": [
     "PMingLiU",
     "新細明體",
     "TimesNewRoman"
    ]
   },
   "en": {
    "accepted": [
     "TimesNewRoman"
    ]
   },
   "ignored_symbol_fonts": [
    "Symbol",
    "Wingdings",
    "CambriaMath",
    "MTExtra",
    "MS-Mincho-Symbol"
   ]
  },
  "sizes": {
   "body_pt": 12,
   "header_pt": 10,
   "footer_pt": 10,
   "tolerance_pt": 0.3
  },
  "color": {
   "required_rgb": 0
  },
  "line_spacing": {
   "pass_ratio_max": 1.65,
   "manual_ratio_max": 2.1
  },
  "header_footer": {
   "align": "center",
   "center_tolerance_pt": 18
  },
  "six_sections": {
   "zh": [
    {
     "key": "intro",
     "numeral": "壹",
     "title": "前言",
     "alias_numerals": []
    },
    {
     "key": "literature",
     "numeral": "貳",
     "title": "文獻探討",
     "alias_numerals": []
    },
    {
     "key": "method",
     "numeral": "參",
     "title": "研究方法",
     "alias_numerals": [
      "叁",
      "叄",
      "参"
     ]
    },
    {
     "key": "analysis",
     "numeral": "肆",
     "title": "研究分析與結果",
     "alias_numerals": []
    },
    {
     "key": "conclusion",
     "numeral": "伍",
     "title": "研究結論與建議",
     "alias_numerals": []
    },
    {
     "key": "references",
     "numeral": "陸",
     "title": "參考文獻",
     "alias_numerals": []
    }
   ],
   "en": [
    {
     "key": "intro",
     "numeral": "I",
     "title": "Introduction"
    },
    {
     "key": "literature",
     "numeral": "II",
     "title": "Literature Review"
    },
    {
     "key": "method",
     "numeral": "III",
     "title": "Research Methods"
    },
    {
     "key": "analysis",
     "numeral": "IV",
     "title": "Analysis and Results"
    },
    {
     "key": "conclusion",
     "numeral": "V",
     "title": "Conclusion and Suggestions"
    },
    {
     "key": "references",
     "numeral": "VI",
     "title": "References"
    }
   ],
   "semantic_keywords": {
    "intro": [
     "前言",
     "緒論",
     "研究動機",
     "研究背景",
     "導論",
     "introduction"
    ],
    "literature": [
     "文獻",
     "理論",
     "探討",
     "literature",
     "review"
    ],
    "method": [
     "方法",
     "研究設計",
     "研究架構",
     "研究流程",
     "method"
    ],
    "analysis": [
     "分析",
     "結果",
     "發現",
     "analysis",
     "result"
    ],
    "conclusion": [
     "結論",
     "建議",
     "conclusion",
     "suggestion"
    ],
    "references": [
     "參考",
     "文獻",
     "引註",
     "引用",
     "資料來源",
     "reference",
     "bibliography"
    ]
   }
  },
  "quote": {
   "max_chars_excl_punct": 50,
   "exception_keywords": [
    "法第",
    "條文",
    "第.{1,4}條",
    "歌詞",
    "詩",
    "劇本",
    "台詞",
    "臺詞"
   ]
  }
 }
};
