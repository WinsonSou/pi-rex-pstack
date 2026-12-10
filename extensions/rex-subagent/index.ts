// `subagent` tool: each task runs as a child Pi in its own Rex pane beside the caller.
// The call blocks until every foreground child settles; a background child reports later as its own message.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { StringEnum } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { registry } from "./background.ts";
import { abandon, jobDir, list, reap, save, stateDir, type Job, type Launching, type Running } from "./jobs.ts";
import { loadConfig, resolveTask, type Config } from "./config.ts";
import { DEFAULT_MAX_DEPTH, DEPTH_ENV, depth, refuse } from "./depth.ts";
import { retry, THINKING, type Attempt, type Source, type Thinking } from "./models.ts";
import { baseline, filesChanged, toolArgs, type Baseline } from "./readonly.ts";
import { cleanup, format } from "./worktree.ts";

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const CHILD = join(HERE, "child.ts");

const rex = async (...args: string[]) => (await run("rex", args, { maxBuffer: 64 << 20 })).stdout;

const Task = Type.Object({
	task: Type.String({ description: "Self-contained brief for the child." }),
	name: Type.Optional(Type.String({ description: "Short pane label." })),
	agent: Type.Optional(Type.String({ description: "Role from agents/, such as poteto-agent or comment-sicko. Omit for a general-purpose child." })),
	model: Type.Optional(Type.String({ description: "Pi model id (provider/id) or a pstack slug such as claude-opus-5-5-high-fast, or a comma-separated list to fall back on when a model errors. Omit or inherit-parent for the parent model." })),
	thinking: Type.Optional(StringEnum(THINKING)),
	readonly: Type.Optional(Type.Boolean({ description: "Child may read and run commands but must not edit files." })),
	worktree: Type.Optional(Type.Boolean({ description: "Run in a fresh git worktree on a new branch from HEAD." })),
	cwd: Type.Optional(Type.String()),
	background: Type.Optional(Type.Boolean({ description: "Return at once; the child's report arrives later as its own message." })),
});

interface Outcome {
	name: string;
	ok: boolean;
	text: string;
	block?: string;
	worktree?: string;
	note?: string;
	model?: string;
	changed?: string;
}

/** The role file's body for the child's system prompt, and its frontmatter `model:` line. */
function role(agent: string | undefined): { prompt?: string; model?: string } {
	if (!agent || agent === "generalPurpose") return {};
	const file = join(ROOT, "pstack", "agents", `${agent}.md`);
	if (!existsSync(file)) throw new Error(`unknown agent "${agent}"; roles live in ${join(ROOT, "pstack", "agents")}`);
	const text = readFileSync(file, "utf8");
	const front = text.match(/^---\n([\s\S]*?)\n---\n/);
	return { prompt: text.slice(front?.[0].length ?? 0), model: front?.[1].match(/^model:\s*(\S+)\s*$/m)?.[1] };
}

/** `model: a failed (400 …), b done high (task)`; one attempt reads `model: b high (task)` as before. */
const modelLine = (thinking: string | undefined, src: { model: Source; thinking: Source }) => (tried: string[]) =>
	`model: ${tried.length > 1 ? tried.join(", ") : (tried[0]?.split(" ")[0] ?? "(parent)")} ${thinking ?? "(default)"} (${src.model}${src.thinking === src.model ? "" : `, thinking: ${src.thinking}`})`;

async function worktree(cwd: string, id: string): Promise<string> {
	const path = join(stateDir(), "worktrees", id);
	await run("git", ["-C", cwd, "worktree", "add", "-b", `pi-rex/${id}`, path, "HEAD"]);
	return path;
}

