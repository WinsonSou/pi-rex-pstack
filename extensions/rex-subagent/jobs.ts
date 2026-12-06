// One ledger record per child, so a cancelled call or a dead parent leaves no pane running.
// The record is written before the split and updated after; reaping trusts nothing else.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const stateDir = () => join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "pi-rex-pstack");
export const jobDir = (id: string) => join(stateDir(), "jobs", id);
const record = (id: string) => join(jobDir(id), "job.json");

/** Every job carries the same identity; `state` says how far it got, so each case holds only what exists by then. */
interface Identity {
	id: string;
	name: string;
	parentPid: number; // the Pi process that opened the pane
	anchorBlock: string; // the caller's pane, where the split happened
	cwd: string;
	worktree?: string;
}

export type Job =
	| (Identity & { state: "launching" })
	| (Identity & { state: "running"; block: string })
	| (Identity & { state: "done"; block: string; exitCode: number })
	| (Identity & { state: "failed"; block: string; exitCode: number })
	| (Identity & { state: "cancelled"; block?: string });

export type Launching = Extract<Job, { state: "launching" }>;
export type Running = Extract<Job, { state: "running" }>;
export type Close = (blocks: string[]) => Promise<unknown>;

/** Write the record. Same dir as brief.md, role.md and result.md, so a job is one directory. */
export function save(job: Job): void {
	mkdirSync(jobDir(job.id), { recursive: true });
	writeFileSync(record(job.id), JSON.stringify(job, null, "\t"));
}

export function list(): Job[] {
	const root = join(stateDir(), "jobs");
	if (!existsSync(root)) return [];
	const jobs: Job[] = [];
	for (const id of readdirSync(root)) {
		if (!existsSync(record(id))) continue;
		try {
			jobs.push(JSON.parse(readFileSync(record(id), "utf8")) as Job);
		} catch {
			// A torn record names no block, so there is nothing to reap either way.
		}
	}
	return jobs;
}

/** A pid is gone when the signal raises ESRCH; EPERM means it is alive but not ours. */
export function alive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (e: any) {
		return e?.code === "EPERM";
	}
}

/** One `rex block close` per block: a pane that is already gone must not stop the others closing. */
const closePanes: Close = async (blocks) => {
	for (const block of blocks) await run("rex", ["block", "close", block], { maxBuffer: 64 << 20 }).catch(() => {});
};

const blockOf = (job: Job) => ("block" in job ? job.block : undefined);

function cancelled(job: Job, block: string | undefined): Job {
	const { id, name, parentPid, anchorBlock, cwd, worktree } = job;
	const base = { id, name, parentPid, anchorBlock, cwd };
	const wt = worktree ? { worktree } : {};
	return block ? { ...base, ...wt, state: "cancelled", block } : { ...base, ...wt, state: "cancelled" };
}

/** Close a job's pane and mark it cancelled: the tool's abort signal fired, or its parent is gone. */
export async function abandon(job: Job, close: Close = closePanes): Promise<Job> {
	const block = blockOf(job);
	if (block && block !== process.env.REX_BLOCK) await close([block]);
	const settled = cancelled(job, block);
	save(settled);
	return settled;
}

/** Close the panes of unsettled jobs whose parent is gone, and mark those records cancelled. */
export async function reap({ close = closePanes }: { close?: Close } = {}): Promise<Job[]> {
	const reaped: Job[] = [];
	// shortcut: every record ever written is re-read here (0.04 ms each), prune by age when that shows up
	for (const job of list()) {
		if (job.state !== "launching" && job.state !== "running") continue; // already settled
		if (job.parentPid === process.pid || alive(job.parentPid)) continue; // its parent can still close it
		reaped.push(await abandon(job, close));
	}
	return reaped;
}
