/** Unit tests for the course package (dsh-course) pipeline: zip, build, validate. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	courseSlug, safeFileName, zipCreate, zipParse,
	buildCoursePackage, validateCourseManifest, validatePackageReferences,
	PACKAGE_FORMAT, PACKAGE_VERSION,
} from "../index.js";

const course = {
	id: "c1", title: "微積分（一）期末考", description: "Stewart 第 3–7 章", tags: ["微積分"],
	referenceIds: ["r1", "r2", "r3"], order: 10, createdAt: 1, updatedAt: 2,
};
const rows = {
	chapters: [
		{ id: "ch1", courseId: "c1", title: "微分應用", description: "3.4–3.7", order: 10, createdAt: 1, updatedAt: 1 },
	],
	levels: [
		{ id: "l1", chapterId: "ch1", title: "極限於無窮", kind: "learn", summary: "s", tags: ["極限"], estimatedMinutes: 25, order: 10, createdAt: 1, updatedAt: 1 },
		{ id: "l2", chapterId: "ch1", title: "測驗", kind: "quiz", summary: "", tags: [], estimatedMinutes: null, order: 20, createdAt: 2, updatedAt: 2 },
	],
	pages: [
		{ id: "p1", levelId: "l1", title: "講解", kind: "explain", tags: [], order: 10, explain: { markdown: "無限遠的極限 $\\lim_{x\\to\\infty} f(x)$。" }, createdAt: 1, updatedAt: 1 },
		{ id: "p2", levelId: "l1", title: "小檢驗", kind: "question", tags: [], order: 20, question: { type: "single", prompt: "極限為？", options: [{ id: "a", text: "2", correct: true }, { id: "b", text: "3", correct: false }], shuffle: false, multiline: false, grading: "regex", patterns: [], caseSensitive: false, hint: "", explanation: "", acceptNote: "" }, createdAt: 1, updatedAt: 1 },
		{ id: "p3", levelId: "l2", title: "待生成頁", kind: "question", tags: [], order: 10, createdAt: 2, updatedAt: 2 },
	],
	references: [
		{ id: "r1", title: "課本節錄", kind: "text", text: "定理全文…", url: "", path: "", attachment: "", mime: "", sizeBytes: 10, note: "筆記", tags: ["課本"], createdAt: 1, updatedAt: 1 },
		{ id: "r2", title: "官方習題解答", kind: "link", text: "", url: "https://example.com/solutions", path: "", attachment: "", mime: "", sizeBytes: 0, note: "", tags: [], createdAt: 1, updatedAt: 1 },
		{ id: "r3", title: "掃描講義", kind: "file", text: "", url: "", path: "/tmp/lecture.pdf", attachment: "", mime: "application/pdf", sizeBytes: 5, note: "非開源來源", tags: [], createdAt: 1, updatedAt: 1 },
	],
};

test("courseSlug keeps CJK and drops separators", () => {
	assert.equal(courseSlug("微積分（一）期末考"), "微積分-一-期末考");
	assert.equal(courseSlug("  Final / Exam!! "), "Final-Exam");
	assert.equal(courseSlug(""), "course");
	assert.equal(courseSlug("???"), "course");
});

test("safeFileName strips paths and control characters", () => {
	assert.equal(safeFileName("/home/x/lecture (1).pdf"), "lecture (1).pdf");
	assert.equal(safeFileName("..\\..\\evil.txt"), "evil.txt");
	assert.equal(safeFileName(""), "file");
	assert.equal(safeFileName("..."), "file");
});

test("zip round-trips UTF-8 names, text and binary entries", () => {
	const files = [
		{ name: "course.json", data: Buffer.from('{"a":1}\n', "utf8") },
		{ name: "references/files/0-掃描講義.pdf", data: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 255, 128]) },
		{ name: "empty.txt", data: Buffer.from("", "utf8") },
	];
	const entries = zipParse(zipCreate(files));
	assert.deepEqual(entries.map((entry) => entry.name), files.map((file) => file.name));
	assert.equal(entries[0].data.toString("utf8"), '{"a":1}\n');
	assert.deepEqual([...entries[1].data], [0x25, 0x50, 0x44, 0x46, 0, 255, 128]);
	assert.equal(entries[2].data.length, 0);
});

test("zipParse rejects zip-slip and absolute entry names", () => {
	for (const bad of ["../evil.txt", "a/../../evil.txt", "/etc/passwd", "C:\\evil.txt"]) {
		const zip = zipCreate([{ name: bad, data: Buffer.from("x") }]);
		assert.throws(() => zipParse(zip), /不安全/, `name should be rejected: ${bad}`);
	}
});

test("zipParse rejects garbage input", () => {
	assert.throws(() => zipParse(Buffer.from("not a zip at all")), /EOCD|中央目錄/);
});

test("buildCoursePackage emits content-only manifest with placeholder warnings", () => {
	const pkg = buildCoursePackage(course, rows, { withReferences: false, exportedAt: 123456, referenceFiles: new Map() });
	const manifest = pkg.manifest;
	assert.equal(manifest.format, PACKAGE_FORMAT);
	assert.equal(manifest.version, PACKAGE_VERSION);
	assert.equal(manifest.includesReferences, false);
	assert.equal(manifest.course.title, course.title);
	// content only: no record ids, progress, visits or attempts anywhere in the manifest
	// (option ids like "a"/"b" are content and stay)
	const serialized = JSON.stringify(manifest);
	for (const forbidden of ['"c1"', '"ch1"', '"l1"', '"p1"', '"r1"', '"completed"', '"visits"', '"attempts"', '"lastCorrect"', '"completedBy"']) {
		assert.ok(!serialized.includes(forbidden), `manifest must not contain ${forbidden}`);
	}
	assert.equal(manifest.course.chapters[0].levels[1].pages[0].question, undefined);
	assert.ok(pkg.warnings.some((warning) => warning.includes("待生成頁")));
	assert.deepEqual(pkg.stats, { chapters: 1, levels: 2, pages: 3, questions: 2, references: 0 });
	const names = pkg.files.map((file) => file.name);
	assert.deepEqual(names, ["course.json", "README.md"]);
	const readme = pkg.files[1].data.toString("utf8");
	assert.ok(readme.includes("學習進度與答題紀錄不包含在內"));
	assert.ok(readme.includes("未含"));
});

test("buildCoursePackage bundles references only when asked, files included", () => {
	const referenceFiles = new Map([["r3", { name: "lecture.pdf", data: new Uint8Array([1, 2, 3]) }]]);
	const pkg = buildCoursePackage(course, rows, { withReferences: true, exportedAt: 1, referenceFiles });
	const names = pkg.files.map((file) => file.name);
	assert.ok(names.includes("references/references.json"));
	assert.ok(names.some((name) => name.startsWith("references/files/") && name.endsWith("lecture.pdf")));
	const refs = JSON.parse(pkg.files.find((file) => file.name === "references/references.json").data.toString("utf8"));
	assert.equal(refs.references.length, 3);
	assert.equal(refs.references[0].text, "定理全文…");
	assert.equal(refs.references[1].url, "https://example.com/solutions");
	assert.equal(refs.references[2].available, true);
	assert.equal(pkg.stats.references, 3);
	const readme = pkg.files.find((file) => file.name === "README.md").data.toString("utf8");
	assert.ok(readme.includes("授權注意"));
});

test("buildCoursePackage marks unreadable file references as unavailable", () => {
	const pkg = buildCoursePackage(course, rows, { withReferences: true, exportedAt: 1, referenceFiles: new Map([["r3", null]]) });
	const refs = JSON.parse(pkg.files.find((file) => file.name === "references/references.json").data.toString("utf8"));
	assert.equal(refs.references[2].available, false);
	assert.equal(pkg.stats.references, 2);
	assert.ok(!pkg.files.some((file) => file.name.includes("lecture")));
});

test("validateCourseManifest accepts a built package and round-trips content", () => {
	const pkg = buildCoursePackage(course, rows, { withReferences: false, exportedAt: 1, referenceFiles: new Map() });
	const manifest = validateCourseManifest(JSON.parse(pkg.files[0].data.toString("utf8")));
	assert.equal(manifest.title, course.title);
	assert.equal(manifest.chapters.length, 1);
	const level = manifest.chapters[0].levels[0];
	assert.equal(level.pages.length, 2);
	assert.equal(level.pages[0].explain.markdown, rows.pages[0].explain.markdown);
	assert.equal(level.pages[1].question.type, "single");
	assert.equal(level.pages[1].question.options[0].correct, true);
	// placeholder page keeps its declared kind and has no content
	const placeholder = manifest.chapters[0].levels[1].pages[0];
	assert.equal(placeholder.kind, "question");
	assert.equal(placeholder.question, undefined);
	assert.equal(placeholder.explain, undefined);
});

test("validateCourseManifest rejects wrong format and invalid questions with context", () => {
	assert.throws(() => validateCourseManifest({ format: "other", version: 1, course: {} }), /格式/);
	const pkg = buildCoursePackage(course, rows, { withReferences: false, exportedAt: 1, referenceFiles: new Map() });
	const manifest = JSON.parse(pkg.files[0].data.toString("utf8"));
	manifest.course.chapters[0].levels[0].pages[1].question.options = [{ id: "a", text: ".only one option" }];
	assert.throws(() => validateCourseManifest(manifest), /頁面「小檢驗」/);
	const badFormat = { ...manifest, format: "nope" };
	assert.throws(() => validateCourseManifest(badFormat), /不支援的課程包格式/);
});

test("validateCourseManifest rejects missing titles", () => {
	assert.throws(() => validateCourseManifest({ format: PACKAGE_FORMAT, version: PACKAGE_VERSION, course: { chapters: [] } }), /課程名稱/);
});

test("validatePackageReferences normalizes and rejects unsafe file paths", () => {
	const normalized = validatePackageReferences({ references: [
		{ title: "文字", kind: "text", text: "x" },
		{ title: "連結", kind: "link", url: "https://a.b/c" },
		{ title: "檔案", kind: "file", file: "files/0-x.pdf", note: "n", tags: ["t"] },
	] });
	assert.equal(normalized.length, 3);
	assert.equal(normalized[2].file, "files/0-x.pdf");
	assert.throws(() => validatePackageReferences({ references: [{ title: "檔案", kind: "file", file: "files/../../etc/passwd" }] }), /file 欄位無效/);
	assert.throws(() => validatePackageReferences({ references: [{ title: "連結", kind: "link", url: "ftp://a.b" }] }), /http\(s\)/);
	assert.throws(() => validatePackageReferences({ references: "nope" }), /references/);
});

test("package → zip → parse → validate round-trip keeps every page byte-identical", () => {
	const pkg = buildCoursePackage(course, rows, { withReferences: true, exportedAt: 42, referenceFiles: new Map([["r3", { name: "lecture.pdf", data: new Uint8Array([9, 8, 7]) }]]) });
	const entries = zipParse(zipCreate(pkg.files));
	const manifestBytes = entries.find((entry) => entry.name === "course.json").data;
	const refsBytes = entries.find((entry) => entry.name === "references/references.json").data;
	const manifest = validateCourseManifest(JSON.parse(Buffer.from(manifestBytes).toString("utf8")));
	const refs = validatePackageReferences(JSON.parse(Buffer.from(refsBytes).toString("utf8")));
	assert.equal(manifest.chapters[0].levels[0].pages[0].explain.markdown, rows.pages[0].explain.markdown);
	assert.equal(refs[2].available, true);
	const fileEntry = entries.find((entry) => entry.name === `references/${refs[2].file}`);
	assert.deepEqual([...fileEntry.data], [9, 8, 7]);
});