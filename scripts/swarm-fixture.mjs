#!/usr/bin/env node
// Make a scratch git repo with three independent coding slices for a swarm to fill in.
// Each slice owns one src file and one test file, so workers never share a write.
//
//   node scripts/swarm-fixture.mjs <dir>            stubs that throw, tests fail
//   node scripts/swarm-fixture.mjs <dir> --solved   reference solutions, tests pass (proves the specs agree)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, flag] = process.argv.slice(2);
if (!dir) throw new Error("usage: swarm-fixture.mjs <dir> [--solved]");
if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} is not empty`);
const solved = flag === "--solved";

const slices = {
	slugify: {
		spec: "slugify(input) returns a URL slug: lowercase ASCII letters and digits joined by single hyphens. Strip accents (é becomes e). Any run of other characters becomes one hyphen. No leading or trailing hyphen. A string with no letters or digits gives \"\". A non-string throws TypeError.",
		stub: `export function slugify(input) {\n\tthrow new Error("not implemented");\n}\n`,
		solution: `export function slugify(input) {
	if (typeof input !== "string") throw new TypeError("slugify expects a string");
	return input
		.normalize("NFKD")
		.replace(/[\\u0300-\\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
}
`,
		test: `import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slugify.js";

test("words and punctuation", () => assert.equal(slugify("Hello, World!"), "hello-world"));
test("accents and outer spaces", () => assert.equal(slugify("  Crème Brûlée  "), "creme-brulee"));
test("runs collapse", () => assert.equal(slugify("a--b__c"), "a-b-c"));
test("digits stay", () => assert.equal(slugify("Rex 2.0 Release"), "rex-2-0-release"));
test("nothing left is empty", () => assert.equal(slugify("!!!"), ""));
test("non-string throws TypeError", () => assert.throws(() => slugify(42), TypeError));
`,
	},
	duration: {
		spec: "parseDuration(input) returns milliseconds for strings like \"250ms\", \"1.5s\", \"2m\", \"1h30m\", \"1h 30m\", \"2d\". Units are ms, s, m, h, d. Each part is a number (decimals allowed) followed by a unit, and parts may be separated by spaces. Anything else, including \"\", a bare number, an unknown unit or a unit with no number, throws an Error whose message contains the input in double quotes.",
		stub: `export function parseDuration(input) {\n\tthrow new Error("not implemented");\n}\n`,
		solution: `const UNIT = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };

export function parseDuration(input) {
	const bad = () => new Error(\`invalid duration "\${input}"\`);
	if (typeof input !== "string") throw bad();
	const parts = [...input.matchAll(/\\s*(\\d+(?:\\.\\d+)?)(ms|s|m|h|d)\\s*/gy)];
	if (!parts.length || parts.reduce((n, p) => n + p[0].length, 0) !== input.length) throw bad();
	return parts.reduce((total, [, n, unit]) => total + Number(n) * UNIT[unit], 0);
}
`,
		test: `import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDuration } from "../src/duration.js";

test("milliseconds", () => assert.equal(parseDuration("250ms"), 250));
test("decimal seconds", () => assert.equal(parseDuration("1.5s"), 1500));
test("minutes", () => assert.equal(parseDuration("2m"), 120000));
test("compound", () => assert.equal(parseDuration("1h30m"), 5400000));
test("compound with a space", () => assert.equal(parseDuration("1h 30m"), 5400000));
test("days", () => assert.equal(parseDuration("2d"), 172800000));
for (const bad of ["", "10", "5x", "h", "1h oops"]) {
	test(\`rejects \${JSON.stringify(bad)}\`, () => assert.throws(() => parseDuration(bad), { message: new RegExp(\`"\${bad}"\`) }));
}
`,
	},
	wrap: {
		spec: "wrapText(text, width) word-wraps greedily so no line is longer than width, joining lines with \"\\n\". Words are separated by single spaces; extra spaces collapse. A word longer than width is split into width-sized chunks. Existing \"\\n\" breaks are kept and each line is wrapped on its own. A width below 1 throws RangeError.",
		stub: `export function wrapText(text, width) {\n\tthrow new Error("not implemented");\n}\n`,
		solution: `export function wrapText(text, width) {
	if (!(width >= 1)) throw new RangeError("width must be at least 1");
	return text
		.split("\\n")
		.map((line) => {
			const words = line.split(/ +/).filter(Boolean).flatMap((w) => w.match(new RegExp(\`.{1,\${width}}\`, "g")));
			const out = [];
			for (const w of words) {
				const last = out.length - 1;
				if (last >= 0 && out[last].length + 1 + w.length <= width) out[last] += " " + w;
				else out.push(w);
			}
			return out.join("\\n");
		})
		.join("\\n");
}
`,
		test: `import assert from "node:assert/strict";
import { test } from "node:test";
import { wrapText } from "../src/wrap.js";

test("greedy wrap", () => assert.equal(wrapText("the quick brown fox jumps", 10), "the quick\\nbrown fox\\njumps"));
test("fits on one line", () => assert.equal(wrapText("short text", 20), "short text"));
test("extra spaces collapse", () => assert.equal(wrapText("a   b    c", 3), "a b\\nc"));
test("long word splits", () => assert.equal(wrapText("abcdefghij", 4), "abcd\\nefgh\\nij"));
test("newlines are kept", () => assert.equal(wrapText("one two\\nthree four", 7), "one two\\nthree\\nfour"));
test("width below 1 throws RangeError", () => assert.throws(() => wrapText("x", 0), RangeError));
`,
	},
};

const task = `# Swarm task: fill in three utilities

Each slice below is independent. A worker owns exactly two files, \`src/<slice>.js\` and nothing else, and
must make \`test/<slice>.test.js\` pass without editing the test.

Done predicate: \`npm run verify\` prints PASS for all three slices, and \`git diff --stat\` against the
base commit touches only the three \`src/\` files.

| Slice | File | Spec |
|---|---|---|
${Object.entries(slices).map(([name, s]) => `| ${name} | \`src/${name}.js\` | ${s.spec} |`).join("\n")}

