// The user's one place to pick each agent's model: $PI_CODING_AGENT_DIR/rex-subagent/config.json.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolve, THINKING, type Resolution, type Thinking } from "./models.ts";

export interface ConfigLevel {
	model?: string;
	thinking?: Thinking;
}

export interface Config {
	default?: ConfigLevel;
	agents?: Record<string, ConfigLevel>;
	/** The guard extension's switch; only `false` turns it off. */
	confirmExternalActions?: boolean;
	/** Add poteto-mode's routing rule to every session's prompt. Off when missing. */
	autoPotetoMode?: boolean;
	/** How deep subagents may nest; the top Pi is depth 0. Unset means DEFAULT_MAX_DEPTH. */
	maxDepth?: number;
}

export const configPath = () =>
	join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent"), "rex-subagent", "config.json");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function level(v: unknown, where: string, file: string): ConfigLevel {
	const bad = (why: string) => new Error(`${file}: ${where} ${why}`);
	if (!isObject(v)) throw bad("must be an object");
	if (v.model !== undefined && typeof v.model !== "string") throw bad("model must be a string");
	if (v.thinking !== undefined && !THINKING.includes(v.thinking as Thinking)) throw bad(`thinking must be one of ${THINKING.join(", ")}`);
	return { model: v.model as string | undefined, thinking: v.thinking as Thinking | undefined };
}

/** A missing file is `{}`. Bad JSON or a wrong field type throws, naming the file. */
export function loadConfig(file = configPath()): Config {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (e: any) {
		if (e?.code === "ENOENT") return {};
		throw e;
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e: any) {
		throw new Error(`${file}: invalid JSON: ${e.message}`);
	}
	if (!isObject(raw)) throw new Error(`${file}: must be a JSON object`);
	const out: Config = {};
	if (raw.default !== undefined) out.default = level(raw.default, "default", file);
	if (raw.agents !== undefined) {
		if (!isObject(raw.agents)) throw new Error(`${file}: agents must be an object`);
		out.agents = Object.fromEntries(Object.entries(raw.agents).map(([k, v]) => [k, level(v, `agents.${k}`, file)]));
	}
	// A non-boolean is dropped, not thrown, so a typo keeps the guard on and the models still load.
	if (typeof raw.confirmExternalActions === "boolean") out.confirmExternalActions = raw.confirmExternalActions;
	if (raw.autoPotetoMode !== undefined) {
		if (typeof raw.autoPotetoMode !== "boolean") throw new Error(`${file}: autoPotetoMode must be a boolean`);
		out.autoPotetoMode = raw.autoPotetoMode;
	}
	if (raw.maxDepth !== undefined) {
		if (!Number.isInteger(raw.maxDepth) || (raw.maxDepth as number) < 0) throw new Error(`${file}: maxDepth must be a non-negative integer`);
		out.maxDepth = raw.maxDepth as number;
	}
	return out;
}

/** One task's model, highest level first: task, config agent, role file, config default, parent. */
export function resolveTask(
	t: { agent?: string; model?: string; thinking?: Thinking },
	role: { model?: string },
	parent: { model?: string; thinking?: Thinking },
	available: { provider: string; id: string }[],
	cfg: Config,
	file = configPath(),
): Resolution {
	const agent = t.agent ? cfg.agents?.[t.agent] : undefined; // a key for an agent that does not exist is never read
	const r = resolve(
		[
			{ source: "task", model: t.model, thinking: t.thinking },
			{ source: "config agent", ...agent },
			{ source: "role file", model: role.model },
			{ source: "config default", ...cfg.default },
			{ source: "parent", ...parent },
		],
		available,
	);
	return "error" in r && r.error.includes(" from config ") ? { error: `${r.error} (${file})` } : r;
}
