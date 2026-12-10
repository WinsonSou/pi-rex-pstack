# 05: Optionally route non-trivial tasks into poteto-mode automatically

**What to build:** a setting that, when on, adds a short routing rule to every session's system prompt, as pstack-all's session-start hook does: use the `poteto-mode` skill when a task touches more than one file, changes a signature other files call, involves a design or architecture choice, or is a bug or performance issue whose cause is not yet known; for smaller tasks, work directly and verify on the real artifact. When the rule routes a task into poteto-mode, the sticky mode and its footer status turn on exactly as if the user had typed `/skill:poteto-mode`.

The setting is off by default, so nothing changes for a user who does not opt in.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] With the setting off, the system prompt is unchanged
- [ ] With the setting on, the routing rule is in every session's prompt, added as a prompt section so the provider's prompt cache is kept
- [ ] When the model reads the poteto-mode skill because of the rule, the sticky mode turns on and the footer shows `pstack: poteto mode`
- [ ] The rule text says that user instructions (AGENTS.md, direct requests) win
- [ ] Unit test: prompt contains the rule only when the setting is on
- [ ] Live: with the setting on, a two-file change request enters poteto-mode and a one-line question does not
