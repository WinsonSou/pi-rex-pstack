import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { baseline, filesChanged, toolArgs } from "./readonly.ts";

test("readonly drops edit and write and keeps read; writable omits -t", () => {
	const ro = toolArgs(true);
	assert.equal(ro[0], "-t");
	const tools = ro[1].split(",");
	assert.ok(tools.includes("read"));
	assert.ok(!tools.includes("edit"));
	assert.ok(!tools.includes("write"));
	assert.deepEqual(toolArgs(false), []);
	assert.deepEqual(toolArgs(undefined), []);
});

const repo = mkdtempSync(join(tmpdir(), "pi-rex-readonly-test-"));
after(() => rmSync(repo, { recursive: true, force: true }));
const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);

test("files changed counts new, edited and committed files, not ones dirty before the child", async () => {
	git("init", "-q");
	writeFileSync(join(repo, "a.txt"), "a");
	writeFileSync(join(repo, "b.txt"), "b");
	git("add", ".");
	git("commit", "-qm", "init");
	writeFileSync(join(repo, "a.txt"), "dirty before"); // the parent's own edit

	const b = await baseline(repo);
	assert.equal(await filesChanged(b), "files changed: 0");

	writeFileSync(join(repo, "new.txt"), "n"); // untracked
	assert.equal(await filesChanged(b), "files changed: 1");

	writeFileSync(join(repo, "b.txt"), "edited");
	git("commit", "-qam", "child commit"); // committed by the child, still counted
	assert.equal(await filesChanged(b), "files changed: 2");
});

test("outside a git repo the count is unknown, not zero", async () => {
	const plain = mkdtempSync(join(tmpdir(), "pi-rex-readonly-plain-"));
	try {
		assert.equal(await filesChanged(await baseline(plain)), "files changed: unknown (not a git repo)");
	} finally {
		rmSync(plain, { recursive: true, force: true });
	}
});
