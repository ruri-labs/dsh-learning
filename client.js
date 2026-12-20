/**
 * Browser half of the learning bundle.
 *
 * Three entry points over one shared `LearningApp` core:
 *  1. a "Learning" entry in the left sidebar's global panel list (`sidebar.panellist`),
 *     a pinable navigation row addressing the `learning` main panel;
 *  2. the Learning page itself, the occupant of the root-scoped `main` slot
 *     under the key `learning` — the Duolingo-style path view plus the level
 *     view, in a centred column;
 *  3. a right-sidebar tab (`sidebarRightTabs` + `sidebar.right.pane.tab`)
 *     that docks the same page beside the conversation, plus a header
 *     utility button that opens it; the tab body receives its `sessionId`
 *     from the session-scoped slot so "ask the agent" can queue prompts.
 *
 * Page content (Markdown + LaTeX) is rendered on the Host (`/api/learning`
 * `page-html`), sanitized here with a blocklist walker, and shown; graded
 * locally for single/multi/regex-input questions, or sent to a new
 * conversation for agent-graded input answers. Everything talks to the Host half through
 * the same operations the `learning` agent tool runs.
 *
 * The page follows the host management-page conventions: theme tokens only,
 * clamp() insets, hover affordances under `@media (hover: hover)`, a 16px
 * floor for text fields under `@media (pointer: coarse)`, and bottom-sheet
 * dialogs under 640px for phones. The path nodes are the one artwork-owned
 * palette (cartoon buttons with a downward offset shadow).
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-learning',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;

    const NS = 'learning';
    const PANEL_ID = 'learning';
    const TAB_ID = '@local/dsh-learning/learning';
    const TAB_KIND = 'learning';
    const API = `${window.location.origin}/api/learning`;
    const POLL_MS = 4000;
    const REVEAL_AFTER = 2;

    //#region dictionaries
    const en = {
      'menu.label': 'Learning',
      'page.title': 'Learning',
      'tab.title': 'Learning',
      'guide.title': 'Learning',
      'guide.description': 'Open the learning path beside the conversation.',
      'header.open': 'Open Learning in the right sidebar',
      'page.loading': 'Loading…',
      'page.loadError': 'Could not load learning data.',
      'page.retry': 'Retry',
      'course.none': 'No courses yet',
      'course.noneHint': 'Create your first course, or ask the agent to plan one for you.',
      'course.noChapters': 'This course has no chapters or levels yet — plan the course to get started.',
      'course.planCourse': 'Plan the course',
      'course.create': 'New course',
      'course.createTitle': 'New course',
      'course.fieldTitle': 'Course name',
      'course.fieldDesc': 'Description (optional)',
      'course.askPlanCourse': 'Also ask the agent to plan the course',
      'course.menu': 'Courses',
      'course.references': 'Reference library',
      'course.profile': 'Learner profile',
      'course.workspace': 'Conversation workspace',
      'workspace.unset': 'Unspecified (follow current)',
      'workspace.hint': 'Course-planning and other new-conversation requests open in this workspace by default.',
      'course.analytics': 'Learning analytics',
      'course.export': 'Export course',
      'course.import': 'Import course',
      'course.delete': 'Delete course',
      'course.deleteConfirm': 'Confirm delete (chapters and levels too)?',
      'course.bind': 'Bind to this course',
      'course.unbind': 'Unbind',
      'course.levelsDone': '{done}/{total} levels',
      'chapter.empty': 'This chapter has no levels yet.',
      'level.kind.learn': 'Learn',
      'level.kind.quiz': 'Quiz',
      'level.kind.review': 'Review',
      'level.markComplete': 'Mark complete',
      'level.unmarkComplete': 'Undo complete',
      'level.autoDone': 'Every question answered correctly — level complete!',
      'level.back': 'Back to path',
      'level.pagesCount': '{n} pages',
      'level.pageOf': 'Page {i} of {n}',
      'level.pending': 'Content is being generated',
      'level.pendingHint': 'This level has no content yet. You can ask the agent to generate it now.',
      'level.generate': 'Ask the agent to generate this level',
      'level.noPages': 'This level has no pages yet.',
      'level.ask': 'Ask',
      'level.prev': 'Previous',
      'level.next': 'Next',
      'level.exit': 'Back to path',
      'q.submit': 'Submit',
      'q.retry': 'Try again',
      'q.clear': 'Clear answer',
      'q.optionListN': 'Option {list}',
      'q.optionListSep': ', ',
      'q.hint': 'Show hint',
      'q.hideHint': 'Hide hint',
      'q.correct': 'Correct!',
      'q.wrong': 'Not quite — try again',
      'q.reveal': 'Answer revealed',
      'q.pendingAgent': 'Sent — waiting for the agent to grade…',
      'q.editAnswer': 'Edit my answer',
      'q.inputPlaceholder': 'Type your answer…',
      'q.shuffled': 'Option order is shuffled',
      'q.answered': 'answers',
      'ask.title': 'Ask about this page',
      'ask.placeholder': 'Type your question… (the agent sees the course, level and page you are on)',
      'ask.send': 'Send question',
      'ask.noSession': 'Opened a new conversation with your question',
      'refs.title': 'Reference library',
      'refs.empty': 'No reference materials yet.',
      'refs.name': 'Name',
      'refs.kind': 'Type',
      'refs.kind.text': 'Text',
      'refs.kind.link': 'Link',
      'refs.kind.file': 'File',
      'refs.text': 'Content (kept as plain text)',
      'refs.url': 'URL (http/https)',
      'refs.upload': 'Upload file',
      'refs.note': 'Note (optional)',
      'refs.add': 'Add',
      'refs.delete': 'Delete',
      'refs.bound': 'bound to {n} course(s)',
      'profile.title': 'Learner profile',
      'profile.global': 'Global background and needs',
      'profile.course': 'This course only',
      'profile.save': 'Save',
      'profile.hint': 'The agent reads these when building personalized courses.',
      'analytics.title': 'Learning analytics',
      'analytics.tags': 'Strengths and weaknesses',
      'analytics.activity': 'Practice, last 14 days',
      'analytics.wrongBook': 'Wrong-answer book',
      'analytics.empty': 'No answers recorded yet.',
      'analytics.jump': 'Jump',
      'analytics.rate': 'accuracy',
      'analytics.unresolved': 'unresolved',
      'analytics.attempts': 'answers',
      'analytics.overall': 'Overall accuracy',
      'action.cancel': 'Cancel',
      'action.save': 'Save',
      'action.close': 'Close',
      'action.delete': 'Delete',
      'error.uploadFailed': 'Upload failed.',
      'error.readFailed': 'Could not read the file.',
      'error.tooLarge': 'File is too large (about 10MB max).',
      'toast.saved': 'Saved.',
    };    const zh = {
      'menu.label': '學習',
      'page.title': '學習',
      'tab.title': '學習',
      'guide.title': '學習',
      'guide.description': '在對話旁開啟學習路徑。',
      'header.open': '在右側欄開啟學習',
      'page.loading': '載入中…',
      'page.loadError': '無法載入學習資料。',
      'page.retry': '重試',
      'course.none': '還沒有課程',
      'course.noneHint': '建立第一個課程，或請AI 助手幫你規劃一個。',
      'course.noChapters': '這個課程還沒有章節與關卡，可以先規劃課程。',
      'course.planCourse': '規劃課程',
      'course.create': '建立課程',
      'course.createTitle': '新課程',
      'course.fieldTitle': '課程名稱',
      'course.fieldDesc': '說明（選填）',
      'course.askPlanCourse': '同時請AI 助手規劃課程',
      'course.menu': '課程',
      'course.references': '參考資料館',
      'course.profile': '學習者說明',
      'course.workspace': '對話工作區',
      'workspace.unset': '不指定（跟隨當前）',
      'workspace.hint': '規劃課程等開新對話的請求預設開在這個工作區。',
      'course.analytics': '學習分析',
      'course.export': '匯出課程',
      'course.import': '匯入課程',
      'course.delete': '刪除課程',
      'course.deleteConfirm': '確認刪除？（章節與關卡一併刪除）',
      'course.bind': '綁定到此課程',
      'course.unbind': '解除綁定',
      'course.levelsDone': '{done}/{total} 關卡',
      'chapter.empty': '這個章節還沒有關卡。',
      'level.kind.learn': '學習',
      'level.kind.quiz': '測驗',
      'level.kind.review': '複習',
      'level.markComplete': '標記完成',
      'level.unmarkComplete': '取消完成',
      'level.autoDone': '全部題目答對，關卡自動完成！',
      'level.back': '返回路徑',
      'level.pagesCount': '{n} 頁',
      'level.pageOf': '第 {i}/{n} 頁',
      'level.pending': '內容生成中',
      'level.pendingHint': '這個關卡還沒有內容。可以請AI 助手現在生成。',
      'level.generate': '請AI 助手生成此關卡',
      'level.noPages': '這個關卡還沒有頁面。',
      'level.ask': '問AI 助手',
      'level.prev': '上一頁',
      'level.next': '下一頁',
      'level.exit': '返回路徑',
      'q.submit': '送出答案',
      'q.retry': '重試',
      'q.clear': '清除答案',
      'q.optionListN': '選項 {list}',
      'q.optionListSep': '、',
      'q.hint': '顯示提示',
      'q.hideHint': '收合提示',
      'q.correct': '答對了！',
      'q.wrong': '再試試看',
      'q.reveal': '已揭曉解析',
      'q.pendingAgent': '已送出，等AI 助手判定…',
      'q.editAnswer': '修改答案',
      'q.inputPlaceholder': '輸入你的答案…',
      'q.shuffled': '選項順序已打亂',
      'q.answered': '次作答',
      'ask.title': '就這一頁提問',
      'ask.placeholder': '輸入你的問題…（AI 助手會看著你目前所在的課程、關卡與頁面）',
      'ask.send': '送出提問',
      'ask.noSession': '已開啟新對話並帶入你的問題',
      'refs.title': '參考資料館',
      'refs.empty': '還沒有參考資料。',
      'refs.name': '名稱',
      'refs.kind': '類型',
      'refs.kind.text': '文字',
      'refs.kind.link': '連結',
      'refs.kind.file': '檔案',
      'refs.text': '內容（以純文字保存）',
      'refs.url': '網址（http/https）',
      'refs.upload': '上傳檔案',
      'refs.note': '備註（選填）',
      'refs.add': '新增',
      'refs.delete': '刪除',
      'refs.bound': '綁定 {n} 門課程',
      'profile.title': '學習者說明',
      'profile.global': '全域背景與需求',
      'profile.course': '本課程專屬',
      'profile.save': '保存',
      'profile.hint': 'AI 助手建立個人化課程時會讀取這些說明。',
      'analytics.title': '學習分析',
      'analytics.tags': '知識點強弱項',
      'analytics.activity': '近 14 日練習量',
      'analytics.wrongBook': '錯題本',
      'analytics.empty': '還沒有作答紀錄。',
      'analytics.jump': '跳轉',
      'analytics.rate': '正確率',
      'analytics.unresolved': '未解決',
      'analytics.attempts': '次作答',
      'analytics.overall': '整體正確率',
      'action.cancel': '取消',
      'action.save': '保存',
      'action.close': '關閉',
      'action.delete': '刪除',
      'error.uploadFailed': '上傳失敗。',
      'error.readFailed': '無法讀取檔案。',
      'error.tooLarge': '檔案過大（上限約 10MB）。',
      'toast.saved': '已保存。',
    };
    //#endregion

    //#region styles
    const CSS = `
.dshln-app { position: relative; display: flex; flex-direction: column; box-sizing: border-box; height: 100%; min-height: 0; overflow: hidden; color: var(--dsw-alias-label-primary);
  --dshln-learn: #58cc02; --dshln-learn-deep: #4aab02; --dshln-learn-shadow: #3d8a02; --dshln-learn-light: #84e04e;
  --dshln-quiz: #ff9600; --dshln-quiz-deep: #ef8b00; --dshln-quiz-shadow: #c97400; --dshln-quiz-light: #ffbe5c;
  --dshln-review: #a855f7; --dshln-review-deep: #9640e8; --dshln-review-shadow: #7c30c9; --dshln-review-light: #cd9bff;
  --dshln-pending: #98a1ad; --dshln-ok: #58cc02; --dshln-bad: #ff4b4b; --dshln-warn: #ffb100;
  --dshln-path-line: color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
  --dshln-fill: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 70%, transparent);
}
body[data-ds-dark-theme] .dshln-app {
  --dshln-learn-shadow: #2f6b02; --dshln-quiz-shadow: #a35c00; --dshln-review-shadow: #5f2499;
  --dshln-pending: #6b7480;
  --dshln-path-line: color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);
}
.dshln-btn:focus-visible, .dshln-stop:focus-visible, .dshln-menu-row:focus-visible, .dshln-chip:focus-visible, .dshln-pagechip:focus-visible, .dshln-option:focus-visible, .dshln-course-btn:focus-visible, .dshln-header-btn:focus-visible { outline: 2px solid var(--dsw-alias-label-primary); outline-offset: 2px; }

.dshln-page { display: flex; justify-content: center; box-sizing: border-box; height: 100%; min-height: 0; overflow: hidden; padding: 0 clamp(12px, 3vw, 32px); }
.dshln-page > .dshln-app { width: min(100%, 880px); box-sizing: border-box; margin: 10px 0 14px; padding: 0 16px; border-radius: 16px; background: var(--dsw-specific-sidebar-fill, color-mix(in srgb, var(--dsw-alias-bg-layer-1) 78%, transparent)); }
.dshln-app--sidebar { width: 100%; box-sizing: border-box; padding: 0 14px; }

.dshln-topwrap { position: relative; flex: none; padding: 14px 0 0; }
.dshln-topbar { display: flex; align-items: center; gap: 8px; }
.dshln-course-btn { display: inline-flex; align-items: center; gap: 10px; box-sizing: border-box; min-width: 0; max-width: 100%; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; cursor: pointer; }
@media (hover: hover) { .dshln-course-btn:hover { border-color: var(--dsw-alias-border-l2); } }
.dshln-course-name { font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 40vw; }
.dshln-course-caret { flex: none; color: var(--dsw-alias-label-secondary); display: inline-flex; }
.dshln-course-progress { flex: none; width: 110px; height: 8px; border-radius: 999px; background: var(--dshln-fill); overflow: hidden; }
.dshln-course-progress > i { display: block; height: 100%; border-radius: inherit; background: var(--dshln-learn); transition: width 240ms ease; }
.dshln-course-count { flex: none; font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dshln-topbar .dshln-spacer { flex: 1 1 auto; }

.dshln-menu-mask { position: fixed; inset: 0; z-index: 55; }
.dshln-menu { position: absolute; top: calc(100% + 6px); left: 0; z-index: 60; box-sizing: border-box; width: min(340px, calc(100vw - 32px)); max-height: min(480px, 70vh); overflow-y: auto; padding: 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 12px 32px rgb(0 0 0 / 0.24); display: flex; flex-direction: column; gap: 2px; }
.dshln-menu-label { padding: 6px 10px 2px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshln-menu-row { display: flex; align-items: center; gap: 9px; width: 100%; box-sizing: border-box; padding: 8px 10px; border: 0; border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
@media (hover: hover) { .dshln-menu-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); } }
.dshln-menu-row .dshln-menu-icon { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; color: var(--dsw-alias-label-secondary); }
.dshln-menu-row .dshln-menu-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.dshln-menu-row .dshln-menu-title { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshln-menu-row.current { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.dshln-menu-sep { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }
.dshln-menu-progress { width: 100%; height: 5px; border-radius: 999px; background: var(--dshln-fill); overflow: hidden; }
.dshln-menu-progress > i { display: block; height: 100%; background: var(--dshln-learn); border-radius: inherit; }

.dshln-chapters { display: flex; gap: 8px; overflow-x: auto; padding: 10px 0 4px; scrollbar-width: thin; }
.dshln-chip { flex: none; display: inline-flex; align-items: center; gap: 7px; box-sizing: border-box; padding: 6px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
@media (hover: hover) { .dshln-chip:hover { border-color: var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); } }
.dshln-chip .dshln-chip-count { font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dshln-chip-bar { width: 34px; height: 5px; border-radius: 999px; background: var(--dshln-fill); overflow: hidden; flex: none; }
.dshln-chip-bar > i { display: block; height: 100%; background: var(--dshln-learn); border-radius: inherit; }

.dshln-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding-bottom: 32px; }

.dshln-empty { padding: 48px 16px; text-align: center; display: flex; flex-direction: column; gap: 12px; align-items: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dshln-empty-title { font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshln-error { padding: 10px 12px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 9px; color: var(--dsw-alias-state-error-primary); font-size: 13px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 12px 0; }
.dshln-path { position: relative; padding: 8px 0 24px; }
.dshln-path-line { position: absolute; top: 0; bottom: 0; left: 52px; width: 0; border-left: 3px dashed var(--dshln-path-line); pointer-events: none; }
.dshln-chapter { margin-top: 18px; scroll-margin-top: 8px; }
.dshln-chapter-head { display: flex; align-items: baseline; gap: 10px; padding: 0 4px 10px; }
.dshln-chapter-title { font-size: 14px; font-weight: 650; }
.dshln-chapter-meta { font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dshln-chapter-bar { flex: none; width: 90px; height: 6px; border-radius: 999px; background: var(--dshln-fill); overflow: hidden; align-self: center; }
.dshln-chapter-bar > i { display: block; height: 100%; background: var(--dshln-learn); border-radius: inherit; }

.dshln-stop { display: flex; align-items: center; gap: 14px; width: 100%; box-sizing: border-box; padding: 9px 4px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 14px; }
@media (hover: hover) { .dshln-stop:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); } }
.dshln-lane { position: relative; flex: none; width: 96px; display: flex; justify-content: center; }
.dshln-node-wrap { display: inline-flex; }
.dshln-node { position: relative; width: 58px; height: 58px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff;
  background: radial-gradient(circle at 32% 26%, var(--node-light), var(--node) 58%, var(--node-deep));
  box-shadow: 0 5px 0 var(--node-shadow), 0 9px 14px rgb(0 0 0 / 0.2), inset 0 2px 3px rgb(255 255 255 / 0.42), inset 0 -3px 5px rgb(0 0 0 / 0.14);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 90ms ease; }
@media (hover: hover) { .dshln-stop:hover .dshln-node { transform: translateY(-2px) scale(1.04); filter: brightness(1.07); box-shadow: 0 7px 0 var(--node-shadow), 0 13px 20px rgb(0 0 0 / 0.26), inset 0 2px 3px rgb(255 255 255 / 0.45), inset 0 -3px 5px rgb(0 0 0 / 0.14); } }
.dshln-stop:active .dshln-node { transform: translateY(4px); box-shadow: 0 1px 0 var(--node-shadow), 0 3px 5px rgb(0 0 0 / 0.18), inset 0 2px 3px rgb(255 255 255 / 0.35), inset 0 -2px 4px rgb(0 0 0 / 0.12); }
.dshln-node--learn { --node: var(--dshln-learn); --node-deep: var(--dshln-learn-deep); --node-light: var(--dshln-learn-light); --node-shadow: var(--dshln-learn-shadow); }
.dshln-node--quiz { --node: var(--dshln-quiz); --node-deep: var(--dshln-quiz-deep); --node-light: var(--dshln-quiz-light); --node-shadow: var(--dshln-quiz-shadow); }
.dshln-node--review { --node: var(--dshln-review); --node-deep: var(--dshln-review-deep); --node-light: var(--dshln-review-light); --node-shadow: var(--dshln-review-shadow); }
.dshln-node--pending { background: var(--dshln-fill); border: 2.5px dashed var(--dshln-pending); box-shadow: 0 4px 0 color-mix(in srgb, var(--dshln-pending) 45%, transparent); color: var(--dshln-pending); }
.dshln-node-glyph { display: inline-flex; }
.dshln-node--next::after { content: ''; position: absolute; inset: -7px; border-radius: 50%; border: 2.5px solid color-mix(in srgb, var(--node, var(--dshln-learn)) 65%, transparent); animation: dshln-pulse 1.8s ease-out infinite; pointer-events: none; }
@keyframes dshln-pulse { 0% { transform: scale(0.86); opacity: 0.9; } 70% { transform: scale(1.12); opacity: 0; } 100% { transform: scale(1.12); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .dshln-node--next::after { animation: none; opacity: 0.55; } }
.dshln-stop-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.dshln-stop-title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dshln-stop-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshln-kind-chip { flex: none; padding: 1px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 600; color: #fff; }
.dshln-kind-chip--learn { background: var(--dshln-learn-deep); }
.dshln-kind-chip--quiz { background: var(--dshln-quiz-deep); }
.dshln-kind-chip--review { background: var(--dshln-review-deep); }
.dshln-stop-meta { font-size: 12px; color: var(--dsw-alias-label-secondary); display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.dshln-tag { padding: 0 6px; border-radius: 6px; background: var(--dshln-fill); font-size: 10.5px; }
.dshln-stop-done { flex: none; color: var(--dshln-learn); display: inline-flex; }

.dshln-level { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.dshln-level-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 0 8px; flex-wrap: wrap; }
.dshln-level-title-wrap { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dshln-level-title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dshln-level-title { font-size: 16px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshln-level-sub { font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dshln-pagechips { flex: none; display: flex; gap: 6px; overflow-x: auto; padding: 4px 0 10px; scrollbar-width: thin; }
.dshln-pagechip { flex: none; display: inline-flex; align-items: center; gap: 6px; max-width: 200px; box-sizing: border-box; padding: 5px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; cursor: pointer; white-space: nowrap; overflow: hidden; }
@media (hover: hover) { .dshln-pagechip:hover { border-color: var(--dsw-alias-border-l2); } }
.dshln-pagechip.current { border-color: transparent; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-1); font-weight: 600; }
.dshln-pagechip .dshln-pagechip-num { flex: none; font-variant-numeric: tabular-nums; opacity: 0.75; }
.dshln-pagechip .dshln-pagechip-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshln-pagechip svg { flex: none; }
.dshln-level-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px 2px 20px; }
.dshln-level-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 0 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshln-level-foot .dshln-spacer { flex: 1 1 auto; }

.dshln-md { font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.dshln-md > :first-child { margin-top: 0; }
.dshln-md h1, .dshln-md h2, .dshln-md h3, .dshln-md h4 { margin: 1.4em 0 0.5em; line-height: 1.35; font-weight: 650; }
.dshln-md h1 { font-size: 1.35em; } .dshln-md h2 { font-size: 1.2em; } .dshln-md h3 { font-size: 1.08em; } .dshln-md h4 { font-size: 1em; }
.dshln-md p { margin: 0.6em 0; }
.dshln-md ul, .dshln-md ol { margin: 0.6em 0; padding-left: 1.5em; }
.dshln-md li { margin: 0.25em 0; }
.dshln-md blockquote { margin: 0.8em 0; padding: 2px 14px; border-left: 3px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.dshln-md code { padding: 1px 5px; border-radius: 5px; background: var(--dshln-fill); font-family: var(--dsh-font-family-code, monospace); font-size: 0.88em; }
.dshln-md pre { margin: 0.8em 0; padding: 12px 14px; border-radius: 10px; background: var(--dshln-fill); overflow-x: auto; }
.dshln-md pre code { padding: 0; background: transparent; font-size: 0.85em; }
.dshln-md table { border-collapse: collapse; margin: 0.8em 0; width: 100%; font-size: 0.94em; }
.dshln-md th, .dshln-md td { border: 1px solid var(--dsw-alias-border-l1); padding: 6px 10px; text-align: left; }
.dshln-md th { background: var(--dshln-fill); font-weight: 600; }
.dshln-md a { color: var(--dsw-alias-state-business-primary, var(--dsw-alias-label-primary)); text-decoration: underline; text-underline-offset: 2px; }
.dshln-md img { max-width: 100%; border-radius: 8px; }
.dshln-md hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l1); margin: 1.2em 0; }
.dshln-md .katex-display { overflow-x: auto; overflow-y: hidden; padding: 2px 0; }
.dshln-math-error { color: var(--dshln-bad); font-family: monospace; font-size: 0.85em; }

.dshln-question { display: flex; flex-direction: column; gap: 14px; max-width: 640px; }
.dshln-q-prompt { font-size: 14.5px; }
.dshln-q-options { display: flex; flex-direction: column; gap: 8px; }
.dshln-option { display: flex; align-items: flex-start; gap: 10px; box-sizing: border-box; padding: 11px 13px; border: 2px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; line-height: 1.5; }
@media (hover: hover) { .dshln-option:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); } }
.dshln-option:disabled { cursor: default; }
.dshln-option.selected { border-color: color-mix(in srgb, var(--dsw-alias-label-primary) 90%, transparent); background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 90%, transparent); }
.dshln-option.mark-correct { border-color: var(--dshln-ok); background: color-mix(in srgb, var(--dshln-ok) 12%, transparent); }
.dshln-option.mark-wrong { border-color: var(--dshln-bad); background: color-mix(in srgb, var(--dshln-bad) 10%, transparent); }
.dshln-option-mark { flex: none; width: 20px; height: 20px; margin-top: 1px; border-radius: 6px; border: 2px solid var(--dsw-alias-border-l2); display: inline-flex; align-items: center; justify-content: center; color: #fff; }
.dshln-option-mark.round { border-radius: 50%; }
.dshln-option.mark-correct .dshln-option-mark { background: var(--dshln-ok); border-color: var(--dshln-ok); }
.dshln-option.mark-wrong .dshln-option-mark { background: var(--dshln-bad); border-color: var(--dshln-bad); }
.dshln-option.selected:not(.mark-correct):not(.mark-wrong) .dshln-option-mark.round { border-color: var(--dsw-alias-label-primary); background: transparent; }
.dshln-option.selected:not(.mark-correct):not(.mark-wrong) .dshln-option-mark:not(.round) { background: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-1); }
.dshln-mark-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--dsw-alias-label-primary); }
.dshln-option-text { flex: 1 1 auto; min-width: 0; }
.dshln-option-text .dshln-md { font-size: inherit; }
.dshln-opt-expl-list { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed color-mix(in srgb, currentColor 30%, transparent); }
.dshln-opt-expl-head { font-size: 12.5px; font-weight: 600; margin-bottom: 2px; display: flex; align-items: baseline; gap: 6px; }
.dshln-opt-expl-head .dshln-md { font-size: inherit; }
.dshln-opt-expl-num { flex: none; color: var(--dsw-alias-label-secondary); font-weight: 600; font-size: 11.5px; }
.dshln-option-num { flex: none; min-width: 12px; text-align: right; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dshln-q-input { box-sizing: border-box; width: 100%; padding: 10px 12px; border: 2px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13.5px; outline: none; resize: vertical; min-height: 44px; }
.dshln-q-input:focus { border-color: var(--dsw-alias-border-l2); }
.dshln-q-accept { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshln-q-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dshln-hint-btn { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; cursor: pointer; }
@media (hover: hover) { .dshln-hint-btn:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-label-secondary); } }
.dshln-hint { padding: 10px 13px; border-left: 3px solid var(--dshln-warn); border-radius: 0 10px 10px 0; background: color-mix(in srgb, var(--dshln-warn) 9%, transparent); font-size: 13px; }
.dshln-feedback { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 12px; font-size: 13.5px; }
.dshln-feedback.ok { background: color-mix(in srgb, var(--dshln-ok) 13%, transparent); border: 1px solid color-mix(in srgb, var(--dshln-ok) 55%, transparent); }
.dshln-feedback.err { background: color-mix(in srgb, var(--dshln-bad) 10%, transparent); border: 1px solid color-mix(in srgb, var(--dshln-bad) 45%, transparent); }
.dshln-feedback.reveal { background: color-mix(in srgb, var(--dshln-warn) 10%, transparent); border: 1px solid color-mix(in srgb, var(--dshln-warn) 45%, transparent); }
.dshln-feedback.pending { background: var(--dshln-fill); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.dshln-feedback-title { font-weight: 650; display: flex; align-items: center; gap: 7px; }
.dshln-feedback.ok .dshln-feedback-title { color: var(--dshln-ok); }
.dshln-feedback.err .dshln-feedback-title { color: var(--dshln-bad); }
.dshln-feedback.reveal .dshln-feedback-title { color: color-mix(in srgb, var(--dshln-warn) 80%, var(--dsw-alias-label-primary)); }
.dshln-shuffle-note { font-size: 11px; color: var(--dsw-alias-label-secondary); }

.dshln-pending-panel { display: flex; flex-direction: column; gap: 12px; align-items: flex-start; padding: 28px 20px; border: 2px dashed var(--dsw-alias-border-l2); border-radius: 14px; color: var(--dsw-alias-label-secondary); font-size: 13px; max-width: 560px; }
.dshln-pending-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); display: flex; align-items: center; gap: 8px; }
.dshln-banner { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 12px; background: color-mix(in srgb, var(--dshln-ok) 13%, transparent); border: 1px solid color-mix(in srgb, var(--dshln-ok) 50%, transparent); font-size: 13px; font-weight: 550; margin-bottom: 12px; }

.dshln-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; padding: 7px 13px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
@media (hover: hover) { .dshln-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); border-color: var(--dsw-alias-label-secondary); } }
.dshln-btn:disabled { opacity: 0.45; cursor: default; }
.dshln-btn.sm { padding: 4px 9px; font-size: 12px; }
.dshln-btn.primary { background: var(--dshln-learn); border-color: transparent; color: #fff; box-shadow: 0 3px 0 var(--dshln-learn-shadow); }
@media (hover: hover) { .dshln-btn.primary:hover:not(:disabled) { filter: brightness(1.1); } }
.dshln-btn.primary:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 var(--dshln-learn-shadow); }
.dshln-btn.danger { color: var(--dshln-bad); border-color: var(--dshln-bad); }
@media (hover: hover) { .dshln-btn.danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dshln-bad) 10%, transparent); } }
.dshln-btn.ghost { border-color: transparent; color: var(--dsw-alias-label-secondary); }
.dshln-btn.icon-only { padding: 6px; }

.dshln-dialog-backdrop { position: fixed; inset: 0; z-index: 400; background: var(--dsw-alias-bg-mask-1, rgb(0 0 0 / 0.45)); display: flex; align-items: center; justify-content: center; padding: 24px; }
.dshln-dialog { display: flex; flex-direction: column; box-sizing: border-box; width: min(560px, 100%); max-height: 86vh; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); overflow: hidden; }
.dshln-dialog.wide { width: min(760px, 100%); }
.dshln-dialog-head { flex: none; display: flex; align-items: center; gap: 10px; padding: 13px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshln-dialog-title { margin: 0; flex: 1 1 auto; font-size: 15px; font-weight: 600; }
.dshln-dialog-body { flex: 1 1 auto; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.dshln-dialog-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dshln-dialog-foot .dshln-spacer { flex: 1 1 auto; }
.dshln-field { display: flex; flex-direction: column; gap: 6px; }
.dshln-field-label { font-size: 12px; font-weight: 550; color: var(--dsw-alias-label-secondary); }
.dshln-input, .dshln-select, .dshln-textarea { box-sizing: border-box; width: 100%; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.dshln-input:focus, .dshln-select:focus, .dshln-textarea:focus { border-color: var(--dsw-alias-border-l2); }
.dshln-textarea { resize: vertical; min-height: 64px; }
.dshln-hint-text { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.dshln-check-row { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
.dshln-ref-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshln-ref-row:last-of-type { border-bottom: 0; }
.dshln-ref-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.dshln-ref-title { font-size: 13px; font-weight: 550; overflow-wrap: anywhere; }
.dshln-ref-meta { font-size: 11px; color: var(--dsw-alias-label-secondary); display: flex; gap: 8px; flex-wrap: wrap; }
.dshln-kind-badge { padding: 0 7px; border-radius: 999px; background: var(--dshln-fill); font-size: 10.5px; }

.dshln-analytics-section { display: flex; flex-direction: column; gap: 10px; }
.dshln-analytics-head { font-size: 13px; font-weight: 650; }
.dshln-tag-row { display: flex; align-items: center; gap: 10px; font-size: 12.5px; }
.dshln-tag-name { flex: 0 0 130px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dshln-tag-bar { flex: 1 1 auto; height: 8px; border-radius: 999px; background: var(--dshln-fill); overflow: hidden; }
.dshln-tag-bar > i { display: block; height: 100%; border-radius: inherit; background: var(--dshln-learn); }
.dshln-tag-bar > i.low { background: var(--dshln-bad); }
.dshln-tag-bar > i.mid { background: var(--dshln-warn); }
.dshln-tag-rate { flex: none; width: 96px; text-align: right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); }
.dshln-activity { display: flex; align-items: flex-end; gap: 4px; height: 56px; }
.dshln-activity-col { flex: 1 1 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 3px; align-items: center; min-width: 0; }
.dshln-activity-bar { width: 100%; max-width: 22px; border-radius: 4px 4px 2px 2px; background: var(--dshln-learn); min-height: 2px; }
.dshln-activity-bar.zero { background: var(--dshln-fill); }
.dshln-activity-label { font-size: 9px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dshln-wrong-row { display: flex; align-items: center; gap: 10px; padding: 8px 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 12.5px; }
.dshln-wrong-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dshln-wrong-title { font-weight: 550; overflow-wrap: anywhere; }
.dshln-wrong-meta { font-size: 11px; color: var(--dsw-alias-label-secondary); }

.dshln-toast { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 300; padding: 9px 16px; border-radius: 999px; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-1); font-size: 12.5px; font-weight: 550; box-shadow: 0 6px 18px rgb(0 0 0 / 0.25); max-width: calc(100% - 32px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.dshln-header-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 28px; background: transparent; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); cursor: pointer; flex: none; }
@media (hover: hover) { .dshln-header-btn:hover { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)); } }

@media (max-width: 640px) {
  .dshln-dialog-backdrop { align-items: flex-end; padding: 0; }
  .dshln-dialog { width: 100%; max-height: 92vh; border-radius: 14px 14px 0 0; border-bottom: 0; }
  .dshln-course-name { max-width: 34vw; }
  .dshln-course-progress { width: 70px; }
  .dshln-lane { width: 80px; }
  .dshln-path-line { left: 44px; }
  .dshln-node { width: 50px; height: 50px; }
  .dshln-level-head { gap: 6px; }
}
@media (pointer: coarse) { .dshln-input, .dshln-select, .dshln-textarea, .dshln-q-input { font-size: 16px; } }
`;
    //#endregion

    //#region icons
    function svgProps(size) {
      return { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
    }
    function IconLearning({ size = 16 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'M8 3.6 2.8 5.8 8 8l5.2-2.2z' }),
        h('path', { d: 'M4.4 6.8v3.4c0 .9 1.6 1.7 3.6 1.7s3.6-.8 3.6-1.7V6.8' }),
        h('path', { d: 'M13.2 5.8v4' }));
    }
    function IconBook({ size = 16 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'M2.8 3.2h4A1.6 1.6 0 0 1 8.4 4.8v8a1.3 1.3 0 0 0-1.3-1.3H2.8z' }),
        h('path', { d: 'M13.2 3.2h-4A1.6 1.6 0 0 0 7.6 4.8v8a1.3 1.3 0 0 1 1.3-1.3h4.3z' }));
    }
    function IconPencil({ size = 16 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'm9.4 3.6 3 3L6.2 12.8l-3.7.9.9-3.7z' }),
        h('path', { d: 'm11 2 1.2-1.2a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L14 5' }));
    }
    function IconReview({ size = 16 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.5-3.7' }),
        h('path', { d: 'M13.4 1.8v3h-3' }));
    }
    function IconCheck({ size = 16 }) {
      return h('svg', svgProps(size), h('path', { d: 'm3.2 8.4 3.2 3.2 6.4-7.2' }));
    }
    function IconClock({ size = 16 }) {
      return h('svg', svgProps(size), h('circle', { cx: 8, cy: 8, r: 5.4 }), h('path', { d: 'M8 5v3.2l2.2 1.6' }));
    }
    function IconCaret({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'm4 6 4 4 4-4' }));
    }
    function IconPlus({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'M8 3.4v9.2M3.4 8h9.2' }));
    }
    function IconClose({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'm4 4 8 8M12 4l-8 8' }));
    }
    function IconTrash({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'M3 4.4h10M6.4 4.4V3.2a.8.8 0 0 1 .8-.8h1.6a.8.8 0 0 1 .8.8v1.2M4.4 4.4l.7 8.2a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.7-8.2' }));
    }
    function IconUpload({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'M8 10.4V3.2M5.2 6 8 3.2 10.8 6M3 10.8v1.6a1.2 1.2 0 0 0 1.2 1.2h7.6a1.2 1.2 0 0 0 1.2-1.2v-1.6' }));
    }
    function IconDownload({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'M8 3.2v7.2M5.2 7.6 8 10.4l2.8-2.8M3 10.8v1.6a1.2 1.2 0 0 0 1.2 1.2h7.6a1.2 1.2 0 0 0 1.2-1.2v-1.6' }));
    }
    function IconAsk({ size = 14 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'M13.6 9.6a1.6 1.6 0 0 1-1.6 1.6H5.6L2.8 14V4.4a1.6 1.6 0 0 1 1.6-1.6h7.6a1.6 1.6 0 0 1 1.6 1.6z' }),
        h('path', { d: 'M6.4 6.9a1.7 1.7 0 0 1 3.3.5c0 1.1-1.6 1.3-1.6 2.2' }),
        h('path', { d: 'M8.1 11.4h.01' }));
    }
    function IconChart({ size = 14 }) {
      return h('svg', svgProps(size),
        h('path', { d: 'M2.8 2.8v10.4h10.4' }),
        h('path', { d: 'M5.6 10.4V7.2M8.4 10.4V4.4M11.2 10.4V8.8' }));
    }
    function IconLibrary({ size = 14 }) {
      return h('svg', svgProps(size),
        h('rect', { x: 2.4, y: 3, width: 3, height: 10, rx: 0.8 }),
        h('rect', { x: 6.6, y: 3, width: 3, height: 10, rx: 0.8 }),
        h('path', { d: 'm12.6 4.2 1.4 8.4' }));
    }
    function IconUser({ size = 14 }) {
      return h('svg', svgProps(size),
        h('circle', { cx: 8, cy: 5.4, r: 2.6 }),
        h('path', { d: 'M3.2 13.4a4.8 4.8 0 0 1 9.6 0' }));
    }
    function IconFolder({ size = 14 }) {
      return h('svg', svgProps(size), h('path', { d: 'M2.4 4.6a1.2 1.2 0 0 1 1.2-1.2h2.5l1.4 1.5h4.5a1.2 1.2 0 0 1 1.2 1.2v5.5a1.2 1.2 0 0 1-1.2 1.2H3.6a1.2 1.2 0 0 1-1.2-1.2z' }));
    }
    function IconBack({ size = 16 }) {
      return h('svg', svgProps(size), h('path', { d: 'M10 3.6 5.6 8l4.4 4.4' }));
    }
    function kindIcon(kind, size) {
      if (kind === 'quiz') return h(IconPencil, { size });
      if (kind === 'review') return h(IconReview, { size });
      return h(IconBook, { size });
    }
    //#endregion
    //#region api
    async function getState() {
      const response = await fetch(`${API}/state`, { cache: 'no-store' });
      const value = await response.json();
      if (value?.ok !== true) throw new Error(value?.error ?? `HTTP ${response.status}`);
      return value;
    }
    async function mutate(op, body) {
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op, ...(body ?? {}) }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value?.error ?? `HTTP ${response.status}`);
      if (value?.ok !== true) throw new Error(value?.error ?? 'unknown error');
      return value;
    }
    const pageHtmlCache = new Map();
    async function fetchPageHtml(pageId, updatedAt) {
      const key = `${pageId}:${updatedAt}`;
      const cached = pageHtmlCache.get(key);
      if (cached !== undefined) return cached;
      const response = await fetch(`${API}/page-html?pageId=${encodeURIComponent(pageId)}`, { cache: 'no-store' });
      const value = await response.json();
      if (value?.ok !== true) throw new Error(value?.error ?? `HTTP ${response.status}`);
      if (pageHtmlCache.size > 200) pageHtmlCache.clear();
      pageHtmlCache.set(key, value);
      return value;
    }
    function readImageFile(file) {
      return new Promise((resolveRead, rejectRead) => {
        const reader = new FileReader();
        reader.onload = () => resolveRead(String(reader.result ?? ''));
        reader.onerror = () => rejectRead(new Error('read-failed'));
        reader.readAsDataURL(file);
      });
    }
    //#endregion

    //#region sanitizer
    const BLOCKED_TAGS = new Set(['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'STYLE', 'LINK', 'META', 'BASE', 'FRAME', 'FRAMESET', 'APPLET', 'NOSCRIPT', 'TEMPLATE']);
    const URL_ATTR_RE = /^(https?:|mailto:|data:image\/|#|\/|\.\/|\.\.\/)/i;
    /** Blocklist walker: drops dangerous tags with their content, event handlers, and unsafe URLs. KaTeX markup and inline styles survive. */
    function sanitizeHtml(html) {
      const doc = new DOMParser().parseFromString(`<body>${String(html ?? '')}</body>`, 'text/html');
      const walk = (node) => {
        for (const child of [...node.children]) {
          if (child.nodeType !== 1) continue;
          if (BLOCKED_TAGS.has(child.tagName)) { child.remove(); continue; }
          for (const attr of [...child.attributes]) {
            const name = attr.name.toLowerCase();
            const value = attr.value.trim();
            if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xlink:href') { child.removeAttribute(attr.name); continue; }
            if ((name === 'href' || name === 'src') && value !== '' && !URL_ATTR_RE.test(value)) child.removeAttribute(attr.name);
          }
          if (child.tagName === 'A') { child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noopener noreferrer'); }
          walk(child);
        }
      };
      walk(doc.body);
      return doc.body.innerHTML;
    }
    function ensureKatexCss() {
      if (document.querySelector('link[data-dsh-learning-katex]') !== null) return;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.dataset.dshLearningKatex = '';
      link.href = `${API}/katex.css`;
      document.head.appendChild(link);
    }
    //#endregion

    //#region markdown + shared controls
    function MarkdownHtml({ html, className }) {
      const safe = useMemo(() => sanitizeHtml(html ?? ''), [html]);
      useEffect(() => { ensureKatexCss(); }, []);
      return h('div', { className: className ?? 'dshln-md', dangerouslySetInnerHTML: { __html: safe } });
    }

    function usePageHtml(page, reloadToken) {
      const [state, setState] = useState({ loading: false, error: '', data: null });
      useEffect(() => {
        if (page === null || page === undefined || page.ready !== true) {
          setState({ loading: false, error: '', data: null });
          return undefined;
        }
        let alive = true;
        setState({ loading: true, error: '', data: null });
        fetchPageHtml(page.id, page.updatedAt)
          .then((value) => { if (alive) setState({ loading: false, error: '', data: value }); })
          .catch((error) => { if (alive) setState({ loading: false, error: String(error?.message ?? error), data: null }); });
        return () => { alive = false; };
      }, [page?.id, page?.updatedAt, page?.ready, reloadToken]);
      return state;
    }

    function Button({ kind, size, className, children, ...rest }) {
      const classes = ['dshln-btn'];
      if (kind) classes.push(kind);
      if (size) classes.push(size);
      if (className) classes.push(className);
      return h('button', { type: 'button', className: classes.join(' '), ...rest }, children);
    }

    function Field({ label, hint, children }) {
      return h('div', { className: 'dshln-field' },
        label !== undefined ? h('span', { className: 'dshln-field-label' }, label) : null,
        children,
        hint !== undefined ? h('span', { className: 'dshln-hint-text' }, hint) : null);
    }

    function Dialog({ t, title, wide, onClose, children, footer }) {
      useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [onClose]);
      return h('div', {
        className: 'dshln-dialog-backdrop',
        onClick: (event) => { if (event.target === event.currentTarget) onClose(); },
      },
      h('div', { className: wide ? 'dshln-dialog wide' : 'dshln-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { className: 'dshln-dialog-head' },
          h('h2', { className: 'dshln-dialog-title' }, title),
          h(Button, { className: 'icon-only', 'aria-label': t('action.close'), onClick: onClose }, h(IconClose))),
        h('div', { className: 'dshln-dialog-body' }, children),
        footer ? h('div', { className: 'dshln-dialog-foot' }, footer) : null));
    }

    function ProgressBar({ value, total, className }) {
      const pct = total <= 0 ? 0 : Math.round((value / total) * 100);
      return h('span', { className, 'aria-hidden': true }, h('i', { style: { width: `${pct}%` } }));
    }

    function KindChip({ kind, t }) {
      return h('span', { className: `dshln-kind-chip dshln-kind-chip--${kind}` }, t(`level.kind.${kind}`));
    }

    function fill(template, vars) {
      return String(template).replace(/\{(\w+)\}/g, (_match, key) => (vars[key] === undefined ? `{${key}}` : String(vars[key])));
    }
    //#endregion

    //#region session helpers
    /** Every learning prompt opens its own conversation in the configured workspace. */
    function sendPrompt(ctx, text, workspaceId) {
      ctx.uiWorkspace.startSession(workspaceId ?? undefined, { prompt: text });
      return 'new-session';
    }
    //#endregion
    //#region runtime context
    /** The Cordis context of the running client half, captured at apply() time for session helpers. */
    let runtimeCtx = null;
    //#endregion

    //#region learning app
    function LearningApp({ t, variant, sessionId }) {
      const [data, setData] = useState(null);
      const [loadError, setLoadError] = useState('');
      const [courseId, setCourseId] = useState(null);
      const [view, setView] = useState({ mode: 'path' });
      const [menuOpen, setMenuOpen] = useState(false);
      const [dialog, setDialog] = useState(null);
      const [toast, setToast] = useState(null);
      const restoreDone = useRef(false);

      const load = useCallback(async (silent) => {
        try {
          const value = await getState();
          setData(value);
          setLoadError('');
        } catch (error) {
          if (!silent) setLoadError(String(error?.message ?? error));
        }
      }, []);

      useEffect(() => {
        void load(false);
        const timer = setInterval(() => { void load(true); }, POLL_MS);
        return () => clearInterval(timer);
      }, [load]);

      useEffect(() => {
        if (data === null || restoreDone.current) return;
        restoreDone.current = true;
        const vc = data.viewContext;
        if (vc === null || vc === undefined || vc.courseId === undefined || vc.courseId === null) return;
        const target = data.courses.find((course) => course.id === vc.courseId);
        if (target === undefined) return;
        setCourseId(target.id);
        if (vc.levelId === undefined || vc.levelId === null) return;
        for (const chapter of target.chapters) {
          for (const level of chapter.levels) {
            if (level.id !== vc.levelId) continue;
            const pages = level.pages ?? [];
            const page = pages.find((entry) => entry.id === vc.pageId) ?? pages[0];
            setView({ mode: 'level', levelId: level.id, pageId: page?.id ?? null });
            return;
          }
        }
      }, [data]);

      useEffect(() => {
        if (data === null || courseId !== null) return;
        const remembered = data.courses.find((course) => course.id === data.lastCourseId);
        const fallback = remembered ?? data.courses[0];
        if (fallback !== undefined) setCourseId(fallback.id);
      }, [data, courseId]);

      useEffect(() => {
        if (data === null || courseId === null) return;
        if (data.courses.some((course) => course.id === courseId)) return;
        setCourseId(data.courses[0]?.id ?? null);
        setView({ mode: 'path' });
      }, [data, courseId]);

      useEffect(() => {
        const timer = setTimeout(() => {
          const body = { variant };
          if (courseId !== null) body.courseId = courseId;
          if (view.mode === 'level') {
            if (view.levelId !== undefined && view.levelId !== null) body.levelId = view.levelId;
            if (view.pageId !== undefined && view.pageId !== null) body.pageId = view.pageId;
          }
          void mutate('report-view', body).catch(() => undefined);
        }, 500);
        return () => clearTimeout(timer);
      }, [courseId, view, variant]);

      const showToast = useCallback((message) => {
        setToast({ message, key: Date.now() });
      }, []);
      useEffect(() => {
        if (toast === null) return undefined;
        const timer = setTimeout(() => setToast(null), 3200);
        return () => clearTimeout(timer);
      }, [toast]);

      const course = useMemo(() => data?.courses.find((entry) => entry.id === courseId) ?? null, [data, courseId]);
      const activeLevel = useMemo(() => {
        if (view.mode !== 'level' || course === null) return null;
        for (const chapter of course.chapters) {
          for (const level of chapter.levels) {
            if (level.id === view.levelId) return { chapter, level };
          }
        }
        return null;
      }, [view, course]);

      const nextLevelId = useMemo(() => {
        if (course === null) return null;
        for (const chapter of course.chapters) {
          for (const level of chapter.levels) {
            if (!level.completed && level.ready) return level.id;
          }
        }
        return null;
      }, [course]);

      let workspaceList = [];
      try {
        workspaceList = runtimeCtx.workspaces.list.getSnapshot()?.items ?? [];
      } catch {
        workspaceList = [];
      }
      const currentWorkspace = workspaceList.find((ws) => ws.workspaceId === data?.workspaceId);
      const workspaceLabel = data?.workspaceId ? (currentWorkspace?.title ?? data.workspaceId) : t('workspace.unset');

      const openCourse = (id) => { setCourseId(id); setView({ mode: 'path' }); setMenuOpen(false); };
      const openLevel = (levelId) => {
        let firstPageId = null;
        if (course !== null) {
          for (const chapter of course.chapters) {
            for (const level of chapter.levels) {
              if (level.id !== levelId) continue;
              firstPageId = level.pages[0]?.id ?? null;
            }
          }
        }
        setView({ mode: 'level', levelId, pageId: firstPageId });
      };
      const openPage = (pageId) => setView((current) => ({ ...current, pageId }));
      const backToPath = () => setView({ mode: 'path' });

      const toggleComplete = async (level) => {
        try {
          await mutate('level-complete-set', { levelId: level.id, completed: !level.completed });
          await load(true);
        } catch (error) {
          showToast(String(error?.message ?? error));
        }
      };

      const recordAttempt = async (pageId, correct, answerSummary, answerIds) => {
        try {
          await mutate('attempt-record', { pageId, correct, answerSummary, answerIds: answerIds ?? [], via: 'local' });
          await load(true);
          return true;
        } catch (error) {
          showToast(String(error?.message ?? error));
          return false;
        }
      };

      const clearAttempt = async (pageId) => {
        try {
          await mutate('attempt-clear', { pageId });
          await load(true);
          return true;
        } catch (error) {
          showToast(String(error?.message ?? error));
          return false;
        }
      };

      const ask = async (questionText, contextInfo) => {
        const lines = [];
        if (contextInfo !== undefined && contextInfo !== null) {
          lines.push(`【學習提問】課程《${contextInfo.courseTitle}》→ 章節《${contextInfo.chapterTitle}》→ 關卡《${contextInfo.levelTitle}》→ 頁面《${contextInfo.pageTitle}》`);
          lines.push(`（courseId=${contextInfo.courseId} levelId=${contextInfo.levelId ?? ''} pageId=${contextInfo.pageId ?? ''}）`);
          lines.push(`指引：先調用 learning 工具的 page-get（pageId=${contextInfo.pageId}）讀取該頁完整內容（題幹、選項、提示、詳解、既有作答記錄），必要時再用 state／context 補背景；讀完之後才在下面回答使用者的問題，不要憑印象作答。`);
          lines.push('');
        }
        lines.push(questionText);
        return promptSession(lines.join('\n'));
      };

      /** Open a new conversation carrying the prompt; returns true once opened. */
      const promptSession = (text) => {
        try {
          sendPrompt(runtimeCtx, text, data?.workspaceId ?? null);
          showToast(t('ask.noSession'));
          return true;
        } catch (error) {
          showToast(String(error?.message ?? error));
          return false;
        }
      };

      const openAskDialog = () => {
        const info = { courseId: course?.id ?? '', courseTitle: course?.title ?? '', chapterTitle: '', levelTitle: '', pageTitle: '', levelId: '', pageId: '' };
        if (course !== null && activeLevel !== null) {
          info.chapterTitle = activeLevel.chapter.title;
          info.levelTitle = activeLevel.level.title;
          info.levelId = activeLevel.level.id;
          const pages = activeLevel.level.pages ?? [];
          const currentPage = pages.find((page) => page.id === view.pageId) ?? pages[0];
          info.pageTitle = currentPage?.title ?? '';
          info.pageId = currentPage?.id ?? '';
        }
        setDialog({ ask: info });
      };

      const body = () => {
        if (data === null && loadError === '') return h('div', { className: 'dshln-empty' }, t('page.loading'));
        if (loadError !== '' && data === null) {
          return h('div', { className: 'dshln-empty' },
            h('div', { className: 'dshln-error' }, loadError, h(Button, { size: 'sm', onClick: () => { void load(false); } }, t('page.retry'))));
        }
        if (data !== null && data.courses.length === 0) {
          return h('div', { className: 'dshln-empty' },
            h('span', { className: 'dshln-empty-title' }, t('course.none')),
            h('span', null, t('course.noneHint')),
            h(Button, { kind: 'primary', onClick: () => setDialog('create') }, h(IconPlus), t('course.create')));
        }
        if (course === null) return h('div', { className: 'dshln-empty' }, t('page.loading'));
        if (view.mode === 'level' && activeLevel !== null) {
          return h(LevelView, {
            t, course, chapter: activeLevel.chapter, level: activeLevel.level,
            pageId: view.pageId, onOpenPage: openPage, onBack: backToPath,
            onToggleComplete: () => { void toggleComplete(activeLevel.level); },
            onRecordAttempt: recordAttempt, onAskClick: openAskDialog, onPrompt: promptSession,
            onClearAttempt: clearAttempt,
          });
        }
        return h(PathView, {
          t, course, nextLevelId, onOpenLevel: openLevel,
          onPlanOutline: () => {
            promptSession(`請使用 dsh-learning Skill 為課程「${course.title}」（courseId=${course.id}）規劃課程：先不要建立任何內容——依 Skill 的「規劃課程」流程，先在對話中就主題提問使用者（目前程度、目標與期限、是否有教材或參考資料要綁定、偏好題型與節奏等），取得回答後把重點寫進課程 profile，再建立章節與關卡大綱（page 先只建標題）。內容之後再逐頁生成。`);
          },
        });
      };

      return h('div', { className: variant === 'sidebar' ? 'dshln-app dshln-app--sidebar' : 'dshln-app' },
        h('div', { className: 'dshln-topwrap' },
          h('div', { className: 'dshln-topbar' },
            course !== null
              ? h('button', {
                type: 'button', className: 'dshln-course-btn', 'aria-haspopup': 'menu', 'aria-expanded': menuOpen,
                onClick: () => setMenuOpen((open) => !open),
              },
              h('span', { className: 'dshln-course-name' }, course.title),
              h(ProgressBar, { value: course.progress.levelsDone, total: course.progress.levelsTotal, className: 'dshln-course-progress' }),
              h('span', { className: 'dshln-course-count' }, fill(t('course.levelsDone'), { done: course.progress.levelsDone, total: course.progress.levelsTotal })),
              h('span', { className: 'dshln-course-caret' }, h(IconCaret)))
              : null,
            h('span', { className: 'dshln-spacer' })),
          menuOpen && data !== null
            ? h(React.Fragment, null,
              h('div', { className: 'dshln-menu-mask', onClick: () => setMenuOpen(false) }),
              h(CourseMenu, {
                t, data, courseId, workspaceLabel,
                onOpenCourse: openCourse,
                onCreate: () => { setMenuOpen(false); setDialog('create'); },
                onReferences: () => { setMenuOpen(false); setDialog('references'); },
                onProfile: () => { setMenuOpen(false); setDialog('profile'); },
                onWorkspace: () => { setMenuOpen(false); setDialog('workspace'); },
                onAnalytics: () => { setMenuOpen(false); setDialog('analytics'); },
                onImportCourse: () => {
                  setMenuOpen(false);
                  promptSession(`請使用 dsh-learning Skill 的「課程匯入」流程：先向使用者確認要匯入的課程包來源（Zip 檔路徑、目錄路徑或 GitHub 網址），再依 Skill 流程執行 course-import。匯入會建立全新課程，不影響現有課程與進度。`);
                },
                onExportCourse: () => {
                  setMenuOpen(false);
                  promptSession(`請使用 dsh-learning Skill 的「課程匯出與分享」流程，匯出課程「${course.title}」（courseId=${course.id}）：先詢問使用者——(1) 是否要連教材（參考資料）一起匯出（提醒：部分教材可能來自非開源平台，重新散布需自行確認授權；公開分享建議只含可再散布的教材）、(2) 輸出形式（Zip 封存或 GitHub 儲存庫）與存放位置／公開層級，然後執行 course-export。學習進度與答題紀錄不會匯出。`);
                },
                onDeleteCourse: async () => {
                  try {
                    await mutate('course-delete', { id: courseId });
                    setMenuOpen(false);
                    setCourseId(null);
                    setView({ mode: 'path' });
                    await load(true);
                  } catch (error) {
                    showToast(String(error?.message ?? error));
                  }
                },
              }))
            : null,
          course !== null && course.chapters.length > 0
            ? h('div', { className: 'dshln-chapters', role: 'navigation', 'aria-label': t('course.menu') },
              course.chapters.map((chapter) => h('button', {
                key: chapter.id, type: 'button', className: 'dshln-chip',
                onClick: () => {
                  if (view.mode !== 'path') setView({ mode: 'path' });
                  setTimeout(() => {
                    const element = document.getElementById(`dshln-ch-${chapter.id}`);
                    if (element !== null) element.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 30);
                },
              },
              h('span', null, chapter.title),
              h(ProgressBar, { value: chapter.progress.levelsDone, total: chapter.progress.levelsTotal, className: 'dshln-chip-bar' }),
              h('span', { className: 'dshln-chip-count' }, `${chapter.progress.levelsDone}/${chapter.progress.levelsTotal}`))))
            : null),
        h('div', { className: 'dshln-body' }, body()),
        dialog === 'create' ? h(CreateCourseDialog, { t, onClose: () => setDialog(null), onCreated: async (id) => { setDialog(null); setCourseId(id); setView({ mode: 'path' }); await load(true); }, planPrompt: promptSession }) : null,
        dialog === 'references' && data !== null ? h(ReferencesDialog, { t, data, courseId, onClose: () => setDialog(null), onChanged: () => { void load(true); }, showToast }) : null,
        dialog === 'profile' && data !== null ? h(ProfileDialog, { t, data, courseId, course, onClose: () => setDialog(null), onChanged: () => { void load(true); }, showToast }) : null,
        dialog === 'workspace' ? h(WorkspaceDialog, {
          t, workspaces: workspaceList, currentId: data?.workspaceId ?? null,
          onClose: () => setDialog(null),
          onPick: async (id) => {
            try {
              await mutate('workspace-set', { workspaceId: id });
              await load(true);
              showToast(t('toast.saved'));
              setDialog(null);
            } catch (error) {
              showToast(String(error?.message ?? error));
            }
          },
        }) : null,
        dialog === 'analytics' ? h(AnalyticsDialog, { t, courseId, onClose: () => setDialog(null), onJump: (item) => { setDialog(null); if (item.courseId !== '' && item.courseId !== courseId) setCourseId(item.courseId); setView({ mode: 'path' }); setTimeout(() => openLevelFromAnalytics(item), 60); } }) : null,
        dialog !== null && typeof dialog === 'object' && dialog.ask !== undefined
          ? h(AskDialog, { t, contextInfo: dialog.ask, onClose: () => setDialog(null), onSend: ask })
          : null,
        toast !== null ? h('div', { className: 'dshln-toast', role: 'status', key: toast.key }, toast.message) : null);

      function openLevelFromAnalytics(item) {
        if (course === null || item.levelId === undefined) return;
        openLevel(item.levelId);
      }
    }
    //#endregion
    //#region course menu
    function CourseMenu({ t, data, courseId, workspaceLabel, onOpenCourse, onCreate, onReferences, onProfile, onWorkspace, onAnalytics, onImportCourse, onExportCourse, onDeleteCourse }) {
      const [confirming, setConfirming] = useState(false);
      useEffect(() => {
        if (!confirming) return undefined;
        const timer = setTimeout(() => setConfirming(false), 4000);
        return () => clearTimeout(timer);
      }, [confirming]);
      return h('div', { className: 'dshln-menu', role: 'menu' },
        h('div', { className: 'dshln-menu-label' }, t('course.menu')),
        data.courses.map((course) => h('button', {
          key: course.id, type: 'button', role: 'menuitem',
          className: course.id === courseId ? 'dshln-menu-row current' : 'dshln-menu-row',
          onClick: () => onOpenCourse(course.id),
        },
        h('span', { className: 'dshln-menu-icon' }, h(IconLearning, { size: 15 })),
        h('span', { className: 'dshln-menu-body' },
          h('span', { className: 'dshln-menu-title' }, course.title),
          h(ProgressBar, { value: course.progress.levelsDone, total: course.progress.levelsTotal, className: 'dshln-menu-progress' })),
        h('span', { className: 'dshln-chip-count' }, `${course.progress.levelsDone}/${course.progress.levelsTotal}`))),
        h('div', { className: 'dshln-menu-sep' }),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onCreate },
          h('span', { className: 'dshln-menu-icon' }, h(IconPlus)), h('span', null, t('course.create'))),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onReferences },
          h('span', { className: 'dshln-menu-icon' }, h(IconLibrary)), h('span', null, t('course.references'))),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onProfile },
          h('span', { className: 'dshln-menu-icon' }, h(IconUser)), h('span', null, t('course.profile'))),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onWorkspace },
          h('span', { className: 'dshln-menu-icon' }, h(IconFolder)), h('span', null, t('course.workspace')),
          h('span', { style: { marginLeft: 'auto', color: 'var(--dsw-alias-label-secondary)', fontSize: 11.5 } }, workspaceLabel)),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onAnalytics },
          h('span', { className: 'dshln-menu-icon' }, h(IconChart)), h('span', null, t('course.analytics'))),
        h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onImportCourse },
          h('span', { className: 'dshln-menu-icon' }, h(IconDownload)), h('span', null, t('course.import'))),
        courseId !== null
          ? h(React.Fragment, null,
            h('div', { className: 'dshln-menu-sep' }),
            h('button', { type: 'button', role: 'menuitem', className: 'dshln-menu-row', onClick: onExportCourse },
              h('span', { className: 'dshln-menu-icon' }, h(IconUpload)), h('span', null, t('course.export'))),
            h('button', {
              type: 'button', role: 'menuitem',
              className: confirming ? 'dshln-menu-row danger' : 'dshln-menu-row',
              style: confirming ? { color: 'var(--dshln-bad)' } : undefined,
              onClick: () => { if (confirming) onDeleteCourse(); else setConfirming(true); },
            },
            h('span', { className: 'dshln-menu-icon', style: confirming ? { color: 'var(--dshln-bad)' } : undefined }, h(IconTrash)),
            h('span', null, confirming ? t('course.deleteConfirm') : t('course.delete'))))
          : null);
    }
    //#endregion

    //#region path view
    function PathView({ t, course, nextLevelId, onOpenLevel, onPlanOutline }) {
      if (course.chapters.length === 0) {
        return h('div', { className: 'dshln-empty' },
          h('span', { className: 'dshln-empty-title' }, course.title),
          h('span', null, t('course.noChapters')),
          h(Button, { kind: 'primary', onClick: onPlanOutline }, h(IconAsk), t('course.planCourse')));
      }
      return h('div', { className: 'dshln-path' },
        h('div', { className: 'dshln-path-line', 'aria-hidden': true }),
        course.chapters.map((chapter) => h('section', { key: chapter.id, className: 'dshln-chapter', id: `dshln-ch-${chapter.id}` },
          h('div', { className: 'dshln-chapter-head' },
            h('span', { className: 'dshln-chapter-title' }, chapter.title),
            h('span', { className: 'dshln-chapter-meta' }, `${chapter.progress.levelsDone}/${chapter.progress.levelsTotal}`),
            h(ProgressBar, { value: chapter.progress.levelsDone, total: chapter.progress.levelsTotal, className: 'dshln-chapter-bar' })),
          chapter.levels.length === 0
            ? h('div', { className: 'dshln-hint-text', style: { padding: '6px 8px 14px' } }, t('chapter.empty'))
            : chapter.levels.map((level, index) => h(LevelStop, {
              key: level.id, t, level, index,
              isNext: level.id === nextLevelId,
              onOpen: () => onOpenLevel(level.id),
            })))));
    }

    function LevelStop({ t, level, index, isNext, onOpen }) {
      const pending = level.ready !== true;
      const nodeClasses = ['dshln-node', `dshln-node--${level.kind}`];
      if (pending) nodeClasses.push('dshln-node--pending');
      if (isNext && !level.completed) nodeClasses.push('dshln-node--next');
      const offset = index % 2 === 0 ? 16 : -16;
      const meta = pending
        ? t('level.pending')
        : (level.summary !== undefined && level.summary !== null && level.summary !== '')
          ? level.summary
          : fill(t('level.pagesCount'), { n: level.pages.length });
      return h('button', { type: 'button', className: 'dshln-stop', onClick: onOpen, 'aria-label': level.title },
        h('span', { className: 'dshln-lane' },
          h('span', { className: 'dshln-node-wrap', style: { transform: `translateX(${offset}px)` } },
            h('span', { className: nodeClasses.join(' ') },
              h('span', { className: 'dshln-node-glyph' },
                level.completed ? h(IconCheck, { size: 24 }) : pending ? h(IconClock, { size: 22 }) : kindIcon(level.kind, 22))))),
        h('span', { className: 'dshln-stop-text' },
          h('span', { className: 'dshln-stop-title-row' },
            h('span', { className: 'dshln-stop-title' }, level.title),
            h(KindChip, { kind: level.kind, t })),
          h('span', { className: 'dshln-stop-meta' },
            h('span', null, meta),
            (level.tags ?? []).slice(0, 3).map((tag) => h('span', { key: tag, className: 'dshln-tag' }, tag))),
          level.completed
            ? h('span', { className: 'dshln-stop-done' }, h(IconCheck, { size: 13 }))
            : null));
    }
    //#endregion
    //#region level view
    function shuffleIds(ids) {
      const out = [...ids];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    }
    function sameSet(a, b) {
      if (a.length !== b.length) return false;
      const setB = new Set(b);
      return a.every((entry) => setB.has(entry));
    }

    function LevelView({ t, course, chapter, level, pageId, onOpenPage, onBack, onToggleComplete, onRecordAttempt, onAskClick, onPrompt, onClearAttempt }) {
      const pages = level.pages ?? [];
      const foundIndex = pages.findIndex((page) => page.id === pageId);
      const pageIndex = foundIndex >= 0 ? foundIndex : 0;
      const page = pages[pageIndex] ?? null;
      const [drafts, setDrafts] = useState({});
      const [reloadToken, setReloadToken] = useState(0);

      useEffect(() => { setDrafts({}); }, [level.id]);

      const content = usePageHtml(page, reloadToken);

      useEffect(() => {
        if (page === null || page.kind !== 'question' || content.data === null || content.data.question === undefined) return;
        if (drafts[page.id] !== undefined) return;
        const question = content.data.question;
        const order = question.meta.shuffle === true && question.options.length > 0
          ? shuffleIds(question.options.map((option) => option.id))
          : null;
        const saved = page.lastAt !== null && page.lastAt !== undefined;
        const savedPhase = saved
          ? (page.lastCorrect === true ? 'correct' : ((page.wrongCount ?? 0) >= REVEAL_AFTER ? 'reveal' : 'wrong'))
          : 'idle';
        setDrafts((current) => current[page.id] !== undefined ? current : ({
          ...current,
          [page.id]: {
            order,
            selected: saved && question.meta.type !== 'input' ? (page.lastAnswerIds ?? []) : [],
            text: saved && question.meta.type === 'input' ? (page.lastAnswerText ?? '') : '',
            phase: savedPhase,
            wrongAtStart: page.wrongCount ?? 0, localWrong: 0, hintOpen: false, submittedAt: 0,
          },
        }));
      }, [page, content.data, drafts]);

      useEffect(() => {
        if (page === null || page.kind !== 'question') return;
        const draft = drafts[page.id];
        if (draft === undefined || draft.phase !== 'pending-agent') return;
        if (page.lastAt !== null && page.lastAt >= draft.submittedAt) {
          const phase = page.lastCorrect === true ? 'correct' : 'reveal';
          setDrafts((current) => ({ ...current, [page.id]: { ...current[page.id], phase } }));
        }
      }, [page, drafts]);

      const setDraft = (id, updater) => setDrafts((current) => {
        const existing = current[id];
        if (existing === undefined) return current;
        return { ...current, [id]: updater(existing) };
      });

      const gradePrompt = (answerText, questionData) => {
        const lines = [`【學習判定】請判定以下作答對錯，並用 learning 工具的 attempt-record 記錄（pageId=${page.id}，correct 為 true/false，answerSummary 簡述答案）：`];
        lines.push(`課程《${course.title}》→ 章節《${chapter.title}》→ 關卡《${level.title}》→ 頁面《${page.title}》`);
        lines.push(`題目：${questionData.promptText}`);
        lines.push(`我的答案：${answerText}`);
        return lines.join('\n');
      };

      return h('div', { className: 'dshln-level' },
        h('div', { className: 'dshln-level-head' },
          h(Button, { className: 'icon-only', 'aria-label': t('level.back'), onClick: onBack }, h(IconBack)),
          h('div', { className: 'dshln-level-title-wrap' },
            h('div', { className: 'dshln-level-title-row' },
              h('span', { className: 'dshln-level-title' }, level.title),
              h(KindChip, { kind: level.kind, t })),
            h('span', { className: 'dshln-level-sub' },
              page !== null ? fill(t('level.pageOf'), { i: pageIndex + 1, n: pages.length }) : chapter.title,
              ...(page?.tags ?? []).map((tag) => h('span', { key: tag, className: 'dshln-tag', style: { marginLeft: 6 } }, tag)))),
          h(Button, { size: 'sm', onClick: onAskClick }, h(IconAsk), t('level.ask')),
          h(Button, {
            size: 'sm', kind: level.completed ? undefined : 'primary',
            onClick: onToggleComplete,
          }, level.completed ? t('level.unmarkComplete') : t('level.markComplete'))),
        pages.length > 0
          ? h('div', { className: 'dshln-pagechips', role: 'tablist', 'aria-label': t('level.pageOf', { i: 0, n: pages.length }) },
            pages.map((entry, index) => h('button', {
              key: entry.id, type: 'button', role: 'tab', 'aria-selected': entry.id === page?.id,
              className: entry.id === page?.id ? 'dshln-pagechip current' : 'dshln-pagechip',
              onClick: () => onOpenPage(entry.id),
              title: entry.title,
            },
            h('span', { className: 'dshln-pagechip-num' }, String(index + 1)),
            h('span', { className: 'dshln-pagechip-title' }, entry.title),
            entry.kind === 'question' && entry.solved === true ? h(IconCheck, { size: 11 }) : null)))
          : null,
        h('div', { className: 'dshln-level-body' },
          level.completed && level.completedBy === 'auto'
            ? h('div', { className: 'dshln-banner' }, h(IconCheck, { size: 15 }), t('level.autoDone'))
            : null,
          page === null
            ? h('div', { className: 'dshln-empty' }, t('level.noPages'))
            : page.ready !== true
              ? h(PendingPanel, {
                t,
                onGenerate: () => {
                  void onPrompt(`請使用 learning 工具為課程《${course.title}》的關卡「${level.title}」（levelId=${level.id}）生成完整學習內容：先 page-get 確認大綱與既有頁面，依 dsh-learning Skill 的準則逐頁 page-update 填入說明與題目（一次一頁），完成後用 state 核對 ready 狀態。`);
                },
              })
              : page.kind === 'explain'
                ? content.loading
                  ? h('div', { className: 'dshln-empty' }, t('page.loading'))
                  : content.error !== ''
                    ? h('div', { className: 'dshln-error' }, content.error, h(Button, { size: 'sm', onClick: () => setReloadToken((token) => token + 1) }, t('page.retry')))
                    : content.data?.explain !== undefined
                      ? h(MarkdownHtml, { html: content.data.explain.html })
                      : null
                : content.loading
                  ? h('div', { className: 'dshln-empty' }, t('page.loading'))
                  : content.error !== ''
                    ? h('div', { className: 'dshln-error' }, content.error, h(Button, { size: 'sm', onClick: () => setReloadToken((token) => token + 1) }, t('page.retry')))
                    : content.data?.question !== undefined
                      ? h(QuestionPanel, {
                        t, page, question: content.data.question,
                        draft: drafts[page.id] ?? null,
                        setDraft: (updater) => setDraft(page.id, updater),
                        onRecordAttempt, onPrompt,
                        onClear: async () => {
                          const cleared = await onClearAttempt(page.id);
                          if (cleared === true) {
                            setDrafts((current) => {
                              const next = { ...current };
                              delete next[page.id];
                              return next;
                            });
                          }
                        },
                        gradePrompt,
                      })
                      : null),
        h('div', { className: 'dshln-level-foot' },
          h(Button, { size: 'sm', disabled: pageIndex <= 0, onClick: () => { const target = pages[pageIndex - 1]; if (target !== undefined) onOpenPage(target.id); } }, t('level.prev')),
          h('span', { className: 'dshln-spacer' }),
          pageIndex < pages.length - 1
            ? h(Button, { size: 'sm', kind: 'primary', onClick: () => { const target = pages[pageIndex + 1]; if (target !== undefined) onOpenPage(target.id); } }, t('level.next'))
            : h(Button, { size: 'sm', onClick: onBack }, t('level.exit'))));
    }

    function PendingPanel({ t, onGenerate }) {
      return h('div', { className: 'dshln-pending-panel' },
        h('span', { className: 'dshln-pending-title' }, h(IconClock, { size: 17 }), t('level.pending')),
        h('span', null, t('level.pendingHint')),
        h(Button, { kind: 'primary', onClick: onGenerate }, h(IconAsk), t('level.generate')));
    }
    //#endregion

    //#region question panel
    function QuestionPanel({ t, page, question, draft, setDraft, onRecordAttempt, onPrompt, onClear, gradePrompt }) {
      if (draft === null) return null;
      const meta = question.meta;
      const key = question.key ?? {};
      const phase = draft.phase;
      const locked = phase === 'correct' || phase === 'pending-agent';
      const totalWrong = draft.wrongAtStart + draft.localWrong;

      const optionById = new Map(question.options.map((option) => [option.id, option]));
      const orderedOptions = meta.type === 'input'
        ? []
        : (draft.order ?? question.options.map((option) => option.id)).map((id) => optionById.get(id)).filter((option) => option !== undefined);
      const correctIds = key.correctIds ?? [];

      const toggleOption = (id) => {
        if (locked || phase === 'reveal') return;
        setDraft((current) => {
          if (meta.type === 'single') return { ...current, selected: [id], phase: 'idle' };
          const selected = current.selected.includes(id)
            ? current.selected.filter((entry) => entry !== id)
            : [...current.selected, id];
          return { ...current, selected, phase: 'idle' };
        });
      };

      const finish = async (ok, summary, answerIds) => {
        const recorded = await onRecordAttempt(page.id, ok, summary, answerIds);
        if (recorded !== true) return;
        if (ok) {
          setDraft((current) => ({ ...current, phase: 'correct' }));
        } else {
          const willReveal = totalWrong + 1 >= REVEAL_AFTER;
          setDraft((current) => ({ ...current, phase: willReveal ? 'reveal' : 'wrong', localWrong: current.localWrong + 1 }));
        }
      };

      const submit = async () => {
        if (locked) return;
        if (meta.type === 'input') {
          const text = draft.text.trim();
          if (text === '') return;
          if (meta.grading === 'agent') {
            const delivered = await onPrompt(gradePrompt(text, question));
            if (delivered === true) setDraft((current) => ({ ...current, phase: 'pending-agent', submittedAt: Date.now() }));
            return;
          }
          const ok = (key.patterns ?? []).some((pattern) => {
            try { return new RegExp(pattern, key.caseSensitive === true ? '' : 'i').test(text); } catch { return false; }
          });
          await finish(ok, text.slice(0, 200), []);
          return;
        }
        if (draft.selected.length === 0) return;
        const ok = meta.type === 'single'
          ? correctIds.length === 1 && draft.selected[0] === correctIds[0]
          : sameSet(draft.selected, correctIds);
        const summary = draft.selected.map((id) => optionById.get(id)?.text ?? id).join(' / ').slice(0, 200);
        await finish(ok, summary, draft.selected);
      };

      const retry = () => setDraft((current) => ({ ...current, phase: 'idle', selected: [], hintOpen: false }));

      const canSubmit = meta.type === 'input' ? draft.text.trim() !== '' : draft.selected.length > 0;

      // Stable per-option number (authoring order), immune to shuffle; used on the option row
      // and as the label of each grouped option explanation so wrong reasons can be listed by number.
      const labelById = new Map(question.options.map((option, index) => [option.id, index + 1]));
      const optionExplanations = (question.optionExplanations ?? []).filter((entry) => entry.html !== undefined);
      const optionListLabel = (ids) => fill(t('q.optionListN'), {
        list: ids.map((id) => String(labelById.get(id) ?? '?')).join(t('q.optionListSep')),
      });
      const optionExplanationsNode = optionExplanations.length === 0 ? null
        : h('div', { className: 'dshln-opt-expl-list' },
          optionExplanations.map((entry, index) => h('div', { key: `${index}-${entry.ids.join('-')}`, className: 'dshln-opt-expl' },
            h('div', { className: 'dshln-opt-expl-head' },
              h('span', { className: 'dshln-opt-expl-num' }, optionListLabel(entry.ids))),
            h(MarkdownHtml, { html: entry.html }))));

      return h('div', { className: 'dshln-question' },
        h('div', { className: 'dshln-q-prompt' }, h(MarkdownHtml, { html: question.promptHtml })),
        meta.type !== 'input'
          ? h('div', { className: 'dshln-q-options', role: meta.type === 'single' ? 'radiogroup' : 'group' },
            orderedOptions.map((option) => {
              const selected = draft.selected.includes(option.id);
              const showCorrect = (phase === 'correct' || phase === 'reveal') && correctIds.includes(option.id);
              const showWrong = selected && !correctIds.includes(option.id) && (phase === 'wrong' || phase === 'reveal' || phase === 'correct');
              const classes = ['dshln-option'];
              if (selected && !showCorrect && !showWrong) classes.push('selected');
              if (showCorrect) classes.push('mark-correct');
              if (showWrong) classes.push('mark-wrong');
              return h('button', {
                key: option.id, type: 'button', className: classes.join(' '),
                role: meta.type === 'single' ? 'radio' : 'checkbox', 'aria-checked': selected,
                disabled: locked || phase === 'reveal',
                onClick: () => toggleOption(option.id),
              },
              h('span', { className: 'dshln-option-num', 'aria-hidden': 'true' }, String(labelById.get(option.id) ?? 0)),
              h('span', { className: meta.type === 'single' ? 'dshln-option-mark round' : 'dshln-option-mark' },
                showCorrect || showWrong ? h(IconCheck, { size: 12 })
                  : selected && phase === 'idle'
                    ? (meta.type === 'single' ? h('span', { className: 'dshln-mark-dot' }) : h(IconCheck, { size: 12 }))
                    : null),
              h('span', { className: 'dshln-option-text' }, h(MarkdownHtml, { html: option.html })));
            }),
            meta.shuffle === true ? h('span', { className: 'dshln-shuffle-note' }, t('q.shuffled')) : null)
          : h(React.Fragment, null,
            meta.multiline === true
              ? h('textarea', {
                className: 'dshln-q-input', rows: 4, value: draft.text, disabled: locked,
                placeholder: t('q.inputPlaceholder'), 'aria-label': t('q.inputPlaceholder'),
                onChange: (event) => setDraft((current) => ({ ...current, text: event.target.value })),
              })
              : h('input', {
                className: 'dshln-q-input', type: 'text', value: draft.text, disabled: locked,
                placeholder: t('q.inputPlaceholder'), 'aria-label': t('q.inputPlaceholder'),
                onChange: (event) => setDraft((current) => ({ ...current, text: event.target.value })),
                onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); void submit(); } },
              }),
            question.meta.acceptNote !== undefined && question.meta.acceptNote !== ''
              ? h('span', { className: 'dshln-q-accept' }, question.meta.acceptNote)
              : null),
        question.hintHtml !== undefined
          ? h('div', null,
            h('button', {
              type: 'button', className: 'dshln-hint-btn',
              onClick: () => setDraft((current) => ({ ...current, hintOpen: !current.hintOpen })),
            }, t(draft.hintOpen ? 'q.hideHint' : 'q.hint')),
            draft.hintOpen ? h('div', { className: 'dshln-hint', style: { marginTop: 8 } }, h(MarkdownHtml, { html: question.hintHtml })) : null)
          : null,
        phase === 'correct'
          ? h('div', { className: 'dshln-feedback ok' },
            h('span', { className: 'dshln-feedback-title' }, h(IconCheck, { size: 14 }), t('q.correct')),
            question.explanationHtml !== undefined ? h(MarkdownHtml, { html: question.explanationHtml }) : null,
            optionExplanationsNode)
          : null,
        phase === 'wrong'
          ? h('div', { className: 'dshln-feedback err' },
            h('span', { className: 'dshln-feedback-title' }, t('q.wrong')))
          : null,
        phase === 'reveal'
          ? h('div', { className: 'dshln-feedback reveal' },
            h('span', { className: 'dshln-feedback-title' }, t('q.reveal')),
            question.explanationHtml !== undefined ? h(MarkdownHtml, { html: question.explanationHtml }) : null,
            optionExplanationsNode,
            meta.type === 'input' ? h('span', { className: 'dshln-hint-text' }, t('q.retry')) : null)
          : null,
        phase === 'pending-agent'
          ? h('div', { className: 'dshln-feedback pending' },
            h('span', { className: 'dshln-feedback-title' }, h(IconClock, { size: 14 }), t('q.pendingAgent')),
            h(Button, { size: 'sm', onClick: retry }, t('q.editAnswer')))
          : null,
        h('div', { className: 'dshln-q-actions' },
          (page.lastAt !== null && page.lastAt !== undefined) || (page.wrongCount ?? 0) > 0
            ? h(Button, { size: 'sm', className: 'ghost', onClick: () => { void onClear(); } }, t('q.clear'))
            : null,
          (phase === 'idle' || phase === 'wrong')
            ? h(Button, { kind: 'primary', disabled: !canSubmit || locked, onClick: () => { void submit(); } }, t('q.submit'))
            : null,
          (phase === 'wrong' || phase === 'reveal')
            ? h(Button, { onClick: retry }, t('q.retry'))
            : null));
    }
    //#endregion
    //#region dialogs
    function AskDialog({ t, contextInfo, onClose, onSend }) {
      const [text, setText] = useState('');
      const [busy, setBusy] = useState(false);
      const send = async () => {
        const question = text.trim();
        if (busy || question === '') return;
        setBusy(true);
        const delivered = await onSend(question, contextInfo);
        setBusy(false);
        if (delivered === true) onClose();
      };
      return h(Dialog, {
        t, title: t('ask.title'), onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { disabled: busy, onClick: onClose }, t('action.cancel')),
          h(Button, { kind: 'primary', disabled: busy || text.trim() === '', onClick: () => { void send(); } }, t('ask.send'))),
      },
      h(Field, null,
        h('textarea', {
          className: 'dshln-textarea', rows: 5, value: text, autoFocus: true,
          placeholder: t('ask.placeholder'), 'aria-label': t('ask.placeholder'),
          onChange: (event) => setText(event.target.value),
          onKeyDown: (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } },
        })));
    }

    function CreateCourseDialog({ t, onClose, onCreated, planPrompt }) {
      const [title, setTitle] = useState('');
      const [description, setDescription] = useState('');
      const [withOutline, setWithOutline] = useState(true);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const create = async () => {
        const name = title.trim();
        if (busy || name === '') return;
        setBusy(true);
        setError('');
        try {
          const result = await mutate('course-add', { title: name, description: description.trim() });
          const courseId = result.course?.id ?? null;
          void onCreated(courseId);
          if (withOutline && courseId !== null) {
            planPrompt(`請使用 dsh-learning Skill 為課程「${name}」（courseId=${courseId}）規劃課程：先不要建立任何內容——依 Skill 的「規劃課程」流程，先在對話中就主題提問使用者（目前程度、目標與期限、是否有教材或參考資料要綁定、偏好題型與節奏等），取得回答後把重點寫進課程 profile，再建立章節與關卡大綱（page 先只建標題）。內容之後再逐頁生成。`);
          }
        } catch (createError) {
          setError(String(createError?.message ?? createError));
          setBusy(false);
        }
      };
      return h(Dialog, {
        t, title: t('course.createTitle'), onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { disabled: busy, onClick: onClose }, t('action.cancel')),
          h(Button, { kind: 'primary', disabled: busy || title.trim() === '', onClick: () => { void create(); } }, t('course.create'))),
      },
      h(Field, { label: t('course.fieldTitle') },
        h('input', { className: 'dshln-input', value: title, maxLength: 120, autoFocus: true, onChange: (event) => setTitle(event.target.value), onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); void create(); } } })),
      h(Field, { label: t('course.fieldDesc') },
        h('textarea', { className: 'dshln-textarea', rows: 3, value: description, maxLength: 4000, onChange: (event) => setDescription(event.target.value) })),
      h('label', { className: 'dshln-check-row' },
        h('input', { type: 'checkbox', checked: withOutline, onChange: (event) => setWithOutline(event.target.checked) }),
        h('span', null, t('course.askPlanCourse'))),
      error !== '' ? h('div', { className: 'dshln-error' }, error) : null);
    }

    function ReferencesDialog({ t, data, courseId, onClose, onChanged, showToast }) {
      const [title, setTitle] = useState('');
      const [kind, setKind] = useState('text');
      const [value, setValue] = useState('');
      const [note, setNote] = useState('');
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [confirmDeleteId, setConfirmDeleteId] = useState(null);
      const fileRef = useRef(null);

      const run = async (op, body) => {
        if (busy) return false;
        setBusy(true);
        setError('');
        try {
          await mutate(op, body);
          await onChanged();
          return true;
        } catch (runError) {
          setError(String(runError?.message ?? runError));
          return false;
        } finally {
          setBusy(false);
        }
      };

      const add = async () => {
        const name = title.trim();
        if (name === '') return;
        const body = { title: name, kind, note: note.trim() };
        if (kind === 'text') body.text = value;
        if (kind === 'link') body.url = value.trim();
        if (kind === 'file') return;
        if (await run('reference-add', body)) {
          setTitle(''); setValue(''); setNote('');
        }
      };

      const upload = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file === undefined || file === null) return;
        if (file.size > 10 * 1024 * 1024) { showToast(t('error.tooLarge')); return; }
        setBusy(true);
        setError('');
        try {
          const dataUrl = await readImageFile(file);
          await mutate('reference-upload', { title: file.name.replace(/\.[^.]+$/, ''), name: file.name, dataUrl });
          await onChanged();
        } catch (uploadError) {
          const message = String(uploadError?.message ?? uploadError);
          setError(message.includes('too large') ? t('error.tooLarge') : `${t('error.uploadFailed')}${message === '' ? '' : `（${message}）`}`);
        } finally {
          setBusy(false);
        }
      };

      const toggleBind = async (referenceId) => {
        if (courseId === null) return;
        const course = data.courses.find((entry) => entry.id === courseId);
        if (course === undefined) return;
        const bound = course.referenceIds.includes(referenceId);
        const referenceSet = bound
          ? course.referenceIds.filter((id) => id !== referenceId)
          : [...course.referenceIds, referenceId];
        await run('course-update', { id: courseId, referenceSet });
      };

      const course = courseId === null ? undefined : data.courses.find((entry) => entry.id === courseId);

      return h(Dialog, {
        t, title: t('refs.title'), wide: true, onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { disabled: busy, onClick: onClose }, t('action.close'))),
      },
      data.references.length === 0
        ? h('div', { className: 'dshln-hint-text' }, t('refs.empty'))
        : h('div', null, data.references.map((reference) => h('div', { key: reference.id, className: 'dshln-ref-row' },
          h('div', { className: 'dshln-ref-body' },
            h('span', { className: 'dshln-ref-title' }, reference.title),
            h('span', { className: 'dshln-ref-meta' },
              h('span', { className: 'dshln-kind-badge' }, t(`refs.kind.${reference.kind}`)),
              reference.kind === 'link' && reference.url !== '' ? h('a', { href: reference.url, target: '_blank', rel: 'noopener noreferrer' }, reference.url.slice(0, 60)) : null,
              reference.kind === 'file' && reference.path !== '' ? h('span', null, reference.path) : null,
              h('span', null, fill(t('refs.bound'), { n: reference.boundCourses })),
              reference.note !== '' ? h('span', null, reference.note) : null)),
          courseId !== null
            ? h(Button, {
              size: 'sm', disabled: busy,
              onClick: () => { void toggleBind(reference.id); },
            }, course !== undefined && course.referenceIds.includes(reference.id) ? t('course.unbind') : t('course.bind'))
            : null,
          confirmDeleteId === reference.id
            ? h(Button, { size: 'sm', kind: 'danger', disabled: busy, onClick: async () => { if (await run('reference-delete', { id: reference.id })) setConfirmDeleteId(null); } }, t('course.deleteConfirm'))
            : h(Button, { size: 'sm', className: 'icon-only', 'aria-label': t('action.delete'), disabled: busy, onClick: () => setConfirmDeleteId(reference.id) }, h(IconTrash))))),
      h('div', { className: 'dshln-menu-sep' }),
      h(Field, { label: t('refs.name') },
        h('input', { className: 'dshln-input', value: title, maxLength: 80, placeholder: t('refs.name'), onChange: (event) => setTitle(event.target.value) })),
      h(Field, { label: t('refs.kind') },
        h('select', { className: 'dshln-select', value: kind, onChange: (event) => { setKind(event.target.value); setValue(''); } },
          h('option', { value: 'text' }, t('refs.kind.text')),
          h('option', { value: 'link' }, t('refs.kind.link')),
          h('option', { value: 'file' }, t('refs.kind.file')))),
      kind === 'text'
        ? h(Field, { label: t('refs.text') },
          h('textarea', { className: 'dshln-textarea', rows: 4, value, onChange: (event) => setValue(event.target.value) }))
        : null,
      kind === 'link'
        ? h(Field, { label: t('refs.url') },
          h('input', { className: 'dshln-input', value, placeholder: 'https://…', onChange: (event) => setValue(event.target.value) }))
        : null,
      kind === 'file'
        ? h('div', null,
          h('input', { ref: fileRef, type: 'file', style: { display: 'none' }, onChange: (event) => { void upload(event); } }),
          h(Button, { disabled: busy, onClick: () => fileRef.current?.click() }, h(IconUpload), t('refs.upload')))
        : null,
      h(Field, { label: t('refs.note') },
        h('input', { className: 'dshln-input', value: note, maxLength: 2000, onChange: (event) => setNote(event.target.value) })),
      kind !== 'file'
        ? h(Button, { kind: 'primary', disabled: busy || title.trim() === '' || value.trim() === '', onClick: () => { void add(); } }, h(IconPlus), t('refs.add'))
        : null,
      error !== '' ? h('div', { className: 'dshln-error' }, error) : null);
    }

    function ProfileDialog({ t, data, courseId, course, onClose, onChanged, showToast }) {
      const globalProfile = data.profiles.find((profile) => profile.id === 'global');
      const courseProfileId = course !== undefined && course !== null ? `course:${course.id}` : null;
      const courseProfile = courseProfileId === null ? undefined : data.profiles.find((profile) => profile.id === courseProfileId);
      const [globalText, setGlobalText] = useState(globalProfile?.text ?? '');
      const [courseText, setCourseText] = useState(courseProfile?.text ?? '');
      const [busy, setBusy] = useState(false);
      const save = async (id, text) => {
        if (busy) return;
        setBusy(true);
        try {
          await mutate('profile-set', { id, text });
          await onChanged();
          showToast(t('toast.saved'));
        } catch (error) {
          showToast(String(error?.message ?? error));
        } finally {
          setBusy(false);
        }
      };
      return h(Dialog, {
        t, title: t('profile.title'), wide: true, onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { disabled: busy, onClick: onClose }, t('action.close'))),
      },
      h('span', { className: 'dshln-hint-text' }, t('profile.hint')),
      h(Field, { label: t('profile.global') },
        h('textarea', { className: 'dshln-textarea', rows: 6, value: globalText, maxLength: 20000, onChange: (event) => setGlobalText(event.target.value) }),
        h(Button, { size: 'sm', kind: 'primary', disabled: busy, onClick: () => { void save('global', globalText); } }, t('profile.save'))),
      course !== undefined && course !== null
        ? h(Field, { label: `${t('profile.course')} — ${course.title}` },
          h('textarea', { className: 'dshln-textarea', rows: 5, value: courseText, maxLength: 20000, onChange: (event) => setCourseText(event.target.value) }),
          h(Button, { size: 'sm', kind: 'primary', disabled: busy, onClick: () => { void save(courseProfileId, courseText); } }, t('profile.save')))
        : null);
    }

    function WorkspaceDialog({ t, workspaces, currentId, onClose, onPick }) {
      const row = (key, active, icon, title, sub, onPickRow) => h('button', {
        key, type: 'button',
        className: active ? 'dshln-menu-row current' : 'dshln-menu-row',
        onClick: onPickRow,
      },
      h('span', { className: 'dshln-menu-icon' }, icon),
      h('span', { className: 'dshln-menu-body' },
        h('span', { className: 'dshln-menu-title' }, title),
        sub !== '' ? h('span', { className: 'dshln-hint-text', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, sub) : null),
      active ? h('span', { style: { marginLeft: 'auto', color: 'var(--dshln-ok)', display: 'inline-flex' } }, h(IconCheck, { size: 13 })) : null);
      return h(Dialog, {
        t, title: t('course.workspace'), onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { onClick: onClose }, t('action.close'))),
      },
      h('span', { className: 'dshln-hint-text' }, t('workspace.hint')),
      row('unset', currentId === null || currentId === undefined || currentId === '', h(IconFolder), t('workspace.unset'), '', () => { onPick(''); }),
      ...workspaces.map((ws) => row(ws.workspaceId, ws.workspaceId === currentId, h(IconFolder), ws.title, ws.path, () => { onPick(ws.workspaceId); })));
    }

    function AnalyticsDialog({ t, courseId, onClose, onJump }) {
      const [data, setData] = useState(null);
      const [error, setError] = useState('');
      useEffect(() => {
        let alive = true;
        mutate('analytics', { courseId: courseId ?? '', limit: 50 })
          .then((value) => { if (alive) setData(value); })
          .catch((loadError) => { if (alive) setError(String(loadError?.message ?? loadError)); });
        return () => { alive = false; };
      }, [courseId]);
      const maxActivity = useMemo(() => Math.max(1, ...(data?.activity ?? []).map((day) => day.count)), [data]);
      return h(Dialog, {
        t, title: t('analytics.title'), wide: true, onClose,
        footer: h(React.Fragment, null,
          h('span', { className: 'dshln-spacer' }),
          h(Button, { onClick: onClose }, t('action.close'))),
      },
      error !== ''
        ? h('div', { className: 'dshln-error' }, error)
        : data === null
          ? h('div', { className: 'dshln-empty' }, t('page.loading'))
          : h(React.Fragment, null,
            data.totals.attempts > 0
              ? h('div', { className: 'dshln-analytics-section' },
                h('span', { className: 'dshln-analytics-head' }, t('analytics.tags')),
                data.tags.length === 0
                  ? h('span', { className: 'dshln-hint-text' }, t('analytics.empty'))
                  : data.tags.map((tag) => h('div', { key: tag.tag, className: 'dshln-tag-row' },
                    h('span', { className: 'dshln-tag-name', title: tag.tag }, tag.tag),
                    h('span', { className: 'dshln-tag-bar' },
                      h('i', { className: tag.rate < 0.5 ? 'low' : tag.rate < 0.8 ? 'mid' : '', style: { width: `${Math.round(tag.rate * 100)}%` } })),
                    h('span', { className: 'dshln-tag-rate' },
                      `${Math.round(tag.rate * 100)}% · ${tag.total} ${t('analytics.attempts')}${tag.unresolved > 0 ? ` · ${tag.unresolved} ${t('analytics.unresolved')}` : ''}`))))
              : h('div', { className: 'dshln-hint-text' }, t('analytics.empty')),
            h('div', { className: 'dshln-analytics-section' },
              h('span', { className: 'dshln-analytics-head' }, t('analytics.activity')),
              h('div', { className: 'dshln-activity' },
                (data.activity ?? []).map((day) => h('div', { key: day.day, className: 'dshln-activity-col' },
                  h('div', {
                    className: day.count === 0 ? 'dshln-activity-bar zero' : 'dshln-activity-bar',
                    style: { height: `${Math.max(4, Math.round((day.count / maxActivity) * 44))}px` },
                    title: `${day.day}: ${day.count}`,
                  }),
                  h('span', { className: 'dshln-activity-label' }, day.day.slice(5)))))),
            h('div', { className: 'dshln-analytics-section' },
              h('span', { className: 'dshln-analytics-head' }, t('analytics.wrongBook')),
              data.wrongBook.length === 0
                ? h('span', { className: 'dshln-hint-text' }, t('analytics.empty'))
                : data.wrongBook.map((item) => h('div', { key: item.pageId, className: 'dshln-wrong-row' },
                  h('div', { className: 'dshln-wrong-body' },
                    h('span', { className: 'dshln-wrong-title' }, item.pageTitle),
                    h('span', { className: 'dshln-wrong-meta' },
                      `${item.courseTitle} / ${item.levelTitle}`,
                      item.answerSummary !== '' ? ` · ${item.answerSummary}` : '',
                      ` · ${item.wrongCount} ${t('analytics.attempts')}`)),
                  h(Button, { size: 'sm', onClick: () => onJump(item) }, t('analytics.jump')))))));
    }
    //#endregion
    //#region entries
    function LearningNavIcon({ size }) {
      return h(IconLearning, { size: size ?? 16 });
    }

    function LearningPage({ t }) {
      return h('div', { className: 'dshln-page' }, h(LearningApp, { t, variant: 'page' }));
    }

    function LearningTab({ t, sessionId }) {
      return h(LearningApp, { t, variant: 'sidebar', sessionId });
    }

    function LearningHeaderButton({ t, openLearningTab }) {
      return h('button', {
        type: 'button', className: 'dshln-header-btn', 'aria-label': t('header.open'), title: t('header.open'),
        onClick: openLearningTab,
      }, h(IconLearning, { size: 16 }));
    }
    //#endregion

    //#region apply
    function apply(ctx) {
      runtimeCtx = ctx;
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-learning: dictionary');
      ctx.effect(() => {
        const style = document.createElement('style');
        style.dataset.plugin = '@local/dsh-learning';
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'dsh-learning: styles');

      const t = ctx.locale.bind(NS);

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        title: () => t('tab.title'),
        guide: [{
          id: 'learning',
          order: 30,
          title: () => t('guide.title'),
          description: () => t('guide.description'),
        }],
      }), 'dsh-learning: right sidebar tab type');

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 40,
        locale: NS,
        label: () => t('menu.label'),
      }, LearningNavIcon));

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, LearningPage));

      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
        locale: NS,
      }, LearningTab));

      ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'learning-open',
        order: -4,
        locale: NS,
        inject: () => ({
          openLearningTab: () => {
            try {
              ctx.sidebarRight.openTab(TAB_KIND);
            } catch (error) {
              console.error('learning: could not open the Learning tab', error);
            }
          },
        }),
      }, LearningHeaderButton));
    }
    //#endregion

    return { inject: ['slots', 'locale', 'layout', 'sessions', 'sidebarRightTabs', 'sidebarRight', 'uiWorkspace', 'workspaces'], apply };
  },
});
