import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import extension, { enabled, readsSkill, startsMode } from "./index.ts";

const mode = (on: boolean) => ({ type: "custom", customType: "pstack-mode", data: { enabled: on } });

test("the last mode entry on the branch wins", () => {
	assert.equal(enabled([]), false);
	assert.equal(enabled([mode(true)]), true);
	assert.equal(enabled([mode(true), { type: "message" }, mode(false)]), false);
	assert.equal(enabled([mode(false), mode(true)]), true);
	assert.equal(enabled([{ type: "custom", customType: "other", data: { enabled: true } }]), false);
});

test("only the poteto-mode skill command starts the mode", () => {
	assert.equal(startsMode("/skill:poteto-mode"), true);
	assert.equal(startsMode("/skill:poteto-mode fix the bug"), true);
	assert.equal(startsMode("/skill:poteto-modes"), false);
	assert.equal(startsMode("tell me about /skill:poteto-mode"), false);
});

test("a read of the poteto-mode SKILL.md, by read or bash, is detected", () => {
	assert.equal(readsSkill("read", { path: "/x/pstack/skills/poteto-mode/SKILL.md" }), true);
	assert.equal(readsSkill("bash", { command: "cat /x/skills/poteto-mode/SKILL.md | head" }), true);
	assert.equal(readsSkill("read", { path: "/x/skills/tdd/SKILL.md" }), false);
	assert.equal(readsSkill("write", { path: "/x/skills/poteto-mode/SKILL.md" }), false);
});

test("the prompt holds the routing rule only when autoPotetoMode is on, and a skill read turns the mode on", async () => {
	const dir = mkdtempSync(join(tmpdir(), "poteto-mode-"));
	process.env.PI_CODING_AGENT_DIR = dir;
	mkdirSync(join(dir, "rex-subagent"));
	try {
		const run = async (cfg?: object) => {
			if (cfg) writeFileSync(join(dir, "rex-subagent", "config.json"), JSON.stringify(cfg));
			const handlers: Record<string, Function> = {};
			const entries: unknown[] = [];
			const status: (string | undefined)[] = [];
			const pi = { on: (e: string, h: Function) => (handlers[e] = h), registerCommand() {}, appendEntry: (_t: string, d: unknown) => entries.push(d) };
			const ctx = { hasUI: true, ui: { setStatus: (_k: string, t?: string) => status.push(t), notify() {} }, sessionManager: { getBranch: () => [] } };
			extension(pi as any);
			await handlers.session_start({}, ctx);
			const prompt = async () => {
				const sections: Record<string, string> = {};
				await handlers.before_agent_start({ systemPrompt: "", systemPromptOptions: { sections } });
				return sections;
			};
			const before = await prompt();
			await handlers.tool_call({ toolName: "read", input: { path: "/p/skills/poteto-mode/SKILL.md" } }, ctx);
			return { before, after: await prompt(), entries, status };
		};
		const off = await run();
		assert.deepEqual(off.before, {});
		assert.deepEqual(off.entries, []); // with the setting off, reading the skill does not start the mode
		const on = await run({ autoPotetoMode: true });
		assert.deepEqual(Object.keys(on.before), ["pstack_routing"]);
		assert.match(on.before.pstack_routing, /User instructions \(AGENTS\.md, direct requests\) take precedence/);
		assert.deepEqual(on.entries, [{ enabled: true }]);
		assert.equal(on.status.at(-1), "pstack: poteto mode");
		assert.deepEqual(Object.keys(on.after).sort(), ["pstack", "pstack_routing"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
