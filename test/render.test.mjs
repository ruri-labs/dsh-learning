/** Unit tests for the learning bundle's host rendering pipeline and validation. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown, renderKatex, validateQuestion, validateExplain, pageReady } from "../index.js";

test("inline LaTeX renders through katex", () => {
	const html = renderMarkdown("能量公式 $E=mc^2$ 是經典。");
	assert.match(html, /class="katex"/);
	assert.doesNotMatch(html, /<!--DSHLR:/);
	assert.match(html, /能量公式/);
});

test("display LaTeX renders as katex-display", () => {
	const html = renderMarkdown("積分：\n\n$$\\int_0^1 x\\,dx = \\frac{1}{2}$$\n\ndone");
	assert.match(html, /katex-display/);
	assert.doesNotMatch(html, /<!--DSHLR:/);
});

test("bracket math delimiters work", () => {
	const html = renderMarkdown("inline \\(a^2+b^2=c^2\\) and\n\n\\[x=\\frac{-b}{2a}\\]");
	assert.match(html, /class="katex"/);
	assert.match(html, /katex-display/);
});

test("dollar amounts inside code are never math", () => {
	const fenced = renderMarkdown("```js\nconst price = $5 + $10;\n```");
	assert.doesNotMatch(fenced, /katex/);
	assert.match(fenced, /language-js/);
	assert.match(fenced, /\$5 \+ \$10/);
	const inline = renderMarkdown("write `$x$` literally");
	assert.doesNotMatch(inline, /katex/);
	assert.match(inline, /<code>\$x\$<\/code>/);
});

test("dollar amounts in plain text are not treated as math when unbalanced", () => {
	const html = renderMarkdown("It costs $5 and $10 total.");
	assert.doesNotMatch(html, /katex/);
	assert.match(html, /\$5 and \$10/);
});

test("GFM tables and lists survive", () => {
	const html = renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n- two");
	assert.match(html, /<table>/);
	assert.match(html, /<li>one<\/li>/);
});

test("mixed content keeps order", () => {
	const html = renderMarkdown("# Title\n\nText $x^2$ more.\n\n```py\nprint('$y$')\n```\n\nEnd");
	const titleIndex = html.indexOf("<h1");
	const katexIndex = html.indexOf("katex");
	const codeIndex = html.indexOf("language-py");
	assert.ok(titleIndex >= 0 && katexIndex > titleIndex && codeIndex > katexIndex);
	assert.doesNotMatch(html, /<!--DSHLR:/);
});

test("katex errors render inline instead of throwing", () => {
	const html = renderKatex("\\frac{1}", false);
	assert.match(html, /katex-error/);
});

test("validateQuestion normalizes single choice", () => {
	const question = validateQuestion({
		type: "single",
		prompt: "Which?",
		options: [
			{ id: "a", text: "Yes", correct: true },
			{ id: "b", text: "No" },
		],
		shuffle: true,
		hint: "Think.",
	});
	assert.equal(question.type, "single");
	assert.equal(question.options.length, 2);
	assert.equal(question.shuffle, true);
	assert.equal(question.hint, "Think.");
	assert.equal(question.explanation, "");
	assert.deepEqual(question.patterns, []);
});

test("validateQuestion rejects bad specs", () => {
	assert.throws(() => validateQuestion({ type: "single", prompt: "p", options: [{ id: "a", text: "x", correct: true }] }), /至少需要 2 個選項/);
	assert.throws(() => validateQuestion({ type: "single", prompt: "p", options: [{ id: "a", text: "x", correct: true }, { id: "b", text: "y", correct: true }] }), /只能有一個正確選項/);
	assert.throws(() => validateQuestion({ type: "multi", prompt: "p", options: [{ id: "a", text: "x" }, { id: "b", text: "y" }] }), /至少需要一個正確選項/);
	assert.throws(() => validateQuestion({ type: "input", prompt: "p", grading: "regex" }), /至少需要一個 patterns regex/);
	assert.throws(() => validateQuestion({ type: "input", prompt: "p", grading: "regex", patterns: ["([unclosed"] }), /不是有效 regex/);
	assert.throws(() => validateQuestion({ type: "weird", prompt: "p" }), /single \/ multi \/ input/);
});

test("validateQuestion accepts agent-graded input", () => {
	const question = validateQuestion({ type: "input", prompt: "Why?", grading: "agent", multiline: true, acceptNote: "Any reasoned answer." });
	assert.equal(question.grading, "agent");
	assert.equal(question.multiline, true);
	assert.deepEqual(question.patterns, []);
});

test("validateExplain bounds", () => {
	assert.deepEqual(validateExplain({ markdown: "  hi  " }), { markdown: "  hi  " });
	assert.throws(() => validateExplain({ markdown: "   " }), /不可為空/);
	assert.throws(() => validateExplain(null), /必須是對象/);
});

test("pageReady reflects content presence", () => {
	assert.equal(pageReady({ kind: "explain", explain: { markdown: "" } }), false);
	assert.equal(pageReady({ kind: "explain", explain: { markdown: "x" } }), true);
	assert.equal(pageReady({ kind: "explain" }), false);
	assert.equal(pageReady({ kind: "question" }), false);
	assert.equal(pageReady({ kind: "question", question: validateQuestion({ type: "single", prompt: "p", options: [{ id: "a", text: "x", correct: true }, { id: "b", text: "y" }] }) }), true);
});