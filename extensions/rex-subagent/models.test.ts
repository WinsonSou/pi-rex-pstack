import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveModel } from "./models.ts";

const available = [
	{ provider: "claude-code", id: "claude-opus-5-5" },
	{ provider: "claude-code", id: "claude-fable-5-2" },
	{ provider: "wskn-flare", id: "DeepSeek-V4.1-Flash" },
];

test("available cursor slug maps to a Pi model and thinking level", () => {
	assert.deepEqual(resolveModel("claude-opus-5-5-xhigh-fast", available), {
		model: "claude-code/claude-opus-5-5",
		thinking: "xhigh",
	});
	assert.deepEqual(resolveModel("claude-fable-5-2-high", available), {
		model: "claude-code/claude-fable-5-2",
		thinking: "high",
	});
});

test("inherit, auto, and no model stay silent", () => {
	assert.deepEqual(resolveModel("inherit-parent", available), {});
	assert.deepEqual(resolveModel("auto", available), {});
	assert.deepEqual(resolveModel(undefined, available), {});
});

test("exact Pi id is found", () => {
	assert.deepEqual(resolveModel("wskn-flare/DeepSeek-V4.1-Flash", available), { model: "wskn-flare/DeepSeek-V4.1-Flash" });
});

test("unknown Pi id errors and names the id", () => {
	assert.deepEqual(resolveModel("nope/x", available), { error: 'unknown model "nope/x"; try pi --list-models' });
});

test("unknown cursor slug falls back to the parent model with a note", () => {
	const r = resolveModel("gemini-4-neon-xhigh", available);
	assert.ok(!("error" in r));
	assert.equal(r.model, undefined);
	assert.equal(r.thinking, "xhigh");
	assert.match(r.note!, /"gemini-4-neon-xhigh".*parent model/);
});
