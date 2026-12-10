# Parity gaps

Features pi-rex-pstack lacks compared with `@casualjim/pi-pstack`, `pi-herdr-agents` and `qiwihui/pstack-all`, chosen on 2026-12-11. Tickets are in `issues/`, numbered with blockers first.

| # | Ticket | Blocked by |
|---|---|---|
| 01 | Limit how deep subagents can nest | none |
| 02 | Cancel one background child by id | none |
| 03 | Confirm before external or irreversible shell commands | none |
| 04 | Fall back to the next model when a child's model fails | none |
| 05 | Optionally route non-trivial tasks into poteto-mode automatically | none |
| 06 | Record the upstream pstack version, not only the commit | none |
| 07 | Sync to current upstream pstack | 06 |

Deliberately not ticketed: the live subagent widget, stall warnings, truncating long results, persistent specialists, resume, `caller_ping`, forked child sessions, per-role skills, task-category routing, and `/worktree`. Add one when a real run needs it.
