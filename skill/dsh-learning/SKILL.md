---
name: dsh-learning
description: "Build and operate courses with the dsh-learning plugin: plan a course by first asking the user about level, goals, and materials, then create the outline and generate learn/quiz/review levels with Markdown+LaTeX explain pages and single/multi/input question pages; manage reference materials and the learner profile, read wrong-answer analytics, adjust courses on request; export a course as a shareable Zip package or GitHub repository (always confirming with the user whether to bundle reference materials, since some come from non-open platforms) and import course packages from others (Zip, directory, or GitHub URL). Use when asked to 建立課程、規劃課程、生成學習內容、出題、組測驗、複習、錯題、學習分析、調整課程難度、匯出課程、分享課程、發布課程到GitHub、匯入課程、下載課程一起學, or when the user asks a question about a learning page while the Learning panel or right-sidebar tab is open."
---

# 學習（dsh-learning）· 課程建立與維護

用 `learning` 工具操作「學習」插件。資料階層：**course → chapter → level → page**。內容全部由你撰寫；使用者只學習、作答、提問。關卡**沒有鎖定**，使用者可隨時跳關、手動標記完成。

## 核心工作流程：規劃課程（先提問）→ 大綱 → 邊生成邊學

### 規劃課程：先提問，再大綱

触发：學習頁空課程的「規劃課程」按鈕、建課 dialog 的「同時請AI 助手規劃課程」、或使用者說「幫我規劃課程／我想學 X」。從學習頁送出的規劃請求會開在**新的專屬對話**；問答與大綱都在那個對話裡完成，不要請使用者切回學習頁。

1. **先提問，不要急著建東西**。在對話中就主題問一輪（依主題調整、每輪 3–6 題、不要問卷感）：
   - 目前程度與背景：學過什麼、隔多久、哪些單位特別弱
   - 目標與期限：段考/期末/證照/興趣？每週能投入多少時間？
   - 教材與參考資料：有沒有課本章節、講義、 uploaded 檔案要綁定？（有就 `reference-add` 綁進課程）
   - 偏好：單選/多選/輸入題比例、hint 詳細度、每關長度、節奏
   - 範圍與順序：想涵蓋哪些主題、有沒有特別想先補的洞
2. 把回答的重點寫進 `profile-set`（`course:<id>`），之後生成內容時隨時讀。
3. 取得回答後才建大綱：chapter → level → page（page 只有標題）。
4. 告诉使用者大綱已好、可以從第一關開始學，或請你逐關生成內容。**不要**在同一次回覆裡把內容全部生成完。
5. 使用者說「直接做、不要問」時：跳過提問，用現有 profile 與合理預設規劃，但事後仍把假设寫進 profile。

### 生成內容

1. **讀背景**：`profile-get`（`id:'global'` 與 `id:'course:<id>'`）了解使用者的背景知識、學習目標與需求；有綁定參考資料（`state` 的 `references`、課程的 `referenceIds`）時先读。
2. **建大綱**（若規劃階段已建則跳過）：`course-add` → 逐章 `chapter-add` → 逐關 `level-add` → 逐頁 `page-add`（**只有標題、不附內容**）。大綱完成後使用者的學習路徑立即完整可見（未生成頁顯示「內容生成中」佔位）。
3. **逐頁填內容**：對每個 ready=false 的頁用 `page-update` 填入 `explain` 或 `question`。**一次一頁**（一個工具呼叫一頁），讓使用者能邊生成邊學；不要等全部生成完畢。
4. **收尾核對**：`outline`/`state` 檢查 ready 狀態與結構；必要時 `page-html` 抽查渲染。

使用者說「生成某關卡」時：`page-get` 看該關頁面結構 → 依準則逐頁 `page-update` → `state` 核對。

## 動作與 data 形狀

id 欄位（`id`/`courseId`/`chapterId`/`levelId`/`pageId`/`scope`）放外層，其餘放 `data`：

