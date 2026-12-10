// Sticky Poteto Mode: once `/skill:poteto-mode` or `/poteto-mode` runs, the footer shows it, every turn is
// reminded of the skill, and the choice survives a resume. Ported from @casualjim/pi-pstack (MIT).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const ENTRY = "pstack-mode";
const STATUS = "pstack: poteto mode";
const SKILL = fileURLToPath(new URL("../../pstack/skills/poteto-mode/SKILL.md", import.meta.url));

/** The last `pstack-mode` entry on the branch decides; none means off. */
export function enabled(entries: { type: string; customType?: string; data?: unknown }[]): boolean {
	let on = false;
	for (const e of entries) if (e.type === "custom" && e.customType === ENTRY) on = Boolean((e.data as { enabled?: boolean })?.enabled);
	return on;
}

export const startsMode = (text: string) => /^\/skill:poteto-mode(?:\s|$)/.test(text);

export default function (pi: ExtensionAPI) {
	let on = false;
	const set = (value: boolean, ctx: { hasUI: boolean; ui: { setStatus(key: string, text: string | undefined): void } }) => {
		on = value;
		pi.appendEntry(ENTRY, { enabled: value });
		if (ctx.hasUI) ctx.ui.setStatus(ENTRY, value ? STATUS : undefined);
	};

	pi.on("session_start", (_e, ctx) => {
		on = enabled(ctx.sessionManager.getBranch() as any);
		if (ctx.hasUI) ctx.ui.setStatus(ENTRY, on ? STATUS : undefined);
	});

	pi.on("input", (event, ctx) => {
		if (startsMode(event.text) && !on) set(true, ctx);
		return { action: "continue" } as const;
	});

	pi.on("before_agent_start", (event) => {
		if (!on) return;
		const reminder = `Pstack Poteto Mode is on for this session. Keep following it: pick and read the matching playbook, delegate through the subagent tool when it helps, verify real behavior, and name only principles that changed a decision. The skill is at ${SKILL}.`;
		const sections = event.systemPromptOptions?.sections;
		if (sections) sections.pstack = reminder; // a section keeps the prompt cache, unlike replacing the prompt
		else return { systemPrompt: `${event.systemPrompt}\n\n${reminder}` };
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
