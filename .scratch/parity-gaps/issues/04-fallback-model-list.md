# 04: Fall back to the next model when a child's model fails

**What to build:** a child's model can be an ordered list, such as `zy-nai/flash, wskn-flare/DeepSeek-V4.1-Flash`, in a task, in the per-agent config, or in the config default. If the child's first model request fails with a provider error (as the first swarm run did, with a 400 on `reasoning_effort`), the same task is relaunched once per remaining model in a fresh pane. The report says which models were tried and which one finished.

Only a provider error on the child's model counts. A child that ran and reported a failure, was cancelled, or failed for any other reason is not retried, because retrying could duplicate work.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] A model value may be a comma-separated list in every place a model is accepted today, and every entry is validated before the first pane opens
- [ ] A provider error on the child's model relaunches the task with the next model; the failed attempt's pane is closed and its ledger record says why
- [ ] A child that ran and failed, or was cancelled, is never relaunched
- [ ] The report lists each attempt, for example `model: zy-nai/flash failed (400 …), wskn-flare/DeepSeek-V4.1-Flash done`
- [ ] Works for background children: only the final attempt sends a completion message
- [ ] Unit test over the resolver and the retry decision: list parsing, which outcomes retry, last model exhausted
- [ ] Live: a list whose first entry is `zy-nai/flash` at a thinking level that gateway rejects finishes on the second entry