- `state`：全課程樹＋進度＋profiles＋references 中繼（不含頁面內文）。
- `outline` `data:{courseId}`：單課程明細樹（含每頁 ready、每題 solved/wrongCount）。
- `page-get` `id`：單頁完整原始內容（含答案與 patterns），編輯前必讀。
- `analytics` `data:{courseId?, limit?}`：tags 正確率、courses 完成度、wrongBook（最新作答為錯＝未解決）、14 日活動量。
- `context`：使用者目前浏览位置（courseId/levelId/pageId/variant/ageMs）——使用者自由提問時先呼叫這個。
- `course-add` `data:{title, description?, tags?, referenceIds?}`
- `course-update` `data:{title?, description?, tags?, order?, referenceSet?}`（referenceSet 整體替換綁定）
- `course-delete` `id`：級聯章節/關卡/頁面/進度/作答記錄；參考資料保留。
- `course-export` `courseId`（外層）＋ `data:{withReferences:true|false（**必填**——先問使用者是否連教材一起匯出）, target?:'zip'|'dir', path?:目的地目錄（相對路徑解析自對話工作區）, fileName?:zip檔名, slug?:套件名}`：把課程封存成 Zip 或目錄套件（僅內容與大綱，**進度與答題紀錄不匯出**）；回傳套件路徑與統計。
- `course-import` `data:{path:Zip 檔或課程包目錄, title?:覆蓋課程名稱}`：匯入為**全新課程**（id 全部重新生成）；包內教材一併匯入並綁定新課程。
- `chapter-add` `data:{courseId, title, description?, order?}`；`chapter-update`/`chapter-delete` 用 `id`。
- `level-add` `data:{chapterId, title, kind:'learn'|'quiz'|'review', summary?, tags?, estimatedMinutes?, order?}`
- `level-update` `data:{title?, kind?, summary?, tags?, estimatedMinutes?, order?}`；`level-delete` `id`。
- `page-add` `data:{levelId, title, kind?:'explain'|'question', explain?:{markdown}, question?:{...}, order?}`——大綱階段只給 title+kind；給內容時 kind 自動推導。
- `page-update` `data:{title?, order?, explain?:{markdown}, question?:{...}}`——給 explain 或 question 會自動切換 kind 並清掉另一種內容。
- `page-delete` `id`。
- `level-complete-set` `data:{levelId, completed}`：手动完成/取消（completedBy='manual'，自動完成不覆蓋）。
- `attempt-record` `data:{pageId, correct, answerSummary?, via:'agent'}`：記錄代理判定的輸入題結果。
- `reference-add` `data:{title, kind:'text'|'link'|'file', text?|url?|path?, note?, tags?}`；`reference-update`/`reference-delete` 用 `id`。
- `profile-set` `data:{id:'global'|'course:<id>', text}`（也可用外層 `scope`）。

### question 規格

```jsonc
// 單選（2 個選項＝是非題；建議 4 個；shuffle:true 打亂順序）
{ "type": "single", "prompt": "敘述（可含 Markdown/LaTeX）",
  "options": [{ "id": "a", "text": "選項", "correct": true }, { "id": "b", "text": "…" }],
  "optionExplanations": [{ "optionIds": ["b", "c"], "explanation": "共同錯因，可绑多個選項、只寫一次" }],
  "shuffle": true, "hint": "小提示", "explanation": "答錯/揭曉後的解析" }

// 多選（正確解＝選項集合完全相等）
{ "type": "multi", "prompt": "…", "options": [ /* 同上，多個 correct:true */ ], "shuffle": true, "hint": "…", "explanation": "…" }

// 輸入題（regex 本機判定，任一 patterns match 即對）
{ "type": "input", "prompt": "…", "multiline": false, "grading": "regex",
  "patterns": ["^42$", "answer.*42"], "caseSensitive": false,
  "hint": "…", "explanation": "…", "acceptNote": "提示使用者答案格式" }

// 輸入題（代理判定；使用者送出後你會收到【學習判定】prompt）
{ "type": "input", "prompt": "…", "grading": "agent", "acceptNote": "…", "hint": "…", "explanation": "…" }
```

選項 id 用 `a`/`b`/`c`/`d` 或語意短 id；上限 8 個。regex 會以 `new RegExp(p, 'i')`（除 caseSensitive）測試——記得錨定 `^...$` 避免過寬。

## 內容準則（重要）

