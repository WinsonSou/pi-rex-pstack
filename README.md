# pi-rex-pstack

[pstack](https://github.com/cursor/plugins/tree/main/pstack) for Pi, with subagents that run in [Rex](https://www.superlogical.com/rex) panes.

```sh
pi install /path/to/pi-rex-pstack   # or npm:pi-rex-pstack once published
pi remove npm:pi-herdr-agents       # both register `subagent`
pi remove npm:@casualjim/pi-pstack  # same skills
```

Run Pi inside a Rex pane, then `/skill:poteto-mode <task>`.

## How it works

- `subagent({ tasks: [...] })` opens one `rex split` pane per task beside you, each running a child `pi` with the brief. The call blocks until all children finish and returns their final answers.
- `extensions/rex-subagent/child.ts` loads into each child. It reports state to Rex (Program Status Protocol) and, when the child settles, writes `result.md` and exits. The parent waits with `rex wait`.
- A finished pane closes. A failed pane stays open and its last screen comes back in the result.
- Task fields: `task`, `name`, `agent` (`poteto-agent`, `comment-sicko`), `model` (Pi id or pstack slug), `thinking`, `readonly`, `worktree`, `cwd`.
- Job files live in `~/.local/state/pi-rex-pstack/jobs/<id>/`. Worktrees live in `~/.local/state/pi-rex-pstack/worktrees/<id>/` on branch `pi-rex/<id>`.

## Staying current with upstream

`pstack/` is generated. Never edit it.

```sh
npm run sync            # pull cursor/plugins main into pstack/, pin the commit in pstack/UPSTREAM
npm run sync -- <sha>   # or a specific commit
npm run sync:check      # CI: pstack/ must equal the render of its pinned commit
```

Every Pi difference lives in one file, `docs/harness/pi-rex.md`. The sync adds a one-line pointer to it in each skill that upstream's own Claude Code build marks as using Cursor names, the same way upstream ships Claude Code support. The sync fails if upstream's Claude Code adapter gains a row ours lacks, so new Cursor names cannot slip through. A weekly workflow opens the sync as a PR.
