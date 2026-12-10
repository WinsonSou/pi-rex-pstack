// Sticky Poteto Mode: once `/skill:poteto-mode` or `/poteto-mode` runs, the footer shows it, every turn is
// reminded of the skill, and the choice survives a resume. Ported from @casualjim/pi-pstack (MIT).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig } from "../rex-subagent/config.ts";

const ENTRY = "pstack-mode";
const STATUS = "pstack: poteto mode";
const SKILL = fileURLToPath(new URL("../../pstack/skills/poteto-mode/SKILL.md", import.meta.url));

/** The last `pstack-mode` entry on the branch decides; none means off. */
export function enabled(entries: { type: string; customType?: string; data?: unknown }[]): boolean {
	let on = false;
	for (const e of entries) if (e.type === "custom" && e.customType === ENTRY) on = Boolean((e.data as { enabled?: boolean })?.enabled);
	return on;
}

const ADAPTER = fileURLToPath(new URL("../../pstack/docs/harness/pi-rex.md", import.meta.url));

// Adapted from qiwihui/pstack-all's session-start hook. Added only when `autoPotetoMode` is on.
export const ROUTING = `Use the poteto-mode skill when a task meets any of these:
- it touches more than one file, or changes a signature other files call
- it involves a design or architecture choice
- it is a bug whose cause is not yet known, or a performance issue
For such a task, your first tool call is a read of ${SKILL}; then follow it, as if the user typed /skill:poteto-mode. It routes to the right pstack skill from there. For smaller tasks, such as a contained change to one file with an obvious test, a question, or a one-line edit, work directly and verify on the real artifact.
Map the Cursor names in pstack skills through the Pi adapter at ${ADAPTER}. User instructions (AGENTS.md, direct requests) take precedence over this rule.`;

/** A `read` of the poteto-mode SKILL.md, or a bash command that prints it. */
export const readsSkill = (tool: string, input: { path?: unknown; command?: unknown }) =>
	/(^|\/)poteto-mode\/SKILL\.md\b/.test(String((tool === "read" ? input.path : tool === "bash" ? input.command : "") ?? ""));

export const startsMode = (text: string) => /^\/skill:poteto-mode(?:\s|$)/.test(text);

export default function (pi: ExtensionAPI) {
	let on = false;
	let auto = false;
	const set = (value: boolean, ctx: { hasUI: boolean; ui: { setStatus(key: string, text: string | undefined): void } }) => {
		on = value;
		pi.appendEntry(ENTRY, { enabled: value });
		if (ctx.hasUI) ctx.ui.setStatus(ENTRY, value ? STATUS : undefined);
	};

	pi.on("session_start", (_e, ctx) => {
		on = enabled(ctx.sessionManager.getBranch() as any);
		try {
			auto = loadConfig().autoPotetoMode === true;
		} catch (e: any) {
			auto = false; // the subagent tool reports a bad config when it runs
			if (ctx.hasUI) ctx.ui.notify(`poteto-mode: ${e.message}`, "warning");
		}
		if (ctx.hasUI) ctx.ui.setStatus(ENTRY, on ? STATUS : undefined);
	});

	pi.on("input", (event, ctx) => {
		if (startsMode(event.text) && !on) set(true, ctx);
		return { action: "continue" } as const;
	});

	pi.on("tool_call", (event, ctx) => {
		if (auto && !on && readsSkill(event.toolName, event.input)) set(true, ctx);
	});

	pi.on("before_agent_start", (event) => {
		const add: Record<string, string> = {};
		if (auto) add.pstack_routing = ROUTING;
		if (on) add.pstack = `Pstack Poteto Mode is on for this session. Keep following it: pick and read the matching playbook, delegate through the subagent tool when it helps, verify real behavior, and name only principles that changed a decision. The skill is at ${SKILL}.`;
		if (!Object.keys(add).length) return;
		const sections = event.systemPromptOptions?.sections;
		if (sections) Object.assign(sections, add); // a section keeps the prompt cache, unlike replacing the prompt
		else return { systemPrompt: [event.systemPrompt, ...Object.values(add)].join("\n\n") };
	});

	pi.registerCommand("poteto-mode", {
		description: "Turn sticky Poteto Mode on for this session. Usage: /poteto-mode [task] | /poteto-mode off",
		handler: async (args, ctx) => {
			if (/^(off|disable|stop)$/i.test(args.trim())) {
				set(false, ctx);
				ctx.ui.notify("Poteto Mode off for this session.", "info");
				return;
			}
			set(true, ctx);
			pi.sendUserMessage(`/skill:poteto-mode${args.trim() ? ` ${args.trim()}` : ""}`);
		},
	});
}
