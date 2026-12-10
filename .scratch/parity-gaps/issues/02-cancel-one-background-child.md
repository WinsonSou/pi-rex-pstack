# 02: Cancel one background child by id

**What to build:** a `subagent_cancel({ id })` tool that stops a single running background child. Today a background child can only be stopped by quitting the parent session, which stops all of them. The cancel closes that child's pane, marks its ledger record `cancelled`, and makes sure no completion message arrives for it later. The id is the job id the `subagent` call printed when it started the child.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `subagent_cancel({ id })` stops the named background child, closes its pane, and leaves its ledger record `cancelled`
- [ ] No completion message for that child arrives afterwards, even if the child was about to finish
- [ ] An id that is unknown, already finished, or belongs to a foreground child returns a clear message and changes nothing
- [ ] Cancelling the same id twice gives the same end state with no error
- [ ] Unit test over the background registry: cancel removes exactly one job and the others still report
- [ ] Live: start two background children, cancel one, and the other's report still arrives as its own message
