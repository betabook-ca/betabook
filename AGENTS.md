# Betabook

Betabook is a climbing logbook and community crag database. The [Rust backend](backend/AGENTS.md) serves a [React SPA](frontend/AGENTS.md) on Cloudflare. See the [license](LICENSE) for terms of use.

## Find the relevant guidance

- For setup, seeded accounts or deployment, use the [development skill](.agents/skills/betabook-dev/SKILL.md). Infrastructure changes have a [Cloudflare guide](infra/cloudflare/AGENTS.md).
- For changes to product behavior, read the matching [feature reference](docs/features/). For tests, use the [runner selection guide](docs/testing/selection.md).
- Keep instructions that apply to a directory in its nearest `AGENTS.md`. Put detailed feature rules and procedures in ordinary reference files and link them where the task begins.

## Fit changes into the existing product

Before building a feature or editing an existing one, work out how it fits the current feature set. Read the matching feature reference and the code for neighboring features. Find the closest existing pattern and follow it instead of adding a parallel one: for example, new counts should surface the way pending friend requests do. If anything about the fit is unclear, interview the user before writing code. That covers where the feature appears, what it replaces or reuses, how it interacts with existing behavior, and what clears or undoes it.

## Verification

For behavior changes, run a focused test red and then green. When adding coverage for existing behavior, demonstrate the failure with a temporary regression, restore the implementation and confirm green. Record the focused commands and outcomes in the PR.

Run `pnpm check` before committing. Run `pnpm build` for runtime, dependency, route or Cloudflare configuration changes. For documentation edits, check formatting and references.
