import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { configPath, loadConfig, resolveTask } from "./config.ts";

const available = [
	{ provider: "claude-code", id: "claude-opus-5-5" },
	{ provider: "wskn-flare", id: "DeepSeek-V4.1-Flash" },
];
const parent = { model: "claude-code/claude-opus-5-5", thinking: "medium" as const };
const dir = mkdtempSync(join(tmpdir(), "rex-subagent-config-"));
process.env.PI_CODING_AGENT_DIR = dir;
const file = configPath();
mkdirSync(join(dir, "rex-subagent"));
const write = (v: unknown) => writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v));
after(() => rmSync(dir, { recursive: true, force: true }));

test("config path follows PI_CODING_AGENT_DIR", () => {
	assert.equal(file, join(dir, "rex-subagent", "config.json"));
});

test("a missing file is {}", () => {
	rmSync(file, { force: true });
	assert.deepEqual(loadConfig(), {});
});

test("config agent beats the role file; removing it falls back to the role file", () => {
	write({ agents: { "comment-sicko": { model: "wskn-flare/DeepSeek-V4.1-Flash" } } });
	const r = resolveTask({ agent: "comment-sicko" }, { model: "claude-opus-5-5-xhigh-fast" }, parent, available, loadConfig());
	assert.deepEqual(r, { model: "wskn-flare/DeepSeek-V4.1-Flash", thinking: "xhigh", source: { model: "config agent", thinking: "role file" } });
	write({ agents: {} });
	const back = resolveTask({ agent: "comment-sicko" }, { model: "claude-opus-5-5-xhigh-fast" }, parent, available, loadConfig());
	assert.deepEqual(back, { model: "claude-code/claude-opus-5-5", thinking: "xhigh", source: { model: "role file", thinking: "role file" } });
});

test("a role file with no model line falls to the config default", () => {
	write({ default: { model: "wskn-flare/DeepSeek-V4.1-Flash", thinking: "low" } });
	const r = resolveTask({ agent: "comment-sicko" }, {}, parent, available, loadConfig());
	assert.deepEqual(r, { model: "wskn-flare/DeepSeek-V4.1-Flash", thinking: "low", source: { model: "config default", thinking: "config default" } });
});

test("a config key for an agent that does not exist is not an error", () => {
	write({ agents: { "no-such-agent": { model: "nope/x" } } });
	const r = resolveTask({ agent: "comment-sicko" }, {}, parent, available, loadConfig());
	assert.deepEqual(r, { model: parent.model, thinking: "medium", source: { model: "parent", thinking: "parent" } });
});

test("an unknown Pi id from config fails the task, naming the file", () => {
	write({ agents: { "comment-sicko": { model: "nope/x" } } });
	const r = resolveTask({ agent: "comment-sicko" }, {}, parent, available, loadConfig());
	assert.deepEqual(r, { error: `unknown model "nope/x" from config agent; try pi --list-models (${file})` });
});

test("malformed JSON and a wrong field type throw, naming the file", () => {
	write("{ not json");
	assert.throws(() => loadConfig(), (e: Error) => e.message.startsWith(`${file}: invalid JSON`));
	write({ default: { model: 5 } });
	assert.throws(() => loadConfig(), { message: `${file}: default model must be a string` });
	write({ agents: { x: { thinking: "lots" } } });
	assert.throws(() => loadConfig(), (e: Error) => e.message.startsWith(`${file}: agents.x thinking must be one of`));
});

test("autoPotetoMode is off when missing and must be a boolean", () => {
	write({});
	assert.equal(loadConfig().autoPotetoMode, undefined);
	write({ autoPotetoMode: true });
	assert.equal(loadConfig().autoPotetoMode, true);
	write({ autoPotetoMode: "yes" });
	assert.throws(() => loadConfig(), { message: `${file}: autoPotetoMode must be a boolean` });
});

test("maxDepth is an optional non-negative integer", () => {
	write({ maxDepth: 1 });
	assert.deepEqual(loadConfig(), { maxDepth: 1 });
	write({ maxDepth: 0 });
	assert.deepEqual(loadConfig(), { maxDepth: 0 });
	for (const bad of [-1, 1.5, "3"]) {
		write({ maxDepth: bad });
		assert.throws(() => loadConfig(), { message: `${file}: maxDepth must be a non-negative integer` });
	}
});

test("perf: config load plus resolution for one task is under 5 ms", () => {
	write({ default: { model: "claude-code/claude-opus-5-5", thinking: "high" }, agents: { "comment-sicko": { model: "wskn-flare/DeepSeek-V4.1-Flash" } } });
	resolveTask({ agent: "comment-sicko" }, {}, parent, available, loadConfig()); // warm
	const t0 = performance.now();
	resolveTask({ agent: "comment-sicko" }, { model: "claude-opus-5-5-xhigh-fast" }, parent, available, loadConfig());
	const ms = performance.now() - t0;
	console.log(`perf: config load + resolve = ${ms.toFixed(3)} ms`);
	assert.ok(ms < 5, `${ms} ms`);
});

test("confirmExternalActions: a boolean is kept, anything else is dropped", () => {
	write({ confirmExternalActions: false });
	assert.equal(loadConfig().confirmExternalActions, false);
	write({ confirmExternalActions: "no" });
	assert.equal(loadConfig().confirmExternalActions, undefined);
});

test("a config agent model may be a list", () => {
	write({ agents: { "comment-sicko": { model: "claude-code/claude-opus-5-5, wskn-flare/DeepSeek-V4.1-Flash" } } });
	const r = resolveTask({ agent: "comment-sicko" }, {}, parent, available, loadConfig());
	assert.deepEqual(r, {
		model: "claude-code/claude-opus-5-5",
		fallbacks: ["wskn-flare/DeepSeek-V4.1-Flash"],
		thinking: "medium",
		source: { model: "config agent", thinking: "parent" },
	});
});
