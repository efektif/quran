# Handoff: Efektif Quran

Updated 2026-12-31, at `06969dd` (v2.2.0). Lasting knowledge belongs in `AGENTS.md`; this file only records the current state.

**This repo is public.** Keep private details out of it.

## State

- Static Next.js site at https://quran.efektif.app.
- **v2.2.0 is not live yet.** The site was up on 2026-12-31, but its changelog does not list 2.2.0.
- Pushing to `main` does not deploy.

## Check

```bash
pnpm verify        # lint, types, unit tests, build
pnpm verify:full   # the same, plus Playwright
```

These were not re-run for this handoff.

## Deploy

`deploy.sh` runs on the server. It pulls `main`, runs the checks, swaps the site, and puts the old version back if the live check fails. `pnpm deploy` publishes to Cloudflare Pages instead; confirm which one serves the domain before using it.

## Open

1. Deploy v2.2.0, then check that `/changelog/` lists it.
2. Several Dependabot update runs fail.
3. `@efektif/sync` is a copy from the `ui` repo. Change it there first.
4. `.claude/skills` and `.opencode/skills` link to `.agents/skills`, which is not in Git, so they point to nothing on a fresh clone.
