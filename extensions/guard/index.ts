// Asks before a bash command that pushes, changes a PR, merges, deploys, changes infrastructure or deletes
// recursively. Pattern list and tool_call handler ported from @casualjim/pi-pstack (MIT).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig } from "../rex-subagent/config.ts";

// Global flags between the tool and its subcommand, such as `git -C dir push` or `kubectl -n ns delete`.
const F = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*`;
const PATTERNS: [RegExp, string][] = [
	[new RegExp(String.raw`\bgit${F}\s+push\b`), "git push"],
	[new RegExp(String.raw`\bgh${F}\s+pr\s+(create|edit|merge|close)\b`), "GitHub pull-request mutation"],
	[new RegExp(String.raw`\bgt${F}\s+(submit|merge|create)\b`), "Graphite mutation"],
	[new RegExp(String.raw`\b(terraform|tofu)${F}\s+(apply|destroy)\b`), "infrastructure mutation"],
	[new RegExp(String.raw`\bkubectl${F}\s+(apply|delete|rollout)\b`), "Kubernetes mutation"],
	[new RegExp(String.raw`\b(vercel|flyctl|railway)${F}\s+(deploy|promote)\b`), "deployment"],
	// Any argument of the same rm: `rm -rf x`, `rm -f -r x`, `rm x -R`, `rm --recursive x`.
	[/\brm\b[^|;&\n]*\s(-[A-Za-z]*[rR][A-Za-z]*|--recursive)\b/, "recursive deletion"],
];

export const knownExternalWrite = (command: string) => PATTERNS.find(([p]) => p.test(command))?.[1];

/** On unless the config says `"confirmExternalActions": false`; a missing or unreadable config keeps it on. */
export function guardEnabled(): boolean {
	try {
		return loadConfig().confirmExternalActions !== false;
	} catch {
		return true;
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== "bash") return;
		const command = (event.input as { command?: unknown }).command;
		const op = typeof command === "string" ? knownExternalWrite(command) : undefined;
		if (!op || !guardEnabled()) return;
		// Nobody watches a child's pane, so a prompt there would hang the child.
		if (process.env.PI_REX_JOB_DIR)
			return { block: true, reason: `${op} needs the user's confirmation; a subagent cannot ask. Report the command to your parent instead.` };
		if (!ctx.hasUI) return { block: true, reason: `${op} needs the user's confirmation; this session has no UI to ask.` };
		let ok = false;
		try {
			ok = await ctx.ui.confirm("Confirm external or irreversible action", `Allow ${op}?\n\n${command}`);
		} catch (e) {
			return { block: true, reason: `Cannot confirm ${op}: ${e instanceof Error ? e.message : String(e)}` };
		}
		if (!ok) return { block: true, reason: `The user declined ${op}. Do not retry it without asking.` };
	});
}
