// Read-only children lose `edit` and `write`, but `bash` can still write files, so every child's
// report also counts the files it changed. The count is evidence, not a sandbox.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export const READONLY_TOOLS = ["read", "bash", "grep", "find", "ls"];

/** Pi argv for a child's tool allowlist: read-only drops edit and write; writable keeps Pi's defaults. */
export const toolArgs = (readonly?: boolean): string[] => (readonly ? ["-t", READONLY_TOOLS.join(",")] : []);

export interface Baseline {
	root: string;
	head: string;
	dirty: Set<string>;
}

const git = async (cwd: string, ...args: string[]) => (await run("git", ["-C", cwd, ...args], { maxBuffer: 64 << 20 })).stdout;

// Paths that differ from `head`, committed or not, plus untracked ones, all relative to the repo root.
async function touched(root: string, head: string): Promise<Set<string>> {
	const [diff, untracked] = await Promise.all([
		git(root, "diff", "--name-only", "--no-renames", head),
		git(root, "ls-files", "--others", "--exclude-standard"),
	]);
	return new Set((diff + untracked).split("\n").filter(Boolean));
}

/** Snapshot before the child starts; undefined outside a git repo with a commit. */
export async function baseline(cwd: string): Promise<Baseline | undefined> {
	try {
		const root = (await git(cwd, "rev-parse", "--show-toplevel")).trim();
		const head = (await git(root, "rev-parse", "HEAD")).trim();
		return { root, head, dirty: await touched(root, head) };
	} catch {
		return undefined;
	}
}

/** The report line: files the child changed since `baseline`, commits included. */
// shortcut: a file already dirty before the child ran is not counted again, hash contents if that misleads
export async function filesChanged(b: Baseline | undefined): Promise<string> {
	if (!b) return "files changed: unknown (not a git repo)";
	try {
		const now = await touched(b.root, b.head);
		return `files changed: ${[...now].filter((p) => !b.dirty.has(p)).length}`;
	} catch (e: any) {
		return `files changed: unknown (${e?.message ?? e})`;
	}
}
