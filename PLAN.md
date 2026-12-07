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
| P8 | Configure which model each subagent uses | P1, P6 | trunk |

Independent and parallel: P2, P5, P6. Everything else waits, as the graph says. P3, P4 branch from trunk
after P2 lands, not from P2's branch.

Interaction review gate: P3 (injecting a message into the parent changes what the user sees) and P7 (may
change defaults). The rest merge on green.

---

## P1. Typecheck and CI

Depends on: nothing.

Files: `package.json`, `tsconfig.json`, `.github/workflows/ci.yml`.

Landed after P2: v0.1 carried a real type error (`typeof Task.static`), which P2's diff fixes. Landing P2
first keeps every commit green.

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
- [x] Perf: **484 ms** tool call to first `program_status=working`, measured on the P2 branch. The ledger itself
  costs 0.09 ms per write, and `reap()` over 200 records costs 7.4 ms, so the 300 ms budget is not at risk.
  The v0.1 delta is inferred from those bounds, not measured against `110fb6c`.

Corrections found while building P2:
- `rex block call -b <block> program_status` prints `{"records":[{"state":"working",...}]}`, not a bare state
  object. P3's watcher must read `records[0].state`.
- A SIGINT to a `pi -p` parent kills it without firing the tool's abort signal. That path exercises reaping.
  Cancel needs its own check: Escape in an interactive parent, which now closes the pane and settles the
  record as `cancelled`. Both were verified separately.

Status: P1, P2, P5 and P6 are landed on main (`8f982bc`, `1e0f466`, `f4433eb`, `d8eeb7b`, merged at `036f05d`).

Corrections found while building P5 and P6:
- A read-only child refused to write through bash in both tries, because of the prompt line. So bash escaping
  read-only is still proven only by the earlier `pi -t read,bash` probe, not by a live child.
- `files changed` compares against a snapshot taken at launch, not plain `git status`. That counts the
  child's own commits and skips files that were already dirty. A file dirty before and edited again is not
  counted; a `shortcut:` comment marks it.
- A Pi id is now matched exactly. `pi --model` accepts fuzzy ids and `:thinking` suffixes; `subagent` does not.
  An id from a provider that is not set up is rejected before launch.
- An unknown Cursor slug still launches a child, on the parent model, with a note. "No pane spent on a bad
  model" holds for Pi ids only.

P8 landed on main at `0b2f2ae`. Measured: config load plus resolution takes 0.036 ms. Live, with your real
extensions loaded, `agent: "poteto-agent"` reported `model: claude-code/claude-opus-5-5 low (role file, thinking: task)`.
With `pi -ne` the `claude-code` provider is not loaded, so the same task fell back to the parent with a note.
That fallback is correct, and it means the role-file path depends on which providers the parent has loaded.

Corrections found while building P8:
- The report labels are `config agent` and `config default`, not `(config)`.
- A config key naming an agent that does not exist is silently ignored, not reported.
- The adapter row's left cell must keep upstream's wording or `npm run sync` fails. The new rule goes in the
  right-hand cell.
- Plain `npm run sync` pulls upstream `main`. Pass the pinned sha to regenerate only local adapter changes.

## P3. Background children and completion message

Depends on: P2.

Files: `extensions/rex-subagent/index.ts`, `background.ts` (new), `background.test.ts` (new), `README.md`.

Redesigned from the first draft: no watcher and no polling. `finish()` already awaits `rex wait`, which is
the completion event. A background task starts the same way and hands the same `finish()` promise to a
small registry instead of awaiting it. When the promise settles, the registry formats the report with the
existing `report()` and calls
`pi.sendMessage({customType:"rex-subagent", content, display:true}, {deliverAs:"followUp", triggerTurn:true})`.
The registry is `Map<jobId, {name, block, settled}>` and emits at most once per job.

Lifecycle, so no pane outlives what can report it:
- A background child is not tied to the tool call's abort signal, because the call has already returned.
- `session_shutdown` (quit, reload, new, resume, fork) abandons every unsettled background job: closes its
  pane, marks the record `cancelled`, emits nothing. After a reload the old instance's `sendMessage` would
  be stale, so finishing the child would be worse than stopping it.
- A parent that dies without `session_shutdown` leaves the record to P2's reaper, as today.

