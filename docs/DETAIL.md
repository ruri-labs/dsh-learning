# 學習（Learning）

多鄰國風格的個人化學習系統。課程內容完全由代理（AI 助手）透過 `learning` 工具建立與維護；使用者負責學習、作答、提問與建立課程殼體。

## 功能

- **開啟方式**：左側欄「學習」條目（全局面板列表的其中一列），點擊在主界面開啟學習頁面；可經列上的圖釘按钮取消固定（收進「更多」選單），或從「更多」選單重新固定。也可以在對話視圖按右上展开按钮開啟右側欄，從指南頁的「學習」卡片（或對話頭列的书本圖示）把學習頁面 dock 在右側，與對話並排對照。
- **課程選單**：頂部為当前課程（名稱＋總進度條），點擊展開：課程清單（各帶進度）、建立課程、參考資料館、學習者說明、學習分析、匯入課程、匯出課程（目前課程）。匯出／匯入都經代理流程執行（開新對話送請求）。下方章節 chips 顯示各章節完成度，點擊跳轉到路徑對應區段。
- **學習路徑**：章節分區內是一串圓形卡通立体關卡按鈕（向下偏移陰影、按下凹陷），學習＝綠、測驗＝橙、複習＝紫；已完成打勾、待生成灰虛線；節點旁以純文字顯示關卡名稱與摘要／頁數／標籤，無背景框。**關卡沒有鎖定與進度要求**，任何關卡隨時可進、可隨時手動標記或取消完成。
- **關卡視圖**：頁面 chips 隨時切換（題目未送出的作答不算已作答，草稿只留在本次關卡訪問中）。說明頁渲染 Markdown＋LaTeX；題目頁每頁一題，送出後即時反饋：答對顯示解析、答錯可看「顯示提示」（預設收合）並重試，連錯 2 次揭曉答案與解析後仍可重試。輸入題以 Regex 本機判定，或送出請代理判定。
- **三種關卡**：學習（講解＋例題＋1–2 題小檢驗）、測驗（5–10 題）、複習（重點快速講解＋3–5 題）。題型與數量由代理依 Skill 準則設計。
- **邊生成邊學**：課程可以先只建大綱（關卡與頁面只有標題），路徑立即完整可見；待生成的關卡显示佔位與「請AI 助手生成」按钮，代理逐頁填入內容後重新整理即可開始學習，不必等全部生成完畢。
- **問AI 助手**：關卡視圖的「問AI 助手」按钮把当前課程→章節→關卡→頁面上下文連同問題送進對話（右側欄模式直接與對話並排）；代理也可用 `context` action 讀取你正在看哪一頁。
- **分析**：錯題本（未解決／已解決）、各知識點標籤的強弱項正確率、近 14 日練習量；代理亦可用 `analytics` action 做對話式分析並據以新增複習關卡。
- **參考資料**：獨立管理、可跨課程綁定；文字、URL 或上傳檔案（文字檔內文入庫，二進位檔存 attachment 並記錄路徑）；也可由代理以路徑新增。
- **課程分享**：課程可封存成 `dsh-course` 套件（Zip 或目錄）發布到 GitHub 或直接散布，讓其他人匯入一起學；匯出前必須先確認是否連教材一起匯出（部分教材可能來自非開源平台）；進度與答題紀錄永不隨包。
- **學習者說明**：一份全域背景與需求說明，加上可選的課程專屬說明，供代理建立個人化課程時讀取；可在使用者介面或經代理編輯。
- **進度**：課程／章節／關卡三層進度條；全部題目答對會自動標記關卡完成（不覆蓋手动設定），手动「標記完成」永遠可用。
- **RWD**：主頁面置中最適行寬；右側欄（最窄 300px）流式縮放；≤640px 時 dialog 變底部 sheet、輸入框 16px 字級；深淺主題皆跟隨系統 token。

## 代理工具 `learning`

同一組操作同時服務 UI 與代理（one operation, two callers）。`action` 包括：

- 唯讀：`state`（全課程樹＋進度＋中繼資料）、`outline`（單課程明細）、`page-get`（單頁完整內容含答案，供編輯）、`analytics`（錯題／標籤正確率／活動量）、`context`（使用者当前瀏覽位置）、`profile-get`。
- 結構：`course-add/update/delete`、`chapter-add/update/delete`、`level-add/update/delete`、`page-add/update/delete`（`data` 带內容；删除級聯下层，參考資料獨立保留）。
- 學習狀態：`level-complete-set`（手动完成切換）、`attempt-record`（代理判定輸入題後記錄）、`profile-set`、`reference-add/update/delete`。
- 分享：`course-export`（courseId ＋ `data:{withReferences（必填）, target?, path?, fileName?, slug?}`——僅內容與大綱，進度與答題紀錄不匯出）、`course-import`（`data:{path, title?}`——Zip 或課程包目錄，建立全新課程）。

內容形狀（question 規格、hint/explanation 等）以本套件 Skill `dsh-learning` 為準；host 以 zod 嚴格驗證並回中文錯誤原因。

## 課程匯出與匯入（dsh-course 套件）

課程可封存成 `dsh-course` v1 格式的套件分享：`course-export` 產出 Zip 或套件目錄（`course.json` 清單 ＋ `README.md` ＋ 選填 `references/` 教材），`course-import` 從 Zip、目錄或 clone 下來的 GitHub repo 匯入為**全新課程**（id 全部重新生成，不覆蓋、不合併現有課程）。

- **只含內容與大綱**：章節／關卡／頁面結構與全部內容（Markdown、LaTeX、題目、選項、regex patterns、解析）；**學習進度、瀏覽記錄與答題紀錄永不入包**，收到者從零開始學。
- **教材要先問**：`withReferences` 必須明確給 `true`／`false`（host 拒絕缺值），因為部分教材可能來自非開源平台、重新散布涉及授權；收錄時檔案置於 `references/files/`，`references/references.json` 記錄中繼資料，README 附授權提醒。
- **GitHub 流程**：先匯出目錄，再 git init → 建 repo（gh CLI 或使用者操作）→ push；插件本身不碰任何 token。匯入端 clone 後 `course-import` 即可。
- **驗證與安全**：manifest 格式／版本、題目規格（與 `page-update` 同一套驗證）、參考資料路徑皆嚴格檢查；Zip 解析防 zip-slip、zip64、data descriptor 與大小超限（單檔 256MB、解壓總量 512MB）。

## Markdown 與 LaTeX

說明頁與題目敘述由 host 以 `marked`（GFM）渲染，數學以 `katex` 渲染：行內公式 `$…$`、display 區塊公式 `$$…$$`（亦支援 `…`、`[…]`）；程式碼區段內的 `$` 不受影響。渲染結果在瀏覽器端經過 allowlist 消毒才顯示。KaTeX 樣式與字型由 `/api/learning/katex.css` 與 `/api/learning/katex-fonts/*` 提供。

## 資料與限制

- 資料存在 profile 的 storage domain（`learning`，single layout，含 schema 驗證與壞記錄 backup-and-skip），重啟與升級後保留；移除插件不會清除資料。
- 單 profile 共用一份學習資料；無多人協作、無拖曳排序（order 欄位由代理調整）。
- 修改此插件後需以 Plugins 頁 disable→enable 重新掛載並重整頁面，瀏覽器端代碼才會更新。
