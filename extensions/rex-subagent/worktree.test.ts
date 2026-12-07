import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { save, stateDir, type Job } from "./jobs.ts";
import { cleanup, decide, format, type Facts } from "./worktree.ts";

// A throwaway state dir and repo: cleanup reads the ledger and deletes worktrees.
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), "pi-rex-wt-test-"));
after(() => rmSync(process.env.XDG_STATE_HOME!, { recursive: true, force: true }));

const done: Facts = { state: "done", exists: true, clean: true, merged: true };

test("decide covers every branch of the union", () => {
	assert.deepEqual(decide(done), { kind: "remove" });
	assert.deepEqual(decide({ ...done, clean: false }), { kind: "keep", reason: "uncommitted changes" });
	assert.deepEqual(decide({ ...done, merged: false }), { kind: "keep", reason: "not merged" });
	assert.deepEqual(decide({ ...done, exists: false }), { kind: "keep", reason: "missing" });
	assert.deepEqual(decide({ ...done, exists: false }, true), { kind: "keep", reason: "missing" });
	for (const state of ["launching", "running"] as const) {
		assert.deepEqual(decide({ ...done, state }), { kind: "keep", reason: "child still running" });
		assert.deepEqual(decide({ ...done, state }, true), { kind: "keep", reason: "child still running" });
	}
	assert.deepEqual(decide({ ...done, clean: false, merged: false }, true), { kind: "remove" });
	assert.deepEqual(decide({ ...done, state: "failed" }), { kind: "remove" });
	assert.deepEqual(decide({ ...done, state: "cancelled" }), { kind: "remove" });
});

test("cleanup in a scratch repo removes only what loses nothing", async () => {
	const repo = join(process.env.XDG_STATE_HOME!, "repo");
	const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
	execFileSync("git", ["init", "-q", "-b", "main", repo]);
	g(repo, "config", "user.email", "t@t");
	g(repo, "config", "user.name", "t");
	g(repo, "commit", "-q", "--allow-empty", "-m", "base");

	const add = (id: string, state: Job["state"]) => {
		const wt = join(stateDir(), "worktrees", id);
		g(repo, "worktree", "add", "-q", "-b", `pi-rex/${id}`, wt, "HEAD");
		const base = { id, name: id, parentPid: process.pid, anchorBlock: "b", cwd: wt, worktree: wt };
		save(state === "running" ? { ...base, state, block: "b" } : ({ ...base, state, block: "b", exitCode: 0 } as Job));
		return wt;
	};
	const merged = add("merged", "done");
	const committed = add("committed", "done");
	g(committed, "commit", "-q", "--allow-empty", "-m", "merged work");
	g(repo, "merge", "-q", "--ff-only", "pi-rex/committed");
	const dirty = add("dirty", "done");
	writeFileSync(join(dirty, "x"), "x");
	const unmerged = add("unmerged", "done");
	g(unmerged, "commit", "-q", "--allow-empty", "-m", "unmerged work");
	const running = add("running", "running");
	writeFileSync(join(running, "y"), "y");

	const first = format(await cleanup({ all: true })).split("\n").sort();
	assert.deepEqual(first, [
		`kept dirty: uncommitted changes (${dirty})`,
		`kept running: child still running (${running})`,
		`kept unmerged: not merged (${unmerged})`,
		"removed committed (pi-rex/committed)",
		"removed merged (pi-rex/merged)",
	]);
	assert.ok(!existsSync(merged) && !existsSync(committed));
	const branches = () => g(repo, "branch", "--format=%(refname:short)").split("\n").filter(Boolean).sort();
	assert.deepEqual(branches(), ["main", "pi-rex/dirty", "pi-rex/running", "pi-rex/unmerged"]);

	assert.equal(format(await cleanup({ id: "dirty", force: true })), "removed dirty (pi-rex/dirty)");
	assert.equal(format(await cleanup({ id: "running", force: true })), `kept running: child still running (${running})`);
	assert.ok(existsSync(running) && !existsSync(dirty));

	const before = branches();
	const again = format(await cleanup({ all: true })).split("\n").sort();
	assert.deepEqual(again, [`kept running: child still running (${running})`, `kept unmerged: not merged (${unmerged})`]);
	assert.deepEqual(branches(), before);
	assert.equal(format(await cleanup({ id: "merged" })), "nothing to clean up"); // already gone, silently

	await assert.rejects(cleanup({}), /exactly one/);
	await assert.rejects(cleanup({ id: "x", all: true }), /exactly one/);
});
