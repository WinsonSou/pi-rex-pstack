import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { abandon, alive, jobDir, list, reap, save } from "./jobs.ts";

// A throwaway state dir: these tests write records, and the real one holds live jobs.
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), "pi-rex-jobs-test-"));
process.env.REX_BLOCK = "block:caller";
after(() => rmSync(process.env.XDG_STATE_HOME!, { recursive: true, force: true }));

// A pid that has already exited, so `alive` sees a dead parent without a fixture.
const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
const base = { anchorBlock: "block:caller", cwd: "/tmp" };
const find = (id: string) => {
	const job = list().find((j) => j.id === id);
	assert.ok(job, `no record for ${id}`);
	return job;
};
const onDisk = (id: string) => JSON.parse(readFileSync(join(jobDir(id), "job.json"), "utf8"));

test("a record survives a re-read", () => {
	save({ id: "r", name: "one", parentPid: process.pid, ...base, state: "launching" });
	assert.deepEqual(find("r"), { id: "r", name: "one", parentPid: process.pid, ...base, state: "launching" });

	save({ id: "r", name: "one", parentPid: process.pid, ...base, state: "running", block: "block:r" });
	assert.deepEqual(onDisk("r"), { id: "r", name: "one", parentPid: process.pid, ...base, state: "running", block: "block:r" });
});

test("reap closes only records whose parent pid is gone", async () => {
	save({ id: "live", name: "live", parentPid: process.pid, ...base, state: "running", block: "block:live" });
	save({ id: "orphan", name: "orphan", parentPid: dead, ...base, state: "running", block: "block:orphan" });
	save({ id: "unopened", name: "unopened", parentPid: dead, ...base, state: "launching" });
	save({ id: "finished", name: "finished", parentPid: dead, ...base, state: "done", block: "block:finished", exitCode: 0 });
	save({ id: "caller", name: "caller", parentPid: dead, ...base, state: "running", block: "block:caller" });

	const closed: string[] = [];
	const reaped = await reap({ close: async (blocks) => void closed.push(...blocks) });

	assert.deepEqual(closed, ["block:orphan"]); // never the living parent's pane, never the caller's own pane
	assert.deepEqual(reaped.map((j) => j.id).sort(), ["caller", "orphan", "unopened"]);
	assert.equal(find("live").state, "running");
	assert.deepEqual(onDisk("orphan"), { id: "orphan", name: "orphan", parentPid: dead, ...base, state: "cancelled", block: "block:orphan" });
	assert.equal(find("unopened").state, "cancelled");
	assert.equal(find("caller").state, "cancelled");
	assert.equal(find("finished").state, "done");
});

test("abandon closes the pane and marks the record cancelled", async () => {
	save({ id: "abort", name: "abort", parentPid: process.pid, ...base, state: "running", block: "block:abort" });
	const closed: string[] = [];
	const job = await abandon(find("abort"), async (blocks) => void closed.push(...blocks));

	assert.deepEqual(closed, ["block:abort"]);
	assert.equal(job.state, "cancelled");
	assert.equal(onDisk("abort").state, "cancelled");
});

test("alive is false for a pid that is gone or nonsense", () => {
	assert.equal(alive(process.pid), true);
	assert.equal(alive(dead), false);
	assert.equal(alive(0), false);
	assert.equal(alive(Number.NaN), false);
});
