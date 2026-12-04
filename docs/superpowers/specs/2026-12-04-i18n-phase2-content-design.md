# i18n Phase 2: Full Content Translation — Design

**Status:** Approved (ordering confirmed by user 2026-12-04). Execution happens directly after this doc — no separate implementation plan, since this is content-generation work, not code (the writing-plans TDD task format doesn't fit translating prose).

## Goal

Translate all remaining site content into Spanish, French and German, completing the user's original "traducir todo" request. Phase 1 already built the i18n infrastructure and proved the pipeline on two pilot pieces (the ".NET Conf 2026 Recap" blog post and the full "Software Architecture Fundamentals" course). Phase 2 is pure content volume on top of that infrastructure — no new code.

## Scope

Confirmed by listing the repo on 2026-12-04:

| Content type | Items needing translation | Files to create (×3 langs) |
|---|---|---|
| Blog posts | 76 (`src/content/blog/*/index.md` or `.mdx`) | 228 |
| Projects | 16 (`src/content/projects/project-*/index.md`) | 48 |
| Legal | 2 (`src/content/legal/privacy.md`, `terms.md`) | 6 |
| **Total** | **94 pieces** | **282 files** |

Blog is the overwhelming majority of the work: ~125,000 English words across 76 posts (~1,620 words/post average). Projects and legal are short (projects average ~105 words; legal docs ~350-400 words each).

**Not in scope / already done:** the course file (all 10 lessons already translated in Phase 1) and the two pilot pieces. No infrastructure changes — `generateLocalizedId`, routing, the language switcher, hreflang, and UI strings are all already built and tested.

**One structural outlier:** `src/content/blog/05-Top12-Best-PracticesTop-12-Best-Practices/` is a `.mdx` file with an embedded `MyComponent.astro` import. Translations must keep the import and component usage byte-identical and translate only the surrounding prose.

## Order of execution (user-confirmed)

1. **Legal** (`privacy.md`, `terms.md`) — short, completes "whole site" coverage early.
2. **Projects**, `project-1` through `project-16` in numeric order.
3. **Blog**, newest to oldest by `date` frontmatter (post 78 down to post 03/04/02/01/06, the four oldest 2024 posts last) — most-trafficked content gets translated first.

## Translation conventions

Applied consistently to every piece, mirroring the pattern already used (and implicitly approved) in the Phase 1 pilot translations:

- **Copy verbatim, never translate:** `date`, `draft`, `tags` (technology/framework names), `heroImage`, `demoUrl`, `repoUrl`, `series`, `seriesPart`, all code blocks, all URLs (including internal links like `/blog/52-...`), and real product/brand names (e.g. "The Coffee Timer").
- **Translate naturally:** `title`, `summary` (blog/projects), body prose. Tone follows the `humanizador` skill standard already used for the pilot — idiomatic, not literal/robotic.
- **Internal markdown links stay pointed at the English path as written in the source**, even once a target page has its own translation. Rewriting them to locale-aware paths would require tracking translation state per link at write time, which isn't worth the complexity for this pass — the destination page's own language switcher covers it. This mirrors how OG/structural concerns were deliberately scoped in Phase 1.
- `lang` and `slug` frontmatter fields are never added by hand — `generateLocalizedId` derives them automatically from the filename, exactly as it already does for the pilot content.

## Execution strategy

**Delegation:** one fresh subagent per batch, not the Workflow tool (no multi-agent orchestration has been opted into this session). Each subagent gets self-contained instructions: project root, the batch's English source paths, the conventions above, and a worked example copied from one of the already-committed Phase 1 pilot translations so output style matches exactly. Subagents only read English sources and write `index.<locale>.md`/`.mdx` files — they never touch git.

**Batches (22 total):**
- 1 batch: legal (2 pieces → 6 files)
- 2 batches: projects, 8 per batch (16 pieces → 48 files)
- 19 batches: blog, 4 posts per batch, newest-first (76 pieces → 228 files)

**Verification cadence:** `pnpm astro check` after every batch (cheap, catches frontmatter/schema breakage immediately). `pnpm test` and `pnpm astro build` after each phase (legal, projects, blog) completes, and once more at the very end.

**Git:** commit after each batch, on `i18n/translations`, using `git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit` with no Co-Authored-By line, per standing project convention. Never push to `origin`, never touch `main`, exactly as in Phase 1.

## Quality control at this volume

282 files is too many to read individually end-to-end before committing. Quality control relies on three layers instead:
1. **Structural correctness is fully verified** — `astro check` + `astro build` + the existing Vitest suite catch any schema violation, broken frontmatter, or routing regression with certainty.
2. **Translation tone consistency** comes from giving every subagent the same explicit conventions and a real worked example, rather than independent judgment per batch.
3. **Spot-checking** — roughly 1 in 5 translated pieces per language will be read directly to confirm tone and accuracy hold up; any issue found triggers a re-check of nearby batches, not just the one piece.

This cannot guarantee every one of the 282 files is perfect, but it is proportionate to the volume and consistent with how Phase 1's pilot content was produced and accepted.

## Pacing and reporting

This is a long task — roughly 22 subagent dispatches plus verification and commits. It will run across many turns in this session rather than one single response. Progress will be reported periodically (e.g., after legal+projects, and at intervals through the blog batches) rather than only at the very end, so work can be checked or redirected at any point.

## Out of scope (unchanged from Phase 1)

Nothing gets pushed to `origin` or merged to `main` without explicit user approval. This phase only adds commits to the local `i18n/translations` branch.
