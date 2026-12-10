# 07: Sync to current upstream pstack

**What to build:** move the vendored pstack skills from the pinned `ab87fbc` (5 Dec 2026) to current cursor/plugins `main` (`317409e` when this ticket was written), and fix whatever the sync reports. The weekly sync workflow has never run because the repo is not on GitHub, so this is done by hand once.

**Blocked by:** 06 (so the first real sync records the version).

**Status:** ready-for-agent

- [ ] `npm run sync` completes; any new Cursor name it reports is mapped in the Pi adapter, keeping the left column in upstream's wording
- [ ] Skills added or removed upstream are listed in the commit message
- [ ] `npm run check` passes
- [ ] The poteto-mode footer and a one-child `subagent` run still work in a live session after the sync
