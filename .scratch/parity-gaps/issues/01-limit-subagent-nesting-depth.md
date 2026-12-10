# 01: Limit how deep subagents can nest

**What to build:** a child subagent can itself call `subagent`, but only to a fixed depth. Today every child starts plain `pi`, which loads this package, so a child has the `subagent` tool and nothing stops a chain of children spawning children. After this ticket, each child knows its depth, and a `subagent` call past the limit fails before any pane opens, with a message that names the limit. pi-herdr-agents uses a default of 3 (the parent is depth 0).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] First, prove the gap: a live child asked to call `subagent` once either succeeds (gap confirmed) or does not have the tool (gap absent, close this ticket with that evidence)
- [ ] Each child is told its depth, one more than its parent's
- [ ] A `subagent` call at the limit fails before any worktree, ledger record or pane exists, and the report says which depth was refused and what the limit is
- [ ] The limit has a default of 3 and can be changed in the rex-subagent config file
- [ ] Unit test over the depth check: below the limit allowed, at the limit refused, an unset or malformed depth treated as the parent (depth 0)
- [ ] Live: a child at depth 1 can spawn a grandchild; with the limit set to 1, the same request is refused and no extra pane appears
