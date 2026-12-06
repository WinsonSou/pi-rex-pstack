// `subagent` tool: each task runs as a child Pi in its own Rex pane beside the caller.
// The call blocks until every child settles, then returns each child's final answer.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { StringEnum } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { resolveModel, THINKING } from "./models.ts";

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CHILD = join(HERE, "child.ts");
const STATE = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "pi-rex-pstack");

const rex = async (...args: string[]) => (await run("rex", args, { maxBuffer: 64 << 20 })).stdout;

const Task = Type.Object({
	task: Type.String({ description: "Self-contained brief for the child." }),
	name: Type.Optional(Type.String({ description: "Short pane label." })),
	agent: Type.Optional(Type.String({ description: "Role from agents/, such as poteto-agent or comment-sicko. Omit for a general-purpose child." })),
	model: Type.Optional(Type.String({ description: "Pi model id (provider/id) or a pstack slug such as claude-opus-5-5-high-fast. Omit or inherit-parent for the parent model." })),
	thinking: Type.Optional(StringEnum(THINKING)),
	readonly: Type.Optional(Type.Boolean({ description: "Child may read and run commands but must not edit files." })),
	worktree: Type.Optional(Type.Boolean({ description: "Run in a fresh git worktree on a new branch from HEAD." })),
	cwd: Type.Optional(Type.String()),
});

interface Outcome {
	name: string;
	ok: boolean;
	text: string;
	block?: string;
	worktree?: string;
	note?: string;
}

function rolePrompt(agent: string | undefined): string | undefined {
	if (!agent || agent === "generalPurpose") return undefined;
	const file = join(ROOT, "pstack", "agents", `${agent}.md`);
	if (!existsSync(file)) throw new Error(`unknown agent "${agent}"; roles live in ${join(ROOT, "pstack", "agents")}`);
	return readFileSync(file, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
}

async function worktree(cwd: string, id: string): Promise<string> {
	const path = join(STATE, "worktrees", id);
	await run("git", ["-C", cwd, "worktree", "add", "-b", `pi-rex/${id}`, path, "HEAD"]);
	return path;
}

// Opens the pane and returns its block id with a promise for the child's outcome.
async function start(t: typeof Task.static, anchor: string, split: string, ctx: any, signal?: AbortSignal) {
	const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
	const name = t.name ?? t.agent ?? "subagent";
	const dir = join(STATE, "jobs", id);
	mkdirSync(dir, { recursive: true });

	const parent = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
	const r = resolveModel(t.model, ctx.modelRegistry.getAvailable());
	const model = r.model ?? parent;
	const thinking = t.thinking ?? r.thinking ?? ctx.thinkingLevel;

	const cwd = t.worktree ? await worktree(t.cwd ?? ctx.cwd, id) : (t.cwd ?? ctx.cwd);
	const extra = [
		rolePrompt(t.agent),
		t.readonly ? "Read-only task: do not create, edit, or delete files." : undefined,
		t.worktree ? `You are in your own git worktree at ${cwd}. Commit your work there.` : undefined,
	].filter(Boolean);
	const piArgs = ["-e", CHILD];
	if (model) piArgs.push("--model", model);
	if (thinking) piArgs.push("--thinking", thinking);
	if (extra.length) {
		writeFileSync(join(dir, "role.md"), extra.join("\n\n"));
		piArgs.push("--append-system-prompt", join(dir, "role.md"));
	}
	writeFileSync(join(dir, "brief.md"), t.task);
	piArgs.push("--", t.task); // "--" so a brief starting with "/" or "@" stays a message

	const out = JSON.parse(
		await rex("split", "-b", anchor, "--split", split, "--focus=false", "--keep-open", "--json", "--label", name,
			"-c", cwd, "--env", `PI_REX_JOB_DIR=${dir}`, "--", "pi", ...piArgs),
	);
	const block: string = out.block_ids[0];
	return { block, done: finish(block, name, dir, t.worktree ? cwd : undefined, r.note, signal) };
}

async function finish(block: string, name: string, dir: string, wt: string | undefined, note: string | undefined, signal?: AbortSignal): Promise<Outcome> {
	const abort = () => void rex("block", "close", block).catch(() => {});
	signal?.addEventListener("abort", abort, { once: true });

	let exit = 0;
	try {
		await rex("wait", block, "--json");
	} catch (e: any) {
		exit = e.code ?? 1;
	} finally {
		signal?.removeEventListener("abort", abort);
	}
	if (signal?.aborted) return { name, ok: false, text: "cancelled", note };

	const resultFile = join(dir, "result.md");
	const ok = exit === 0 && existsSync(resultFile);
	const text = ok
		? readFileSync(resultFile, "utf8")
		: `child exited ${exit} without a result. Last screen:\n${await rex("capture", "-b", block, "--trim").catch(() => "(pane gone)")}`;
	if (ok) await rex("block", "close", block).catch(() => {});
	return { name, ok, text, block: ok ? undefined : block, worktree: wt, note };
}

const subagent = defineTool({
	name: "subagent",
	label: "Subagent",
	description:
		"Delegate work to child Pi agents, each in its own Rex pane beside you. Pass `tasks` to run several in parallel. " +
		"Blocks until all finish and returns each child's final answer. A failed child's pane stays open for inspection.",
	parameters: Type.Object({
		tasks: Type.Array(Task, { minItems: 1, maxItems: 8 }),
	}),
	async execute(_id, params, signal, onUpdate, ctx) {
		const anchor = process.env.REX_BLOCK;
		if (!anchor) throw new Error("subagent needs Pi running inside a Rex pane (REX_BLOCK is unset).");
		onUpdate?.({ content: [{ type: "text", text: `launching ${params.tasks.length} child pane(s)` }], details: {} });
		// First child opens right of the caller; each later one splits below the previous child.
		const pending: Promise<Outcome>[] = [];
		let at = anchor;
		let dir = "right";
		for (const t of params.tasks) {
			const name = t.name ?? t.agent ?? "subagent";
			try {
				const { block, done } = await start(t, at, dir, ctx, signal);
				pending.push(done);
				[at, dir] = [block, "below"];
			} catch (e: any) {
				pending.push(Promise.resolve({ name, ok: false, text: `launch failed: ${e?.message ?? e}` }));
			}
		}
		return report(await Promise.all(pending));
	},
});

function report(outcomes: Outcome[]) {
	const text = outcomes
		.map((o) => {
			const meta = [o.note, o.worktree && `worktree: ${o.worktree}`, o.block && `pane kept open: ${o.block}`].filter(Boolean);
			return `## ${o.name}: ${o.ok ? "done" : "failed"}\n${meta.map((m) => `> ${m}\n`).join("")}\n${o.text}`;
		})
		.join("\n\n");
	return { content: [{ type: "text" as const, text }], details: { outcomes } };
}

export default function (pi: ExtensionAPI) {
	pi.registerTool(subagent);
}
