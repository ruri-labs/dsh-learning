# dsh-learning

[English](./README.en.md) | 中文

![dsh-learning banner](./assets/banner.png)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的「學習」插件：多鄰國風格的個人化學習系統。課程由章節與關卡組成的學習路徑（學習／測驗／複習三種關卡），關卡內是支援 Markdown 與 LaTeX 的說明頁與單選／多選／輸入題，即時判題、提示與重試。課程內容完全由 AI 代理透過 `learning` 工具建立與維護；使用者負責學習、作答、提問。

- **學習路徑**：章節分區內的圓形卡通立体關卡按鈕（學習＝綠、測驗＝橙、複習＝紫）；**關卡沒有鎖定**，隨時可進、可隨時手動標記或取消完成，全部題目答對也會自動完成。
- **邊生成邊學**：課程可以先只建大綱（頁面只有標題），路徑立即完整可見；代理逐頁填入內容後就能開始學，不必等全部生成完畢。
- **即時判題**：單選／多選／輸入題（regex 本機判定，或送請代理判定）；答錯可看提示（預設收合）並重試，連錯 2 次揭曉解析後仍可重試。
- **選項詳解分組**：同一錯因可綁多個選項、只寫一次，答對／揭曉後在講解框裡以固定編號列出；選項另带照撰寫順序的編號（洗牌不變），詳解與參照不再被洗牌弄亂。
- **問 AI 助手**：關卡視圖的按鈕把當前課程→章節→關卡→頁面上下文連同問題送進對話（右側欄模式與對話並排）；代理也可用 `context` action 讀取你正在看哪一頁。
- **學習分析**：錯題本（未解決／已解決）、各知識點標籤的強弱項正確率、近 14 日練習量；代理可據以新增複習關卡。
- **參考資料館**：獨立管理、可跨課程綁定；文字、URL 或上傳檔案。
- **課程匯出與匯入**：課程可封存成 Zip 或目錄套件（`dsh-course` 格式），發布到 GitHub 或直接分享，讓其他人匯入一起學；匯出前會先確認是否連教材一起匯出（部分教材可能來自非開源平台，重新散布需自行確認授權）；學習進度與答題紀錄不會隨包，收到者從零開始。
- **學習者說明**：一份全域背景與需求說明，加上可選的課程專屬說明，供代理建立個人化課程時讀取。
- **Markdown + LaTeX**：`marked`（GFM）＋ `katex` 渲染，瀏覽器端經過 allowlist 消毒才顯示。
- **本機資料**：所有學習資料存在 DSH profile 的 storage domain，重啟與升級後保留；插件本身不會呼叫任何外部服務。

## Agent Skill

本倉庫附帶代理操作手冊 [`skill/dsh-learning/SKILL.md`](./skill/dsh-learning/SKILL.md)：規劃課程（先提問、再大綱）、逐頁生成內容、question 規格、內容準則（不用未教知識、hints 不复述答案等）、分析驅動的複習安排、課程匯出與匯入（Zip／GitHub，教材收錄與否先行確認）。安裝到 DSH 的 skills 目錄：

```bash
mkdir -p ~/.dsh/skills
cp -r skill/dsh-learning ~/.dsh/skills/
```

新開對話即生效。之後直接對代理說「我想學 X」「幫我規劃課程」，或在學習頁按「規劃課程」。

## 安装

```bash
git clone https://github.com/ruri-labs/dsh-learning.git
dsh plugin --profile web add ./dsh-learning   # 指向 clone 下來的目錄
dsh --profile web
```

依賴（`katex`、`marked`、`zod`）由 npm 自動安裝。DSH Desktop：開**插件**頁 → **Add plugin**，填本地目錄路徑。修改插件代碼後需 Plugins 頁 disable→enable 並重整頁面，瀏覽器端代碼才會更新。

## 使用

- 左側欄「學習」條目在主界面開啟學習頁面；也可在對話視圖把學習頁 dock 在右側欄，與對話並排對照。
- 課程選單（頂部）：課程清單、建立課程、參考資料館、學習者說明、學習分析、匯入課程、匯出課程、對話工作區。
- 詳細文件見 [docs/DETAIL.md](./docs/DETAIL.md)。

## 开发

```bash
pnpm install
node --test test/
```

## 致謝

設計取向參考多鄰國（Duolingo）的學習路徑隐喻；內容由你自己的 AI 代理依你的程度與目標客製。

## License

[MIT](./LICENSE)