Rules for every worker: plain JavaScript, no dependencies, do not edit tests or package.json, commit your
one file on your branch with message \`feat(<slice>): implement\`, and report PASS, ISSUES or BLOCKED with the
output of \`node --test test/<slice>.test.js\`.
`;

const verify = `// Per-slice PASS/FAIL. Exit 0 only when every slice passes.
import { spawnSync } from "node:child_process";
const slices = ${JSON.stringify(Object.keys(slices))};
let ok = true;
for (const s of slices) {
	const r = spawnSync(process.execPath, ["--test", \`test/\${s}.test.js\`], { encoding: "utf8" });
	const pass = r.status === 0;
	ok &&= pass;
	const counts = (r.stdout.match(/^ℹ (pass|fail) \\d+$/gm) ?? []).map((l) => l.slice(2)).join(", ");
	console.log(\`\${pass ? "PASS" : "FAIL"}  \${s.padEnd(10)} \${counts}\`);
}
process.exit(ok ? 0 : 1);
`;

mkdirSync(join(dir, "src"), { recursive: true });
mkdirSync(join(dir, "test"), { recursive: true });
writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "swarm-fixture", private: true, type: "module", scripts: { test: "node --test test/", verify: "node verify.mjs" } }, null, 2) + "\n");
writeFileSync(join(dir, "verify.mjs"), verify);
writeFileSync(join(dir, "SWARM_TASK.md"), task);
for (const [name, s] of Object.entries(slices)) {
	writeFileSync(join(dir, "src", `${name}.js`), solved ? s.solution : s.stub);
	writeFileSync(join(dir, "test", `${name}.test.js`), s.test);
}
const git = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });
git("init", "-q", "-b", "main");
git("add", ".");
git("-c", "user.name=swarm-fixture", "-c", "user.email=fixture@localhost", "commit", "-qm", solved ? "fixture (solved)" : "fixture");
console.log(`${solved ? "solved " : ""}fixture at ${dir}; run \`npm run verify\` there`);
