/**
 * Host half of the learning bundle.
 *
 * Owns everything that must not live in the browser:
 *  - the durable learning store (courses / chapters / levels / pages /
 *    attempts / level_progress / profiles / references) opened over the
 *    profile's `storageDomain` facility;
 *  - the Markdown+LaTeX rendering pipeline (marked + katex) used by the
 *    `page-html` operation the browser page calls for every page it shows;
 *  - one set of operations shared by both callers — the browser page talks to
 *    it through the `/api/learning` prefix route, the agent talks to it
 *    through the `learning` tool (one operation, two callers);
 *  - the learning semantics: levels never lock (free jumping, manual
 *    completion at any time), a level auto-completes only when every one of
 *    its question pages has at least one correct attempt and the user has not
 *    manually marked it, wrong answers stay in the wrong-answer book until a
 *    correct attempt lands, and deleting a course/chapter/level cascades to
 *    its descendants while reference materials stay independent.
 *  - course sharing: `course-export` seals a course (content and outline
 *    only — never progress, visits or answer records) into a `dsh-course`
 *    Zip or directory package, bundling reference materials only when the
 *    agent explicitly decided to after asking the user (some materials come
 *    from non-open platforms and redistribution may be a licensing issue);
 *    `course-import` rebuilds a package as a brand-new course with fresh ids.
 *
 * All mutations run through one promise chain so the UI and the agent can
 * never interleave a read-modify-write on the same records.
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, writeFile, stat, readdir, mkdir } from "node:fs/promises";
import { dirname, extname, isAbsolute, resolve, basename } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { z as Z } from "zod";
import { marked } from "marked";
import katex from "katex";

const ENTRY_ID = "learning";
const API_PREFIX = "/api/learning";
const MAX_TITLE = 120;
const MAX_NAME = 80;
const MAX_DESCRIPTION = 4000;
const MAX_MARKDOWN = 200_000;
const MAX_HINT = 20_000;
const MAX_EXPLANATION = 20_000;
const MAX_OPTION_TEXT = 20_000;
const MAX_PROMPT = 100_000;
const MAX_REF_TEXT = 1_000_000;
const MAX_REF_BINARY = 10 * 1024 * 1024;
const MAX_PROFILE_TEXT = 20_000;
const MAX_ANSWER_SUMMARY = 500;
const MAX_OPTIONS = 8;
const MAX_QUESTION_ACCEPT_NOTE = 2000;
const WRONG_REVEAL_AFTER = 2;
const ACTIVITY_DAYS = 14;
// Course package (`dsh-course`) limits — a package is content-only, but it can
// carry reference files, so the caps are generous yet bounded.
const PACKAGE_FORMAT = "dsh-course";
const PACKAGE_VERSION = 1;
const MAX_PACKAGE_CHAPTERS = 100;
const MAX_PACKAGE_LEVELS = 400;
const MAX_PACKAGE_PAGES = 4000;
const MAX_PACKAGE_REFERENCES = 200;
const MAX_PACKAGE_FILE = 256 * 1024 * 1024;
const MAX_PACKAGE_UNCOMPRESSED = 512 * 1024 * 1024;
const MAX_PACKAGE_ZIP_FILE = 600 * 1024 * 1024;
const MAX_PACKAGE_ENTRIES = 500;
const nodeRequire = createRequire(import.meta.url);

/** Core services: the route carrier, the storage facility, the tool registry, and the session working directory (for tool file paths). */
const inject = ["webServer", "storageDomain", "tools", "workingDirectory"];

//#region record schemas
const CourseZ = Z.object({
	id: Z.string(),
	title: Z.string(),
	description: Z.string(),
	tags: Z.array(Z.string()),
	referenceIds: Z.array(Z.string()),
	order: Z.number(),
	createdAt: Z.number(),
	updatedAt: Z.number(),
});
const ChapterZ = Z.object({
	id: Z.string(),
	courseId: Z.string(),
	title: Z.string(),
	description: Z.string(),
	order: Z.number(),
	createdAt: Z.number(),
	updatedAt: Z.number(),
});
const LevelZ = Z.object({
	id: Z.string(),
	chapterId: Z.string(),
	title: Z.string(),
	kind: Z.enum(["learn", "quiz", "review"]),
	summary: Z.string(),
	tags: Z.array(Z.string()),
	estimatedMinutes: Z.number().int().min(1).max(600).nullable(),
	order: Z.number(),
	createdAt: Z.number(),
	updatedAt: Z.number(),
});
const OptionZ = Z.object({ id: Z.string(), text: Z.string(), correct: Z.boolean() });
const OptionExplanationZ = Z.object({ optionIds: Z.array(Z.string()), explanation: Z.string() });
const QuestionZ = Z.object({
	type: Z.enum(["single", "multi", "input"]),
	prompt: Z.string(),
	options: Z.array(OptionZ),
	optionExplanations: Z.array(OptionExplanationZ).optional(),
	shuffle: Z.boolean(),
	multiline: Z.boolean(),
	grading: Z.enum(["regex", "agent"]),
	patterns: Z.array(Z.string()),
	caseSensitive: Z.boolean(),
	hint: Z.string(),
	explanation: Z.string(),
	acceptNote: Z.string(),
});
const ExplainZ = Z.object({ markdown: Z.string() });
const PageZ = Z.object({
	id: Z.string(),
	levelId: Z.string(),
	title: Z.string(),
	kind: Z.enum(["explain", "question"]),
	tags: Z.array(Z.string()).optional(),
	order: Z.number(),
	explain: ExplainZ.optional(),
	question: QuestionZ.optional(),
	createdAt: Z.number(),
	updatedAt: Z.number(),
});
const AttemptZ = Z.object({
	id: Z.string(),
	pageId: Z.string(),
	levelId: Z.string(),
	courseId: Z.string(),
	correct: Z.boolean(),
	answerSummary: Z.string(),
	answerIds: Z.array(Z.string()).optional(),
	via: Z.enum(["local", "agent"]),
	at: Z.number(),
});
const LevelProgressZ = Z.object({
	levelId: Z.string(),
	completed: Z.boolean(),
	completedBy: Z.enum(["auto", "manual"]).nullable(),
	completedAt: Z.number().nullable(),
	lastVisitedAt: Z.number(),
	visits: Z.number(),
});
const ProfileZ = Z.object({ id: Z.string(), text: Z.string(), updatedAt: Z.number() });
const ReferenceZ = Z.object({
	id: Z.string(),
	title: Z.string(),
	kind: Z.enum(["text", "link", "file"]),
	text: Z.string(),
	url: Z.string(),
	path: Z.string(),
	attachment: Z.string(),
	mime: Z.string(),
	sizeBytes: Z.number(),
	note: Z.string(),
	tags: Z.array(Z.string()),
	createdAt: Z.number(),
	updatedAt: Z.number(),
});
const MetaZ = Z.object({
	schema: Z.number(),
	lastCourseId: Z.string().optional(),
	workspaceId: Z.string().optional(),
	viewContext: Z.object({
		courseId: Z.string().optional(),
		levelId: Z.string().optional(),
		pageId: Z.string().optional(),
		variant: Z.string(),
		at: Z.number(),
	}).optional(),
});

const DOMAIN_SPEC = {
	name: "learning",
	version: 1,
	layout: "single",
	invalidRecords: "backup-and-skip",
	global: { schema: MetaZ, initial: { schema: 1 } },
	tables: {
		courses: { valueSchema: CourseZ },
		chapters: { valueSchema: ChapterZ },
		levels: { valueSchema: LevelZ },
		pages: { valueSchema: PageZ },
		attempts: { valueSchema: AttemptZ },
		level_progress: { valueSchema: LevelProgressZ },
		profiles: { valueSchema: ProfileZ },
		references: { valueSchema: ReferenceZ },
	},
};
//#endregion

//#region small helpers
const now = () => Date.now();
const shortId = () => randomUUID().replaceAll("-", "").slice(0, 10);

function cleanText(value, max) {
	if (value === undefined || value === null) return undefined;
	const text = String(value).trim().slice(0, max);
	return text === "" ? undefined : text;
}

function requireText(value, field, max) {
	const text = cleanText(value, max);
	if (text === undefined) throw new Error(`${field}不可為空`);
	return text;
}

function foldText(value) {
	return String(value ?? "").trim().toLowerCase();
}

function escapeHtml(value) {
	return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function normalizeTags(raw) {
	if (raw === undefined || raw === null) return [];
	if (!Array.isArray(raw)) throw new Error("tags 必須是字串數組");
	const out = [];
	for (const entry of raw) {
		const tag = cleanText(entry, 40);
		if (tag !== undefined && !out.includes(tag)) out.push(tag);
		if (out.length >= 20) break;
	}
	return out;
}

function normalizeIdList(raw, field) {
	if (raw === undefined || raw === null) return [];
	if (!Array.isArray(raw)) throw new Error(`${field} 必須是 id 數組`);
	const out = [];
	for (const entry of raw) {
		const id = String(entry ?? "").trim();
		if (id !== "" && !out.includes(id)) out.push(id);
	}
	return out;
}
//#endregion

//#region markdown + latex rendering
marked.setOptions({ gfm: true, breaks: false, async: false });

const CODE_FENCE_RE = /^```([^\n`]*)\n([\s\S]*?)^```[ \t]*$/gm;
const INLINE_CODE_RE = /`([^`\n]+)`/g;
const MATH_DISPLAY_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g;
const MATH_INLINE_RE = /(?<!\$)\$(?!\s)((?:[^$\\]|\\.)+?)(?<!\s)\$(?!\$)|\\\(([\s\S]+?)\\\)/g;
const PLACEHOLDER_RE = /<!--DSHLR:(\d+)-->/g;

function renderKatex(tex, displayMode) {
	const source = String(tex ?? "").trim();
	if (source === "") return "";
	try {
		return katex.renderToString(source, {
			displayMode,
			throwOnError: false,
			output: "html",
			strict: "ignore",
			trust: false,
			maxSize: 50,
			maxExpand: 1000,
		});
	} catch (error) {
		return `<span class="dshln-math-error">${escapeHtml(String(error?.message ?? error))}</span>`;
	}
}

/** Render Markdown (GFM) with inline/display LaTeX into an HTML string. Code spans are never math-parsed. */
function renderMarkdown(source) {
	const parts = [];
	const ph = (html) => `<!--DSHLR:${parts.push(html) - 1}-->`;
	let text = String(source ?? "");
	text = text.replace(CODE_FENCE_RE, (_match, lang, body) => {
		const language = cleanText(lang, 40);
		const code = escapeHtml(body.replace(/\n$/, ""));
		return ph(`<pre class="dshln-pre"><code${language === undefined ? "" : ` class="language-${escapeHtml(language)}"`}>${code}</code></pre>`);
	});
	text = text.replace(INLINE_CODE_RE, (_match, body) => ph(`<code>${escapeHtml(body)}</code>`));
	text = text.replace(MATH_DISPLAY_RE, (_match, dollars, bracket) => ph(renderKatex(dollars ?? bracket, true)));
	text = text.replace(MATH_INLINE_RE, (_match, dollars, paren) => ph(renderKatex(dollars ?? paren, false)));
	let html = marked.parse(text);
	html = String(html).replace(PLACEHOLDER_RE, (_match, index) => parts[Number(index)] ?? "");
	return html;
}
//#endregion

//#region question validation
function validateQuestion(raw) {
	if (raw === undefined || raw === null || typeof raw !== "object") throw new Error("question 必須是對象");
	const type = String(raw.type ?? "");
	if (!["single", "multi", "input"].includes(type)) throw new Error("question.type 必須是 single / multi / input");
	const prompt = requireText(raw.prompt, "question.prompt", MAX_PROMPT);
	const hint = cleanText(raw.hint, MAX_HINT);
	const explanation = cleanText(raw.explanation, MAX_EXPLANATION);
	const acceptNote = cleanText(raw.acceptNote, MAX_QUESTION_ACCEPT_NOTE);
	if (type === "input") {
		const grading = raw.grading === undefined || raw.grading === null || raw.grading === "" ? "regex" : String(raw.grading);
		if (!["regex", "agent"].includes(grading)) throw new Error("question.grading 必須是 regex 或 agent");
		const patterns = [];
		if (raw.patterns !== undefined && raw.patterns !== null) {
			if (!Array.isArray(raw.patterns)) throw new Error("question.patterns 必須是字串數組");
			for (const entry of raw.patterns) {
				const pattern = String(entry ?? "");
				if (pattern.trim() === "") continue;
				try { new RegExp(pattern); } catch { throw new Error(`question.patterns 不是有效 regex：${pattern.slice(0, 60)}`); }
				if (!patterns.includes(pattern)) patterns.push(pattern);
				if (patterns.length >= 10) break;
			}
		}
		if (grading === "regex" && patterns.length === 0) throw new Error("regex 判定的輸入題至少需要一個 patterns regex");
		return {
			type, prompt,
			options: [],
			shuffle: false,
			multiline: raw.multiline === true,
			grading,
			patterns,
			caseSensitive: raw.caseSensitive === true,
			hint: hint ?? "",
			explanation: explanation ?? "",
			acceptNote: acceptNote ?? "",
		};
	}
	// single / multi
	if (!Array.isArray(raw.options)) throw new Error(`${type} 題必須提供 options 數組`);
	if (raw.options.length < 2) throw new Error(`${type} 題至少需要 2 個選項（2 個即是非題）`);
	if (raw.options.length > MAX_OPTIONS) throw new Error(`${type} 題選項上限 ${MAX_OPTIONS} 個`);
	const options = [];
	const seen = new Set();
	let correctCount = 0;
	for (const entry of raw.options) {
		const id = String(entry?.id ?? "").trim();
		if (id === "") throw new Error("選項缺少 id");
		if (seen.has(id)) throw new Error(`選項 id 重複：${id}`);
		seen.add(id);
		const text = requireText(entry?.text, `選項 ${id} 的文字`, MAX_OPTION_TEXT);
		const correct = entry?.correct === true;
		if (correct) correctCount += 1;
		options.push({ id, text, correct });
	}
	if (correctCount === 0) throw new Error(`${type} 題至少需要一個正確選項`);
	if (type === "single" && correctCount > 1) throw new Error("單選題只能有一個正確選項");
	const optionExplanations = [];
	if (raw.optionExplanations !== undefined && raw.optionExplanations !== null) {
		if (!Array.isArray(raw.optionExplanations)) throw new Error("question.optionExplanations 必須是數組");
		for (const entry of raw.optionExplanations) {
			const ids = [];
			for (const rawId of Array.isArray(entry?.optionIds) ? entry.optionIds : []) {
				const id = String(rawId ?? "").trim();
				if (id === "" || !seen.has(id) || ids.includes(id)) continue;
				ids.push(id);
			}
			if (ids.length === 0) throw new Error("question.optionExplanations 每條需指定至少一個有效的選項 id");
			const text = cleanText(entry?.explanation, MAX_EXPLANATION);
			if (!text) throw new Error("question.optionExplanations 的 explanation 不可為空");
			optionExplanations.push({ optionIds: ids, explanation: text });
			if (optionExplanations.length >= 8) break;
		}
	}
	return {
		type, prompt, options,
		...(optionExplanations.length > 0 ? { optionExplanations } : {}),
		shuffle: raw.shuffle === true,
		multiline: false,
		grading: "regex",
		patterns: [],
		caseSensitive: false,
		hint: hint ?? "",
		explanation: explanation ?? "",
		acceptNote: "",
	};
}

function validateExplain(raw) {
	if (raw === undefined || raw === null || typeof raw !== "object") throw new Error("explain 必須是對象");
	const markdown = String(raw.markdown ?? "");
	if (markdown.trim() === "") throw new Error("explain.markdown 不可為空");
	if (markdown.length > MAX_MARKDOWN) throw new Error(`explain.markdown 過大（上限 ${MAX_MARKDOWN} 字元）`);
	return { markdown };
}

function pageReady(page) {
	if (page.kind === "explain") return (page.explain?.markdown ?? "").trim() !== "";
	return page.question !== undefined;
}

function levelReady(level, pagesOfLevel) {
	return pagesOfLevel.length > 0 && pagesOfLevel.every(pageReady);
}
//#endregion

//#region course package (dsh-course zip/directory)
/** Filesystem-safe slug for a course title; CJK letters and digits survive. */
function courseSlug(title) {
	const slug = String(title ?? "").normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
	return slug === "" ? "course" : slug;
}

/** Basename-only, control-character-free file name for package entries. */
function safeFileName(name) {
	const base = basename(String(name ?? "").replace(/\\/g, "/"));
	const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, "_").replace(/^\.+/, "").slice(0, 120);
	return cleaned === "" ? "file" : cleaned;
}

function formatBytes(bytes) {
	const value = Number(bytes) || 0;
	if (value < 1024) return `${value} B`;
	if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
	if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
	return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let index = 0; index < 256; index += 1) {
		let value = index;
		for (let round = 0; round < 8; round += 1) value = (value & 1) === 1 ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
		table[index] = value >>> 0;
	}
	return table;
})();