// Resolves the task's models once, opens the first attempt's pane, and returns its job with a promise for the
// task's outcome. A model error relaunches the task on the next model in a fresh pane; `onAttempt` hears each new job.
async function start(t: Type.Static<typeof Task>, cfg: Config, anchor: string, split: string, ctx: any, signal?: AbortSignal, onAttempt?: (job: Running) => void) {
	const name = t.name ?? t.agent ?? "subagent";
	const parent = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
	const roleFile = role(t.agent);
	const r = resolveTask({ ...t, thinking: t.thinking as Thinking | undefined }, roleFile, { model: parent, thinking: ctx.thinkingLevel }, ctx.modelRegistry.getAvailable(), cfg);
	if ("error" in r) throw new Error(r.error); // before any worktree, record or pane exists
	const models = [r.model, ...(r.fallbacks ?? [])];
	const line = modelLine(r.thinking, r.source);

	const first = await launch(t, roleFile, models[0], r.thinking, anchor, split, ctx);
	const tried: string[] = [];
	const meta = () => ({ note: r.note, model: line(tried) });
	const done = (async (): Promise<Outcome> => {
		let cur = first;
		for (let i = 0; ; i++) {
			if (signal?.aborted) {
				await abandon(cur.job);
				tried.push(`${models[i] ?? "(parent)"} cancelled`);
				return { name, ok: false, text: "cancelled", ...meta() };
			}
			const o = await finish(cur.job, cur.dir, cur.before, signal);
			if (!retry(o.attempt, i, models.length) || signal?.aborted) {
				tried.push(`${models[i] ?? "(parent)"} ${o.attempt === "model error" ? `failed (${short(o.text)})` : o.attempt}`);
				return { ...o, ...meta() };
			}
			tried.push(`${models[i] ?? "(parent)"} failed (${short(o.text)})`);
			// The failed attempt's pane is closed and its record says why, so only the last attempt is left to inspect.
			save({ ...cur.job, state: "failed", exitCode: o.exitCode, retried: `model error, relaunched on ${models[i + 1]}` } as Job);
			await rex("block", "close", cur.job.block).catch(() => {});
			try {
				cur = await launch(t, roleFile, models[i + 1], r.thinking, anchor, split, ctx);
			} catch (e: any) {
				tried.push(`${models[i + 1]} launch failed`);
				return { name, ok: false, text: `launch failed: ${e?.message ?? e}`, ...meta() };
			}
			onAttempt?.(cur.job);
		}
	})();
	return { job: first.job, done };
}