- **參考資料是內容的根據**：生成任何說明或題目前，先讀課程綁定的參考資料（`reference-get`；file 類型照記錄的 path 讀內文），講解的符号、例子、術語與材料對齊；材料與通用慣例衝突時以材料為準，並在說明頁註明。材料太長（整章、PDF）時，委派 sub agent 閱讀與摘重点以維持主上下文乾淨——一次只派一個、派完等結果再繼續，不並行多個、也不在等待時做其他工作。
- **tags（標籤）**：level 與 page 都有 `tags`——自訂文字標記（如「複習」「高難度」「計算量大」），**一般情況留空**，只在有提醒價值時寫；level 標籤顯示在路徑節點並被 analytics 聚合，page 標籤顯示在關卡視圖的頁數旁帮助導覽。每筆 ≤40 字元、level ≤20 個、page ≤8 個；同課程內命名保持一致。
- **不使用未教知識**：關卡順序＝知識依赖順序；出題只用該頁與之前頁面教過的內容。需要前置知識時先在前面關卡補，或在題幹簡短帶過定义。
- **舊知識簡單帶過**：複習頁的重點講解是「快速唤醒」，不重新展開完整推导；避免過度重複。
- **說明頁適當分頁**：一個概念一頁（頁title 清晰），不要把所有內容塞進一頁；每頁聚焦一個子主題。
- **關卡類型與題數**：
  - `learn`（學習）：講解＋例題為主，結尾 1–2 題小檢驗。
  - `quiz`（測驗）：5–10 題，覆蓋本關所有知識點，可混合題型。
  - `review`（複習）：第一頁快速重點講解（带過舊知識），之後 3–5 題。
- **hint（小提示）**：每題都可選附 `hint`；UI 預設收合、使用者卡住才展開。程度要適當：指向關鍵概念或卡住的那一步（「先把 f(x) 代入邊界條件看看」），**绝不复述正確答案**，也不要給無意義的泛提示。
- **explanation**：答對與揭曉時顯示；給解題思路與關鍵步骤，必要時引用公式推导。
- **tags**：挂在 level 上（2–5 個知識點标签，如 `線性代數`、`特征值`）；分析報表以 tag 聚合強弱項，同一課程的 tags 命名要保持一致。
- **Markdown/LaTeX**：行內公式 `$...$`、distplay `$$...$$`；程式碼用围栏（围栏內的 `$` 安全）；表格用 GFM。字面上的美元符號寫 `\$`。
- **語言**：全部內容用**繁體中文**（使用者偏好）；寫完扫一遍有無簡體字混入。
- **單選干擾選項**：要有意義（常见誤解、符號錯誤、差一步的計算），不要湊數。
- **選項詳解（分組）**：`optionExplanations: [{optionIds, explanation}]`——同一個錯因可绑多個選項（如「選項 2、3：漏項」），只寫一次、不要每選項重複；答對/揭曉後在下方詳解區以編號逐條列出。UI 會给每个选项标**固定編號**（照撰寫順序、洗牌不變）；题干或整題詳解要引用選項時用「選項 N」，不要用 (b)(c) 字母——`shuffle:true` 時字母參照會與顯示順序錯位。
- **regex 題**：答案空間有限時優先（數字、公式化簡結果、固定詞）；開放性論述才用 `grading:'agent'`（較少用）。收到【學習判定】prompt 時：判定對錯 → `attempt-record` 記錄（answerSummary 簡述使用者答案）→ 在對話中簡短回饋。

## 個人化與分析驅動

- 建立/調整課程前必讀 `profile-get`；使用者的背景、目標、時間安排写進對應 profile（经使用者同意或明示時用 `profile-set` 更新）。
- `analytics` 的 wrongBook 是複習material：未解決的錯題集中在哪些 tags → 建 `review` 關卡或補救性說明頁；弱項 tag（正確率低）→ 加强该知識點的例題與練習。
- 使用者要求「調整難度/加緊/改為簡短」→ `level-update`（summary/kind）＋ `page-update` 改內容；不要刪除重來，保留作答記錄。
- 使用者在學習頁按「問AI 助手」→ prompt 自带【學習提問】與 courseId/levelId/pageId，**並明示要求先 `page-get` 讀該頁內容再回答**——照做，不要憑印象答；使用者只說「這頁有問題」之類時用 `context` 找位置。
- 参考資料：使用者上傳或你以 `reference-add`（path 可給 workspace 相對路徑，host 會解析）新增；綁定用 `course-update` 的 `referenceSet`。建立內容時引用參考資料的結論，必要時把關鍵段摘进說明頁（参考資料本身不渲染給使用者看內文，UI 只显示中繼資料）。
- 課程可封存成 `dsh-course` 套件（Zip 或目錄）分享：`course-export` 只含內容與大綱，**進度與答題紀錄永不隨包**；`course-import` 從 Zip／目錄／clone 下來的 GitHub repo 匯入成全新課程。見下方「課程匯出與分享」與「課程匯入」。

## 課程匯出與分享（Zip／GitHub）

触发：使用者說「匯出這個課程」「把課程分享給別人」「發布到 GitHub」「打包成 zip」，或按學習頁課程選單的「匯出課程」（會開新對話送請求）。

