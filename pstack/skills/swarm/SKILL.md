---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /skill:swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

## Start

Open a todolist with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Pick the worker model from the `swarm workers` line in `~/.pi/agent/pstack-models.md`. If the rule or that line is missing, use `claude-opus-5-5-high-fast`. Pass a slug as `model`; for a Pi id with a separate effort (`provider/id <effort>`), pass `model` and `thinking`. For `auto` or `inherit-parent`, omit `model`, `thinking`, and `agent` so the workers run on the parent model. If `subagent` reports an unknown Pi id, never pass it again: use an available model of the same family, or the default, and say so. An unrecognized Cursor slug runs on the parent model and the report says so. For a model race, name each arm's model up front. Pick each subagent's reasoning level for the job, per the Subagents section of the **poteto-mode** skill.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Spawn all N workers in one `subagent` call. Each task uses no `agent` (general-purpose), `worktree: true`, and the step 3 model and thinking, left unset for `auto` or `inherit-parent`. Omit `worktree` only when the worker must operate in the current checkout, for example to use uncommitted changes or local state outside the repo. The call returns when all workers finish.

When a worker must start from a non-default pushed branch, keep `worktree: true` and tell the worker to fetch and check out that branch in its worktree before starting.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
