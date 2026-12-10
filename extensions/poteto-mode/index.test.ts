import assert from "node:assert/strict";
import { test } from "node:test";
import { enabled, startsMode } from "./index.ts";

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
