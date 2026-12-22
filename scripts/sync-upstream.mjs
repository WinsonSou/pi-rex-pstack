#!/usr/bin/env node
// Regenerate pstack/ from cursor/plugins' pstack. Never edit pstack/ by hand: Pi differences live in
// docs/harness/pi-rex.md, which every skill that uses Cursor names is told to read first.
// Same approach as cursor's own scripts/generate-pstack-harness-trees.mjs for Claude Code.
//
//   node scripts/sync-upstream.mjs [ref]        fetch ref (default main), rewrite pstack/
//   node scripts/sync-upstream.mjs --check      fail if pstack/ differs from its pinned UPSTREAM commit
//
// package.json's version is `<upstream plugin.json version>-pi.<n>`. Sync resets n to 0 when the upstream
// version changes; a local-only release bumps n by hand (`npm version prerelease --preid pi`).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "pstack");
const OVERRIDES = join(ROOT, "overrides");
const ADAPTER_SRC = join(ROOT, "docs/harness/pi-rex.md");
const ADAPTER = "docs/harness/pi-rex.md";
const REPO = "https://github.com/cursor/plugins";
const SKIP_SKILLS = new Set(["make-bot-ui"]); // Cursor Automations UI, nothing to run in Pi
const COPY = ["skills", "agents", "docs/guide", "README.md", "LICENSE", "plugin.json"];
const LINK = /\]\(([^)\s]+)\)/g;