function crc32(bytes) {
	let value = 0xffffffff;
	for (let index = 0; index < bytes.length; index += 1) value = CRC_TABLE[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
	return (value ^ 0xffffffff) >>> 0;
}

function dosDateTime(ms) {
	const date = new Date(Number.isFinite(Number(ms)) ? Number(ms) : now());
	const year = Math.max(1980, date.getFullYear());
	const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | (Math.floor(date.getSeconds() / 2) & 0x1f);
	const day = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
	return { time, day };
}

function toBuffer(data) {
	if (Buffer.isBuffer(data)) return data;
	if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
	return Buffer.from(String(data ?? ""), "utf8");
}

/** Build a ZIP archive (deflate or store, UTF-8 names) from `{ name, data }` entries — node:zlib only, no third-party packages. */
function zipCreate(files) {
	const { time, day } = dosDateTime(now());
	const localChunks = [];
	const centralChunks = [];
	let offset = 0;
	for (const file of files) {
		const name = Buffer.from(String(file.name ?? ""), "utf8");
		if (name.length === 0) throw new Error("Zip 條目名稱不可為空");
		const data = toBuffer(file.data);
		const deflated = deflateRawSync(data, { level: 9 });
		const useDeflate = deflated.length < data.length;
		const payload = useDeflate ? deflated : data;
		const method = useDeflate ? 8 : 0;
		const crc = crc32(data);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x0800, 6); // UTF-8 file names
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(time, 10);
		local.writeUInt16LE(day, 12);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(payload.length, 18);
		local.writeUInt32LE(data.length, 22);
		local.writeUInt16LE(name.length, 26);
		local.writeUInt16LE(0, 28);
		localChunks.push(local, name, payload);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(0x0800, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt16LE(time, 12);
		central.writeUInt16LE(day, 14);
		central.writeUInt32LE(crc, 16);
		central.writeUInt32LE(payload.length, 20);
		central.writeUInt32LE(data.length, 24);
		central.writeUInt16LE(name.length, 28);
		central.writeUInt32LE(offset, 42);
		centralChunks.push(central, name);
		offset += local.length + name.length + payload.length;
	}
	const centralDirectory = Buffer.concat(centralChunks);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(files.length, 8);
	eocd.writeUInt16LE(files.length, 10);
	eocd.writeUInt32LE(centralDirectory.length, 12);
	eocd.writeUInt32LE(offset, 16);
	return Buffer.concat([...localChunks, centralDirectory, eocd]);
}

/** Parse a ZIP archive into `{ name, data }` entries; rejects zip-slip names, data descriptors, zip64 and oversized packages. */
function zipParse(buffer, options) {
	const maxBytes = Number(options?.maxBytes ?? MAX_PACKAGE_UNCOMPRESSED);
	const maxEntries = Number(options?.maxEntries ?? MAX_PACKAGE_ENTRIES);
	const bytes = Buffer.isBuffer(buffer) ? buffer : toBuffer(buffer);
	let eocd = -1;
	const scanStart = Math.max(0, bytes.length - 22 - 0xffff);
	for (let index = bytes.length - 22; index >= scanStart; index -= 1) {
		if (bytes.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
	}
	if (eocd < 0) throw new Error("Zip 解析失敗：找不到中央目錄結束記錄");
	if (bytes.readUInt16LE(eocd + 4) !== 0 || bytes.readUInt16LE(eocd + 6) !== 0) throw new Error("Zip 解析失敗：不支援多磁碟壓縮檔");
	const total = bytes.readUInt16LE(eocd + 10);
	if (total === 0xffff || bytes.readUInt32LE(eocd + 12) === 0xffffffff || bytes.readUInt32LE(eocd + 16) === 0xffffffff) throw new Error("Zip 解析失敗：不支援 zip64 壓縮檔");
	if (total > maxEntries) throw new Error(`Zip 解析失敗：條目過多（上限 ${maxEntries}）`);
	let cursor = bytes.readUInt32LE(eocd + 16);
	const entries = [];
	let uncompressedTotal = 0;
	for (let index = 0; index < total; index += 1) {
		if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Zip 解析失敗：中央目錄損壞");
		const flags = bytes.readUInt16LE(cursor + 8);
		const method = bytes.readUInt16LE(cursor + 10);
		const crc = bytes.readUInt32LE(cursor + 16);
		const compressedSize = bytes.readUInt32LE(cursor + 20);
		const uncompressedSize = bytes.readUInt32LE(cursor + 24);
		const nameLength = bytes.readUInt16LE(cursor + 28);
		const extraLength = bytes.readUInt16LE(cursor + 30);
		const commentLength = bytes.readUInt16LE(cursor + 32);
		const localOffset = bytes.readUInt32LE(cursor + 42);
		const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
		cursor += 46 + nameLength + extraLength + commentLength;
		if (flags & 0x0008) throw new Error(`Zip 條目 ${name || "(未命名)"}：不支援 data descriptor`);
		if (name === "" || name.startsWith("/") || /^[a-zA-Z]:/.test(name) || /[\u0000-\u001f]/.test(name) || name.split("/").some((segment) => segment === "..")) {
			throw new Error(`Zip 條目名稱不安全：${name.slice(0, 80) || "(未命名)"}`);
		}
		if (name.endsWith("/")) continue; // directory entry
		if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Zip 條目 ${name}：本地檔頭損壞`);
		const localNameLength = bytes.readUInt16LE(localOffset + 26);
		const localExtraLength = bytes.readUInt16LE(localOffset + 28);
		const dataStart = localOffset + 30 + localNameLength + localExtraLength;
		if (dataStart + compressedSize > bytes.length) throw new Error(`Zip 條目 ${name}：資料超出範圍`);
		const raw = bytes.subarray(dataStart, dataStart + compressedSize);
		let data;
		if (method === 0) data = Buffer.from(raw);
		else if (method === 8) {
			try { data = Buffer.from(inflateRawSync(raw)); } catch { throw new Error(`Zip 條目 ${name}：解壓失敗`); }
		} else throw new Error(`Zip 條目 ${name}：不支援的壓縮方法 ${method}`);
		if (data.length !== uncompressedSize) throw new Error(`Zip 條目 ${name}：大小不符`);
		if (crc32(data) !== crc) throw new Error(`Zip 條目 ${name}：CRC 校驗失敗`);
		uncompressedTotal += data.length;
		if (uncompressedTotal > maxBytes) throw new Error(`Zip 解壓後總大小超過上限（${formatBytes(maxBytes)}）`);
		entries.push({ name, data });
	}
	return entries;
}

function normalizeOrder(value, index) {
	const order = Number(value);
	return Number.isFinite(order) ? order : (index + 1) * 10;
}

/**
 * Build the `dsh-course` package files from raw store rows. Pure: reference
 * file bytes arrive through `options.referenceFiles` (Map refId → {name,data}
 * or null when unreadable). Content only — progress, visits and attempts are
 * not part of the input and can never leak into the package.
 */
function buildCoursePackage(course, rows, options) {
	const withReferences = options?.withReferences === true;
	const exportedAt = Number.isFinite(Number(options?.exportedAt)) ? Number(options.exportedAt) : now();
	const referenceFiles = options?.referenceFiles instanceof Map ? options.referenceFiles : new Map();
	const warnings = [];
	const chapters = rows.chapters.map((chapter) => {
		const levels = rows.levels
			.filter((level) => level.chapterId === chapter.id)
			.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
			.map((level) => {
				const pages = rows.pages
					.filter((page) => page.levelId === level.id)
					.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
					.map((page) => {
						const base = { title: page.title, kind: page.kind, tags: page.tags ?? [], order: page.order };
						if (page.kind === "question") {
							if (page.question === undefined) {
								warnings.push(`頁面「${page.title}」沒有題目內容，以佔位頁匯出`);
								return base;
							}
							return { ...base, question: page.question };
						}
						if ((page.explain?.markdown ?? "").trim() === "") {
							warnings.push(`頁面「${page.title}」沒有說明內容，以佔位頁匯出`);
							return base;
						}
						return { ...base, explain: { markdown: page.explain.markdown } };
					});
				return { title: level.title, kind: level.kind, summary: level.summary, tags: level.tags, estimatedMinutes: level.estimatedMinutes, order: level.order, pages };
			});
		return { title: chapter.title, description: chapter.description, order: chapter.order, levels };
	});
	const stats = {
		chapters: chapters.length,
		levels: rows.levels.length,
		pages: rows.pages.length,
		questions: rows.pages.filter((page) => page.kind === "question").length,
		references: 0,
	};
	const manifest = {
		format: PACKAGE_FORMAT,
		version: PACKAGE_VERSION,
		exportedAt,
		includesReferences: withReferences,
		course: { title: course.title, description: course.description, tags: course.tags, chapters },
	};
	const files = [{ name: "course.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8") }];
	let refEntries = [];
	if (withReferences) {
		refEntries = rows.references.map((ref, index) => {
			const base = { title: ref.title, kind: ref.kind, note: ref.note, tags: ref.tags };
			if (ref.kind === "text") return { ...base, text: ref.text };
			if (ref.kind === "link") return { ...base, url: ref.url };
			const fileEntry = referenceFiles.get(ref.id);
			if (fileEntry === undefined || fileEntry === null) {
				return { ...base, available: false, reason: "來源端無法讀取檔案內容，僅匯出中繼資料" };
			}
			const fileName = `files/${index}-${safeFileName(fileEntry.name)}`;
			files.push({ name: `references/${fileName}`, data: fileEntry.data });
			return { ...base, file: fileName, sizeBytes: fileEntry.data.length, mime: mimeFromExt(extname(fileEntry.name)), available: true };
		});
		stats.references = refEntries.filter((entry) => entry.available !== false).length;
		files.push({ name: "references/references.json", data: Buffer.from(`${JSON.stringify({ references: refEntries }, null, 2)}\n`, "utf8") });
	}
	files.push({ name: "README.md", data: Buffer.from(renderPackageReadme(manifest, stats, refEntries, warnings), "utf8") });
	return { manifest, files, stats, warnings };
}

function renderPackageReadme(manifest, stats, refEntries, warnings) {
	const course = manifest.course;
	const kindCounts = { learn: 0, quiz: 0, review: 0 };
	for (const chapter of course.chapters) {
		for (const level of chapter.levels) kindCounts[level.kind] = (kindCounts[level.kind] ?? 0) + 1;
	}
	const lines = [];
	lines.push(`# ${course.title}`, "");
	if (course.description !== "") lines.push(course.description, "");
	lines.push(
		"> 本課程包由 DSH「學習」插件（[dsh-learning](https://github.com/ruri-labs/dsh-learning)）的 `course-export` 匯出。",
		"> 僅含課程內容與大綱——**學習進度與答題紀錄不包含在內**；匯入後從零開始學。",
		"",
	);
	lines.push("## 內容概覽", "");
	lines.push(`- 章節 ${stats.chapters} ・ 關卡 ${stats.levels}（學習 ${kindCounts.learn}／測驗 ${kindCounts.quiz}／複習 ${kindCounts.review}）・ 頁面 ${stats.pages}（題目 ${stats.questions}）`);
	if (course.tags.length > 0) lines.push(`- 標籤：${course.tags.join("、")}`);
	lines.push("");
	lines.push("## 如何匯入", "");
	lines.push(
		"1. 安裝 DSH 學習插件 `dsh-learning`：`dsh plugin --profile <profile> add <插件目錄>`，或在 DSH 的插件頁新增本地目錄。",
		"2. 在 DSH 對話中對代理說「匯入這個課程包」，並給出本目錄或 Zip 的路徑（或本儲存庫的 GitHub 網址）。",
		"3. 或直接呼叫 learning 工具：`action: \"course-import\", data: { \"path\": \"<課程包路徑>\" }`。",
		"",
		"匯入會建立**全新課程**（所有 id 重新生成），不影響任何現有課程與進度。",
		"",
	);
	lines.push("## 教材與授權", "");
	if (manifest.includesReferences) {
		const included = refEntries.filter((entry) => entry.available !== false);
		const missing = refEntries.filter((entry) => entry.available === false);
		if (included.length > 0) {
			lines.push(`本包含 ${included.length} 份參考資料（中繼資料見 \`references/references.json\`）：`, "");
			for (const entry of included) {
				const detail = entry.kind === "file" ? `檔案 \`${entry.file}\`` : entry.kind === "link" ? `連結 ${entry.url}` : "文字";
				const note = entry.note === "" ? "" : `——${entry.note}`;
				lines.push(`- **${entry.title}**（${detail}）${note}`);
			}
			lines.push("");
		}
		if (missing.length > 0) {
			lines.push(`另有 ${missing.length} 份參考資料因來源端無法讀取檔案內容，僅含中繼資料：${missing.map((entry) => entry.title).join("、")}。`, "");
		}
		lines.push(
			"> ⚠️ **授權注意**：上述教材由匯出者隨包附上。使用前、或再散布前，請自行確認有權重新散布——",
			"> 部分教材可能來自非開源平台（購買的課本、授權 PDF、掃描檔等），未授權散布可能涉及授權風險；有疑問時請循正式來源另行取得。",
			"",
		);
	} else {
		lines.push("本包**未含**任何參考資料。課程內容若引用外部教材（課本、講義等），請自行另行取得。", "");
	}
	if (warnings.length > 0) {
		lines.push("## 匯出警告", "");
		for (const warning of warnings) lines.push(`- ${warning}`);
		lines.push("");
	}
	lines.push("---", "", `匯出於 ${new Date(manifest.exportedAt).toISOString()} ・ 封裝格式 \`dsh-course\` v${PACKAGE_VERSION}`, "");
	return lines.join("\n");
}

/** Validate a parsed `course.json` manifest and normalize it for import. Content pages go through the same validators the agent tools use. */
function validateCourseManifest(raw) {
	if (raw === null || typeof raw !== "object") throw new Error("course.json 不是有效對象");
	if (raw.format !== PACKAGE_FORMAT) throw new Error(`不支援的課程包格式：${String(raw.format ?? "(缺少)")}（需要 "${PACKAGE_FORMAT}"）`);
	if (raw.version !== PACKAGE_VERSION) throw new Error(`不支援的課程包版本：${String(raw.version ?? "(缺少)")}（需要 ${PACKAGE_VERSION}）`);
	const course = raw.course;
	if (course === null || typeof course !== "object") throw new Error("course.json 缺少 course 對象");
	const title = requireText(course.title, "課程名稱", MAX_TITLE);
	const description = cleanText(course.description, MAX_DESCRIPTION) ?? "";
	const tags = normalizeTags(course.tags);
	const rawChapters = course.chapters === undefined ? [] : course.chapters;
	if (!Array.isArray(rawChapters)) throw new Error("course.chapters 必須是數組");
	if (rawChapters.length > MAX_PACKAGE_CHAPTERS) throw new Error(`章節過多（上限 ${MAX_PACKAGE_CHAPTERS}）`);
	let levelCount = 0;
	let pageCount = 0;
	const chapters = rawChapters.map((rawChapter, chapterIndex) => {
		if (rawChapter === null || typeof rawChapter !== "object") throw new Error(`第 ${chapterIndex + 1} 章不是對象`);
		const chapterTitle = requireText(rawChapter.title, `第 ${chapterIndex + 1} 章名稱`, MAX_NAME);
		const chapterDescription = cleanText(rawChapter.description, MAX_DESCRIPTION) ?? "";
		const rawLevels = rawChapter.levels === undefined ? [] : rawChapter.levels;
		if (!Array.isArray(rawLevels)) throw new Error(`章節「${chapterTitle}」的 levels 必須是數組`);
		const levels = rawLevels.map((rawLevel, levelIndex) => {
			if (rawLevel === null || typeof rawLevel !== "object") throw new Error(`章節「${chapterTitle}」第 ${levelIndex + 1} 關不是對象`);
			levelCount += 1;
			if (levelCount > MAX_PACKAGE_LEVELS) throw new Error(`關卡過多（上限 ${MAX_PACKAGE_LEVELS}）`);
			const levelTitle = requireText(rawLevel.title, `章節「${chapterTitle}」第 ${levelIndex + 1} 關名稱`, MAX_NAME);
			const kind = ["learn", "quiz", "review"].includes(rawLevel.kind) ? rawLevel.kind : "learn";
			const summary = cleanText(rawLevel.summary, MAX_DESCRIPTION) ?? "";
			const levelTags = normalizeTags(rawLevel.tags);
			let estimatedMinutes = null;
			if (rawLevel.estimatedMinutes !== undefined && rawLevel.estimatedMinutes !== null) {
				const minutes = Math.trunc(Number(rawLevel.estimatedMinutes));
				if (Number.isFinite(minutes) && minutes >= 1 && minutes <= 600) estimatedMinutes = minutes;
			}
			const rawPages = rawLevel.pages === undefined ? [] : rawLevel.pages;
			if (!Array.isArray(rawPages)) throw new Error(`關卡「${levelTitle}」的 pages 必須是數組`);
			const pages = rawPages.map((rawPage, pageIndex) => {
				pageCount += 1;
				if (pageCount > MAX_PACKAGE_PAGES) throw new Error(`頁面過多（上限 ${MAX_PACKAGE_PAGES}）`);
				if (rawPage === null || typeof rawPage !== "object") throw new Error(`關卡「${levelTitle}」第 ${pageIndex + 1} 頁不是對象`);
				const pageTitle = requireText(rawPage.title, `關卡「${levelTitle}」第 ${pageIndex + 1} 頁名稱`, MAX_NAME);
				const pageTags = normalizeTags(rawPage.tags);
				const pageOrder = normalizeOrder(rawPage.order, pageIndex);
				const declaredKind = rawPage.kind === "question" ? "question" : "explain";
				const where = `章節「${chapterTitle}」／關卡「${levelTitle}」／頁面「${pageTitle}」`;
				if (rawPage.question !== undefined && rawPage.question !== null) {
					try { return { title: pageTitle, kind: "question", tags: pageTags, order: pageOrder, question: validateQuestion(rawPage.question) }; }
					catch (error) { throw new Error(`${where}：${String(error?.message ?? error)}`); }
				}
				if (rawPage.explain !== undefined && rawPage.explain !== null) {
					try { return { title: pageTitle, kind: "explain", tags: pageTags, order: pageOrder, explain: validateExplain(rawPage.explain) }; }
					catch (error) { throw new Error(`${where}：${String(error?.message ?? error)}`); }
				}
				return { title: pageTitle, kind: declaredKind, tags: pageTags, order: pageOrder }; // 佔位頁（內容尚未生成）
			});
			return { title: levelTitle, kind, summary, tags: levelTags, estimatedMinutes, order: normalizeOrder(rawLevel.order, levelIndex), pages };
		});
		return { title: chapterTitle, description: chapterDescription, order: normalizeOrder(rawChapter.order, chapterIndex), levels };
	});
	return {
		title, description, tags, chapters,
		includesReferences: raw.includesReferences === true,
		exportedAt: Number.isFinite(Number(raw.exportedAt)) ? Number(raw.exportedAt) : 0,
	};
}

/** Validate a parsed `references/references.json` and normalize entries for import. */
function validatePackageReferences(raw) {
	if (raw === null || typeof raw !== "object" || !Array.isArray(raw.references)) throw new Error("references.json 必須是含 references 數組的對象");
	if (raw.references.length > MAX_PACKAGE_REFERENCES) throw new Error(`參考資料過多（上限 ${MAX_PACKAGE_REFERENCES}）`);
	return raw.references.map((entry, index) => {
		if (entry === null || typeof entry !== "object") throw new Error(`第 ${index + 1} 份參考資料不是對象`);
		const title = requireText(entry.title, `第 ${index + 1} 份參考資料名稱`, MAX_NAME);
		const kind = String(entry.kind ?? "");
		if (!["text", "link", "file"].includes(kind)) throw new Error(`參考資料「${title}」的 kind 必須是 text / link / file`);
		const note = cleanText(entry.note, MAX_DESCRIPTION) ?? "";
		const tags = normalizeTags(entry.tags);
		if (kind === "text") {
			const text = String(entry.text ?? "");
			if (text.trim() === "") throw new Error(`參考資料「${title}」的文字內容不可為空`);
			if (text.length > MAX_REF_TEXT) throw new Error(`參考資料「${title}」的文字內容過大`);
			return { title, kind, text, url: "", note, tags, file: "", available: true };
		}
		if (kind === "link") {
			const url = requireText(entry.url, `參考資料「${title}」連結`, 2000);
			if (!/^https?:\/\//i.test(url)) throw new Error(`參考資料「${title}」連結必須是 http(s) 網址`);
			return { title, kind, text: "", url, note, tags, file: "", available: true };
		}
		const file = cleanText(entry.file, 500) ?? "";
		if (file === "" || file.includes("..") || file.startsWith("/") || file.split("/").some((segment) => segment === "")) {
			throw new Error(`參考資料「${title}」的 file 欄位無效`);
		}
		return { title, kind, text: "", url: "", note, tags, file, available: entry.available !== false };
	});
}

/** Read one file from a package directory; null when missing. Names are fixed constants or validated entry.file values (no `..`). */
async function readPackageDiskFile(dir, name) {
	try {
		const buffer = await readFile(resolve(dir, name));
		return new Uint8Array(buffer);
	} catch { return null; }
}
//#endregion

//#region apply
function apply(ctx) {
	const entryId = ctx.fiber?.entry?.options?.id ?? ENTRY_ID;

	const storageDomain = ctx.get("storageDomain");
	const webServer = ctx.get("webServer");
	const tools = ctx.get("tools");
	const attachments = ctx.get("attachments");

	// ---------------------------------------------------------------- store
	let domain = null;
	let storeError = "";
	let storeReadyResolve;
	const storeReady = new Promise((resolve) => { storeReadyResolve = resolve; });
	let disposed = false;

	ctx.effect(() => {
		void (async () => {
			if (storageDomain === undefined || storageDomain === null) {
				storeError = "storageDomain 服務不存在，學習功能暫停";
				ctx.logger.warn("learning: storageDomain service missing — learning features disabled");
				storeReadyResolve();
				return;
			}
			const openOnce = async () => {
				try {
					return await storageDomain.open(DOMAIN_SPEC);
				} catch (error) {
					// A previous failed activation may have leaked the handle; close the orphan and retry once.
					if (!String(error?.message ?? error).includes("already open")) throw error;
					const orphan = storageDomain.get?.(DOMAIN_SPEC.name);
					if (orphan !== undefined) {
						try { await orphan.close(); } catch { /* the retry surfaces the real cause */ }
					}
					return await storageDomain.open(DOMAIN_SPEC);
				}
			};
			try {
				const opened = await openOnce();
				if (disposed) {
					void opened.close().catch(() => undefined);
					storeReadyResolve();
					return;
				}
				domain = opened;
				ctx.logger.info(`learning: store opened (${opened.table("courses").size} courses, ${opened.table("pages").size} pages, ${opened.table("attempts").size} attempts)`);
			} catch (error) {
				storeError = `學習存儲開啟失敗：${String(error?.message ?? error)}`;
				ctx.logger.warn(`learning: ${storeError}`);
			}
			storeReadyResolve();
		})().catch(() => { /* the resolver above always runs */ });
		return () => {
			disposed = true;
			const current = domain;
			domain = null;
			if (current !== null) void current.close().catch(() => undefined);
		};
	}, `${entryId}: store`);

	// ---------------------------------------------------------------- serialization
	let mutationChain = Promise.resolve();
	function serial(task) {
		const run = mutationChain.then(task, task);
		mutationChain = run.then(() => undefined, () => undefined);
		return run;
	}

	const err = (error) => ({ ok: false, error: String(error?.message ?? error).slice(0, 300) });

	function tables() {
		return {
			courses: domain.table("courses"),
			chapters: domain.table("chapters"),
			levels: domain.table("levels"),
			pages: domain.table("pages"),
			attempts: domain.table("attempts"),
			levelProgress: domain.table("level_progress"),
			profiles: domain.table("profiles"),
			references: domain.table("references"),
		};
	}

	function rowsOf(table) {
		return [...table.entries()].map(([, value]) => value);
	}

	function nextOrder(table, parentId) {
		let max = 0;
		for (const row of rowsOf(table)) {
			if (parentId === null || parentId === undefined || row.courseId === parentId || row.chapterId === parentId || row.levelId === parentId) {
				max = Math.max(max, row.order);
			}
		}
		return max + 10;
	}

	// ---------------------------------------------------------------- attempt aggregation
	/** Scan the attempts table once; per-page latest/solved/wrong counts plus tag and daily rollups. */
	function aggregateAttempts() {
		const { attempts, levels } = tables();
		const byPage = new Map();
		const byLevel = new Map();
		const byCourse = new Map();
		const byTag = new Map();
		const byDay = new Map();
		const levelTagCache = new Map();
		for (const attempt of rowsOf(attempts)) {
			const pageEntry = byPage.get(attempt.pageId);
			if (pageEntry === undefined) byPage.set(attempt.pageId, { latest: attempt, solved: attempt.correct, wrongCount: attempt.correct ? 0 : 1, total: 1 });
			else {
				pageEntry.total += 1;
				if (attempt.correct) pageEntry.solved = true;
				else pageEntry.wrongCount += 1;
				if (attempt.at >= pageEntry.latest.at) pageEntry.latest = attempt;
			}
			const levelEntry = byLevel.get(attempt.levelId) ?? { total: 0, correct: 0 };
			levelEntry.total += 1;
			if (attempt.correct) levelEntry.correct += 1;
			byLevel.set(attempt.levelId, levelEntry);
			const courseEntry = byCourse.get(attempt.courseId) ?? { total: 0, correct: 0 };
			courseEntry.total += 1;
			if (attempt.correct) courseEntry.correct += 1;
			byCourse.set(attempt.courseId, courseEntry);
			let tags = levelTagCache.get(attempt.levelId);
			if (tags === undefined) {
				tags = levels.get(attempt.levelId)?.tags ?? [];
				levelTagCache.set(attempt.levelId, tags);
			}
			for (const tag of tags) {
				const tagEntry = byTag.get(tag) ?? { total: 0, correct: 0, unresolved: 0 };
				tagEntry.total += 1;
				if (attempt.correct) tagEntry.correct += 1;
				byTag.set(tag, tagEntry);
			}
			const day = new Date(attempt.at).toISOString().slice(0, 10);
			byDay.set(day, (byDay.get(day) ?? 0) + 1);
		}
		// unresolved tags: a page whose latest attempt is wrong counts once per its level tags
		for (const [pageId, pageEntry] of byPage.entries()) {
			if (pageEntry.latest.correct) continue;
			const page = tables().pages.get(pageId);
			const level = page === undefined ? undefined : tables().levels.get(page.levelId);
			for (const tag of level?.tags ?? []) {
				const tagEntry = byTag.get(tag);
				if (tagEntry !== undefined) tagEntry.unresolved += 1;
			}
		}
		return { byPage, byLevel, byCourse, byTag, byDay };
	}

	function wrongBook(limit, aggregate) {
		const { pages, levels, chapters, courses } = tables();
		const out = [];
		for (const [pageId, pageEntry] of aggregate.byPage.entries()) {
			if (pageEntry.latest.correct) continue;
			const page = pages.get(pageId);
			if (page === undefined) continue;
			const level = levels.get(page.levelId);
			const chapter = level === undefined ? undefined : chapters.get(level.chapterId);
			const course = chapter === undefined ? undefined : courses.get(chapter.courseId);
			out.push({
				pageId,
				pageTitle: page.title,
				levelId: page.levelId,
				levelTitle: level?.title ?? page.levelId,
				courseId: chapter?.courseId ?? "",
				courseTitle: course?.title ?? "",
				answerSummary: pageEntry.latest.answerSummary,
				wrongCount: pageEntry.wrongCount,
				lastWrongAt: pageEntry.latest.at,
				resolved: false,
			});
			if (out.length >= limit) break;
		}
		out.sort((a, b) => b.lastWrongAt - a.lastWrongAt);
		return out.slice(0, limit);
	}

	// ---------------------------------------------------------------- view builders
	function progressFor(levelId) {
		const { levelProgress } = tables();
		return levelProgress.get(levelId) ?? {
			levelId, completed: false, completedBy: null, completedAt: null, lastVisitedAt: 0, visits: 0,
		};
	}

	function pageMetaView(page, aggregate) {
		const view = { id: page.id, title: page.title, kind: page.kind, ready: pageReady(page), order: page.order, updatedAt: page.updatedAt, tags: page.tags ?? [] };
		if (page.kind === "question") {
			const entry = aggregate.byPage.get(page.id);
			view.solved = entry?.solved ?? false;
			view.wrongCount = entry?.wrongCount ?? 0;
			view.lastCorrect = entry === undefined ? null : entry.latest.correct;
			view.lastAt = entry === undefined ? null : entry.latest.at;
			view.lastAnswerIds = entry?.latest?.answerIds ?? [];
			view.lastAnswerText = entry === undefined ? "" : entry.latest.answerSummary;
		}
		return view;
	}

	function levelMetaView(level, pages, aggregate) {
		const progress = progressFor(level.id);
		const questionPages = pages.filter((page) => page.kind === "question");
		const solvedQuestions = questionPages.filter((page) => aggregate.byPage.get(page.id)?.solved === true).length;
		return {
			id: level.id,
			title: level.title,
			kind: level.kind,
			summary: level.summary,
			tags: level.tags,
			estimatedMinutes: level.estimatedMinutes,
			order: level.order,
			ready: levelReady(level, pages),
			pages: pages.map((page) => pageMetaView(page, aggregate)).sort((a, b) => a.order - b.order),
			completed: progress.completed,
			completedBy: progress.completedBy,
			visits: progress.visits,
			lastVisitedAt: progress.lastVisitedAt,
			questions: { total: questionPages.length, solved: solvedQuestions },
		};
	}

	function courseView(course, aggregate) {
		const { chapters, levels, pages, references } = tables();
		const chapterList = rowsOf(chapters).filter((chapter) => chapter.courseId === course.id).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
		const chaptersView = chapterList.map((chapter) => {
			const levelList = rowsOf(levels).filter((level) => level.chapterId === chapter.id).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
			const levelsView = levelList.map((level) => {
				const pageList = rowsOf(pages).filter((page) => page.levelId === level.id).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
				return levelMetaView(level, pageList, aggregate);
			});
			return {
				id: chapter.id, title: chapter.title, description: chapter.description, order: chapter.order,
				levels: levelsView,
				progress: { levelsTotal: levelsView.length, levelsDone: levelsView.filter((level) => level.completed).length },
			};
		});
		const allLevels = chaptersView.flatMap((chapter) => chapter.levels);
		const allPages = allLevels.flatMap((level) => level.pages);
		const boundReferences = course.referenceIds.filter((id) => references.get(id) !== undefined);
		return {
			id: course.id, title: course.title, description: course.description, tags: course.tags,
			referenceIds: boundReferences, order: course.order, createdAt: course.createdAt, updatedAt: course.updatedAt,
			chapters: chaptersView,
			progress: {
				levelsTotal: allLevels.length,
				levelsDone: allLevels.filter((level) => level.completed).length,
				pagesTotal: allPages.length,
				pagesReady: allPages.filter((page) => page.ready).length,
				questionsTotal: allPages.filter((page) => page.kind === "question").length,
				questionsSolved: allLevels.reduce((sum, level) => sum + level.questions.solved, 0),
			},
		};
	}

	function buildState() {
		const { courses, chapters, levels, pages, attempts, profiles, references } = tables();
		const aggregate = aggregateAttempts();
		const courseList = rowsOf(courses).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
		const profilesView = rowsOf(profiles).map((profile) => ({ id: profile.id, text: profile.text, updatedAt: profile.updatedAt }));
		const referencesView = rowsOf(references)
			.map((reference) => ({
				id: reference.id, title: reference.title, kind: reference.kind,
				url: reference.url, path: reference.path, mime: reference.mime, sizeBytes: reference.sizeBytes,
				note: reference.note, tags: reference.tags,
				textPreview: reference.text === "" ? "" : reference.text.slice(0, 300),
				boundCourses: courseList.filter((course) => course.referenceIds.includes(reference.id)).length,
				createdAt: reference.createdAt, updatedAt: reference.updatedAt,
			}))
			.sort((a, b) => b.updatedAt - a.updatedAt);
		const meta = domain.global.get();
		return {
			courses: courseList.map((course) => courseView(course, aggregate)),
			profiles: profilesView,
			references: referencesView,
			workspaceId: meta.workspaceId ?? null,
			lastCourseId: meta.lastCourseId ?? null,
			viewContext: meta.viewContext ?? null,
			counts: {
				courses: courseList.length,
				chapters: rowsOf(chapters).length,
				levels: rowsOf(levels).length,
				pages: rowsOf(pages).length,
				attempts: rowsOf(attempts).length,
			},
		};
	}

	// ---------------------------------------------------------------- progress helpers
	async function ensureProgress(levelId) {
		const { levelProgress } = tables();
		const current = levelProgress.get(levelId);
		if (current !== undefined) return current;
		const fresh = { levelId, completed: false, completedBy: null, completedAt: null, lastVisitedAt: 0, visits: 0 };
		await levelProgress.put(levelId, fresh);
		return fresh;
	}

	/** Auto-complete only when every question page of the level has a correct attempt and the user has not manually marked it. */
	async function refreshAutoComplete(levelId) {
		const { pages, levels, attempts, levelProgress } = tables();
		const progress = await ensureProgress(levelId);
		if (progress.completedBy === "manual") return;
		const level = levels.get(levelId);
		if (level === undefined) return;
		const questionPages = rowsOf(pages).filter((page) => page.levelId === levelId && page.kind === "question");
		if (questionPages.length === 0) return;
		const solvedPages = new Set();
		for (const attempt of rowsOf(attempts)) {
			if (attempt.levelId === levelId && attempt.correct) solvedPages.add(attempt.pageId);
		}
		const allSolved = questionPages.every((page) => solvedPages.has(page.id));
		if (!allSolved || progress.completed) return;
		await levelProgress.put(levelId, { ...progress, completed: true, completedBy: "auto", completedAt: now() });
	}

	async function cascadeDeleteLevel(levelId) {
		const { pages, levels, attempts, levelProgress } = tables();
		for (const page of rowsOf(pages).filter((entry) => entry.levelId === levelId)) {
			for (const attempt of rowsOf(attempts).filter((entry) => entry.pageId === page.id)) await attempts.delete(attempt.id);
			await pages.delete(page.id);
		}
		for (const attempt of rowsOf(attempts).filter((entry) => entry.levelId === levelId)) await attempts.delete(attempt.id);
		await levelProgress.delete(levelId);
		await levels.delete(levelId);
	}

	/** Read a file-type reference's bytes for export: recorded path first, then the attachment host path. */
	async function readReferenceFile(ref) {
		const candidates = [];
		if (typeof ref.path === "string" && ref.path !== "") candidates.push(ref.path);
		if (attachments !== undefined && attachments !== null && typeof attachments.fileHostPath === "function" && typeof ref.attachment === "string" && ref.attachment !== "") {
			try {
				const hostPath = attachments.fileHostPath(JSON.parse(ref.attachment));
				if (typeof hostPath === "string" && hostPath !== "") candidates.push(hostPath);
			} catch { /* attachment ref unreadable */ }
		}
		for (const candidate of candidates) {
			try {
				const info = await stat(candidate);
				if (!info.isFile()) continue;
				if (info.size > MAX_PACKAGE_FILE) return { tooLarge: true, size: info.size };
				const buffer = await readFile(candidate);
				return { data: new Uint8Array(buffer) };
			} catch { /* try the next candidate */ }
		}
		return null;
	}

	// ---------------------------------------------------------------- operations
	const ops = {
		async state(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				void input;
				const snapshot = buildState();
				return {
					ok: true,
					summary: `學習狀態：${snapshot.counts.courses} 課程、${snapshot.counts.chapters} 章節、${snapshot.counts.levels} 關卡、${snapshot.counts.pages} 頁面、${snapshot.counts.attempts} 次作答`,
					...snapshot,
				};
			});
		},

		async outline(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.courseId ?? input?.id ?? "").trim();
				const { courses } = tables();
				const course = courses.get(id);
				if (course === undefined) return err(`找不到課程 ${id || "(未提供 courseId)"}`);
				const aggregate = aggregateAttempts();
				return { ok: true, summary: `課程大綱：${course.title}`, course: courseView(course, aggregate) };
			});
		},

		async pageGet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.pageId ?? input?.id ?? "").trim();
				const { pages, levels, chapters, courses } = tables();
				const page = pages.get(id);
				if (page === undefined) return err(`找不到頁面 ${id || "(未提供 pageId)"}`);
				const level = levels.get(page.levelId);
				const chapter = level === undefined ? undefined : chapters.get(level.chapterId);
				const course = chapter === undefined ? undefined : courses.get(chapter.courseId);
				return {
					ok: true,
					summary: `頁面「${page.title}」（${course?.title ?? "?"} / ${chapter?.title ?? "?"} / ${level?.title ?? "?"}）`,
					page,
					context: { courseId: course?.id ?? "", chapterId: chapter?.id ?? "", levelId: level?.id ?? "" },
				};
			});
		},

		async referenceGet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { references } = tables();
				const reference = references.get(id);
				if (reference === undefined) return err(`找不到參考資料 ${id || "(未提供 id)"}`);
				return { ok: true, summary: `參考資料「${reference.title}」`, reference };
			});
		},

		async analytics(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const limit = Math.min(200, Math.max(1, Number.isInteger(input?.limit) ? input.limit : 50));
				const courseId = String(input?.courseId ?? "").trim();
				const aggregate = aggregateAttempts();
				const { courses, levels } = tables();
				const dayList = [];
				const today = new Date();
				for (let offset = ACTIVITY_DAYS - 1; offset >= 0; offset -= 1) {
					const day = new Date(today.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
					dayList.push({ day, count: aggregate.byDay.get(day) ?? 0 });
				}
				const tagList = [...aggregate.byTag.entries()]
					.map(([tag, entry]) => ({ tag, total: entry.total, correct: entry.correct, rate: entry.total === 0 ? 0 : entry.correct / entry.total, unresolved: entry.unresolved }))
					.sort((a, b) => a.rate - b.rate || b.total - a.total);
				const courseList = rowsOf(courses)
					.filter((course) => courseId === "" || course.id === courseId)
					.map((course) => {
						const view = courseView(course, aggregate);
						const entry = aggregate.byCourse.get(course.id);
						return {
							id: course.id, title: course.title,
							levelsTotal: view.progress.levelsTotal, levelsDone: view.progress.levelsDone,
							attempts: entry?.total ?? 0, accuracy: entry === undefined || entry.total === 0 ? null : entry.correct / entry.total,
						};
					});
				const levelStats = courseId === ""
					? [...aggregate.byLevel.entries()].map(([levelId, entry]) => ({ levelId, title: levels.get(levelId)?.title ?? levelId, total: entry.total, correct: entry.correct }))
					: (() => {
						const scopedChapterIds = new Set(rowsOf(tables().chapters).filter((chapter) => chapter.courseId === courseId).map((chapter) => chapter.id));
						return rowsOf(levels)
							.filter((level) => scopedChapterIds.has(level.chapterId))
							.map((level) => {
								const entry = aggregate.byLevel.get(level.id);
								return { levelId: level.id, title: level.title, total: entry?.total ?? 0, correct: entry?.correct ?? 0 };
							});
					})();
				return {
					ok: true,
					summary: `分析：${tagList.length} 個標籤、錯題 ${wrongBook(limit, aggregate).length} 筆（上限 ${limit}）`,
					tags: tagList,
					courses: courseList,
					levels: levelStats,
					wrongBook: wrongBook(limit, aggregate),
					activity: dayList,
					totals: {
						attempts: rowsOf(tables().attempts).length,
						correct: rowsOf(tables().attempts).filter((attempt) => attempt.correct).length,
					},
				};
			});
		},

		async context() {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const meta = domain.global.get();
				const view = meta.viewContext ?? null;
				return {
					ok: true,
					summary: view === null ? "使用者目前沒有開啟學習頁面" : `使用者正在瀏覽：${JSON.stringify(view)}`,
					viewContext: view,
					ageMs: view === null ? null : now() - view.at,
				};
			});
		},

		async profileGet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const { profiles } = tables();
				const scope = input?.id === undefined || input?.id === null || input?.id === "" ? null : String(input.id);
				const list = rowsOf(profiles).filter((profile) => scope === null || profile.id === scope);
				return { ok: true, summary: `學習者說明 ${list.length} 份`, profiles: list.map((profile) => ({ id: profile.id, text: profile.text, updatedAt: profile.updatedAt })) };
			});
		},

		async profileSet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = requireText(input?.id, "scope id", 200);
				if (id !== "global" && !id.startsWith("course:")) throw new Error("scope id 必須是 global 或 course:<課程id>");
				if (id.startsWith("course:")) {
					const courseId = id.slice("course:".length);
					const { courses } = tables();
					if (courses.get(courseId) === undefined) throw new Error(`找不到課程 ${courseId}`);
				}
				const text = String(input?.text ?? "").trim().slice(0, MAX_PROFILE_TEXT);
				const { profiles } = tables();
				const record = { id, text, updatedAt: now() };
				await profiles.put(id, record);
				return { ok: true, summary: `已更新學習者說明（${id === "global" ? "全域" : `課程 ${id.slice(7)}`}，${text.length} 字元）`, profile: record };
			});
		},

		async courseAdd(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const title = requireText(input?.title, "課程名稱", MAX_TITLE);
				const description = cleanText(input?.description, MAX_DESCRIPTION) ?? "";
				const tags = normalizeTags(input?.tags);
				const referenceIds = normalizeIdList(input?.referenceIds, "referenceIds");
				const { courses, references } = tables();
				for (const id of referenceIds) {
					if (references.get(id) === undefined) throw new Error(`找不到參考資料 ${id}`);
				}
				const course = {
					id: shortId(), title, description, tags, referenceIds,
					order: nextOrder(courses, null), createdAt: now(), updatedAt: now(),
				};
				await courses.put(course.id, course);
				return { ok: true, summary: `已建立課程「${title}」（id ${course.id}）— 接著建立章節與關卡大綱，再逐頁生成內容`, course: { id: course.id, title: course.title } };
			});
		},

		async courseUpdate(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { courses, references } = tables();
				const course = courses.get(id);
				if (course === undefined) return err(`找不到課程 ${id || "(未提供 id)"}`);
				const next = { ...course };
				if (input?.title !== undefined && input?.title !== null) next.title = requireText(input.title, "課程名稱", MAX_TITLE);
				if (input?.description !== undefined && input?.description !== null) next.description = cleanText(input.description, MAX_DESCRIPTION) ?? "";
				if (input?.tags !== undefined && input?.tags !== null) next.tags = normalizeTags(input.tags);
				if (input?.order !== undefined && input?.order !== null) {
					const order = Number(input.order);
					if (!Number.isFinite(order)) throw new Error("order 必須是數字");
					next.order = order;
				}
				if (input?.referenceSet !== undefined && input?.referenceSet !== null) {
					next.referenceIds = normalizeIdList(input.referenceSet, "referenceSet");
					for (const refId of next.referenceIds) {
						if (references.get(refId) === undefined) throw new Error(`找不到參考資料 ${refId}`);
					}
				}
				next.updatedAt = now();
				await courses.put(next.id, next);
				return { ok: true, summary: `已更新課程「${next.title}」`, course: { id: next.id, title: next.title } };
			});
		},

		async courseDelete(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { courses, chapters, levels } = tables();
				const course = courses.get(id);
				if (course === undefined) return err(`找不到課程 ${id || "(未提供 id)"}`);
				const chapterIds = rowsOf(chapters).filter((chapter) => chapter.courseId === id).map((chapter) => chapter.id);
				const levelIds = rowsOf(levels).filter((level) => chapterIds.includes(level.chapterId)).map((level) => level.id);
				for (const levelId of levelIds) await cascadeDeleteLevel(levelId);
				for (const chapterId of chapterIds) await tables().chapters.delete(chapterId);
				await courses.delete(id);
				const meta = domain.global.get();
				const patch = { ...meta };
				if (patch.lastCourseId === id) delete patch.lastCourseId;
				if (patch.viewContext !== undefined && (patch.viewContext.courseId === id || levelIds.includes(patch.viewContext.levelId ?? ""))) {
					delete patch.viewContext;
				}
				await domain.global.set(patch);
				return { ok: true, summary: `已刪除課程「${course.title}」（連同 ${chapterIds.length} 章節、${levelIds.length} 關卡；參考資料保留）` };
			});
		},

		async chapterAdd(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const courseId = String(input?.courseId ?? "").trim();
				const title = requireText(input?.title, "章節名稱", MAX_NAME);
				const { courses, chapters } = tables();
				if (courses.get(courseId) === undefined) return err(`找不到課程 ${courseId || "(未提供 courseId)"}`);
				const chapter = {
					id: shortId(), courseId, title,
					description: cleanText(input?.description, MAX_DESCRIPTION) ?? "",
					order: Number.isFinite(Number(input?.order)) ? Number(input.order) : nextOrder(chapters, courseId),
					createdAt: now(), updatedAt: now(),
				};
				await chapters.put(chapter.id, chapter);
				const course = courses.get(courseId);
				return { ok: true, summary: `已在課程「${course.title}」新增章節「${title}」（id ${chapter.id}）`, chapter: { id: chapter.id, title: chapter.title } };
			});
		},

		async chapterUpdate(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { chapters } = tables();
				const chapter = chapters.get(id);
				if (chapter === undefined) return err(`找不到章節 ${id || "(未提供 id)"}`);
				const next = { ...chapter };
				if (input?.title !== undefined && input?.title !== null) next.title = requireText(input.title, "章節名稱", MAX_NAME);
				if (input?.description !== undefined && input?.description !== null) next.description = cleanText(input.description, MAX_DESCRIPTION) ?? "";
				if (input?.order !== undefined && input?.order !== null) {
					const order = Number(input.order);
					if (!Number.isFinite(order)) throw new Error("order 必須是數字");
					next.order = order;
				}
				next.updatedAt = now();
				await chapters.put(next.id, next);
				return { ok: true, summary: `已更新章節「${next.title}」`, chapter: { id: next.id, title: next.title } };
			});
		},

		async chapterDelete(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { chapters, levels } = tables();
				const chapter = chapters.get(id);
				if (chapter === undefined) return err(`找不到章節 ${id || "(未提供 id)"}`);
				const levelIds = rowsOf(levels).filter((level) => level.chapterId === id).map((level) => level.id);
				for (const levelId of levelIds) await cascadeDeleteLevel(levelId);
				await chapters.delete(id);
				return { ok: true, summary: `已刪除章節「${chapter.title}」（連同 ${levelIds.length} 關卡）` };
			});
		},

		async levelAdd(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const chapterId = String(input?.chapterId ?? "").trim();
				const title = requireText(input?.title, "關卡名稱", MAX_NAME);
				const kind = String(input?.kind ?? "");
				if (!["learn", "quiz", "review"].includes(kind)) throw new Error("level.kind 必須是 learn / quiz / review");
				const { chapters, levels } = tables();
				if (chapters.get(chapterId) === undefined) return err(`找不到章節 ${chapterId || "(未提供 chapterId)"}`);
				const estimated = input?.estimatedMinutes === undefined || input?.estimatedMinutes === null || input?.estimatedMinutes === "" ? null : Number(input.estimatedMinutes);
				if (estimated !== null && (!Number.isInteger(estimated) || estimated < 1 || estimated > 600)) throw new Error("estimatedMinutes 必須是 1–600 的整數");
				const level = {
					id: shortId(), chapterId, title, kind,
					summary: cleanText(input?.summary, 300) ?? "",
					tags: normalizeTags(input?.tags),
					estimatedMinutes: estimated,
					order: Number.isFinite(Number(input?.order)) ? Number(input.order) : nextOrder(levels, chapterId),
					createdAt: now(), updatedAt: now(),
				};
				await levels.put(level.id, level);
				return { ok: true, summary: `已新增關卡「${title}」（${kind}，id ${level.id}）`, level: { id: level.id, title: level.title, kind } };
			});
		},

		async levelUpdate(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { levels } = tables();
				const level = levels.get(id);
				if (level === undefined) return err(`找不到關卡 ${id || "(未提供 id)"}`);
				const next = { ...level };
				if (input?.title !== undefined && input?.title !== null) next.title = requireText(input.title, "關卡名稱", MAX_NAME);
				if (input?.kind !== undefined && input?.kind !== null) {
					if (!["learn", "quiz", "review"].includes(input.kind)) throw new Error("level.kind 必須是 learn / quiz / review");
					next.kind = input.kind;
				}
				if (input?.summary !== undefined && input?.summary !== null) next.summary = cleanText(input.summary, 300) ?? "";
				if (input?.tags !== undefined && input?.tags !== null) next.tags = normalizeTags(input.tags);
				if (input?.estimatedMinutes !== undefined) {
					const estimated = input.estimatedMinutes === null || input.estimatedMinutes === "" ? null : Number(input.estimatedMinutes);
					if (estimated !== null && (!Number.isInteger(estimated) || estimated < 1 || estimated > 600)) throw new Error("estimatedMinutes 必須是 1–600 的整數或 null");
					next.estimatedMinutes = estimated;
				}
				if (input?.order !== undefined && input?.order !== null) {
					const order = Number(input.order);
					if (!Number.isFinite(order)) throw new Error("order 必須是數字");
					next.order = order;
				}
				next.updatedAt = now();
				await levels.put(next.id, next);
				return { ok: true, summary: `已更新關卡「${next.title}」`, level: { id: next.id, title: next.title, kind: next.kind } };
			});
		},

		async levelDelete(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { levels } = tables();
				const level = levels.get(id);
				if (level === undefined) return err(`找不到關卡 ${id || "(未提供 id)"}`);
				await cascadeDeleteLevel(id);
				return { ok: true, summary: `已刪除關卡「${level.title}」` };
			});
		},

		async pageAdd(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const levelId = String(input?.levelId ?? "").trim();
				const title = requireText(input?.title, "頁面標題", MAX_NAME);
				const { levels, pages } = tables();
				if (levels.get(levelId) === undefined) return err(`找不到關卡 ${levelId || "(未提供 levelId)"}`);
				let explain;
				let question;
				let kind = String(input?.kind ?? "");
				if (input?.explain !== undefined && input?.explain !== null) {
					explain = validateExplain(input.explain);
					question = undefined;
					kind = "explain";
				} else if (input?.question !== undefined && input?.question !== null) {
					question = validateQuestion(input.question);
					explain = undefined;
					kind = "question";
				} else if (!["explain", "question"].includes(kind)) {
					throw new Error("page 需要 kind（explain / question）或直接的 explain / question 內容");
				}
				const page = {
					id: shortId(), levelId, title, kind,
					tags: normalizeTags(input?.tags).slice(0, 8),
					order: Number.isFinite(Number(input?.order)) ? Number(input.order) : nextOrder(pages, levelId),
					...(explain === undefined ? {} : { explain }),
					...(question === undefined ? {} : { question }),
					createdAt: now(), updatedAt: now(),
				};
				await pages.put(page.id, page);
				const ready = pageReady(page);
				return {
					ok: true,
					summary: `已新增頁面「${title}」（${kind}${ready ? "" : "，待生成內容"}，id ${page.id}）`,
					page: { id: page.id, title: page.title, kind, ready },
				};
			});
		},

		async pageUpdate(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { pages } = tables();
				const page = pages.get(id);
				if (page === undefined) return err(`找不到頁面 ${id || "(未提供 id)"}`);
				const next = { ...page };
				if (input?.title !== undefined && input?.title !== null) next.title = requireText(input.title, "頁面標題", MAX_NAME);
				if (input?.tags !== undefined && input?.tags !== null) next.tags = normalizeTags(input.tags).slice(0, 8);
				if (input?.order !== undefined && input?.order !== null) {
					const order = Number(input.order);
					if (!Number.isFinite(order)) throw new Error("order 必須是數字");
					next.order = order;
				}
				if (input?.explain !== undefined && input?.explain !== null) {
					next.explain = validateExplain(input.explain);
					delete next.question;
					next.kind = "explain";
				}
				if (input?.question !== undefined && input?.question !== null) {
					next.question = validateQuestion(input.question);
					delete next.explain;
					next.kind = "question";
				}
				if (input?.kind !== undefined && input?.kind !== null && input.explain === undefined && input.question === undefined) {
					if (!["explain", "question"].includes(input.kind)) throw new Error("page.kind 必須是 explain / question");
					next.kind = input.kind;
				}
				next.updatedAt = now();
				await pages.put(next.id, next);
				const ready = pageReady(next);
				return {
					ok: true,
					summary: `已更新頁面「${next.title}」（${next.kind}${ready ? "" : "，待生成內容"}）`,
					page: { id: next.id, title: next.title, kind: next.kind, ready },
				};
			});
		},

		async pageDelete(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { pages, attempts } = tables();
				const page = pages.get(id);
				if (page === undefined) return err(`找不到頁面 ${id || "(未提供 id)"}`);
				for (const attempt of rowsOf(attempts).filter((entry) => entry.pageId === id)) await attempts.delete(attempt.id);
				await pages.delete(id);
				return { ok: true, summary: `已刪除頁面「${page.title}」` };
			});
		},

		async levelCompleteSet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const levelId = String(input?.levelId ?? input?.id ?? "").trim();
				const { levels, levelProgress } = tables();
				if (levels.get(levelId) === undefined) return err(`找不到關卡 ${levelId || "(未提供 levelId)"}`);
				const completed = input?.completed === true;
				const progress = await ensureProgress(levelId);
				const next = {
					...progress,
					completed,
					completedBy: completed ? "manual" : null,
					completedAt: completed ? now() : null,
				};
				await levelProgress.put(levelId, next);
				const level = levels.get(levelId);
				return { ok: true, summary: completed ? `已手動標記關卡「${level.title}」完成` : `已取消關卡「${level.title}」的完成標記` };
			});
		},

		async attemptRecord(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const pageId = String(input?.pageId ?? input?.id ?? "").trim();
				const { pages, levels, chapters, courses, attempts } = tables();
				const page = pages.get(pageId);
				if (page === undefined) return err(`找不到頁面 ${pageId || "(未提供 pageId)"}`);
				const level = levels.get(page.levelId);
				const chapter = level === undefined ? undefined : chapters.get(level.chapterId);
				const course = chapter === undefined ? undefined : courses.get(chapter.courseId);
				const correct = input?.correct === true;
				const via = input?.via === "agent" ? "agent" : "local";
				const answerSummary = String(input?.answerSummary ?? "").trim().slice(0, MAX_ANSWER_SUMMARY);
				const answerIds = normalizeIdList(input?.answerIds, "answerIds").slice(0, 12);
				const attempt = {
					id: `${now().toString(36)}-${shortId()}`,
					pageId, levelId: page.levelId, courseId: chapter?.courseId ?? "",
					correct, answerSummary, answerIds, via, at: now(),
				};
				await attempts.put(attempt.id, attempt);
				await refreshAutoComplete(page.levelId);
				return {
					ok: true,
					summary: `已記錄作答（${correct ? "正確" : "錯誤"}${via === "agent" ? "，代理判定" : ""}）：課程「${course?.title ?? "?"}」關卡「${level?.title ?? "?"}」頁面「${page.title}」`,
					attempt: { id: attempt.id, correct, at: attempt.at },
				};
			});
		},

		async attemptClear(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const pageId = String(input?.pageId ?? input?.id ?? "").trim();
				const { pages, attempts, levelProgress } = tables();
				const page = pages.get(pageId);
				if (page === undefined) return err(`找不到頁面 ${pageId || "(未提供 pageId)"}`);
				for (const attempt of rowsOf(attempts).filter((entry) => entry.pageId === pageId)) {
					await attempts.delete(attempt.id);
				}
				// A revoked auto-complete must not linger when the cleared page was the last solved one.
				const progress = levelProgress.get(page.levelId);
				if (progress !== undefined && progress.completed && progress.completedBy === "auto") {
					const questionPages = rowsOf(pages).filter((entry) => entry.levelId === page.levelId && entry.kind === "question");
					const solved = new Set(rowsOf(attempts).filter((entry) => entry.levelId === page.levelId && entry.correct).map((entry) => entry.pageId));
					if (!questionPages.every((entry) => solved.has(entry.id))) {
						await levelProgress.put(page.levelId, { ...progress, completed: false, completedBy: null, completedAt: null });
					}
				}
				return { ok: true, summary: `已清除頁面「${page.title}」的作答記錄（錯題本同步移除）` };
			});
		},

		async referenceAdd(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const title = requireText(input?.title, "參考資料名稱", MAX_NAME);
				const kind = String(input?.kind ?? "");
				if (!["text", "link", "file"].includes(kind)) throw new Error("reference.kind 必須是 text / link / file");
				const note = cleanText(input?.note, MAX_DESCRIPTION) ?? "";
				const tags = normalizeTags(input?.tags);
				const { references } = tables();
				const record = {
					id: shortId(), title, kind,
					text: "", url: "", path: "", attachment: "", mime: "", sizeBytes: 0,
					note, tags, createdAt: now(), updatedAt: now(),
				};
				if (kind === "text") {
					const text = String(input?.text ?? "");
					if (text.trim() === "") throw new Error("text 參考內容不可為空");
					if (text.length > MAX_REF_TEXT) throw new Error(`參考內容過大（上限 ${MAX_REF_TEXT} 字元）`);
					record.text = text;
					record.sizeBytes = text.length;
				} else if (kind === "link") {
					const url = requireText(input?.url, "連結", 2000);
					if (!/^https?:\/\//i.test(url)) throw new Error("link 參考必須是 http(s) 網址");
					record.url = url;
				} else {
					const path = requireText(input?.path, "檔案路徑", 2000);
					record.path = path;
					try {
						const info = await stat(path);
						record.sizeBytes = info.size;
						record.mime = mimeFromExt(extname(path));
						if (info.size <= MAX_REF_TEXT) {
							const buffer = await readFile(path);
							const decoded = buffer.toString("utf8");
							if (!decoded.includes("\u0000")) record.text = decoded;
						}
					} catch { /* the path stays recorded even when the file cannot be read yet */ }
				}
				await references.put(record.id, record);
				return { ok: true, summary: `已新增參考資料「${title}」（${kind}，id ${record.id}）`, reference: { id: record.id, title: record.title, kind: record.kind } };
			});
		},

		async referenceUpdate(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { references } = tables();
				const reference = references.get(id);
				if (reference === undefined) return err(`找不到參考資料 ${id || "(未提供 id)"}`);
				const next = { ...reference };
				if (input?.title !== undefined && input?.title !== null) next.title = requireText(input.title, "參考資料名稱", MAX_NAME);
				if (input?.text !== undefined && input?.text !== null) {
					const text = String(input.text);
					if (text.length > MAX_REF_TEXT) throw new Error(`參考內容過大（上限 ${MAX_REF_TEXT} 字元）`);
					next.text = text;
				}
				if (input?.url !== undefined && input?.url !== null) {
					const url = String(input.url).trim();
					if (url !== "" && !/^https?:\/\//i.test(url)) throw new Error("link 參考必須是 http(s) 網址");
					next.url = url;
				}
				if (input?.note !== undefined && input?.note !== null) next.note = cleanText(input.note, MAX_DESCRIPTION) ?? "";
				if (input?.tags !== undefined && input?.tags !== null) next.tags = normalizeTags(input.tags);
				next.updatedAt = now();
				await references.put(next.id, next);
				return { ok: true, summary: `已更新參考資料「${next.title}」`, reference: { id: next.id, title: next.title, kind: next.kind } };
			});
		},

		async referenceDelete(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.id ?? "").trim();
				const { references, courses } = tables();
				const reference = references.get(id);
				if (reference === undefined) return err(`找不到參考資料 ${id || "(未提供 id)"}`);
				for (const course of rowsOf(courses)) {
					if (course.referenceIds.includes(id)) {
						await courses.put(course.id, { ...course, referenceIds: course.referenceIds.filter((entry) => entry !== id), updatedAt: now() });
					}
				}
				await references.delete(id);
				return { ok: true, summary: `已刪除參考資料「${reference.title}」（並解除所有課程綁定）` };
			});
		},

		async referenceUpload(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const title = requireText(input?.title, "參考資料名稱", MAX_NAME);
				const dataUrl = String(input?.dataUrl ?? "");
				const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
				if (match === null) throw new Error("dataUrl 格式無效");
				const mime = String(match[1] ?? input?.mime ?? "").trim();
				const isBase64 = match[2] === ";base64";
				const buffer = isBase64 ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]), "utf8");
				if (buffer.length === 0) throw new Error("上傳內容不可為空");
				if (buffer.length > MAX_REF_BINARY) throw new Error(`檔案過大（上限 ${MAX_REF_BINARY / 1024 / 1024}MB）`);
				const name = cleanText(input?.name, 200) ?? "upload";
				const { references } = tables();
				const record = {
					id: shortId(), title, kind: "file",
					text: "", url: "", path: "", attachment: "",
					mime: mime || mimeFromExt(extname(name)), sizeBytes: buffer.length,
					note: cleanText(input?.note, MAX_DESCRIPTION) ?? "",
					tags: normalizeTags(input?.tags), createdAt: now(), updatedAt: now(),
				};
				const textLike = mime.startsWith("text/") || ["md", "txt", "csv", "json", "yaml", "yml", "tex", "py", "js", "ts"].includes(extname(name).slice(1).toLowerCase());
				if (textLike && buffer.length <= MAX_REF_TEXT) {
					const decoded = buffer.toString("utf8");
					if (!decoded.includes("\u0000")) {
						record.kind = "text";
						record.text = decoded;
						record.sizeBytes = decoded.length;
						await references.put(record.id, record);
						return { ok: true, summary: `已上傳參考資料「${title}」（文字，${buffer.length} 字節）`, reference: { id: record.id, title: record.title, kind: record.kind } };
					}
				}
				if (attachments === undefined || attachments === null || typeof attachments.admitEncodedFile !== "function") {
					throw new Error("attachments 服務不可用，無法保存二進位檔案；請改用文字/連結，或請代理以 reference-add 的路徑方式新增");
				}
				try {
					const ref = await attachments.admitEncodedFile({ data: buffer.toString("base64"), name });
					record.attachment = JSON.stringify(ref);
					const hostPath = attachments.fileHostPath?.(ref);
					if (typeof hostPath === "string" && hostPath !== "") record.path = hostPath;
				} catch (error) {
					throw new Error(`二進位檔案保存失敗：${String(error?.message ?? error)}`);
				}
				await references.put(record.id, record);
				return { ok: true, summary: `已上傳參考資料「${title}」（檔案 ${buffer.length} 字節${record.path === "" ? "，僅 attachment 引用" : `，路徑 ${record.path}`}）`, reference: { id: record.id, title: record.title, kind: record.kind } };
			});
		},

		async courseExport(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				if (input?.withReferences === undefined || input?.withReferences === null) {
					throw new Error("匯出前必須先決定是否連教材（參考資料）一起匯出：請先詢問使用者——部分教材可能來自非開源平台，重新散布可能涉及授權。取得使用者決定後，以 withReferences: true 或 false 再呼叫。");
				}
				const withReferences = input.withReferences === true;
				const target = input?.target === "dir" ? "dir" : "zip";
				const destDir = String(input?.path ?? "").trim();
				if (destDir === "" || !isAbsolute(destDir)) throw new Error("匯出目的地 path 必須是絕對目錄路徑");
				const courseId = String(input?.courseId ?? input?.id ?? "").trim();
				const { courses, chapters, levels, pages, references } = tables();
				const course = courses.get(courseId);
				if (course === undefined) return err(`找不到課程 ${courseId || "(未提供 courseId)"}`);
				const courseChapters = rowsOf(chapters).filter((chapter) => chapter.courseId === courseId).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
				const chapterIdSet = new Set(courseChapters.map((chapter) => chapter.id));
				const courseLevels = rowsOf(levels).filter((level) => chapterIdSet.has(level.chapterId));
				const levelIdSet = new Set(courseLevels.map((level) => level.id));
				const coursePages = rowsOf(pages).filter((page) => levelIdSet.has(page.levelId));
				const courseReferences = course.referenceIds.map((id) => references.get(id)).filter((ref) => ref !== undefined);
				const referenceFiles = new Map();
				if (withReferences) {
					for (const ref of courseReferences) {
						if (ref.kind !== "file") continue;
						const result = await readReferenceFile(ref);
						if (result === null || result.tooLarge === true) referenceFiles.set(ref.id, null);
						else referenceFiles.set(ref.id, { name: ref.path !== "" ? basename(ref.path) : ref.title, data: result.data });
					}
				}
				const pkg = buildCoursePackage(course, { chapters: courseChapters, levels: courseLevels, pages: coursePages, references: courseReferences }, { withReferences, exportedAt: now(), referenceFiles });
				const warnings = [...pkg.warnings];
				if (withReferences) {
					for (const ref of courseReferences) {
						if (ref.kind === "file" && referenceFiles.get(ref.id) === null) {
							warnings.push(`參考資料「${ref.title}」的檔案內容無法讀取或超過大小上限（${formatBytes(MAX_PACKAGE_FILE)}），僅匯出中繼資料`);
						}
					}
				}
				const slug = courseSlug(cleanText(input?.slug, 80) ?? course.title);
				let outPath;
				if (target === "zip") {
					const fileName = safeFileName(cleanText(input?.fileName, 200) ?? `${slug}.zip`);
					outPath = resolve(destDir, fileName.toLowerCase().endsWith(".zip") ? fileName : `${fileName}.zip`);
					await mkdir(destDir, { recursive: true });
					await writeFile(outPath, zipCreate(pkg.files));
				} else {
					outPath = resolve(destDir, slug);
					let existing = [];
					try { existing = await readdir(outPath); } catch (error) { if (error?.code !== "ENOENT") throw error; }
					if (existing.length > 0) throw new Error(`匯出目的地目錄已存在且非空：${outPath}（請換一個 path 或先移除）`);
					for (const file of pkg.files) {
						const targetPath = resolve(outPath, file.name);
						await mkdir(dirname(targetPath), { recursive: true });
						await writeFile(targetPath, file.data);
					}
				}
				const bytes = target === "zip" ? (await stat(outPath)).size : pkg.files.reduce((sum, file) => sum + file.data.length, 0);
				return {
					ok: true,
					summary: `已匯出課程「${course.title}」為 ${target === "zip" ? "Zip" : "目錄"}（${formatBytes(bytes)}${withReferences ? `，含 ${pkg.stats.references} 份教材` : "，未含教材"}）→ ${outPath}（進度與答題紀錄未匯出）${warnings.length > 0 ? `；${warnings.length} 則警告` : ""}`,
					course: { id: course.id, title: course.title },
					package: { path: outPath, format: target, bytes, includesReferences: withReferences, stats: pkg.stats, warnings },
				};
			});
		},

		async courseImport(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const sourcePath = String(input?.path ?? "").trim();
				if (sourcePath === "") throw new Error("匯入需要來源 path（Zip 檔或含 course.json 的目錄）");
				if (!isAbsolute(sourcePath)) throw new Error(`匯入來源 path 必須是絕對路徑：${sourcePath}`);
				let sourceInfo;
				try { sourceInfo = await stat(sourcePath); } catch { throw new Error(`匯入來源不存在：${sourcePath}`); }
				const fileMap = new Map();
				if (sourceInfo.isDirectory()) {
					const manifestBytes = await readPackageDiskFile(sourcePath, "course.json");
					if (manifestBytes === null) throw new Error(`不是課程包：${sourcePath} 缺少 course.json`);
					fileMap.set("course.json", manifestBytes);
					const refsBytes = await readPackageDiskFile(sourcePath, "references/references.json");
					if (refsBytes !== null) fileMap.set("references/references.json", refsBytes);
				} else {
					const zipBuffer = await readFile(sourcePath);
					if (zipBuffer.length > MAX_PACKAGE_ZIP_FILE) throw new Error(`Zip 檔過大（上限 ${formatBytes(MAX_PACKAGE_ZIP_FILE)}）`);
					for (const entry of zipParse(zipBuffer)) fileMap.set(entry.name, entry.data);
					if (!fileMap.has("course.json")) throw new Error("不是課程包：Zip 中找不到 course.json");
				}
				let manifest;
				try { manifest = validateCourseManifest(JSON.parse(Buffer.from(fileMap.get("course.json")).toString("utf8"))); }
				catch (error) { throw new Error(`course.json 驗證失敗：${String(error?.message ?? error)}`); }
				let packageReferences = [];
				if (fileMap.has("references/references.json")) {
					try { packageReferences = validatePackageReferences(JSON.parse(Buffer.from(fileMap.get("references/references.json")).toString("utf8"))); }
					catch (error) { throw new Error(`references.json 驗證失敗：${String(error?.message ?? error)}`); }
				}
				const readPackageFile = async (name) => {
					const cached = fileMap.get(name);
					if (cached !== undefined) return cached;
					if (sourceInfo.isDirectory()) return readPackageDiskFile(sourcePath, name);
					return null;
				};
				const { courses, chapters, levels, pages, references } = tables();
				const title = cleanText(input?.title, MAX_TITLE) ?? manifest.title;
				const course = {
					id: shortId(), title, description: manifest.description, tags: manifest.tags,
					referenceIds: [], order: nextOrder(courses, null), createdAt: now(), updatedAt: now(),
				};
				await courses.put(course.id, course);
				const stats = { chapters: 0, levels: 0, pages: 0, questions: 0, references: 0 };
				const warnings = [];
				for (const chapterSpec of manifest.chapters) {
					const chapter = { id: shortId(), courseId: course.id, title: chapterSpec.title, description: chapterSpec.description, order: chapterSpec.order, createdAt: now(), updatedAt: now() };
					await chapters.put(chapter.id, chapter);
					stats.chapters += 1;
					for (const levelSpec of chapterSpec.levels) {
						const level = { id: shortId(), chapterId: chapter.id, title: levelSpec.title, kind: levelSpec.kind, summary: levelSpec.summary, tags: levelSpec.tags, estimatedMinutes: levelSpec.estimatedMinutes, order: levelSpec.order, createdAt: now(), updatedAt: now() };
						await levels.put(level.id, level);
						stats.levels += 1;
						for (const pageSpec of levelSpec.pages) {
							const page = { id: shortId(), levelId: level.id, title: pageSpec.title, kind: pageSpec.kind, tags: pageSpec.tags, order: pageSpec.order, createdAt: now(), updatedAt: now() };
							if (pageSpec.question !== undefined) { page.question = pageSpec.question; stats.questions += 1; }
							else if (pageSpec.explain !== undefined) page.explain = pageSpec.explain;
							await pages.put(page.id, page);
							stats.pages += 1;
						}
					}
				}
				const importedReferenceIds = [];
				for (const entry of packageReferences) {
					try {
						const record = {
							id: shortId(), title: entry.title, kind: entry.kind,
							text: entry.text, url: entry.url, path: "", attachment: "",
							mime: "", sizeBytes: 0, note: entry.note, tags: entry.tags,
							createdAt: now(), updatedAt: now(),
						};
						if (entry.kind === "text") record.sizeBytes = entry.text.length;
						if (entry.kind === "file") {
							if (!entry.available || entry.file === "") {
								warnings.push(`參考資料「${entry.title}」：來源包未含檔案內容，僅匯入中繼資料`);
							} else {
								const bytes = await readPackageFile(`references/${entry.file}`);
								if (bytes === null) {
									warnings.push(`參考資料「${entry.title}」：來源包中找不到檔案 ${entry.file}`);
								} else if (attachments !== undefined && attachments !== null && typeof attachments.saveFile === "function") {
									const ref = await attachments.saveFile({ data: bytes, name: basename(entry.file) });
									record.attachment = JSON.stringify(ref);
									record.sizeBytes = bytes.length;
									record.mime = mimeFromExt(extname(entry.file));
									const hostPath = attachments.fileHostPath?.(ref);
									if (typeof hostPath === "string" && hostPath !== "") record.path = hostPath;
								} else {
									const stagingRoot = typeof input?.workingDirectory === "string" && input.workingDirectory !== "" ? input.workingDirectory : null;
									if (stagingRoot === null) throw new Error("attachments 服務不可用，無法保存檔案型參考資料");
									const stagingDir = resolve(stagingRoot, "learning-imports", `${courseSlug(title)}-${course.id}`);
									const stagingPath = resolve(stagingDir, safeFileName(entry.file));
									await mkdir(stagingDir, { recursive: true });
									await writeFile(stagingPath, bytes);
									record.path = stagingPath;
									record.sizeBytes = bytes.length;
									record.mime = mimeFromExt(extname(entry.file));
									warnings.push(`參考資料「${entry.title}」：attachments 服務不可用，檔案已复制到 ${stagingPath}`);
								}
							}
						}
						await references.put(record.id, record);
						importedReferenceIds.push(record.id);
						stats.references += 1;
					} catch (error) {
						warnings.push(`參考資料「${entry.title}」匯入失敗：${String(error?.message ?? error)}`);
					}
				}
				if (importedReferenceIds.length > 0) {
					course.referenceIds = importedReferenceIds;
					await courses.put(course.id, course);
				}
				return {
					ok: true,
					summary: `已匯入課程「${title}」（${stats.chapters} 章節／${stats.levels} 關卡／${stats.pages} 頁／${stats.questions} 題${packageReferences.length > 0 ? `／${importedReferenceIds.length} 份教材` : ""}）— 進度與答題紀錄從零開始${warnings.length > 0 ? `；${warnings.length} 則警告` : ""}`,
					course: { id: course.id, title },
					stats,
					warnings,
				};
			});
		},

		async workspaceSet(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const meta = domain.global.get();
				const raw = input?.workspaceId === undefined || input?.workspaceId === null ? "" : String(input.workspaceId).trim();
				if (raw.length > 200) throw new Error("workspaceId 過長");
				const patch = { ...meta };
				if (raw === "") delete patch.workspaceId;
				else patch.workspaceId = raw;
				await domain.global.set(patch);
				return { ok: true, summary: raw === "" ? "已清除對話工作區指定（跟隨當前）" : `已指定對話工作區：${raw}` };
			});
		},

		async reportView(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const meta = domain.global.get();
				const courseId = cleanText(input?.courseId, 40) ?? undefined;
				const levelId = cleanText(input?.levelId, 40) ?? undefined;
				const pageId = cleanText(input?.pageId, 40) ?? undefined;
				const variant = input?.variant === "sidebar" ? "sidebar" : "page";
				const viewContext = { ...(courseId === undefined ? {} : { courseId }), ...(levelId === undefined ? {} : { levelId }), ...(pageId === undefined ? {} : { pageId }), variant, at: now() };
				const patch = { ...meta, viewContext };
				if (courseId !== undefined) patch.lastCourseId = courseId;
				await domain.global.set(patch);
				if (levelId !== undefined) {
					const { levels } = tables();
					if (levels.get(levelId) !== undefined) {
						const progress = await ensureProgress(levelId);
						await tables().levelProgress.put(levelId, { ...progress, visits: progress.visits + 1, lastVisitedAt: now() });
					}
				}
				return { ok: true, summary: "已記錄瀏覽位置" };
			});
		},

		async pageHtml(input) {
			await storeReady;
			if (domain === null) return err(storeError || "學習存儲不可用");
			return serial(async () => {
				const id = String(input?.pageId ?? input?.id ?? "").trim();
				const { pages } = tables();
				const page = pages.get(id);
				if (page === undefined) return err(`找不到頁面 ${id || "(未提供 pageId)"}`);
				const result = { ok: true, pageId: page.id, kind: page.kind, title: page.title, updatedAt: page.updatedAt, ready: pageReady(page) };
				if (page.kind === "explain") {
					result.explain = { html: renderMarkdown(page.explain?.markdown ?? "") };
					return result;
				}
				const question = page.question;
				if (question === undefined) return result;
				result.question = {
					promptText: question.prompt,
					promptHtml: renderMarkdown(question.prompt),
					options: question.options.map((option) => ({ id: option.id, text: option.text, html: renderMarkdown(option.text) })),
					optionExplanations: (question.optionExplanations ?? []).map((entry) => ({ ids: entry.optionIds, html: renderMarkdown(entry.explanation) })),
					hintHtml: question.hint === "" ? undefined : renderMarkdown(question.hint),
					explanationHtml: question.explanation === "" ? undefined : renderMarkdown(question.explanation),
					key: question.type === "input"
						? { patterns: question.patterns, caseSensitive: question.caseSensitive }
						: { correctIds: question.options.filter((option) => option.correct).map((option) => option.id) },
					meta: {
						type: question.type,
						shuffle: question.shuffle,
						multiline: question.multiline,
						grading: question.type === "input" ? question.grading : "local",
						acceptNote: question.acceptNote,
					},
				};
				return result;
			});
		},
	};

	// ---------------------------------------------------------------- HTTP API
	if (webServer !== undefined && webServer !== null) {
		ctx.effect(() => {
			const dispose = webServer.register({
				kind: "prefix",
				path: API_PREFIX,
				handler: (request, response) => { void answer(request, response); },
			});
			ctx.logger.info(`learning: API on ${API_PREFIX}`);
			return dispose;
		}, `${entryId}: route`);
	}

	const KATEX_CSS_PATH = safeResolveKatex("dist/katex.min.css");
	const KATEX_FONTS_DIR = safeResolveKatex("dist/fonts");

	function safeResolveKatex(relative) {
		try {
			return nodeRequire.resolve(`katex/${relative}`);
		} catch {
			return null;
		}
	}

	const FONT_MIME = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

	async function answer(request, response) {
		const send = (code, body, headers) => {
			const payload = typeof body === "string" || body instanceof Buffer ? body : JSON.stringify(body);
			try {
				response.writeHead(code, {
					"content-type": headers?.contentType ?? "application/json; charset=utf-8",
					"cache-control": headers?.cacheControl ?? "no-store",
					...(headers?.extra ?? {}),
				});
				response.end(request.method === "HEAD" ? undefined : payload);
			} catch { /* client gone */ }
		};
		const method = String(request.method ?? "GET").toUpperCase();
		let url;
		try {
			url = new URL(request.url ?? "/", "http://placeholder.invalid");
		} catch {
			return send(400, { ok: false, error: "bad path" });
		}
		const path = url.pathname;
		if (method === "GET" && (path === `${API_PREFIX}/state` || path === `${API_PREFIX}/state/`)) {
			try {
				const result = await ops.state({});
				return send(result.ok ? 200 : 500, result);
			} catch (error) {
				return send(500, err(error));
			}
		}
		if (method === "GET" && path === `${API_PREFIX}/page-html`) {
			try {
				const result = await ops.pageHtml({ pageId: url.searchParams.get("pageId") ?? "" });
				return send(result.ok ? 200 : 404, result);
			} catch (error) {
				return send(500, err(error));
			}
		}
		if (method === "GET" && path === `${API_PREFIX}/katex.css`) {
			if (KATEX_CSS_PATH === null) return send(404, { ok: false, error: "katex css not found" });
			try {
				const css = (await readFile(KATEX_CSS_PATH, "utf8")).replaceAll("url(fonts/", `url(${API_PREFIX}/katex-fonts/`);
				return send(200, css, { contentType: "text/css; charset=utf-8", cacheControl: "public, max-age=86400" });
			} catch (error) {
				return send(500, err(error));
			}
		}
		if (method === "GET" && path.startsWith(`${API_PREFIX}/katex-fonts/`)) {
			const name = decodeURIComponent(path.slice(`${API_PREFIX}/katex-fonts/`.length));
			if (!/^[\w.-]+$/.test(name) || name.includes("..") || KATEX_FONTS_DIR === null) return send(404, { ok: false, error: "not found" });
			const ext = extname(name).toLowerCase();
			const mime = FONT_MIME[ext];
			if (mime === undefined) return send(404, { ok: false, error: "not found" });
			try {
				const bytes = await readFile(resolve(KATEX_FONTS_DIR, name));
				return send(200, bytes, { contentType: mime, cacheControl: "public, max-age=604800" });
			} catch {
				return send(404, { ok: false, error: "not found" });
			}
		}
		if (method !== "POST" || path !== API_PREFIX) return send(404, { ok: false, error: "not found" });
		let body;
		try {
			body = await readJsonBody(request, 15 * 1024 * 1024);
		} catch {
			return send(400, { ok: false, error: "invalid JSON body" });
		}
		const op = String(body?.op ?? "");
		try {
			const result = await dispatch(op, body);
			return send(200, result);
		} catch (error) {
			return send(200, err(error));
		}
	}

	function readJsonBody(request, maxBytes) {
		return new Promise((resolveRead, rejectRead) => {
			const chunks = [];
			let size = 0;
			request.on("data", (chunk) => {
				size += chunk.length;
				if (size > maxBytes) {
					rejectRead(new Error("body too large"));
					request.destroy();
					return;
				}
				chunks.push(chunk);
			});
			request.on("end", () => {
				try {
					resolveRead(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
				} catch (error) {
					rejectRead(error);
				}
			});
			request.on("error", rejectRead);
		});
	}

	/** Map an op name to the shared operations table; the tool and the HTTP route dispatch through here. */
	async function dispatch(op, input) {
		switch (op) {
			case "state": return ops.state(input);
			case "outline": return ops.outline(input);
			case "page-get": return ops.pageGet(input);
			case "reference-get": return ops.referenceGet(input);
			case "analytics": return ops.analytics(input);
			case "context": return ops.context();
			case "profile-get": return ops.profileGet(input);
			case "profile-set": return ops.profileSet(input);
			case "course-add": return ops.courseAdd(input);
			case "course-update": return ops.courseUpdate(input);
			case "course-delete": return ops.courseDelete(input);
			case "course-export": return ops.courseExport(input);
			case "course-import": return ops.courseImport(input);
			case "chapter-add": return ops.chapterAdd(input);
			case "chapter-update": return ops.chapterUpdate(input);
			case "chapter-delete": return ops.chapterDelete(input);
			case "level-add": return ops.levelAdd(input);
			case "level-update": return ops.levelUpdate(input);
			case "level-delete": return ops.levelDelete(input);
			case "page-add": return ops.pageAdd(input);
			case "page-update": return ops.pageUpdate(input);
			case "page-delete": return ops.pageDelete(input);
			case "level-complete-set": return ops.levelCompleteSet(input);
			case "attempt-record": return ops.attemptRecord(input);
			case "attempt-clear": return ops.attemptClear(input);
			case "workspace-set": return ops.workspaceSet(input);
			case "reference-add": return ops.referenceAdd(input);
			case "reference-update": return ops.referenceUpdate(input);
			case "reference-delete": return ops.referenceDelete(input);
			case "reference-upload": return ops.referenceUpload(input);
			case "report-view": return ops.reportView(input);
			case "page-html": return ops.pageHtml(input);
			default: return { ok: false, error: `未知 op：${op}` };
		}
	}

	// ---------------------------------------------------------------- agent tool
	const TOOL_ACTIONS = [
		"state", "outline", "page-get", "reference-get", "analytics", "context", "profile-get", "profile-set",
		"course-add", "course-update", "course-delete", "course-export", "course-import",
		"chapter-add", "chapter-update", "chapter-delete",
		"level-add", "level-update", "level-delete",
		"page-add", "page-update", "page-delete",
		"level-complete-set", "attempt-record", "attempt-clear", "workspace-set",
		"reference-add", "reference-update", "reference-delete",
	];

	// Read actions whose op result carries the requested records: everything except ok/summary is serialized as JSON data.
	const READ_ACTIONS = new Set(["state", "outline", "page-get", "reference-get", "analytics", "context", "profile-get"]);

	if (tools !== undefined && tools !== null) {
		ctx.effect(() => tools.register({
			name: "learning",
			description: "管理「學習」插件的課程資料（與「學習」頁面同一組操作）。階層：course→chapter→level→page；level 種類 learn（學習）/quiz（測驗）/review（複習）；page 種類 explain（Markdown 說明，支援 $…$ 與 $$…$$ LaTeX）或 question（一頁一題：single 單選 / multi 多選 / input 輸入）。內容由代理撰寫：先用 page-add 建只有標題的大綱（使用者即可看著完整路徑），再逐頁 page-update 填入 explain/question，邊生成邊學。level 無鎖定；level-complete-set 可隨時手动標記/取消完成；全部題目頁答對會自動完成（不覆蓋手动）。input 題 grading:'regex' 本機判定（data.patterns），grading:'agent' 由使用者送到對話後用 attempt-record 記錄判定結果。reference 獨立管理可跨課程綁定（course-update 的 data.referenceSet）；profile 是學習者背景說明（id:'global' 或 'course:<id>'）。結構操作（course/chapter/level/page 的 add/update/delete）的金額欄位都放在 data 對象；刪除會級聯下层內容，參考資料保留。course-export 將課程封存為 Zip 或目錄（僅內容與大綱，不含進度與答題紀錄）；withReferences 必須明確提供 true/false——先詢問使用者是否連教材一起匯出（部分教材可能來自非開源平台，重新散布可能涉及授權）。course-import 從 Zip 或目錄匯入課程包，建立全新課程（id 全部重新生成）。用 action 選擇操作。",
			parameters: {
				type: "object",
				additionalProperties: false,
				properties: {
					action: { type: "string", enum: TOOL_ACTIONS, description: "The operation to run." },
					id: { type: "string", description: "Target record id (page-get/reference-get/update/delete ops; also profile id for profile-get/profile-set)." },
					courseId: { type: "string", description: "Course id (course-scoped ops; chapter-add parent; analytics filter)." },
					chapterId: { type: "string", description: "Chapter id (level-add parent)." },
					levelId: { type: "string", description: "Level id (page-add parent; level-complete-set; analytics)." },
					pageId: { type: "string", description: "Page id (page-get; attempt-record)." },
					scope: { type: "string", description: "Alias for the profile id on profile-get/profile-set ('global' or 'course:<id>')." },
					data: {
						type: "object",
						description: "Operation payload. Key shapes — course-add: {title, description?, tags?, referenceIds?}; course-export: {withReferences:boolean (required — ask the user first), target?:'zip'|'dir', path?:destination directory (relative resolves against the session directory), fileName?:zip name, slug?:package name}; course-import: {path:zip file or package directory, title?:override the imported course name}; chapter-add: {title, description?, order?}; level-add: {title, kind:'learn'|'quiz'|'review', summary?, tags?, estimatedMinutes?, order?}; page-add: {title, kind?:'explain'|'question', explain?:{markdown}, question?:{type:'single'|'multi'|'input', prompt, options?:[{id,text,correct}], shuffle?, hint?, explanation?, multiline?, grading?:'regex'|'agent', patterns?:[regex], caseSensitive?, acceptNote?}} (provide explain/question content or kind; content updates switch the kind); page-update: {title?, order?, explain?, question?}; level-complete-set: {completed:boolean}; attempt-record: {correct:boolean, answerSummary?, via?:'agent'}; reference-add: {title, kind:'text'|'link'|'file', text?, url?, path?, note?, tags?}; profile-set: {text}.",
					},
					q: { type: "string", description: "Unused (reserved)." },
					limit: { type: "integer", minimum: 1, maximum: 200, description: "analytics: wrong-book cap (default 50)." },
				},
				required: ["action"],
			},
			output: {
				schema: {
					type: "object",
					additionalProperties: false,
					properties: {
						ok: { type: "boolean" },
						summary: { type: "string" },
						data: { type: "string" },
					},
					required: ["ok", "summary"],
				},
				render: (_args, value) => [{ type: "text", text: value.data === undefined || value.data === "" ? value.summary : `${value.summary}\n${value.data}` }],
			},
			async execute(args, exec) {
				const action = String(args?.action ?? "");
				const { action: _action, data, id, courseId, chapterId, levelId, pageId, scope, limit } = args ?? {};
				const input = {
					...(data !== undefined && data !== null && typeof data === "object" ? data : {}),
					...(id === undefined ? {} : { id }),
					...(courseId === undefined ? {} : { courseId }),
					...(chapterId === undefined ? {} : { chapterId }),
					...(levelId === undefined ? {} : { levelId }),
					...(pageId === undefined ? {} : { pageId }),
					...(scope === undefined ? {} : { id: scope }),
					...(limit === undefined ? {} : { limit }),
				};
				// Resolve a reference file path once, at the tool layer, where the session directory exists.
				if (action === "reference-add" && typeof input.path === "string" && input.path.trim() !== "" && !isAbsolute(input.path.trim())) {
					try {
						const directory = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
						input.path = resolve(directory, input.path.trim());
					} catch { /* keep the raw path; ops validate existence best-effort */ }
				}
				// Export/import resolve their path against the session directory too; import also receives the
				// directory so file references can be staged there when the attachments service is missing.
				if (action === "course-export" || action === "course-import") {
					try {
						const directory = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
						if (typeof input.path === "string" && input.path.trim() !== "" && !isAbsolute(input.path.trim())) {
							input.path = resolve(directory, input.path.trim());
						} else if (action === "course-export" && (input.path === undefined || input.path === null || String(input.path).trim() === "")) {
							input.path = directory;
						}
						if (action === "course-import") input.workingDirectory = directory;
					} catch { /* ops validate absolute paths and fail with a clear error */ }
				}
				const result = await dispatch(action, input);
				void exec;
				let payload;
				if (result?.ok === true) {
					if (READ_ACTIONS.has(action)) {
						// Read actions: expose the full record set (everything except ok/summary) so the agent can read content.
						const { ok: _ok, summary: _summary, ...rest } = result;
						payload = Object.keys(rest).length > 0 ? rest : undefined;
					} else {
						// Write actions: echo the single affected record for confirmation.
						payload = result.reference ?? result.page ?? result.chapter ?? result.level ?? result.course ?? result.profile ?? result.attempt ?? undefined;
					}
				}
				return {
					ok: result?.ok === true,
					summary: result?.ok === true ? (result.summary ?? `完成（${action}）`) : `失敗：${result?.error ?? "未知錯誤"}`,
					...(payload === undefined ? {} : { data: JSON.stringify(payload) }),
				};
			},
		}), `${entryId}: learning tool`);
	}

	const missing = [];
	if (storageDomain === undefined || storageDomain === null) missing.push("storageDomain");
	if (webServer === undefined || webServer === null) missing.push("webServer(UI)");
	if (tools === undefined || tools === null) missing.push("tools");
	if (attachments === undefined || attachments === null) missing.push("attachments(檔案上傳降級)");
	ctx.logger.info(`learning: mounted${missing.length === 0 ? "" : ` (degraded: missing ${missing.join(", ")})`} — entry "${entryId}"`);
}

function mimeFromExt(ext) {
	const table = {
		".md": "text/markdown", ".txt": "text/plain", ".csv": "text/csv", ".json": "application/json",
		".yaml": "text/yaml", ".yml": "text/yaml", ".tex": "text/x-tex", ".py": "text/x-python",
		".js": "text/javascript", ".ts": "text/typescript", ".pdf": "application/pdf",
		".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
	};
	return table[ext.toLowerCase()] ?? "application/octet-stream";
}
//#endregion

export { apply, inject, renderMarkdown, renderKatex, validateQuestion, validateExplain, pageReady, WRONG_REVEAL_AFTER, DOMAIN_SPEC, courseSlug, safeFileName, zipCreate, zipParse, buildCoursePackage, validateCourseManifest, validatePackageReferences, PACKAGE_FORMAT, PACKAGE_VERSION };
