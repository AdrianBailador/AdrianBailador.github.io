# i18n: Spanish, French, German translations — Phase 1 (Infrastructure) design

Date: 2026-12-04
Status: Approved by user, pending implementation plan

## Goal

Translate the entire site (blog posts, projects, course, legal pages, and UI chrome)
into Spanish, French and German, with a language switcher, without regressing SEO
or performance, and without publishing anything until explicitly approved.

This is split into two independent phases:

- **Phase 1 (this spec):** build the i18n infrastructure and validate it end-to-end
  with two pilot articles.
- **Phase 2 (separate, future spec/plan):** batch-translate the remaining ~78 blog
  posts, 16 projects, course lessons, and legal pages. Not covered here.

## Scope of Phase 1

1. Astro i18n routing configuration
2. Content collection schema/loader changes to support per-locale files
3. Per-locale static page generation (only for translations that actually exist)
4. Language switcher component
5. SEO: hreflang, canonical, `<html lang>`, sitemap i18n, localized OG images
6. Performance validation (no regression)
7. UI chrome translation (nav, footer, buttons, search, error pages) — done now,
   since this is a small, fixed set of short strings, not bulk content
8. Vitest test suite for the new i18n logic
9. Two pilot articles translated end-to-end to prove the pipeline:
   - Blog: ".NET Conf 2026 Recap" (most recent post)
   - Courses: "Software Architecture Fundamentals" — Lesson 1 (Clean Architecture)

Everything in this phase happens on the `i18n/translations` branch. Nothing is
pushed to `origin` or merged to `main` without explicit user approval.

## 1. Routing

`astro.config.mjs` gains:

```js
i18n: {
  defaultLocale: "en",
  locales: ["en", "es", "fr", "de"],
  routing: { prefixDefaultLocale: false },
}
```

English keeps its current unprefixed URLs (`/blog/my-post`) — no existing links or
SEO equity are disturbed. Spanish, French and German live under `/es/`, `/fr/`,
`/de/` respectively.

## 2. Content structure

Each translatable collection (`blog`, `projects`, `courses`, `legal`) keeps one
folder per entry, as today, but a folder may now contain:

```
src/content/blog/78-netconf-2026-recap-dotnet-11/
  index.md       <- English (default, required)
  index.es.md
  index.fr.md
  index.de.md
  <images...>    <- shared across all locales, not duplicated
```

The collection loader is updated to recognize the `index.<locale>.md` naming
convention and attach a derived `lang` field to each entry. The folder name
remains the single canonical slug across all four languages — no separate
slug-mapping table is needed to link a translation back to its original.

## 3. Page generation

The `[...slug].astro` page for each section (`blog`, `projects`, `courses`,
`legal`) builds its `getStaticPaths` from the cartesian product of
"locales x entries", filtered down to only the combinations where a translation
file actually exists. A locale with no translation for a given entry never gets
a generated page for it — no English content silently served under a `/es/` URL,
no placeholder/404.

## 4. Language switcher

New `LanguageSwitcher.astro` component, placed in the site header. For a
content-backed page, it inspects which locales exist for the current entry
(via the same lookup used by `getStaticPaths`) and renders only those as active
links; other locales are hidden/disabled. For non-content pages (home, listing
pages), all four locales are always available since those pages are translated
as UI chrome, not per-entry content.

## 5. SEO

- **hreflang:** every page emits `<link rel="alternate" hreflang="...">` for each
  locale that actually has a translation of that entry, plus one
  `hreflang="x-default"` pointing at the English version.
- **Canonical:** each translated page is self-canonical (points to itself), since
  it is distinct content, not a duplicate of the English page.
- **`<html lang>`:** set per page from the active locale.
- **Sitemap:** `@astrojs/sitemap`'s i18n option is enabled so the sitemap itself
  carries the alternate-language annotations, instead of listing flat URLs.
- **OG image:** the existing `src/pages/og/[...slug].png.ts` generator already
  reads the title from frontmatter, so translated titles automatically produce
  translated OG images with no extra work.

## 6. Performance

The site is fully static; every locale reuses the same CSS/JS/templates, so
per-page performance (Lighthouse/Core Web Vitals) is not expected to change —
only the text differs. Images are not duplicated per locale (co-located in
Option A above), so repo size grows modestly. Build time grows with the number
of generated pages, which is a CI/local concern, not a visitor-facing one.
After the Phase 1 pilot is built, build output and a quick Lighthouse pass on a
translated page are compared against the English baseline before Phase 2 begins.

## 7. UI chrome translations

A small dictionary, `src/i18n/ui.ts`, holds the finite set of fixed UI strings
(nav labels, footer, buttons like "Read more" / "View project", search
placeholder, error pages, etc.) in all four languages. Translated directly as
part of this phase since it is a small, fixed amount of text.

## 8. Testing

Vitest is added as a dev dependency. Test coverage for this phase:

- The content loader correctly detects which locales exist for a given entry
  from its filenames and assigns the right `lang` field.
- `getStaticPaths` for each section only ever produces locale+entry
  combinations that have a real translation file — no phantom pages.
- The language switcher renders the correct hrefs for existing translations and
  correctly disables/hides missing ones.
- hreflang tag generation is correct for a page with partial translation
  coverage, including `x-default`.

No browser/e2e testing (Playwright) is introduced — disproportionate for this
site. Visual verification is done manually by the user via the local dev server.

## 9. Rollout

- **Phase 1 (this plan):** build everything above on `i18n/translations`,
  validated against the two pilot articles. Commits stay local to the branch;
  nothing is pushed to `origin` or merged to `main` without explicit approval.
- **Phase 2 (future, separate plan):** batch-translate the remaining content
  (~76 more blog posts, 16 projects, remaining course lessons, legal pages),
  each batch humanized, build+tests validated after every batch, merged to
  `main` only on explicit user go-ahead — possibly in several approved chunks
  rather than one.
