import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? walk(path) : [path];
	});

test("pstack ships every Pi override", () => {
	for (const file of walk(join(root, "overrides"))) {
		const path = relative(join(root, "overrides"), file);
		assert.equal(readFileSync(join(root, "pstack", path), "utf8"), readFileSync(file, "utf8"), path);
	}
});

test("shipped skills and agents do not ask for Cursor tools, paths, or transcripts", () => {
	const forbidden = [
		/\bsubagent_type\b/,
		/\brun_in_background\b/,
		/\bcloud_base_branch\b/,
		/\bfile_attachments\b/,
		/\bAskQuestion\b/,
		/\bTodoWrite\b/,
		/environment:\s*"cloud"/,
		/\.cursor\//,
		/~\/\.cursor/,
		/agent-transcripts/,
		/docs\/harness\/pi-rex\.md/,
	];
	const files = [join(root, "pstack/agents"), join(root, "pstack/skills")].flatMap((dir) => walk(dir).filter((f) => f.endsWith(".md")));
	assert.ok(files.length > 0);
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		for (const pattern of forbidden) assert.doesNotMatch(text, pattern, relative(root, file));
	}
});
