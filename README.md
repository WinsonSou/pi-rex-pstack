# pi-rex-pstack

[pstack](https://github.com/cursor/plugins/tree/main/pstack) for Pi, with subagents that run in [Rex](https://www.superlogical.com/rex) panes.

## Install

Needs [Pi](https://github.com/earendil-works/pi) and [Rex](https://www.superlogical.com/rex). Install the package from GitHub, or from a local clone:

```sh
pi install git:github.com/WinsonSou/pi-rex-pstack
# or: pi install ./pi-rex-pstack
```

Remove packages that collide with this one (they also register `subagent` or ship the same skills):

```sh
pi remove npm:pi-herdr-agents
pi remove npm:@casualjim/pi-pstack
```

`pi list` shows installed packages; `pi update --extensions` moves the git install to the latest `main`.

Then run Pi **inside a Rex pane** and start with `/skill:poteto-mode <task>`.

## Poteto Mode

`/skill:poteto-mode <task>` or `/poteto-mode <task>` turns on sticky Poteto Mode. The footer shows
`pstack: poteto mode`, every later turn is reminded to keep following the skill, and the setting survives
`pi --continue`. `/poteto-mode off` turns it off. Ported from `@casualjim/pi-pstack`.

## How it works

- `subagent({ tasks: [...] })` opens one `rex split` pane per task beside you, each running a child `pi` with the brief. The call blocks until all children finish and returns their final answers.
- `extensions/rex-subagent/child.ts` loads into each child. It reports state to Rex (Program Status Protocol) and, when the child settles, writes `result.md` and exits. The parent waits with `rex wait`.
- A finished pane closes. A failed pane stays open and its last screen comes back in the result.
- A task with `background: true` returns at once as `## <name>: started in background (job <id>, pane <block>)`. When the child finishes, its report arrives as its own message and wakes the parent. Foreground tasks in the same call are still awaited. Quitting, reloading or switching sessions closes unfinished background panes and marks them cancelled.
- Known limit: `pi -p` exits when its prompt ends, which cancels its background children. Print mode is for scripts; use interactive Pi to delegate in the background.
- Task fields: `task`, `name`, `agent` (`poteto-agent`, `comment-sicko`), `model` (Pi id or pstack slug), `thinking`, `readonly`, `worktree`, `cwd`, `background`.
- Job files live in `~/.local/state/pi-rex-pstack/jobs/<id>/`. Worktrees live in `~/.local/state/pi-rex-pstack/worktrees/<id>/` on branch `pi-rex/<id>`.

## Clean up worktrees

A `worktree: true` child leaves its worktree and `pi-rex/<id>` branch for you to merge. `subagent_cleanup({ id })` or `subagent_cleanup({ all: true })` removes a worktree with its branch when it is clean and the branch is merged into the source repo's HEAD. Anything else is kept and named: `kept <id>: uncommitted changes|not merged|child still running (<path>)`. `force: true` removes dirty or unmerged ones too (`git branch -D`), but never a running child's. Running it twice is safe.

## Confirm external actions

Before the agent runs a bash command that pushes (`git push`), changes a pull request (`gh pr create|edit|merge|close`, `gt submit|merge|create`), changes infrastructure (`terraform|tofu apply|destroy`, `kubectl apply|delete|rollout`), deploys (`vercel|flyctl|railway deploy|promote`) or deletes recursively (`rm -r`), Pi asks you to confirm. Declining blocks the command and tells the model why. With no UI (`pi -p`) or inside a subagent, nobody can answer, so the command is blocked. Matching is textual, so `git push` inside a quoted message also asks. Turn the guard off with `"confirmExternalActions": false` at the top level of the config file below; a missing or malformed value keeps it on. Ported from [@casualjim/pi-pstack](https://github.com/casualjim/pi-pstack) (MIT).

## Configure models

Pick each agent's model in `~/.pi/agent/rex-subagent/config.json` (or `$PI_CODING_AGENT_DIR/rex-subagent/config.json`). Each entry may set `model` (Pi id or pstack slug), `thinking`, or both.

```json
{
  "default": { "model": "claude-code/claude-opus-5-5", "thinking": "high" },
  "agents": {
    "poteto-agent": { "model": "claude-code/claude-opus-5-5", "thinking": "xhigh" },
    "comment-sicko": { "model": "wskn-flare/DeepSeek-V4.1-Flash" }
  }
}
```

Model and thinking are each taken from the first that sets one: the task's `model`/`thinking`, then `agents.<agent>`, then the role file's `model:` line, then `default`, then the parent. Every report says which ran, such as `> model: wskn-flare/DeepSeek-V4.1-Flash low (config agent, thinking: parent)`. An unknown Pi id in the config fails that task, naming the file.

## Route into poteto-mode automatically

Set `"autoPotetoMode": true` at the top level of the same `config.json` to add a short routing rule to every session's prompt: tasks that touch more than one file, change a signature others call, involve a design choice, or chase an unknown bug or perf issue go through poteto-mode; smaller ones are done directly. When the model reads the poteto-mode skill, the sticky mode and its `pstack: poteto mode` footer turn on as if you had typed `/skill:poteto-mode`. Off when missing. Your own instructions (AGENTS.md, direct requests) win over the rule.

## Staying current with upstream

`pstack/` is generated. Never edit it. `pstack/UPSTREAM` names the upstream pstack release (`version`), commit and date it carries. The package version is that release plus `-pi.<n>`: sync resets `n` to 0 on a new release, and `npm version prerelease --preid pi` bumps it for a local-only change. Pi-native replacements live in `overrides/`, mirroring `pstack/` paths; sync copies them over the upstream render.

```sh
npm run sync            # pull cursor/plugins main into pstack/, pin the commit in pstack/UPSTREAM
npm run sync -- <sha>   # or a specific commit
npm run sync:check      # CI: pstack/ must equal the render of its pinned commit
```

Skills ship Pi-native instructions where upstream uses Cursor tools, paths, or features. `overrides/` holds those complete files; a skill that still needs a mapping points at `docs/harness/pi-rex.md`, which sync copies into the generated tree. For a newly synced upstream skill the sync adds a one-line pointer to that adapter when upstream's own Claude Code build marks the skill as using Cursor names. The sync fails if upstream's Claude Code adapter gains a row ours lacks, so new Cursor names cannot slip through. A weekly workflow opens the sync as a PR.
