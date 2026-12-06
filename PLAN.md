# pi-rex-pstack: closing the gaps

Goal: a Pi `subagent` tool that runs children in Rex panes and returns their reports, and that survives a
parent that crashes, a human who cancels, and a background child that finishes after the tool call returned.

v0.1 is commit `110fb6c`: foregound children only, no reaping, no typecheck. Four of the five gaps are one
change each. Background children are the only new feature, and they reuse Rex's program status rather than
adding a state machine.

## Probes already run (evidence, not plans)

| Probe | Result |
|---|---|
| `rex block call -b <block> program_status` on a live child | `{"state":"working","app":"pi",...}`. A parent can see a child's state without waiting on it. |
| Parent killed with SIGINT mid-run | Both child panes stayed open and kept working. Orphaned children are real, not hypothetical. |
| `pi -t read,bash` | `edit`/`write` are absent, but `bash` still wrote the file. Read-only is enforceable for tools, not for bash. |
| `npm install typescript @earendil-works/pi-coding-agent` in a scratch dir | Installs. A real typecheck is available to CI. |
| `rex wait <block>` after `--keep-open` | Exits with the child's status and the block stays; `rex capture` still reads it. Already used by v0.1. |

## PRs in landing order

| PR | Change | Depends on | Branches from |
|---|---|---|---|
| P1 | tsconfig, devDeps, `npm run check` in CI | none | trunk |
| P2 | Job ledger + orphan reaping (cancel works, dead parents get reaped) | none | trunk |
| P3 | Background children + completion message | P2 | trunk |
| P4 | Worktree lifecycle: cleanup and prune | P2 | trunk |
| P5 | Read-only enforcement and post-run evidence | none | trunk |
| P6 | Model validation at the tool boundary | none | trunk |
| P7 | End-to-end `/skill:poteto-mode` + `swarm` run | P2, P3, P5, P6 | trunk |

Independent and parallel: P2, P5, P6. Everything else waits, as the graph says. P3, P4 branch from trunk
after P2 lands, not from P2's branch.

Interaction review gate: P3 (injecting a message into the parent changes what the user sees) and P7 (may
change defaults). The rest merge on green.

---

## P1. Typecheck and CI

Depends on: nothing.

Files: `package.json`, `tsconfig.json`, `.github/workflows/ci.yml`.

