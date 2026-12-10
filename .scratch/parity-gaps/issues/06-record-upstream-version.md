# 06: Record the upstream pstack version, not only the commit

**What to build:** each sync records upstream's `plugin.json` version next to the commit and date it already records, and the package's own version follows it, as pstack-all does. Then anyone can see at a glance which pstack release this package carries and how far behind it is.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The UPSTREAM record gains a `version` line with upstream's `plugin.json` version
- [ ] `npm run sync` keeps the package version's major.minor.patch tied to upstream's, decided and written down in the ticket's PR (for example `0.15.51` plus a local suffix), so a local-only change can still bump it
- [ ] `npm run sync:check` still passes on an unchanged tree, and fails if the version line is edited by hand
- [ ] The README says where to read the upstream version