const check = process.argv.includes("--check");
const ref = check
	? readFileSync(join(OUT, "UPSTREAM"), "utf8").match(/^commit (\S+)/m)[1]
	: (process.argv[2] ?? "main");

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const walk = (dir) =>
	readdirSync(dir).flatMap((n) => (n === ".DS_Store" ? [] : statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

// 1. Fetch upstream pstack at ref.
const src = mkdtempSync(join(tmpdir(), "pstack-upstream-"));
git(src, "init", "-q");
git(src, "remote", "add", "origin", REPO);
git(src, "sparse-checkout", "set", "pstack", "harness/pstack/claude-code/skills");
// Full history, no blobs: enough to find the last commit that touched pstack/.
git(src, "fetch", "-q", "--filter=blob:none", "origin", ref);
// Pin the last commit that changed what this script reads, not the ref's head, so an upstream commit
// elsewhere in cursor/plugins changes nothing here (links into upstream embed this sha).
const commit = git(src, "log", "-1", "--format=%H", "FETCH_HEAD", "--", "pstack", "harness/pstack/claude-code/skills");
git(src, "checkout", "-q", commit);
const date = git(src, "log", "-1", "--format=%cI");
const UP = join(src, "pstack");
const version = JSON.parse(readFileSync(join(UP, "plugin.json"), "utf8")).version;
const PKG = join(ROOT, "package.json");
const pkgText = readFileSync(PKG, "utf8");
const pkgVersion = JSON.parse(pkgText).version;
const tied = pkgVersion.startsWith(`${version}-pi.`) && /^\d+$/.test(pkgVersion.slice(version.length + 4));

// 2. The adapter must map every Cursor name upstream's Claude Code adapter maps. Upstream CI keeps that
// adapter complete, so mirroring its first-column keys keeps ours complete too.
const keys = (text) =>
	text.split("\n").filter((l) => l.startsWith("| ") && !/^\| (Cursor|---) /.test(l)).map((l) => l.split(" | ")[0].slice(2).trim());
const ours = new Set(keys(readFileSync(ADAPTER_SRC, "utf8")));
const missing = keys(readFileSync(join(UP, "docs/harness/claude-code.md"), "utf8")).filter((k) => !ours.has(k));
for (const k of missing) console.log(`FAIL ${ADAPTER} has no row for ${k} (upstream's Claude Code adapter maps it)`);
if (missing.length) process.exit(1);

// 3. Render into a staging dir.
const stage = mkdtempSync(join(tmpdir(), "pstack-render-"));
for (const p of COPY) cpSync(join(UP, p), join(stage, p), { recursive: true });
for (const s of SKIP_SKILLS) rmSync(join(stage, "skills", s), { recursive: true, force: true });
cpSync(ADAPTER_SRC, join(stage, ADAPTER));
writeFileSync(join(stage, "UPSTREAM"), `${REPO}/tree/${commit}/pstack\ncommit ${commit}\nversion ${version}\ndate ${date}\n`);

const line = `In Pi, read [the Pi adapter](../../${ADAPTER}) once per session before you follow this skill. It maps the Cursor names in pstack skills to Pi and Rex.`;
// Wrap exactly the skills upstream wraps for Claude Code: its generator already classifies which use Cursor names.
const CC = join(src, "harness/pstack/claude-code/skills");
let wrapped = 0;
for (const skill of readdirSync(join(stage, "skills"))) {
	const file = join(stage, "skills", skill, "SKILL.md");
	if (!existsSync(file) || !readFileSync(join(CC, skill, "SKILL.md"), "utf8").includes("the Claude Code adapter")) continue;
	const text = readFileSync(file, "utf8");
	if (!/^# /m.test(text)) throw new Error(`skills/${skill}/SKILL.md uses Cursor names but has no H1 to put the adapter line under`);
	writeFileSync(file, text.replace(/^(# .*)\n+/m, `$1\n\n${line}\n\n`));
	wrapped++;
}

// Relative links to upstream files we leave out point at GitHub at the synced commit.
for (const file of walk(stage).filter((f) => f.endsWith(".md"))) {
	const rel = relative(stage, file);
	const text = readFileSync(file, "utf8").replace(LINK, (link, href) => {
		const target = href.replace(/[#?].*/, "");
		if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return link;
		const path = posix.join(posix.dirname(rel), target).replace(/\/$/, "");
		if (path.startsWith("..") || existsSync(join(stage, path)) || !existsSync(join(UP, path))) return link;
		const kind = statSync(join(UP, path)).isDirectory() ? "tree" : "blob";
		return `](${REPO}/${kind}/${commit}/pstack/${path}${href.slice(href.search(/[#?]|$/))})`;
	});
	writeFileSync(file, text);
}

// Pi-native adaptations replace upstream files wholesale. Kept outside pstack/ so sync stays repeatable.
if (existsSync(OVERRIDES)) cpSync(OVERRIDES, stage, { recursive: true });

// 4. Write or compare.
if (check) {
	const files = (d) => (existsSync(d) ? walk(d).map((f) => relative(d, f)).sort() : []);
	const all = [...new Set([...files(stage), ...files(OUT)])];
	const drift = all.filter((f) => !existsSync(join(stage, f)) || !existsSync(join(OUT, f)) || !readFileSync(join(stage, f)).equals(readFileSync(join(OUT, f))));
	for (const f of drift.slice(0, 20)) console.log(`pstack/${f}`);
	if (!tied) console.log(`package.json version ${pkgVersion} is not ${version}-pi.<n> (upstream ${version}).`);
	if (drift.length) console.log("pstack/ differs from its pinned upstream render. Run `node scripts/sync-upstream.mjs <commit>`; never edit pstack/ by hand.");
	if (drift.length || !tied) process.exit(1);
	console.log(`pstack/ matches ${commit.slice(0, 12)} (v${version}); package is ${pkgVersion}.`);
} else {
	rmSync(OUT, { recursive: true, force: true });
	cpSync(stage, OUT, { recursive: true });
	// Rewrite only the version line so the rest of package.json keeps its formatting.
	const next = tied ? pkgVersion : `${version}-pi.0`;
	if (!tied) writeFileSync(PKG, pkgText.replace(/("version":\s*)"[^"]*"/, `$1"${next}"`));
	const n = readdirSync(join(OUT, "skills")).length;
	console.log(`synced ${commit.slice(0, 12)} v${version} (${date}): ${n} skills, ${wrapped} with the Pi adapter line; package ${next}`);
}
rmSync(src, { recursive: true, force: true });
rmSync(stage, { recursive: true, force: true });