const short = (text: string) => text.replace(/^child's model failed: /, "").split("\n")[0].slice(0, 80);

// One attempt: a job record, its pane, and the snapshot that `files changed` compares against.
async function launch(t: Type.Static<typeof Task>, roleFile: { prompt?: string }, model: string | undefined, thinking: Thinking | undefined, anchor: string, split: string, ctx: any) {
	const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
	const name = t.name ?? t.agent ?? "subagent";
	const dir = jobDir(id);
	const cwd = t.worktree ? await worktree(t.cwd ?? ctx.cwd, id) : (t.cwd ?? ctx.cwd);
	const wt = t.worktree ? { worktree: cwd } : {};
	// On disk before the split, so a parent that dies mid-launch still leaves a record naming the job.
	const job: Launching = { id, name, parentPid: process.pid, anchorBlock: anchor, cwd, ...wt, state: "launching" };
	save(job);

	const extra = [
		roleFile.prompt,
		t.readonly ? "Read-only task: do not create, edit, or delete files." : undefined,
		t.worktree ? `You are in your own git worktree at ${cwd}. Commit your work there.` : undefined,
	].filter(Boolean);
	const piArgs = ["-e", CHILD, ...toolArgs(t.readonly)];
	const before = await baseline(cwd);
	if (model) piArgs.push("--model", model);
	if (thinking) piArgs.push("--thinking", thinking);
	if (extra.length) {
		writeFileSync(join(dir, "role.md"), extra.join("\n\n"));
		piArgs.push("--append-system-prompt", join(dir, "role.md"));
	}
	writeFileSync(join(dir, "brief.md"), t.task);
	piArgs.push("--", t.task); // "--" so a brief starting with "/" or "@" stays a message

	// Rex panes do not inherit this process's env, so a child would otherwise read ~/.pi/agent, not the parent's agent dir.
	const agentDir = process.env.PI_CODING_AGENT_DIR ? ["--env", `PI_CODING_AGENT_DIR=${process.env.PI_CODING_AGENT_DIR}`] : [];
	let block: string;
	try {
		const out = JSON.parse(
			await rex("split", "-b", anchor, "--split", split, "--focus=false", "--keep-open", "--json", "--label", name,
				"-c", cwd, "--env", `PI_REX_JOB_DIR=${dir}`, "--env", `${DEPTH_ENV}=${depth() + 1}`, ...agentDir, "--", "pi", ...piArgs),
		);
		block = out.block_ids[0];
	} catch (e) {
		await abandon(job); // no pane exists, so this only settles the record
		throw e;
	}
	const running: Running = { ...job, state: "running", block };
	save(running);
	return { job: running, dir, before };
}

async function finish(job: Running, dir: string, before: Baseline | undefined, signal?: AbortSignal): Promise<Outcome & { attempt: Attempt; exitCode?: number }> {
	const { block, name } = job;
	// Closing the pane makes `rex wait` return, so the cancel is not stuck behind the child.
	const onAbort = () => void abandon(job).catch(() => {});
	signal?.addEventListener("abort", onAbort, { once: true });

	let exit = 0;
	try {
		await rex("wait", block, "--json");
	} catch (e: any) {
		exit = e.code ?? 1;
	} finally {
		signal?.removeEventListener("abort", onAbort);
	}
	if (signal?.aborted) return { name, ok: false, text: "cancelled", attempt: "cancelled" };

	const resultFile = join(dir, "result.md");
	const ok = exit === 0 && existsSync(resultFile);
	const settled = { ...job, exitCode: exit };
	save(ok ? { ...settled, state: "done" } : { ...settled, state: "failed" });
	const errorFile = join(dir, "error.md");
	const modelError = !ok && existsSync(errorFile);
	const text = ok
		? readFileSync(resultFile, "utf8")
		: modelError
			? `child's model failed: ${readFileSync(errorFile, "utf8")}`
			: `child exited ${exit} without a result. Last screen:\n${await rex("capture", "-b", block, "--trim").catch(() => "(pane gone)")}`;
	if (ok) await rex("block", "close", block).catch(() => {});
	const attempt: Attempt = ok ? "done" : modelError ? "model error" : "failed";
	return { name, ok, text, attempt, exitCode: exit, block: ok ? undefined : block, worktree: job.worktree, changed: await filesChanged(before) };
}

type Registry = ReturnType<typeof registry<Running & { stop: AbortController; current: Running }>>;

const subagent = (bg: Registry) => defineTool({
	name: "subagent",
	label: "Subagent",
	description:
		"Delegate work to child Pi agents, each in its own Rex pane beside you. Pass `tasks` to run several in parallel. " +
		"Blocks until all finish and returns each child's final answer. A failed child's pane stays open for inspection. " +
		"A `background` task returns at once and its report arrives later as its own message.",
	parameters: Type.Object({
		tasks: Type.Array(Task, { minItems: 1, maxItems: 8 }),
	}),
	async execute(_id, params, signal, onUpdate, ctx) {
		const anchor = process.env.REX_BLOCK;
		if (!anchor) throw new Error("subagent needs Pi running inside a Rex pane (REX_BLOCK is unset).");
		const cfg = loadConfig(); // a malformed config fails the whole call once, naming its path
		const refused = refuse(depth(), cfg.maxDepth ?? DEFAULT_MAX_DEPTH);
		if (refused) throw new Error(refused); // before any worktree, record or pane exists
		await reap().catch(() => {}); // panes left by a parent that died before this one started
		onUpdate?.({ content: [{ type: "text", text: `launching ${params.tasks.length} child pane(s)` }], details: {} });
		// First child opens right of the caller; each later one splits below the previous child.
		const pending: Promise<Outcome>[] = [];
		const started: string[] = [];
		let at = anchor;
		let dir = "right";
		for (const t of params.tasks) {
			const name = t.name ?? t.agent ?? "subagent";
			if (signal?.aborted) {
				pending.push(Promise.resolve({ name, ok: false, text: "cancelled" }));
				continue;
			}
			try {
				// A background child outlives this call, so its own controller, not the call's signal, cancels it.
				const stop = t.background ? new AbortController() : undefined;
				let entry: (Running & { stop: AbortController; current: Running }) | undefined;
				// A retry is a new job and pane; `current` follows it so shutdown closes the live pane, not a closed one.
				const { job, done } = await start(t, cfg, at, dir, ctx, stop?.signal ?? signal, (j) => entry && (entry.current = j));
				if (stop) {
					bg.add((entry = { ...job, stop, current: job }), done.then((o) => report([o]).content[0].text));
					started.push(`## ${name}: started in background (job ${job.id}, pane ${job.block})`);
				} else pending.push(done);
				[at, dir] = [job.block, "below"];
			} catch (e: any) {
				pending.push(Promise.resolve({ name, ok: false, text: `launch failed: ${e?.message ?? e}` }));
			}
		}
		const out = report(await Promise.all(pending));
		if (started.length) out.content[0].text = [...started, out.content[0].text].filter(Boolean).join("\n\n");
		return out;
	},
});

function report(outcomes: Outcome[]) {
	const text = outcomes
		.map((o) => {
			const meta = [o.note, o.changed, o.worktree && `worktree: ${o.worktree} (remove with subagent_cleanup when merged)`, o.block && `pane kept open: ${o.block}`, o.model].filter(Boolean);
			return `## ${o.name}: ${o.ok ? "done" : "failed"}\n${meta.map((m) => `> ${m}\n`).join("")}\n${o.text}`;
		})
		.join("\n\n");
	return { content: [{ type: "text" as const, text }], details: { outcomes } };
}

const subagentCleanup = defineTool({
	name: "subagent_cleanup",
	label: "Subagent cleanup",
	description:
		"Remove subagent worktrees and their pi-rex/<id> branches. Pass `id` or `all: true`. Without `force`, only clean worktrees " +
		"whose branch is merged into the source repo's HEAD are removed; the rest are kept with a reason. A running child's worktree is always kept.",
	parameters: Type.Object({
		id: Type.Optional(Type.String({ description: "Job id from the subagent report." })),
		all: Type.Optional(Type.Boolean({ description: "Every worktree in the ledger." })),
		force: Type.Optional(Type.Boolean({ description: "Also remove dirty or unmerged worktrees, deleting their branch with -D." })),
	}),
	async execute(_id, params) {
		const outcomes = await cleanup(params);
		return { content: [{ type: "text" as const, text: format(outcomes) }], details: { outcomes } };
	},
});

const subagentCancel = (bg: Registry) => defineTool({
	name: "subagent_cancel",
	label: "Subagent cancel",
	description: "Stop one running background child by its job id: closes its pane, marks it cancelled, and no report arrives for it.",
	parameters: Type.Object({ id: Type.String({ description: "Job id the subagent call printed when it started the child." }) }),
	async execute(_id, { id }) {
		const job = await bg.cancel(id);
		const state = job ? "cancelled" : list().find((j) => j.id === id)?.state;
		const text = job
			? `cancelled ${job.name} (job ${id}, pane ${job.block} closed)`
			: !state
				? `no job ${id}; nothing changed`
				: state === "launching" || state === "running"
					? `job ${id} is not a background child of this session; nothing changed (Escape cancels a foreground call)`
					: `job ${id} already ${state}; nothing changed`;
		return { content: [{ type: "text" as const, text }], details: { id, state } };
	},
});

export default function (pi: ExtensionAPI) {
	const bg: Registry = registry(
		(content) => void pi.sendMessage({ customType: "rex-subagent", content, display: true }, { deliverAs: "followUp", triggerTurn: true }),
		// Aborting first makes finish() return "cancelled" without saving, so the record stays cancelled.
		(job) => (job.stop.abort(), abandon(job.current)),
	);
	pi.registerTool(subagent(bg));
	pi.registerTool(subagentCleanup);
	pi.registerTool(subagentCancel(bg));
	pi.on("session_shutdown", () => bg.shutdown()); // its sendMessage goes stale, so stop rather than report
	pi.on("session_start", () => {
		void reap().catch(() => {}); // a parent killed with SIGINT, SIGKILL or a crash leaves its panes to the next Pi
	});
}
