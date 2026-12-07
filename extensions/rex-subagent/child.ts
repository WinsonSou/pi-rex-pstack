// Loaded with `-e` into every child Pi. Reports state to Rex (Program Status Protocol, OSC 7501,
// after boundsj/rex-pack's pi-rex-status.ts, MIT) and, when the run settles, writes the final
// answer to $PI_REX_JOB_DIR/result.md (or the model's error to error.md) and exits so the parent's `rex wait` returns.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** The last assistant message decides the child's outcome: a model error is a failure, not an empty reply. */
export function outcome(messages: any[]): { text: string } | { error: string } {
	const last = [...messages].reverse().find((m) => m.role === "assistant");
	if (last?.stopReason === "error") return { error: last.errorMessage || "the model returned an error" };
	const text = last?.content?.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
	return { text: text || "(the child ended without a text reply)" };
}

export default function (pi: ExtensionAPI) {
	const dir = process.env.PI_REX_JOB_DIR;
	if (!dir) return;
	let tui = false;
	let last: ReturnType<typeof outcome> = { text: "(the child ended without a text reply)" };
	const report = (state: string) => {
		if (tui) process.stdout.write(`\x1b]7501;state=${state}:app=pi\x1b\\`);
	};

	pi.on("session_start", (_e, ctx) => {
		tui = ctx.mode === "tui";
		report("idle");
	});
	pi.on("agent_start", () => report("working"));
	pi.on("ui_prompt_start", () => report("blocked"));
	pi.on("ui_prompt_end", () => report("working"));
	pi.on("agent_end", (e) => {
		last = outcome(e.messages);
	});
	pi.on("agent_settled", (e, ctx) => {
		report(e.aborted ? "idle" : "done");
		if (e.aborted) return; // a human pressed Escape in the pane: leave it to them
		if ("error" in last) writeFileSync(join(dir, "error.md"), last.error);
		else writeFileSync(join(dir, "result.md"), last.text);
		ctx.shutdown();
	});
}
