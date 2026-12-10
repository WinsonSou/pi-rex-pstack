import assert from "node:assert/strict";
import { test } from "node:test";
import { registry } from "./background.ts";

const tick = () => new Promise((r) => setImmediate(r));
const job = (id: string) => ({ id, name: id, block: `block:${id}` });

function setup() {
	const sent: string[] = [];
	const abandoned: string[] = [];
	const bg = registry(
		(text) => void sent.push(text),
		async (j) => void abandoned.push(j.id),
	);
	return { bg, sent, abandoned };
}

test("a settled job emits exactly one message with its report", async () => {
	const { bg, sent } = setup();
	bg.add(job("a"), Promise.resolve("## a: done\n\nBG-OK"));
	await tick();
	assert.deepEqual(sent, ["## a: done\n\nBG-OK"]);
	assert.equal(bg.running.size, 0);
});

test("a job whose promise settles twice still emits once", async () => {
	const { bg, sent } = setup();
	let resolve!: (s: string) => void;
	let reject!: (e: Error) => void;
	// A hand-rolled thenable, since a real Promise cannot settle twice.
	const twice = { then: (ok: (s: string) => void, bad: (e: Error) => void) => ((resolve = ok), (reject = bad)) };
	bg.add(job("b"), twice as unknown as PromiseLike<string>);
	resolve("first");
	resolve("second");
	reject(new Error("third"));
	assert.deepEqual(sent, ["first"]);
});

test("a rejected job emits a failure report once", async () => {
	const { bg, sent } = setup();
	bg.add(job("c"), Promise.reject(new Error("boom")));
	await tick();
	assert.deepEqual(sent, ["## c: failed\n\nboom"]);
});

test("shutdown abandons unsettled jobs, which emit nothing afterward; a settled job is not abandoned", async () => {
	const { bg, sent, abandoned } = setup();
	let finishLate!: (s: string) => void;
	bg.add(job("settled"), Promise.resolve("settled report"));
	bg.add(job("late"), new Promise<string>((r) => (finishLate = r)));
	await tick();
	await bg.shutdown();
	assert.deepEqual(abandoned, ["late"]);
	finishLate("late report");
	await tick();
	assert.deepEqual(sent, ["settled report"]);
	assert.equal(bg.running.size, 0);
});

test("cancel stops exactly one job, drops its late report, and the others still report", async () => {
	const { bg, sent, abandoned } = setup();
	let finishA!: (s: string) => void;
	let finishB!: (s: string) => void;
	bg.add(job("a"), new Promise<string>((r) => (finishA = r)));
	bg.add(job("b"), new Promise<string>((r) => (finishB = r)));
	assert.equal((await bg.cancel("a"))?.id, "a");
	assert.deepEqual([...bg.running.keys()], ["b"]);
	finishA("a report");
	finishB("b report");
	await tick();
	assert.deepEqual(sent, ["b report"]);
	assert.deepEqual(abandoned, ["a"]);
});

test("cancelling an unknown or already cancelled id changes nothing", async () => {
	const { bg, sent, abandoned } = setup();
	bg.add(job("a"), new Promise<string>(() => {}));
	assert.equal(await bg.cancel("nope"), undefined);
	await bg.cancel("a");
	assert.equal(await bg.cancel("a"), undefined);
	assert.deepEqual(abandoned, ["a"]);
	assert.deepEqual(sent, []);
});
