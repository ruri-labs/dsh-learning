# dsh-learning

English | [中文](./README.md)

![dsh-learning banner](./assets/banner.png)

A **Learning** plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH): a Duolingo-style personalized learning system. Courses form a winding path of chapters and levels (learn / quiz / review); each level is made of Markdown+LaTeX explain pages and single/multi/input question pages with instant grading, hints and retries. All course content is written and maintained by the AI agent through the `learning` tool; the learner studies, answers and asks questions.

- **Learning path**: round cartoon 3D level buttons per chapter (learn = green, quiz = orange, review = purple). **Levels are never locked** — jump in any time, mark/unmark complete manually, or answer every question correctly to auto-complete.
- **Learn while generating**: build the outline first (pages with titles only) and the full path is visible immediately; the agent fills pages one by one, so learning can start before everything is generated.
- **Instant grading**: single/multi choice and input questions (regex grading locally, or graded by the agent). Wrong answers get a collapsible hint and a retry; after 2 wrong tries the explanation is revealed and you can still retry.
- **Ask the agent**: a button in the level view sends the current course → chapter → level → page context together with your question into the conversation (docked side by side in right-sidebar mode); the agent can also read where you are with the `context` action.
- **Analytics**: wrong-answer book (unresolved/resolved), per-tag strength/weakness accuracy, 14-day practice activity; the agent uses it to add review levels.
- **Reference library**: managed independently, bindable across courses; text, URLs or uploaded files.
- **Course export & import**: seal a course into a Zip or directory package (`dsh-course` format), publish it to GitHub or share it directly so others can import and learn together. Before exporting, the agent always confirms whether to bundle reference materials (some come from non-open platforms — check redistribution rights yourself). Learning progress and answer records are never packaged; the importer starts fresh.
- **Learner profile**: one global background/needs note plus optional per-course notes, read by the agent when building personalized courses.
- **Markdown + LaTeX**: rendered with `marked` (GFM) and `katex`, allowlist-sanitized before display.
- **Local data**: everything lives in the DSH profile storage domain and survives restarts and upgrades; the plugin makes no external network calls.

## Agent skill

This repository ships the agent's operating manual at [`skill/dsh-learning/SKILL.md`](./skill/dsh-learning/SKILL.md): course planning (ask first, outline next), page-by-page generation, question specs, content guidelines (never use untaught knowledge, hints never restate the answer, …), analytics-driven review scheduling, and course export/import (Zip/GitHub — reference materials bundled only after confirming with the user). Install it into DSH's skills directory:

```bash
mkdir -p ~/.dsh/skills
cp -r skill/dsh-learning ~/.dsh/skills/
```

It takes effect in new conversations. Then just tell the agent "I want to learn X" / "plan a course for me", or press **Plan course** on the Learning page.

## Installation

```bash
git clone https://github.com/ruri-labs/dsh-learning.git
dsh plugin --profile web add ./dsh-learning   # point at the cloned directory
dsh --profile web
```

Dependencies (`katex`, `marked`, `zod`) are installed from npm automatically. On DSH Desktop: open the **Plugins** page → **Add plugin** and enter the local directory path. After modifying plugin code, disable→enable it on the Plugins page and refresh the page so the browser-side code updates.

## Usage

- The **Learning** entry in the left sidebar opens the main page; you can also dock the learning page in the right sidebar beside the conversation.
- The course menu (top): course list, create course, reference library, learner profile, analytics, import/export course, conversation workspace.
- Full documentation: [docs/DETAIL.md](./docs/DETAIL.md) (Chinese).

## Development

```bash
pnpm install
node --test test/
```

## License

[MIT](./LICENSE)
