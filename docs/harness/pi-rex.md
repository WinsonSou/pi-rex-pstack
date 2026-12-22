# pstack in Pi (pi-rex-pstack)

Most pstack skills are adapted for Pi in `overrides/` and no longer need this file. A newly synced upstream skill that still uses Cursor names gets a pointer here: read this file once per session, then map each Cursor name with the tables below. `<pstack>` means the `pstack/` folder of the installed pi-rex-pstack package, which holds `skills/`, `agents/`, and `docs/`. If a Cursor field has no row, drop it and say so. Never pass a field the tool schema rejects.

## Tools

| Cursor | Pi |
| --- | --- |
| `Task` | `subagent`. One call takes `tasks: [...]`, opens one Rex pane per task beside you, blocks until all foreground tasks finish, and returns each child's final answer. Put parallel work in one call. Use `background: true` on a task to return at once; its report arrives later as its own message. |
| Stopping one background child | `subagent_cancel({ id })`, using the job id from the task's started message. It closes the pane, marks the job cancelled, and no report arrives. Escape cancels a foreground call. |
| Cleaning up worktrees | `subagent_cleanup({ id })` or `subagent_cleanup({ all: true, force: true })`. It removes clean, merged worktrees and their `pi-rex/<id>` branches, and names what it keeps and why. |
| `AskQuestion` | `ask_user_question` if the session has it, otherwise ask in plain text. |
| Open a todolist, or copy steps into the todolist tool | Use a task tool if the session offers one (such as `set_tasks`). Otherwise keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | `read` `<pstack>/skills/<name>/SKILL.md` and follow it. When you tell the user to type it, write `/skill:<name>`. |
| `Grep`, `Glob` | `bash` with `rg` or `find`. |

## Subagent fields

Each entry in `subagent`'s `tasks` takes `task`, `name`, `agent`, `model`, `thinking`, `readonly`, `worktree`, `cwd`, `background`.

| Cursor | Pi `subagent` task |
| --- | --- |
| `subagent_type: generalPurpose` | Omit `agent`. |
| `poteto-agent`, `comment-sicko` | `agent: "poteto-agent"`, `agent: "comment-sicko"`. The role file is appended to the child's system prompt. Still put the poteto-mode `SKILL.md` absolute path in the brief. |
| The `model:` line in `poteto-agent`'s file | Honoured, for any role file, below the user config: a task's `model` beats `agents.<agent>` in `~/.pi/agent/rex-subagent/config.json`, which beats the role file's `model:`, which beats the config's `default`, then your model. The result's `model:` line names which one ran. |
| `readonly: true` | `readonly: true`. It omits `edit` and `write` tools, but bash can still write, so check `git status` afterward. The report includes `files changed`. |
| `readonly: false` | Omit. |
| `environment: "cloud"` | `worktree: true`. The child gets a git worktree on a new `pi-rex/<id>` branch from HEAD. The result names the path. |
| `environment: "local"` | Omit. |
| `cloud_base_branch: <b>` | `worktree: true`, and tell the worker to check out `<b>` first. |
| `run_in_background: true` | `background: true`. The call returns at once and the child's report arrives later as its own message. Omit for foreground work; tasks in one call still run in parallel. |
| `resume` | Spawn a new child and paste the earlier result into its brief. |
| `file_attachments` | List the paths in the brief. |

A role value `<model> <effort>` maps to `model: "<model>"`, `thinking: "<effort>"`. A pstack slug with its effort embedded (`claude-opus-5-5-high-fast`) can go in `model` alone. A task's `model` may be a comma-separated list; the next entry runs only when the model itself errors. Every child inherits the caller's depth; `maxDepth` in the config defaults to 3 and refuses deeper launches.

## Models

| Cursor | Pi |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, such as `claude-opus-5-5-xhigh` | Pass the slug as `model`. `subagent` strips `-fast`, takes the effort as `thinking`, and matches the rest to an available Pi model id, ignoring provider. An unmatched slug runs on your model with a note in the report. |
| A `gemini-*` or other non-Claude slug | Same. Prefer an exact Pi id (`provider/id`) from `pi --list-models` when you know one. An exact Pi id that matches nothing fails the task before a pane opens. |
| `auto` or `inherit-parent` | Omit `model`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | `~/.pi/agent/pstack-models.md`. It is plain Markdown with comment lines, a `# budget` line, and one role per line. Read it when a skill asks for a role's line. If the file or the line is missing, use the skill's default slug. |
| A role value `<model> <effort>`, such as `opus high` | `model: "<model>"`, `thinking: "<effort>"`. |

## setup-pstack

Follow its steps with these changes. Detect models with `pi --list-models`, and write each as `provider/id <effort>`. Write `~/.pi/agent/pstack-models.md` with no frontmatter: the comment lines, the `# budget` line, and one line per role. Overwrite the whole file. Use `ask_user_question` instead of `AskQuestion`.

## Paths

| Cursor | Pi |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.pi/skills/`, `~/.pi/agent/skills/`, `~/.agents/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `<pstack>`. Its `UPSTREAM` file names the cursor/plugins commit it was synced from. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md`. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.pi/agent/sessions/--<slug>--/<timestamp>_<session-id>.jsonl`, where the slug is the absolute workspace path with the leading `/` removed and every `/` changed to `-`. `$PI_SESSION_FILE` is the current session. Read only the active workspace's folder. |

## Cursor-only features

Pi has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, write one line, `Skipped in Pi: <step>. <reason>.`, and go on.

| Cursor | Pi |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads. Triage them with the forge command the step gives. |
| Cursor cloud agents | `environment: "cloud"` maps to `worktree: true`. Skip a step that needs the cloud agent itself. |
| A built-in PR tool | Use the forge command the step gives, such as `gh pr create`. |

Pi's confirmation guard asks before bash commands that push, open or change PRs, change infrastructure, deploy, or delete recursively. Inside a subagent or `pi -p` no one can answer, so those commands are blocked; have the parent run them. Set `"confirmExternalActions": false` in `~/.pi/agent/rex-subagent/config.json` to turn the guard off. Setting `"autoPotetoMode": true` there adds the routing rule that starts Poteto Mode when the model reads the skill.