The one change: devDependencies on `typescript`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`,
`typebox`, `@types/node`; `tsconfig.json` with `strict`, `noEmit`, `allowImportingTsExtensions`,
`moduleResolution: bundler`; `npm run check` = typecheck + test + `sync:check`. CI runs it on push and PR.

Result you see: `npm run check` fails on a type error in `extensions/rex-subagent/*.ts`.

Verification:
- [ ] Unit: `npm run check` exits 0 on trunk, and exits 1 when a deliberate type error is added to `models.ts`.
- [ ] Live: `pi -e extensions/rex-subagent/index.ts` loads and one child answers (the v0.1 smoke test).
- [ ] Perf: n/a, no runtime path changes.

## P2. Job ledger and orphan reaping

Depends on: nothing. Closes the "cancelling untested" and "panes outlive the parent" gaps.

Files: `extensions/rex-subagent/jobs.ts` (new), `index.ts`, `jobs.test.ts` (new).

The one change: one record per child, written before the split and updated after, holding
`{id, name, parentPid, anchorBlock, block?, cwd, worktree?, state: "launching"|"running"|"done"|"failed"|"cancelled", exitCode?}`,
as a discriminated union in one file. Before each launch and on `session_start`, close panes whose
`parentPid` is gone and mark them `cancelled`. On abort, close this call's panes and mark them `cancelled`.

Result you see: kill a parent mid-run, start a new Pi, and the orphans' panes are closed and listed as
cancelled. Escape during a `subagent` call closes that call's panes.

Verification:
- [ ] Unit: `jobs.test.ts` over a temp state dir: a ledger write survives a re-read; `reap` closes only records whose parent pid is absent and skips the live parent's own records.
- [ ] Live: the probe above, rerun as a script. Kill the parent with SIGINT at t+20s, confirm both panes exist, start a fresh Pi in the same Rex session, confirm the panes are gone and the records say `cancelled`.
- [ ] Perf: measure now, put the number here. Probe: `time` from tool call to first `program_status=working` for one child. Fail the PR if it regresses by more than 300 ms, since the only new work is one JSON write.

## P3. Background children and completion message

Depends on: P2.

Files: `extensions/rex-subagent/index.ts`, `jobs.ts`, `watch.ts` (new), `watch.test.ts` (new).

The one change: `tasks[].background` (and a top-level `background` default). A background task returns its
job id at once, and one watcher in the parent process polls `grex`-free: `rex block call program_status` for
state, `rex wait` with a short `--for` for exit. When the job reaches `done` or `failed`, the watcher closes
the pane, writes the report where P2's ledger says, and calls
`pi.sendMessage({customType:"rex-subagent", content: <report>}, {deliverAs:"followUp", triggerTurn:true})`.

Result you see: a delegated long task lets the parent keep working, and the child's report arrives as its
own message when it finishes, with no polling from the model.

Verification:
- [ ] Unit: `watch.test.ts` with a fake rex runner: one job reaching done emits exactly one completion and closes its pane; a watched job whose parent dies is not emitted twice; an aborted watch emits nothing.
- [ ] Live: two children, one background. Parent prints "still working" between launches, the report arrives as a separate message, and no pane is left open. Fails if the parent blocks or if a pane orphans.
- [ ] Perf: measure now. Probe: parent turns after the tool call returns (must be >= 1 while the child runs, proving it did not block). No latency target; the assertion is "returns in under 2 s with a live child".

Known limit, to state in the README: in `pi -p` the process can exit before a background child finishes.
Print mode is for scripts; interactive is for delegation.

## P4. Worktree lifecycle

Depends on: P2 (needs the ledger's `worktree` path to know what it owns).

Files: `extensions/rex-subagent/worktree.ts` (new), `index.ts`, `worktree.test.ts` (new).

The one change: after a worktree child finishes, keep the worktree and say so, and expose
`subagent_cleanup({ id? | all: true, force? })` that removes a worktree and its `pi-rex/<id>` branch only
when `git status --porcelain` is empty and the branch is merged or `force`. Every kept worktree's reason is
printed.

Result you see: `subagent_cleanup` removes clean, merged worktrees and refuses dirty or unmerged ones by
name, keeping the branch.

Verification:
- [ ] Unit: `worktree.test.ts` in a scratch git repo: clean+merged removes, dirty keeps with reason `uncommitted changes`, unmerged keeps with reason `not merged`, `force` removes a dirty one.
- [ ] Live: the v0.1 worktree test again, then cleanup, then `git worktree list` and `git branch` show neither.
- [ ] Perf: n/a, no runtime path change.

## P5. Read-only enforcement

Depends on: nothing.

Files: `index.ts` (launch args), `index.ts` (result line), `readonly.test.ts` (new).

The one change: `readonly` passes `-t read,bash,grep,find,ls` so `edit` and `write` are not loaded, and after
the child ends the parent runs `git status --porcelain` in the child's cwd and appends `files changed: <n>`
to the report. The prompt still says not to edit.

Result you see: a read-only child that tries to edit reports "no edit tool", and the parent's report always
states how many files changed.

Verification:
- [ ] Unit: `readonly.test.ts` over the argv builder: readonly omits `edit`/`write` and keeps `read`; writable omits `-t`.
- [ ] Live: a read-only child asked to edit a file leaves `files changed: 0`, and a child that uses bash to write leaves `files changed: 1`. Both asserted, because bash escaping the restriction is the honest limit.
- [ ] Perf: n/a.

## P6. Model validation at the tool boundary

Depends on: nothing.

Files: `models.ts`, `models.test.ts`, `index.ts`.

The one change: `resolveModel` returns `{error}` when the requested id matches nothing in
`ctx.modelRegistry.getAvailable()`, and the task fails before a pane opens. A Cursor slug keeps today's
fallback but the report states it. No pane is ever spent on a model that cannot start.

Result you see: `model: "nope/x"` fails in under a second with `unknown model "nope/x"; try pi --list-models`,
and no pane is created.

Verification:
- [ ] Unit: `resolveModel` cases: exact Pi id found, unknown Pi id errors, unknown Cursor slug falls back with a note, available Cursor slug resolves.
- [ ] Live: the bad-model probe from v0.1 now returns that message and `rex block ls` gains no pane.
- [ ] Perf: the failure returns in under 1 s, replacing a full child launch.

## P7. End-to-end playbook run

Depends on: P2, P3, P5, P6.

Files: `README.md`, plus whatever the run exposes.

The one change: run `/skill:poteto-mode swarm` on a small real task in a scratch repo, with three children
via `subagent`, and fix what breaks. This is the first time the whole loop runs as a user runs it.

Result you see: a written record of the run, with the three child reports and the diff they produced.

Verification:
- [ ] Unit: n/a, this PR is the integration check.
- [ ] Live: the run completes; every child returns a report; no pane is left open; the final diff is reviewed by hand.
- [ ] Perf: wall clock for the three-child swarm, recorded next to v0.1's serial time as a baseline.

---

## Stretch, not planned

`rex send` into a running child (steer), child session resume via `--session-id`, job pruning by age,
`setTitle` to mirror the model in the pane label. Each is small and none blocks the five gaps. Add one only
if a run needs it.

## What stays unproven after all seven

- Bash escapes the read-only restriction. P5 measures it, it does not fix it. A real sandbox is Pi's
  problem, not this package's.
- A parent that is killed with SIGKILL leaves panes until some later Pi starts and reaps them.
- `rex wait` is the completion signal. If Rex itself dies mid-job, that child is `failed` and its pane is
  reaped, not resumed.
- Concurrent `subagent` calls all split from `REX_BLOCK`, so two calls in one turn make a three-way split
  rather than a tidy stack. Cosmetic; revisit if the P7 run shows it hurts.
