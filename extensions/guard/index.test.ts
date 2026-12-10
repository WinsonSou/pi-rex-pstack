import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import guard, { guardEnabled, knownExternalWrite } from "./index.ts";

const dir = mkdtempSync(join(tmpdir(), "guard-"));
process.env.PI_CODING_AGENT_DIR = dir;
delete process.env.PI_REX_JOB_DIR; // these tests may run inside a subagent
mkdirSync(join(dir, "rex-subagent"));
const cfg = join(dir, "rex-subagent", "config.json");
after(() => rmSync(dir, { recursive: true, force: true }));

const caught = [
	"git push", "git push origin main", "git -C repo push --force", "cd x && git push -u origin HEAD",
	"gh pr create --fill", "gh pr edit 3 --title x", "gh pr merge 3 --squash", "gh pr close 3", "gh -R o/r pr merge 1",
	"gt submit", "gt merge", "gt create -m x",
	"terraform apply", "tofu destroy -auto-approve", "terraform -chdir=infra apply",
	"kubectl apply -f x.yaml", "kubectl delete pod p", "kubectl -n prod rollout restart deploy/x",
	"vercel deploy --prod", "flyctl deploy", "railway promote",
	"rm -r dir", "rm -rf dir", "rm -fr dir", "rm -R dir", "rm --recursive dir", "rm -f -r dir", "rm dir -rf", "sudo rm -rf /tmp/x",
	'git commit -m "then git push"', // quoted text: acceptable to catch
];
const missed = [
	"git status", "git pull", "git log --grep push", "git pushd", "git stash push -m x",
	"gh pr view 3", "gh pr list", "gh pr checks", "gh issue close 3",
	"gt log", "gt sync", "terraform plan", "tofu init", "kubectl get pods", "kubectl describe pod p",
	"vercel ls", "flyctl status", "railway logs",
	"rm file.txt", "rm -f file.txt", "rm -i a", "npm run format", "rmdir dir", "echo rm", "rm a; ls -R", "rm a && grep -r x .",
	"cat pushover.txt", "pre-commit run",
];

test("every covered command is caught", () => {
	for (const c of caught) assert.ok(knownExternalWrite(c), c);
});

test("near misses are not caught", () => {
	for (const c of missed) assert.equal(knownExternalWrite(c), undefined, c);
});

test("only an explicit false turns the guard off", () => {
	rmSync(cfg, { force: true });
	assert.equal(guardEnabled(), true);
	writeFileSync(cfg, "{not json");
	assert.equal(guardEnabled(), true);
	writeFileSync(cfg, JSON.stringify({ confirmExternalActions: "false" }));
	assert.equal(guardEnabled(), true);
	writeFileSync(cfg, JSON.stringify({ confirmExternalActions: false }));
	assert.equal(guardEnabled(), false);
	rmSync(cfg);
});

function handler() {
	let h: any;
	guard({ on: (_e: string, fn: any) => (h = fn) } as any);
	return (command: string, ctx: any) => h({ toolName: "bash", input: { command } }, ctx);
}
const ui = (answer: boolean | Error) => {
	const asked: string[] = [];
	return {
		asked,
		ctx: { hasUI: true, ui: { confirm: async (_t: string, m: string) => { asked.push(m); if (answer instanceof Error) throw answer; return answer; } } },
	};
};

test("interactive: confirm runs, decline blocks with a reason, harmless commands are not asked", async () => {
	const run = handler();
	const yes = ui(true);
	assert.equal(await run("git push", yes.ctx), undefined);
	assert.match(yes.asked[0], /git push/);
	const no = ui(false);
	assert.match((await run("rm -rf x", no.ctx)).reason, /declined recursive deletion/);
	assert.equal((await run("rm -rf x", no.ctx)).block, true);
	const quiet = ui(false);
	assert.equal(await run("git status", quiet.ctx), undefined);
	assert.equal(quiet.asked.length, 0);
	assert.equal((await run("git push", ui(new Error("closed")).ctx)).block, true);
});

test("no UI blocks; a child subagent blocks without asking", async () => {
	const run = handler();
	assert.match((await run("git push", { hasUI: false })).reason, /no UI/);
	process.env.PI_REX_JOB_DIR = dir;
	try {
		const u = ui(true);
		const r = await run("gh pr merge 1", u.ctx);
		assert.equal(r.block, true);
		assert.match(r.reason, /subagent cannot ask/);
		assert.equal(u.asked.length, 0);
	} finally {
		delete process.env.PI_REX_JOB_DIR;
	}
});

test("guard off lets everything through", async () => {
	writeFileSync(cfg, JSON.stringify({ confirmExternalActions: false }));
	try {
		assert.equal(await handler()("git push", { hasUI: false }), undefined);
	} finally {
		rmSync(cfg);
	}
});
