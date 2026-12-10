# 03: Confirm before external or irreversible shell commands

**What to build:** before the agent runs a shell command that pushes, changes a pull request, merges, deploys, changes infrastructure, or deletes files recursively, Pi asks the user to confirm. In a session with no UI (`pi -p`), the command is blocked with a reason instead. This ports the guard from `@casualjim/pi-pstack` (MIT), which poteto-mode's "always pause for irreversible writes" rule assumes but nothing enforces today.

Commands covered, matching casualjim's list: `git push`, `gh pr create|edit|merge|close`, `gt submit|merge|create`, `terraform|tofu apply|destroy`, `kubectl apply|delete|rollout`, `vercel|flyctl|railway deploy|promote`, and `rm` with a recursive flag.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Each covered command prompts for confirmation in an interactive session, and a declined prompt blocks the command with a reason the model can read
- [ ] In a session with no UI the command is blocked, never silently run
- [ ] Commands that only look similar are not caught (for example `git push` inside a quoted commit message is acceptable to catch, but `git status` or `rm file.txt` must not be)
- [ ] A config setting turns the guard off; a missing or malformed setting keeps it on
- [ ] It applies inside child subagents too, where a child with no way to ask is blocked
- [ ] Unit test over the command matcher: every covered command matched, a list of near misses not matched
- [ ] Live: an interactive session asked to `git push` to a scratch remote shows the confirmation, and declining leaves the remote unchanged
