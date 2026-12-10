import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_MAX_DEPTH, depth, refuse } from "./depth.ts";

test("below the limit is allowed, at the limit is refused naming both numbers", () => {
	assert.equal(refuse(0, DEFAULT_MAX_DEPTH), undefined);
	assert.equal(refuse(2, 3), undefined);
	const msg = refuse(3, 3);
	assert.match(msg!, /depth 3 and the nesting limit is 3/);
	assert.match(refuse(1, 1)!, /depth 1 and the nesting limit is 1/);
});

test("an unset or malformed depth is the top Pi (0)", () => {
	for (const v of [undefined, "", " ", "abc", "-1", "1.5", "NaN"]) assert.equal(depth(v), 0, String(v));
	assert.equal(depth("2"), 2);
});
