import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve, retry, type Level } from "./models.ts";

const available = [
	{ provider: "claude-code", id: "claude-opus-5-5" },
	{ provider: "claude-code", id: "claude-fable-5-2" },
	{ provider: "wskn-flare", id: "DeepSeek-V4.1-Flash" },
];
const parent: Level = { source: "parent", model: "claude-code/claude-opus-5-5", thinking: "medium" };
const levels = (...l: Level[]) => resolve([...l, parent], available);

test("available cursor slug maps to a Pi model and its embedded effort", () => {
	assert.deepEqual(levels({ source: "task", model: "claude-opus-5-5-xhigh-fast" }), {
		model: "claude-code/claude-opus-5-5",
		thinking: "xhigh",
		source: { model: "task", thinking: "task" },
	});
	assert.deepEqual(levels({ source: "role file", model: "claude-fable-5-2-high" }), {
		model: "claude-code/claude-fable-5-2",
		thinking: "high",
		source: { model: "role file", thinking: "role file" },
	});
});

test("a level's own thinking beats its slug's embedded effort", () => {
	const r = levels({ source: "task", model: "claude-fable-5-2-high", thinking: "low" });
	assert.deepEqual(r, { model: "claude-code/claude-fable-5-2", thinking: "low", source: { model: "task", thinking: "task" } });
});

test("inherit, auto, and no model fall through to the parent", () => {
	for (const model of ["inherit-parent", "auto", undefined])
		assert.deepEqual(levels({ source: "task", model }), {
			model: "claude-code/claude-opus-5-5",
			thinking: "medium",
			source: { model: "parent", thinking: "parent" },
		});
});

test("exact Pi id is found", () => {
	const r = levels({ source: "task", model: "wskn-flare/DeepSeek-V4.1-Flash" });
	assert.ok(!("error" in r));
	assert.equal(r.model, "wskn-flare/DeepSeek-V4.1-Flash");
});

test("unknown Pi id errors and names the id and its level", () => {
	assert.deepEqual(levels({ source: "task", model: "nope/x" }), { error: 'unknown model "nope/x"; try pi --list-models' });
	assert.deepEqual(levels({ source: "config agent", model: "nope/x" }), {
		error: 'unknown model "nope/x" from config agent; try pi --list-models',
	});
});

test("unknown cursor slug falls through with a note, keeping its effort", () => {
	const r = levels({ source: "task", model: "gemini-4-neon-xhigh" });
	assert.ok(!("error" in r));
	assert.equal(r.model, "claude-code/claude-opus-5-5");
	assert.deepEqual(r.source, { model: "parent", thinking: "task" });
	assert.equal(r.thinking, "xhigh");
	assert.match(r.note!, /"gemini-4-neon-xhigh".*parent model/);
});

// One case per precedence level: each level wins over every level below it.
const all: Level[] = [
	{ source: "task", model: "claude-code/claude-opus-5-5", thinking: "max" },
	{ source: "config agent", model: "wskn-flare/DeepSeek-V4.1-Flash", thinking: "low" },
	{ source: "role file", model: "claude-fable-5-2-xhigh" },
	{ source: "config default", model: "claude-code/claude-fable-5-2", thinking: "minimal" },
	parent,
];
const want = [
	["claude-code/claude-opus-5-5", "max"],
	["wskn-flare/DeepSeek-V4.1-Flash", "low"],
	["claude-code/claude-fable-5-2", "xhigh"],
	["claude-code/claude-fable-5-2", "minimal"],
	["claude-code/claude-opus-5-5", "medium"],
];
for (let i = 0; i < all.length; i++)
	test(`precedence: ${all[i].source} wins when nothing above it is set`, () => {
		const r = resolve(all.slice(i), available);
		assert.deepEqual(r, { model: want[i][0], thinking: want[i][1], source: { model: all[i].source, thinking: all[i].source } });
	});

test("thinking resolves independently of model", () => {
	const r = resolve(
		[{ source: "task", thinking: "high" }, { source: "config agent", model: "wskn-flare/DeepSeek-V4.1-Flash" }, { source: "config default", thinking: "low" }, parent],
		available,
	);
	assert.deepEqual(r, { model: "wskn-flare/DeepSeek-V4.1-Flash", thinking: "high", source: { model: "config agent", thinking: "task" } });
});

test("a parent with no model leaves model unset", () => {
	assert.deepEqual(resolve([{ source: "parent" }], available), { model: undefined, thinking: undefined, source: { model: "parent", thinking: "parent" } });
});

test("a comma-separated list resolves every entry in order, the first as the model", () => {
	const r = levels({ source: "task", model: "claude-fable-5-2-high, wskn-flare/DeepSeek-V4.1-Flash ,claude-opus-5-5-low" });
	assert.deepEqual(r, {
		model: "claude-code/claude-fable-5-2",
		fallbacks: ["wskn-flare/DeepSeek-V4.1-Flash", "claude-code/claude-opus-5-5"],
		thinking: "high", // only the first entry's effort counts
		source: { model: "task", thinking: "task" },
	});
});

test("every Pi id in a list is validated, not just the first", () => {
	assert.deepEqual(levels({ source: "config default", model: "wskn-flare/DeepSeek-V4.1-Flash, nope/x" }), {
		error: 'unknown model "nope/x" from config default; try pi --list-models',
	});
});

test("an unknown slug in a list is dropped with a note; the rest stay", () => {
	const r = levels({ source: "task", model: "gemini-4-neon, wskn-flare/DeepSeek-V4.1-Flash" });
	assert.ok(!("error" in r));
	assert.equal(r.model, "wskn-flare/DeepSeek-V4.1-Flash");
	assert.equal(r.fallbacks, undefined);
	assert.match(r.note!, /"gemini-4-neon"/);
});

test("retry only on a model error with a model left", () => {
	assert.equal(retry("model error", 0, 2), true);
	assert.equal(retry("model error", 1, 3), true);
	assert.equal(retry("model error", 1, 2), false); // last model exhausted
	assert.equal(retry("model error", 0, 1), false); // no list
	for (const a of ["done", "failed", "cancelled"] as const) assert.equal(retry(a, 0, 3), false, a);
});