Tool shape: `tasks[].background?: boolean`. The call returns at once for background tasks with
`## <name>: started in background (job <id>, pane <block>)`, and still waits for foreground tasks in the
same call.

Result you see: a delegated long task lets the parent keep working, and the child's report arrives as its
own message when it finishes, with no polling from the model.

Verification:
- [ ] Unit: `background.test.ts` over the registry with fake promises and a fake send: a settled job emits exactly one message with the report; a job settled twice still emits once; `shutdown` abandons unsettled jobs and they emit nothing afterward; a settled job is not abandoned by `shutdown`.
- [ ] Live: an interactive parent in its own Rex pane, driven with `rex send`. One call with one background task (`sleep 20`, then reply BG-OK) and one foreground task. The tool returns within 2 s of the foreground child finishing, the parent answers a second prompt while the background child runs, then `BG-OK` arrives as a separate message. No pane left open.
- [ ] Live: quit the interactive parent while a background child runs. Its pane closes and its record says `cancelled`.
- [ ] Perf: time from the tool call to its return with one live background child, under 2 s.

Known limit, to state in the README: `pi -p` exits when its prompt ends, which fires `session_shutdown` and
cancels background children. Print mode is for scripts; interactive is for delegation.

P3 landed on main at `bd128b2`. Measured: 74 ms from tool call to return with one live background child.
Live, interactive: the foreground child returned while the background child ran, the parent answered a
second prompt in 1 s, then the background report arrived as its own message and woke the parent. `/quit`
closed a running background child's pane and left its record `cancelled`.

Corrections found while building P3:
- The registry has no `settled` field. Presence in the map means unsettled, so a second copy of that fact
  would only drift.
- `abandon` alone would let `finish()` overwrite `cancelled` with `failed`, because closing the pane makes
  `rex wait` return. Each background job owns an `AbortController` that is aborted first.
- Only `/quit` was checked live. Reload, new, resume and fork fire the same `session_shutdown`.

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

P4 landed on main at `b2cea1a`. `subagent_cleanup({ id | all, force? })` decides with a pure function over
gathered facts: a live child is always kept, even with force; dirty is kept as `uncommitted changes`;
unmerged is kept as `not merged`; force removes both. Live: kept as `not merged`, then removed after the
merge, then `nothing to clean up`. Used on the real ledger, it removed the P4 child's own merged worktree and
branch, and a second run changed nothing.

Corrections found while building P4:
- "Merged" means `git merge-base --is-ancestor pi-rex/<id> HEAD` in the source repo. A branch with no commits
  counts as merged, because nothing is lost.
- Pointing `XDG_STATE_HOME` at a temp dir also moves Rex's own state, so `rex split` started children without
  the login PATH (`pi: command not found`). It matters for tests that isolate the ledger. A user who sets
  `XDG_STATE_HOME` everywhere is unaffected, because Rex and this package agree. A separate
  `PI_REX_STATE_DIR` override would remove the coupling if tests keep tripping on it.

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
via `subagent`, and fix what breaks. The task is `node scripts/swarm-fixture.mjs <dir>`: three independent
slices (`slugify`, `parseDuration`, `wrapText`), one `src/` file each, with tests that fail on the stubs and
pass on the reference solutions (`--solved`). `npm run verify` there prints PASS or FAIL per slice. This is the first time the whole loop runs as a user runs it.

Result you see: a written record of the run, with the three child reports and the diff they produced.

First run, 2026-12-07, session `01a24e31`: failed. Six children (three, then a retry of three) on
`zy-nai/flash` at `thinking: medium` each got a provider 400 on their first request: `reasoning_effort must be
an integer from 1 through 100 or low, high, xhigh, or max`. That gateway has no `medium`. The child ended with
no text, `child.ts` wrote the empty-reply placeholder, and the parent reported `done` six times. The parent
model then wrote the three files itself, so `npm run verify` passed without a swarm.

Two fixes:
- Ours, landed: a child whose last assistant message has `stopReason: "error"` writes `error.md`, and the
  parent reports `failed` with the provider's message. Verified by rerunning the same model and level.
- The user's config: add `"thinkingLevelMap": { "medium": "high" }` to `zy-nai/flash` in `models.json`.
  Verified: `pi --model zy-nai/flash --thinking medium` then answers.

