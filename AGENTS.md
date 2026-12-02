# Manatan Fork Guide

This repository is the `arrow-poppa/Manatan` fork built on the public MIT Manatan source.

## Hard Rules

- **No local builds, type-checks, lints, or tests.** The development machine has low RAM. Never run `cargo build/check/clippy/test/sort/install`, `yarn build`, `tsc`, `eslint`, `vitest`, or `vite` locally.
  - All verification runs in GitHub Actions after pushing.
  - Allowed locally: reading code, `git`, `gh`, `rg`, `git diff --check`, and `yarn add -D <pkg> --ignore-scripts` inside `WebUI/` when updating `package.json` and `yarn.lock`.
- **Branches and merges:**
  - Use one `feat/<stage>` branch per roadmap stage.
  - Never commit to or push directly to `master`.
  - Push only the active `feat/<stage>` branch to `origin`.
  - Never force-push or rewrite history.
  - Child branches take parent updates by merge, never rebase.
  - Pull requests into fork `master` use merge commits (never squash) and require explicit user approval before merging.
- **Language:** Write all project artifacts in English (code, comments, tests, docs, commits, pull requests, handoffs).
- **Licensing:**
  - This fork remains MIT.
  - `arrow-poppa` licenses code they authored in their Lookitan, Chimahon, Fushi, and Yomitan forks as MIT for this fork; reused files carry an origin note and are recorded in [NOTICE](NOTICE).
  - Third-party code is never copied — only re-implemented from behaviour or public API documentation.
  - Never patch or reverse-engineer closed binaries to bypass membership gating.
- **Secrets:** Never commit, log, or proxy BYOK API keys server-side.

## Authoritative Docs

- [docs/fork/ROADMAP.md](docs/fork/ROADMAP.md) — Stage roadmap, branches, status, PRs, and CI tracking (L2 integration state).
- [NOTICE](NOTICE) — Attribution, relicensing statements, and recorded binary/licensing risks.
