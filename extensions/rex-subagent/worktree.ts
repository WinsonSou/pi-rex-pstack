// Worktrees a child ran in outlive it. Cleanup removes one with its `pi-rex/<id>` branch only when nothing is lost,
// and names the reason for every one it keeps.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { list, type Job } from "./jobs.ts";

const run = promisify(execFile);
const git = async (cwd: string, ...args: string[]) => (await run("git", ["-C", cwd, ...args], { maxBuffer: 64 << 20 })).stdout;

export type Reason = "child still running" | "uncommitted changes" | "not merged" | "missing";
export type Decision = { kind: "remove" } | { kind: "keep"; reason: Reason };

/** What cleanup must know about one worktree, gathered before deciding. */
export interface Facts {
	state: Job["state"];
	exists: boolean;
	clean: boolean; // `git status --porcelain` is empty
	merged: boolean; // the branch is an ancestor of the source repo's HEAD
}

export function decide(f: Facts, force = false): Decision {
	// A live child is in that directory, so not even force removes it.
	if (f.state === "launching" || f.state === "running") return { kind: "keep", reason: "child still running" };
	if (!f.exists) return { kind: "keep", reason: "missing" };
	if (!force && !f.clean) return { kind: "keep", reason: "uncommitted changes" };
	if (!force && !f.merged) return { kind: "keep", reason: "not merged" };
	return { kind: "remove" };
}

export const branchOf = (job: Job) => `pi-rex/${job.id}`;

/** The repo the worktree was added from: the parent of the shared git dir. */
const sourceRepo = async (path: string) => dirname((await git(path, "rev-parse", "--path-format=absolute", "--git-common-dir")).trim());

async function facts(job: Job & { worktree: string }): Promise<Facts & { repo?: string }> {
	if (!existsSync(job.worktree)) return { state: job.state, exists: false, clean: false, merged: false };
	const repo = await sourceRepo(job.worktree);
	const clean = (await git(job.worktree, "status", "--porcelain")) === "";
	// Exit 1 is "not an ancestor"; a branch with no commits past its base is an ancestor, so it counts as merged.
	const merged = await git(repo, "merge-base", "--is-ancestor", branchOf(job), "HEAD").then(() => true, () => false);
	return { state: job.state, exists: true, clean, merged, repo };
}

export interface Outcome {
	job: Job & { worktree: string };
	decision: Decision;
	error?: string; // the decision was remove but git refused
}

/** Decide, then act, for one job (`id`) or every worktree job (`all`). Safe to run twice. */
export async function cleanup({ id, all, force = false }: { id?: string; all?: boolean; force?: boolean }): Promise<Outcome[]> {
	if (!id === !all) throw new Error("subagent_cleanup takes exactly one of `id` or `all: true`.");
	const jobs = list().filter((j): j is Job & { worktree: string } => !!j.worktree && (all || j.id === id));
	if (id && !jobs.length) throw new Error(`no worktree job "${id}" in the ledger`);
	const out: Outcome[] = [];
	for (const job of jobs) {
		const f = await facts(job);
		const decision = decide(f, force);
		const o: Outcome = { job, decision };
		if (decision.kind === "remove") {
			try {
				await git(f.repo!, "worktree", "remove", ...(force ? ["--force"] : []), job.worktree);
				await git(f.repo!, "branch", force ? "-D" : "-d", branchOf(job));
			} catch (e: any) {
				o.error = (e?.stderr || e?.message || String(e)).trim();
			}
		}
		out.push(o);
	}
	return out;
}

/** One line per candidate; a missing worktree was already cleaned up, so it is not news. */
export function format(outcomes: Outcome[]): string {
	const lines = outcomes.flatMap(({ job, decision, error }) => {
		if (error) return [`failed ${job.id}: ${error} (${job.worktree})`];
		if (decision.kind === "remove") return [`removed ${job.id} (${branchOf(job)})`];
		if (decision.reason === "missing") return [];
		return [`kept ${job.id}: ${decision.reason} (${job.worktree})`];
	});
	return lines.length ? lines.join("\n") : "nothing to clean up";
}