**鐵律：匯出前必須先詢問使用者是否要連教材（參考資料）一起匯出。**有些教材可能來自非開源平台（購買的課本、授權 PDF、掃描檔），未授權重新散布可能涉及授權問題——host 強制這個決定：`withReferences` 未明確給值時 `course-export` 會拒絕執行，不要替使用者預設。

1. **一次問清**（對話中提問，不要問卷感）：
   - 是否連教材：先列出課程綁定的參考資料（課程 `referenceIds` → `reference-get` 看類型與來源），並提醒：來自非開源平台的教材建議排除，或改用 Zip 點對點／私有 repo 分享。
   - 輸出形式：Zip 封存（直接檔案傳輸）或套件目錄（要建 GitHub repo 時用）。
   - 位置：Zip 存放路徑（預設對話工作區）；GitHub 則問 repo 名稱與 public/private。
2. **匯出**：`course-export`（courseId 外層，data 帶 `withReferences`、`target`、`path?`）。套件只有內容與大綱（`course.json` ＋ `README.md` ＋ 選填 `references/`），進度與答題紀錄不會進去——收到者從零開始學。
3. **Zip**：把套件路徑回報使用者；需要下載入口時用檔案下載插件或 present 檔。
4. **GitHub repo**：
   - push 前**先讀過生成的 `README.md` 與 `references/references.json`**，確認沒有個資或不該公開的內容（參考資料的 note 可能含使用者私註；必要時請使用者刪修）。
   - 套件目錄裡 `git init` ＋ commit；`gh` CLI 可用且已登入時 `gh repo create <name> --public|--private --source . --push`；否則請使用者先在 GitHub 建空 repo，並提供要執行的指令或等使用者明示。
   - 紅線：不碰、不出示、不寫入任何 GitHub token；遵守 GitHub ToS 與 rate limit，不 spam、不刷請求。
5. 回報結果：路徑或 repo URL、章節/關卡/頁面統計、警告（如某教材檔無法讀取）。

## 課程匯入

触发：使用者說「匯入這個課程」「下載 GitHub 上的課程一起學」「開這個課程包」，或按學習頁課程選單的「匯入課程」。

1. **確認來源**：Zip 檔路徑、套件目錄路徑、或 GitHub repo URL。
2. **GitHub URL**：先 `git clone --depth 1 <url>` 到對話工作區（公開 repo 也可下載 zipball）；找到 `course.json`（通常在 repo 根目錄，不在時找子目錄）。
3. `course-import` `data:{path}`（絕對路徑；相對路徑會解析自對話工作區）→ 建立**全新課程**（id 全部重新生成），包內教材一併匯入並綁定新課程；不動任何現有課程。
4. 驗證失敗時把錯誤原樣回報（course.json 格式／版本、題目規格、參考資料路徑等）；有警告（教材檔缺席、attachments 不可用等）要轉知使用者。
5. 匯入完成後告知使用者：新課程進度從零開始，可直接開學或請你先帶覽大綱。

## 驗證與 pitfalls

- 写完用 `outline` 核對：每頁 ready=true、level 的 questions.total 符合類型題數、chapter/course 進度正常。
- 渲染抽查：`page-get` 看原始 markdown；LaTeX 語法錯誤會紅字顯示而不炸頁，但仍應避免。
- `order` 不填時自動接尾（+10）；要插隊時顯式給 order。
- 刪除是級聯的（course→chapters→levels→pages→attempts）；删前跟使用者確認。
- 自動完成：關卡內所有題目頁至少對过一次 → completedBy='auto'；手动標記（'manual'）優先且自動完成不覆蓋。取消手动後，下次作答仍可能觸發自動完成。
- 同一頁多次作答：每次送出都記錄 attempt；錯題本看「最新一次是否為錯」。
- **對話工作區**：插件可指定一個工作區（`workspace-set`，或學習頁課程選單的「對話工作區」）；規劃課程與開新對話的請求預設開在那個工作區。使用者指名工作區時先 `workspace-set` 再規劃。
- 匯出／匯入以 `dsh-course` v1 套件為準；拿到格式或版本不符的包時，驗證錯誤會講明原因，不要手改 store 硬塞。
- 匯入一律是新課程，**不會覆蓋或合併**現有課程；使用者想「更新現有課程」時先講清楚再動作。
- 修改插件代碼後需 Plugins 頁 disable→enable＋重整頁面才生效（client 代碼）。
