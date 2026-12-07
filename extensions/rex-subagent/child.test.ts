import assert from "node:assert/strict";
import { test } from "node:test";
import { outcome } from "./child.ts";

const error400 = '400: {"message":"reasoning_effort must be an integer from 1 through 100 or low, high, xhigh, or max"}';

test("a model error is a failure, not an empty reply", () => {
	assert.deepEqual(outcome([{ role: "user", content: "hi" }, { role: "assistant", content: [], stopReason: "error", errorMessage: error400 }]), { error: error400 });
});

test("the last assistant text is the result", () => {
	assert.deepEqual(outcome([{ role: "assistant", content: [{ type: "text", text: "PASS" }], stopReason: "stop" }]), { text: "PASS" });
});

test("no text and no error says so", () => {
	assert.deepEqual(outcome([{ role: "assistant", content: [], stopReason: "stop" }]), { text: "(the child ended without a text reply)" });
});