Second run, 2026-12-07, session `01a24e38`: passed. Three `poteto-agent` children on `zy-nai/flash` at
`thinking: high`, each with `worktree: true`. Each child's own session shows real tool use and no model
errors (7 to 11 tool calls each, one `write` per slice). Each committed `feat(<slice>): implement` on its
`pi-rex/<id>` branch. The parent merged all three, `npm run verify` printed PASS for all three slices, the
diff against the base touched only the three `src/` files, `subagent_cleanup all` removed three worktrees and
branches, and no pane was left open.

Verification:
- [x] Unit: n/a, this PR is the integration check.
- [x] Live: the run completes; every child returns a report; no pane is left open; the final diff is reviewed by hand.
- [x] Perf: 25 s wall clock from the `subagent` call to its result for three parallel children. No serial
  baseline was measured, so this is a reference number, not a speedup claim.

## P8. Configure which model each subagent uses

Depends on: P1, P6.

Files: `models.ts`, `models.test.ts`, `config.ts` (new), `index.ts`, `docs/harness/pi-rex.md`, `README.md`.

The one change: one pure resolver with one precedence order, so an agent's model is configured in one place.
Each level may give a model, a thinking level, or both. Model and thinking are each taken from the first level
that has one, so `thinking` resolves independently of `model`. A thinking level embedded in a slug
(`claude-opus-5-5-xhigh-fast`) counts as that level's thinking unless the level also sets `thinking`.
Highest wins:

1. `task`: the task's own `model` / `thinking` params (one-off override)
2. `config agent`: `agents.<agent>` in `$PI_CODING_AGENT_DIR/rex-subagent/config.json`, default `~/.pi/agent/...`
3. `role file`: the `model:` line in `pstack/agents/<agent>.md`, which upstream already fills in
   (`poteto-agent` declares `claude-opus-5-5-xhigh-fast`)
4. `config default`: `default` in the same config file
5. `parent`: the parent's model and thinking

Every report gets `> model: <provider/id> <thinking> (<source>)`, so a surprising model is never a mystery.
A Pi id from config that matches nothing fails the task before a pane opens, naming the config file, exactly
like P6 does for the task param. A malformed config file fails the call once with its path; a missing file is
the same as `{}`.

Changed from the first draft: `setup-pstack` keeps writing `~/.pi/agent/pstack-models.md`. That file sets
*roles* (`feature, refactoring`, `arena runners`, panel lists) that skills read and pass as the task's `model`,
which is level 1. `config.json` sets *agents*. They answer different questions, so they are not a duplicate.

```json
{
  "default": { "model": "claude-code/claude-opus-5-5", "thinking": "high" },
  "agents": {
    "poteto-agent": { "model": "claude-code/claude-opus-5-5", "thinking": "xhigh" },
    "comment-sicko": { "model": "wskn-flare/DeepSeek-V4.1-Flash" }
  }
}
```

Result you see: set `agents.poteto-agent.model` in the config and the next `agent: "poteto-agent"` child runs
on it, with `model: <id> (config)` in its report. Delete the key and it falls back to the role file, with
`(role file)` in the report.

Verification:
- [ ] Unit: a precedence table, one case per rule above, plus a role file with no `model:` line, a config key for an agent that does not exist (reported once, not thrown), and thinking resolved independently of model.
- [ ] Live: the DeepSeek override above, then the role-file fallback, with both report lines pasted.
- [ ] Perf: one small JSON read per task, under 5 ms measured.

---

## Stretch, not planned

`rex send` into a running child (steer), child session resume via `--session-id`, job pruning by age,
`setTitle` to mirror a child's model in its pane label. Each is small and none blocks the five gaps. Add one only
if a run needs it.

## What stays unproven after all seven

- Bash escapes the read-only restriction. P5 measures it, it does not fix it. A real sandbox is Pi's
  problem, not this package's.
- A parent that is killed with SIGKILL leaves panes until some later Pi starts and reaps them.
- `rex wait` is the completion signal. If Rex itself dies mid-job, that child is `failed` and its pane is
  reaped, not resumed.
- Concurrent `subagent` calls all split from `REX_BLOCK`, so two calls in one turn make a three-way split
  rather than a tidy stack. Cosmetic; revisit if the P7 run shows it hurts.
