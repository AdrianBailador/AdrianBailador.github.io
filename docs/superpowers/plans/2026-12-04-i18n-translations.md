# i18n Translations — Phase 1 (Infrastructure) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the routing, content, SEO, UI-chrome and testing infrastructure that lets adrianbailador.github.io serve Spanish, French and German translations alongside the existing English site, and prove it end-to-end with two pilot articles.

**Architecture:** English stays unprefixed at its current URLs (zero route breakage). A custom `generateId` on each translatable content collection detects `index.<locale>.md` files sharing a folder and tags each entry with `data.lang`/`data.slug`, so translations are discovered by file presence rather than a mapping table. A new `[lang]` route tree under `src/pages/` serves `/es/`, `/fr/`, `/de/`, built from small wrapper pages around shared `*View.astro` render components (DRY: one body, two routes). A pure, dependency-free `src/lib/i18n.ts` module holds all locale logic and is the one thing covered by Vitest.

**Tech Stack:** Astro 5 (content layer, `i18n` config, `@astrojs/sitemap`), TypeScript, SolidJS (islands), Vitest (new dev dependency).

All work happens on the already-created `i18n/translations` branch. Commit after every task. Never push to `origin` or merge to `main` — that only happens on the user's explicit go-ahead.

---

## File Structure

New files:
- `src/lib/i18n.ts` — pure locale logic (generateId, filtering, hreflang, path localization)
- `tests/lib/i18n.test.ts` — Vitest coverage for the above
- `vitest.config.ts`
- `src/i18n/ui.ts` — UI string dictionary for all 4 locales
- `src/components/LanguageSwitcher.astro`
- `src/components/articles/BlogPostView.astro`, `ProjectView.astro`, `CourseView.astro`, `LegalView.astro` — shared render bodies
- `src/pages/[lang]/index.astro`, `[lang]/blog/index.astro`, `[lang]/blog/[...slug].astro`, `[lang]/projects/index.astro`, `[lang]/projects/[...slug].astro`, `[lang]/courses/index.astro`, `[lang]/courses/[...slug].astro`, `[lang]/legal/[...slug].astro`, `[lang]/search/index.astro`, `[lang]/series/index.astro`
- Pilot translation content files (Task 21)

Modified files: `astro.config.mjs`, `src/content.config.ts`, `src/lib/utils.ts`, `src/components/BaseHead.astro`, `src/layouts/PageLayout.astro`, `src/components/Header.astro`, `src/components/Drawer.astro`, `src/components/Footer.astro`, `src/components/ArrowCard.tsx`, `src/components/Blog.tsx`, `src/components/Projects.tsx`, `src/components/Search.tsx`, `src/layouts/ArticleTopLayout.astro`, `src/layouts/ArticleBottomLayout.astro`, `src/components/SeriesNav.astro`, `src/pages/blog/index.astro`, `src/pages/blog/[...slug].astro`, `src/pages/projects/index.astro`, `src/pages/projects/[...slug].astro`, `src/pages/courses/index.astro`, `src/pages/courses/[...slug].astro`, `src/pages/legal/[...slug].astro`, `src/pages/search/index.astro`, `src/pages/series/index.astro`, `src/pages/index.astro`, `src/pages/rss.xml.ts`, `src/pages/posts.json.ts`, `package.json`.

Out of scope for Phase 1 (documented so nobody re-derives these mid-implementation):
- A localized 404 page. GitHub Pages serves one static `404.html` regardless of URL prefix, so a locale-correct 404 isn't achievable without client-side path sniffing — not worth it for Phase 1.
- Translating `AppPromo.astro`, `Newsletter.astro`, `Comments.astro` (Giscus) bodies — third-party embeds, English stays for now.
- Any content beyond the two pilot articles (full Phase 2, separate plan).

**No changes needed** to `src/pages/og/[...slug].png.ts`: it already generates one PNG per `post.id`, which Task 3's `generateLocalizedId` already makes unique per locale (`slug` for English, `slug/lang` for translations) — it automatically renders a translated title into a translated post's own OG image once BlogPostView references it by `post.id` (see Task 13).

---

## Task 1: Add Vitest

**Files:**
- Modify: `package.json`
- Create: `vitest.config.ts`

- [ ] **Step 1:** Run `pnpm add -D vitest` from the repo root.
- [ ] **Step 2:** Add a `test` script to `package.json`, alongside the existing scripts:

```json
"test": "vitest run"
```

- [ ] **Step 3:** Create `vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
  },
})
```

- [ ] **Step 4:** Run `pnpm test`. Expected: "No test files found" (no tests yet) — confirms Vitest itself runs.
- [ ] **Step 5:** Commit.

```bash
git add package.json pnpm-lock.yaml vitest.config.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add Vitest for i18n logic tests"
```

---

## Task 2: `src/lib/i18n.ts` — core locale logic (TDD)

This is the only genuinely novel logic in the feature, so it gets tests first. Everything else in this plan is a consumer of these four functions.

**Files:**
- Create: `tests/lib/i18n.test.ts`
- Create: `src/lib/i18n.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/lib/i18n.test.ts
import { describe, expect, it } from "vitest"
import {
  LOCALES,
  DEFAULT_LOCALE,
  generateLocalizedId,
  localizePath,
  filterByLocale,
  availableLocales,
  alternateLinks,
} from "../../src/lib/i18n"

describe("generateLocalizedId", () => {
  it("keeps the directory name as-is for the default-locale index.md", () => {
    const data: Record<string, unknown> = {}
    const id = generateLocalizedId({ entry: "my-post/index.md", data })
    expect(id).toBe("my-post")
    expect(data.lang).toBe("en")
    expect(data.slug).toBe("my-post")
  })

  it("appends the locale for a translated index file and tags the data", () => {
    const data: Record<string, unknown> = {}
    const id = generateLocalizedId({ entry: "my-post/index.es.md", data })
    expect(id).toBe("my-post/es")
    expect(data.lang).toBe("es")
    expect(data.slug).toBe("my-post")
  })

  it("handles .mdx the same way", () => {
    const data: Record<string, unknown> = {}
    const id = generateLocalizedId({ entry: "my-post/index.fr.mdx", data })
    expect(id).toBe("my-post/fr")
    expect(data.lang).toBe("fr")
  })
})

describe("localizePath", () => {
  it("leaves the default locale unprefixed", () => {
    expect(localizePath("/blog/my-post", "en")).toBe("/blog/my-post")
  })

  it("prefixes other locales", () => {
    expect(localizePath("/blog/my-post", "es")).toBe("/es/blog/my-post")
  })

  it("normalizes a path missing its leading slash", () => {
    expect(localizePath("blog/my-post", "de")).toBe("/de/blog/my-post")
  })
})

type Fake = { data: { lang: (typeof LOCALES)[number]; slug: string; draft?: boolean } }

const entries: Fake[] = [
  { data: { lang: "en", slug: "my-post" } },
  { data: { lang: "es", slug: "my-post" } },
  { data: { lang: "fr", slug: "my-post" } },
  { data: { lang: "en", slug: "other-post" } },
  { data: { lang: "es", slug: "draft-post", draft: true } },
]

describe("filterByLocale", () => {
  it("returns only non-draft entries for the given locale", () => {
    const result = filterByLocale(entries, "en")
    expect(result.map((e) => e.data.slug)).toEqual(["my-post", "other-post"])
  })

  it("excludes drafts even if the locale matches", () => {
    const result = filterByLocale(entries, "es")
    expect(result.map((e) => e.data.slug)).toEqual(["my-post"])
  })
})

describe("availableLocales", () => {
  it("lists every locale that has a non-draft entry for the slug", () => {
    expect(availableLocales(entries, "my-post")).toEqual(["en", "es", "fr"])
  })

  it("returns an empty list for a slug with no entries", () => {
    expect(availableLocales(entries, "nope")).toEqual([])
  })

  it("does not count a draft as available", () => {
    expect(availableLocales(entries, "draft-post")).toEqual([])
  })
})

describe("alternateLinks", () => {
  it("builds one link per available locale using the given path builder", () => {
    const links = alternateLinks(entries, "my-post", (locale) => localizePath("/blog/my-post", locale))
    expect(links).toEqual([
      { locale: "en", href: "/blog/my-post" },
      { locale: "es", href: "/es/blog/my-post" },
      { locale: "fr", href: "/fr/blog/my-post" },
    ])
  })
})

describe("constants", () => {
  it("exposes the four supported locales with en as default", () => {
    expect(LOCALES).toEqual(["en", "es", "fr", "de"])
    expect(DEFAULT_LOCALE).toBe("en")
  })
})
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `pnpm test`
Expected: FAIL — `src/lib/i18n.ts` does not exist yet (`Cannot find module`).

- [ ] **Step 3: Implement `src/lib/i18n.ts`**

```ts
// src/lib/i18n.ts
export const LOCALES = ["en", "es", "fr", "de"] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = "en"

const TRANSLATION_FILENAME = /^index(?:\.(es|fr|de))?\.mdx?$/

/**
 * Custom `generateId` for the content layer's glob() loader.
 * `dir/index.md` keeps its existing id (the directory name) so English
 * URLs never change. `dir/index.es.md` becomes `dir/es`. Either way,
 * `data.lang` and `data.slug` are set on the entry's frontmatter object
 * so every consumer can group translations of the same article without
 * re-parsing the id.
 */
export function generateLocalizedId({
  entry,
  data,
}: {
  entry: string
  data: Record<string, unknown>
}): string {
  const segments = entry.split("/")
  const fileName = segments.pop() ?? ""
  const dirSlug = segments.join("/")
  const match = fileName.match(TRANSLATION_FILENAME)
  const lang: Locale = (match?.[1] as Locale | undefined) ?? DEFAULT_LOCALE

  data.lang = lang
  data.slug = dirSlug

  return lang === DEFAULT_LOCALE ? dirSlug : `${dirSlug}/${lang}`
}

/** Prefixes a path with its locale, except the default locale (which stays at the root). */
export function localizePath(path: string, locale: Locale): string {
  const normalized = path.startsWith("/") ? path : `/${path}`
  return locale === DEFAULT_LOCALE ? normalized : `/${locale}${normalized}`
}

type LocalizableEntry = { data: { lang: Locale; slug: string; draft?: boolean } }

/** Non-draft entries for one locale — the core of every getStaticPaths in this project. */
export function filterByLocale<T extends LocalizableEntry>(entries: T[], locale: Locale): T[] {
  return entries.filter((entry) => !entry.data.draft && entry.data.lang === locale)
}

/** Which locales actually have a (non-draft) translation of a given article. */
export function availableLocales<T extends LocalizableEntry>(entries: T[], slug: string): Locale[] {
  return LOCALES.filter((locale) =>
    entries.some((entry) => !entry.data.draft && entry.data.slug === slug && entry.data.lang === locale),
  )
}

/** hreflang/language-switcher data: one link per locale that actually exists for this slug. */
export function alternateLinks<T extends LocalizableEntry>(
  entries: T[],
  slug: string,
  pathForLocale: (locale: Locale) => string,
): { locale: Locale; href: string }[] {
  return availableLocales(entries, slug).map((locale) => ({
    locale,
    href: pathForLocale(locale),
  }))
}
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `pnpm test`
Expected: PASS — all suites green.

- [ ] **Step 5: Commit**

```bash
git add tests/lib/i18n.test.ts src/lib/i18n.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add i18n locale logic with Vitest coverage"
```

---

## Task 3: Wire locale detection into the content collections

**Files:**
- Modify: `src/content.config.ts`

- [ ] **Step 1:** Open `src/content.config.ts`. Add the import at the top:

```ts
import { generateLocalizedId, LOCALES } from "@lib/i18n"
```

- [ ] **Step 2:** For the `blog`, `projects`, `courses`, and `legal` collections only (not `work`, which isn't a public page), add `generateId: generateLocalizedId` to each `glob({...})` call, and add `lang: z.enum(LOCALES)` plus `slug: z.string()` to each schema. The full updated file:

```ts
import { defineCollection, z } from "astro:content"
import { glob } from "astro/loaders"
import { generateLocalizedId, LOCALES } from "@lib/i18n"

const work = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/work" }),
  schema: z.object({
    company: z.string(),
    role: z.string(),
    dateStart: z.coerce.date(),
    dateEnd: z.union([z.coerce.date(), z.string()]),
  }),
})

const blog = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/blog", generateId: generateLocalizedId }),
  schema: ({ image }) => z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()),
    draft: z.boolean().optional(),
    series: z.string().optional(),
    seriesPart: z.number().optional(),
    heroImage: image().optional(),
    lang: z.enum(LOCALES),
    slug: z.string(),
  }),
})

const projects = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/projects", generateId: generateLocalizedId }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()),
    draft: z.boolean().optional(),
    demoUrl: z.string().optional(),
    repoUrl: z.string().optional(),
    lang: z.enum(LOCALES),
    slug: z.string(),
  }),
})

const legal = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/legal", generateId: generateLocalizedId }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    lang: z.enum(LOCALES),
    slug: z.string(),
  }),
})

const courses = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/courses", generateId: generateLocalizedId }),
  schema: ({ image }) => z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()),
    draft: z.boolean().optional(),
    heroImage: image().optional(),
    lessons: z.array(z.object({
      title: z.string(),
      repoUrl: z.string().optional(),
    })),
    lang: z.enum(LOCALES),
    slug: z.string(),
  }),
})

export const collections = { work, blog, projects, legal, courses }
```

- [ ] **Step 3:** Run `pnpm astro check`. Expected: no new errors (existing English content gets `lang: "en"` and `slug: <dirname>` injected automatically by `generateLocalizedId`, so nothing existing needs frontmatter changes).
- [ ] **Step 4:** Run `pnpm astro build`. Expected: builds successfully, same page count as before (78 blog + 16 projects + 1 course + legal docs) — English ids are unchanged, so every existing route still resolves.
- [ ] **Step 5:** Commit.

```bash
git add src/content.config.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Detect per-locale content files via a custom generateId"
```

---

## Task 4: Astro i18n routing + sitemap config

**Files:**
- Modify: `astro.config.mjs`

- [ ] **Step 1:** Replace the contents of `astro.config.mjs`:

```js
import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"
import sitemap from "@astrojs/sitemap"
import tailwind from "@astrojs/tailwind"
import solidJs from "@astrojs/solid-js"

// https://astro.build/config
export default defineConfig({
  site: 'https://AdrianBailador.github.io',
  i18n: {
    defaultLocale: "en",
    locales: ["en", "es", "fr", "de"],
    routing: { prefixDefaultLocale: false },
  },
  integrations: [
    mdx(),
    sitemap({
      i18n: {
        defaultLocale: "en",
        locales: {
          en: "en-US",
          es: "es-ES",
          fr: "fr-FR",
          de: "de-DE",
        },
      },
    }),
    solidJs(),
    tailwind({ applyBaseStyles: false }),
  ],
})
```

Note on why this config block matters despite the routing in later tasks being hand-built: Astro's native i18n routing convention expects a physical folder per locale (`src/pages/es/...`) — three more near-duplicate copies of every dynamic page. Tasks 13–19 instead use a single dynamic `src/pages/[lang]/...` route tree driven by `getStaticPaths`, which is far more DRY for content that's discovered at build time rather than hand-duplicated. This `i18n` config block is still worth keeping: it's what makes `Astro.currentLocale`/`Astro.preferredLocale` available and correctly typed (not used by this plan, but harmless and may be useful later), and it's what the sitemap integration's own i18n option (configured separately below) complements. Nothing in this plan depends on Astro's automatic locale-folder routing — every actual route comes from explicit `getStaticPaths` calls.

- [ ] **Step 2:** Run `pnpm astro build`. Expected: still succeeds (no `[lang]` pages exist yet, so this only changes `Astro.currentLocale` plumbing and the sitemap's i18n option — no visible output change yet).
- [ ] **Step 3:** Commit.

```bash
git add astro.config.mjs
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Configure Astro i18n routing and sitemap locale annotations"
```

---

## Task 5: `src/i18n/ui.ts` — UI string dictionary

**Files:**
- Create: `src/i18n/ui.ts`

- [ ] **Step 1:** Create the file with the full `UiStrings` type and all four locale dictionaries:

```ts
// src/i18n/ui.ts
import type { Locale } from "@lib/i18n"

export interface UiStrings {
  nav: { home: string; blog: string; series: string; courses: string; projects: string }
  aria: {
    search: (siteTitle: string) => string
    rss: (siteTitle: string) => string
    theme: string
    menu: string
    backToTop: string
    socialLink: (siteTitle: string, network: string) => string
  }
  footer: {
    backToTop: string
    allSystemsNormal: string
    terms: string
    privacy: string
    rights: string
  }
  pages: {
    blog: { title: string; description: string }
    projects: { title: string; description: string }
    courses: { title: string; description: string }
    search: { title: string; description: string }
  }
  series: {
    metaTitle: string
    metaDescription: string
    heading: string
    subtitle: string
    partsCount: (n: number) => string
  }
  blogFilter: {
    searchLabel: string
    searchPlaceholder: string
    clearSearch: string
    filterLabel: string
    clearAll: string
    filterTagsMobile: string
    clearAllFiltersMobile: string
    sortBy: string
    sortNewest: string
    sortOldest: string
    sortTitleAsc: string
    sortTitleDesc: string
    showing: (shown: number, total: number) => string
    noPostsFound: string
    clearFilters: string
  }
  projectsFilter: {
    filterLabel: string
    showing: (shown: number, total: number) => string
  }
  search: {
    placeholder: string
    foundResults: (count: number, query: string) => string
  }
  card: { post: string; project: string; course: string }
  article: {
    backTo: (sectionLabel: string) => string
    seeDemo: string
    seeRepository: string
    prev: string
    next: string
  }
  course: { syllabus: string; repo: string; soon: string; lessons: (n: number) => string }
  home: {
    greeting: string
    tagline: string
    readBlog: string
    viewProjects: string
    about: [string, string, string]
    appPromoLabel: string
    appPromoTitle: string
    appPromoDescription: string
    recentPosts: string
    allPosts: string
    builtWith: string
    reactivityCredit: string
    recentProjects: string
    allProjects: string
  }
  readingTime: (minutes: number) => string
  dateLocale: string
}

const en: UiStrings = {
  nav: { home: "Home", blog: "Blog", series: "Series", courses: "Courses", projects: "Projects" },
  aria: {
    search: (siteTitle) => `Search blog posts and projects on ${siteTitle}`,
    rss: (siteTitle) => `Rss feed for ${siteTitle}`,
    theme: "Toggle light and dark theme",
    menu: "Toggle drawer open and closed",
    backToTop: "Back to top of page",
    socialLink: (siteTitle, network) => `${siteTitle} on ${network}`,
  },
  footer: {
    backToTop: "Back to top",
    allSystemsNormal: "All systems normal",
    terms: "Terms",
    privacy: "Privacy",
    rights: "All rights reserved",
  },
  pages: {
    blog: { title: "Blog", description: "Writing on topics I am passionate about." },
    projects: { title: "Projects", description: "Recent projects I have worked on." },
    courses: { title: "Courses", description: "Free, self-paced courses on software architecture and design." },
    search: { title: "Search", description: "Search all posts and projects by keyword." },
  },
  series: {
    metaTitle: "Series",
    metaDescription: "Collections of related articles on a single topic.",
    heading: "Series",
    subtitle: "Multi-part articles on a single topic, from start to finish.",
    partsCount: (n) => (n === 1 ? "1 part" : `${n} parts`),
  },
  blogFilter: {
    searchLabel: "Search",
    searchPlaceholder: "Search posts...",
    clearSearch: "Clear search",
    filterLabel: "Filter",
    clearAll: "Clear all",
    filterTagsMobile: "Filter Tags",
    clearAllFiltersMobile: "Clear all filters",
    sortBy: "Sort by:",
    sortNewest: "Newest First",
    sortOldest: "Oldest First",
    sortTitleAsc: "Title (A-Z)",
    sortTitleDesc: "Title (Z-A)",
    showing: (shown, total) => `SHOWING ${shown} OF ${total} POSTS`,
    noPostsFound: "No posts found",
    clearFilters: "Clear filters",
  },
  projectsFilter: {
    filterLabel: "Filter",
    showing: (shown, total) => `SHOWING ${shown} OF ${total} PROJECTS`,
  },
  search: {
    placeholder: "What are you looking for?",
    foundResults: (count, query) => `Found ${count} results for '${query}'`,
  },
  card: { post: "post", project: "project", course: "course" },
  article: {
    backTo: (sectionLabel) => `Back to ${sectionLabel}`,
    seeDemo: "See Demo",
    seeRepository: "See Repository",
    prev: "Prev",
    next: "Next",
  },
  course: { syllabus: "Syllabus", repo: "Repo", soon: "Soon", lessons: (n) => `${n} lessons` },
  home: {
    greeting: "Hello, I am ...",
    tagline: "Senior Software Engineer | .NET | C# | Azure | JS | React | AI Enthusiast",
    readBlog: "Read my blog",
    viewProjects: "View my projects",
    about: [
      "I am a passionate and dedicated .NET Software Engineer with extensive experience in application development using .NET Core, .NET Framework, Azure, React, Java, and SQL Server. Throughout my career, I have demonstrated the ability to design and optimize SQL Server databases, create intuitive user interfaces using React and JavaScript, and efficiently manage code version control with Git.",
      "I possess solid knowledge of the entire software development lifecycle, including requirements analysis, application implementation, testing, and maintenance. I am always seeking opportunities to apply and expand my technical skills while delivering valuable and innovative solutions to software development teams.",
      "My long-term goal is to become a Software Architect. I am continuously learning and improving my skills to achieve this objective. I strongly believe in the potential of technology to enhance business operations, and I am motivated by the opportunity to contribute to the creation of solutions that make a meaningful impact.",
    ],
    appPromoLabel: "My app",
    appPromoTitle: "The Coffee Timer",
    appPromoDescription: "Productivity with style — a Pomodoro-style focus timer I built and use daily.",
    recentPosts: "Recent posts",
    allPosts: "All posts",
    builtWith: "Website build with",
    reactivityCredit: "Performing reactivity and statefulness, special guest",
    recentProjects: "Recent projects",
    allProjects: "All projects",
  },
  readingTime: (minutes) => `${minutes} min read`,
  dateLocale: "en-US",
}

const es: UiStrings = {
  nav: { home: "Inicio", blog: "Blog", series: "Series", courses: "Cursos", projects: "Proyectos" },
  aria: {
    search: (siteTitle) => `Buscar artículos del blog y proyectos en ${siteTitle}`,
    rss: (siteTitle) => `Feed RSS de ${siteTitle}`,
    theme: "Cambiar entre tema claro y oscuro",
    menu: "Abrir o cerrar el menú",
    backToTop: "Volver arriba",
    socialLink: (siteTitle, network) => `${siteTitle} en ${network}`,
  },
  footer: {
    backToTop: "Volver arriba",
    allSystemsNormal: "Todo funciona con normalidad",
    terms: "Términos",
    privacy: "Privacidad",
    rights: "Todos los derechos reservados",
  },
  pages: {
    blog: { title: "Blog", description: "Artículos sobre temas que me apasionan." },
    projects: { title: "Proyectos", description: "Proyectos recientes en los que he trabajado." },
    courses: { title: "Cursos", description: "Cursos gratuitos y a tu ritmo sobre arquitectura y diseño de software." },
    search: { title: "Buscar", description: "Busca artículos y proyectos por palabra clave." },
  },
  series: {
    metaTitle: "Series",
    metaDescription: "Colecciones de artículos relacionados sobre un mismo tema.",
    heading: "Series",
    subtitle: "Artículos en varias partes sobre un mismo tema, de principio a fin.",
    partsCount: (n) => (n === 1 ? "1 parte" : `${n} partes`),
  },
  blogFilter: {
    searchLabel: "Buscar",
    searchPlaceholder: "Buscar artículos...",
    clearSearch: "Borrar búsqueda",
    filterLabel: "Filtrar",
    clearAll: "Quitar todo",
    filterTagsMobile: "Filtrar etiquetas",
    clearAllFiltersMobile: "Quitar todos los filtros",
    sortBy: "Ordenar por:",
    sortNewest: "Más recientes",
    sortOldest: "Más antiguos",
    sortTitleAsc: "Título (A-Z)",
    sortTitleDesc: "Título (Z-A)",
    showing: (shown, total) => `MOSTRANDO ${shown} DE ${total} ARTÍCULOS`,
    noPostsFound: "No se encontraron artículos",
    clearFilters: "Quitar filtros",
  },
  projectsFilter: {
    filterLabel: "Filtrar",
    showing: (shown, total) => `MOSTRANDO ${shown} DE ${total} PROYECTOS`,
  },
  search: {
    placeholder: "¿Qué estás buscando?",
    foundResults: (count, query) => `${count} resultados para '${query}'`,
  },
  card: { post: "artículo", project: "proyecto", course: "curso" },
  article: {
    backTo: (sectionLabel) => `Volver a ${sectionLabel}`,
    seeDemo: "Ver demo",
    seeRepository: "Ver repositorio",
    prev: "Anterior",
    next: "Siguiente",
  },
  course: { syllabus: "Temario", repo: "Repo", soon: "Próximamente", lessons: (n) => `${n} lecciones` },
  home: {
    greeting: "Hola, soy...",
    tagline: "Ingeniero de Software Senior | .NET | C# | Azure | JS | React | Entusiasta de la IA",
    readBlog: "Lee mi blog",
    viewProjects: "Ver mis proyectos",
    about: [
      "Soy ingeniero de software .NET, con amplia experiencia desarrollando aplicaciones con .NET Core, .NET Framework, Azure, React, Java y SQL Server. A lo largo de mi carrera he diseñado y optimizado bases de datos SQL Server, construido interfaces intuitivas con React y JavaScript, y gestionado el control de versiones de código con Git.",
      "Tengo un buen dominio de todo el ciclo de vida del desarrollo de software: análisis de requisitos, implementación, pruebas y mantenimiento. Siempre busco oportunidades para aplicar y ampliar mis conocimientos técnicos mientras aporto soluciones útiles e innovadoras a los equipos con los que trabajo.",
      "Mi objetivo a largo plazo es convertirme en arquitecto de software, y sigo aprendiendo y mejorando cada día para conseguirlo. Creo firmemente en el potencial de la tecnología para mejorar cómo funcionan las empresas, y me motiva poder contribuir a crear soluciones que de verdad marquen la diferencia.",
    ],
    appPromoLabel: "Mi app",
    appPromoTitle: "The Coffee Timer",
    appPromoDescription: "Productividad con estilo — un temporizador estilo Pomodoro que he creado y uso a diario.",
    recentPosts: "Últimos artículos",
    allPosts: "Ver todos",
    builtWith: "Esta web está hecha con",
    reactivityCredit: "La reactividad y el estado los pone, como invitado especial,",
    recentProjects: "Proyectos recientes",
    allProjects: "Ver todos",
  },
  readingTime: (minutes) => `${minutes} min de lectura`,
  dateLocale: "es-ES",
}

const fr: UiStrings = {
  nav: { home: "Accueil", blog: "Blog", series: "Séries", courses: "Cours", projects: "Projets" },
  aria: {
    search: (siteTitle) => `Rechercher des articles et des projets sur ${siteTitle}`,
    rss: (siteTitle) => `Flux RSS de ${siteTitle}`,
    theme: "Basculer entre le thème clair et sombre",
    menu: "Ouvrir ou fermer le menu",
    backToTop: "Retour en haut de la page",
    socialLink: (siteTitle, network) => `${siteTitle} sur ${network}`,
  },
  footer: {
    backToTop: "Retour en haut",
    allSystemsNormal: "Tout fonctionne normalement",
    terms: "Conditions",
    privacy: "Confidentialité",
    rights: "Tous droits réservés",
  },
  pages: {
    blog: { title: "Blog", description: "Des articles sur des sujets qui me passionnent." },
    projects: { title: "Projets", description: "Mes projets récents." },
    courses: { title: "Cours", description: "Des cours gratuits, à votre rythme, sur l'architecture et la conception logicielle." },
    search: { title: "Recherche", description: "Recherchez des articles et des projets par mot-clé." },
  },
  series: {
    metaTitle: "Séries",
    metaDescription: "Des séries d'articles liés autour d'un même sujet.",
    heading: "Séries",
    subtitle: "Des articles en plusieurs parties sur un même sujet, du début à la fin.",
    partsCount: (n) => (n === 1 ? "1 partie" : `${n} parties`),
  },
  blogFilter: {
    searchLabel: "Rechercher",
    searchPlaceholder: "Rechercher des articles...",
    clearSearch: "Effacer la recherche",
    filterLabel: "Filtrer",
    clearAll: "Tout effacer",
    filterTagsMobile: "Filtrer par tag",
    clearAllFiltersMobile: "Effacer tous les filtres",
    sortBy: "Trier par :",
    sortNewest: "Plus récents",
    sortOldest: "Plus anciens",
    sortTitleAsc: "Titre (A-Z)",
    sortTitleDesc: "Titre (Z-A)",
    showing: (shown, total) => `${shown} SUR ${total} ARTICLES AFFICHÉS`,
    noPostsFound: "Aucun article trouvé",
    clearFilters: "Effacer les filtres",
  },
  projectsFilter: {
    filterLabel: "Filtrer",
    showing: (shown, total) => `${shown} SUR ${total} PROJETS AFFICHÉS`,
  },
  search: {
    placeholder: "Que recherchez-vous ?",
    foundResults: (count, query) => `${count} résultats pour « ${query} »`,
  },
  card: { post: "article", project: "projet", course: "cours" },
  article: {
    backTo: (sectionLabel) => `Retour à ${sectionLabel}`,
    seeDemo: "Voir la démo",
    seeRepository: "Voir le dépôt",
    prev: "Précédent",
    next: "Suivant",
  },
  course: { syllabus: "Programme", repo: "Dépôt", soon: "Bientôt", lessons: (n) => `${n} leçons` },
  home: {
    greeting: "Bonjour, je suis...",
    tagline: "Ingénieur logiciel senior | .NET | C# | Azure | JS | React | Passionné d'IA",
    readBlog: "Lire mon blog",
    viewProjects: "Voir mes projets",
    about: [
      "Je suis ingénieur logiciel .NET, avec une solide expérience dans le développement d'applications avec .NET Core, .NET Framework, Azure, React, Java et SQL Server. Au fil de ma carrière, j'ai conçu et optimisé des bases de données SQL Server, créé des interfaces intuitives avec React et JavaScript, et géré efficacement le versioning du code avec Git.",
      "Je maîtrise bien l'ensemble du cycle de vie du développement logiciel : analyse des besoins, implémentation, tests et maintenance. Je cherche toujours à appliquer et à élargir mes compétences techniques tout en apportant des solutions utiles et innovantes aux équipes avec lesquelles je travaille.",
      "Mon objectif à long terme est de devenir architecte logiciel, et je continue d'apprendre et de progresser chaque jour pour y arriver. Je crois fermement au potentiel de la technologie pour améliorer le fonctionnement des entreprises, et c'est ce qui me motive à contribuer à des solutions qui font vraiment la différence.",
    ],
    appPromoLabel: "Mon appli",
    appPromoTitle: "The Coffee Timer",
    appPromoDescription: "La productivité avec style — un minuteur façon Pomodoro que j'ai créé et que j'utilise tous les jours.",
    recentPosts: "Articles récents",
    allPosts: "Tout voir",
    builtWith: "Ce site est construit avec",
    reactivityCredit: "La réactivité et la gestion d'état, c'est l'invité spécial,",
    recentProjects: "Projets récents",
    allProjects: "Tout voir",
  },
  readingTime: (minutes) => `${minutes} min de lecture`,
  dateLocale: "fr-FR",
}

const de: UiStrings = {
  nav: { home: "Start", blog: "Blog", series: "Serien", courses: "Kurse", projects: "Projekte" },
  aria: {
    search: (siteTitle) => `Blogartikel und Projekte auf ${siteTitle} durchsuchen`,
    rss: (siteTitle) => `RSS-Feed von ${siteTitle}`,
    theme: "Zwischen hellem und dunklem Design wechseln",
    menu: "Menü öffnen oder schließen",
    backToTop: "Nach oben",
    socialLink: (siteTitle, network) => `${siteTitle} auf ${network}`,
  },
  footer: {
    backToTop: "Nach oben",
    allSystemsNormal: "Alles läuft normal",
    terms: "AGB",
    privacy: "Datenschutz",
    rights: "Alle Rechte vorbehalten",
  },
  pages: {
    blog: { title: "Blog", description: "Artikel über Themen, die mich begeistern." },
    projects: { title: "Projekte", description: "Meine neuesten Projekte." },
    courses: { title: "Kurse", description: "Kostenlose Kurse im eigenen Tempo zu Softwarearchitektur und -design." },
    search: { title: "Suche", description: "Durchsuche alle Artikel und Projekte nach Stichwort." },
  },
  series: {
    metaTitle: "Serien",
    metaDescription: "Sammlungen zusammengehöriger Artikel zu einem Thema.",
    heading: "Serien",
    subtitle: "Mehrteilige Artikel zu einem Thema, von Anfang bis Ende.",
    partsCount: (n) => (n === 1 ? "1 Teil" : `${n} Teile`),
  },
  blogFilter: {
    searchLabel: "Suche",
    searchPlaceholder: "Artikel suchen...",
    clearSearch: "Suche löschen",
    filterLabel: "Filter",
    clearAll: "Alle entfernen",
    filterTagsMobile: "Tags filtern",
    clearAllFiltersMobile: "Alle Filter entfernen",
    sortBy: "Sortieren nach:",
    sortNewest: "Neueste zuerst",
    sortOldest: "Älteste zuerst",
    sortTitleAsc: "Titel (A-Z)",
    sortTitleDesc: "Titel (Z-A)",
    showing: (shown, total) => `${shown} VON ${total} ARTIKELN ANGEZEIGT`,
    noPostsFound: "Keine Artikel gefunden",
    clearFilters: "Filter entfernen",
  },
  projectsFilter: {
    filterLabel: "Filter",
    showing: (shown, total) => `${shown} VON ${total} PROJEKTEN ANGEZEIGT`,
  },
  search: {
    placeholder: "Wonach suchst du?",
    foundResults: (count, query) => `${count} Ergebnisse für „${query}“`,
  },
  card: { post: "Artikel", project: "Projekt", course: "Kurs" },
  article: {
    backTo: (sectionLabel) => `Zurück zu ${sectionLabel}`,
    seeDemo: "Demo ansehen",
    seeRepository: "Repository ansehen",
    prev: "Zurück",
    next: "Weiter",
  },
  course: { syllabus: "Lehrplan", repo: "Repo", soon: "Demnächst", lessons: (n) => `${n} Lektionen` },
  home: {
    greeting: "Hallo, ich bin...",
    tagline: "Senior Software Engineer | .NET | C# | Azure | JS | React | KI-Enthusiast",
    readBlog: "Zu meinem Blog",
    viewProjects: "Meine Projekte ansehen",
    about: [
      "Ich bin leidenschaftlicher .NET-Softwareentwickler mit umfangreicher Erfahrung in der Anwendungsentwicklung mit .NET Core, .NET Framework, Azure, React, Java und SQL Server. Im Laufe meiner Karriere habe ich SQL-Server-Datenbanken entworfen und optimiert, intuitive Benutzeroberflächen mit React und JavaScript gebaut und die Versionsverwaltung mit Git effizient organisiert.",
      "Ich kenne mich mit dem gesamten Softwareentwicklungszyklus aus — Anforderungsanalyse, Umsetzung, Tests und Wartung. Ich suche ständig nach Möglichkeiten, meine technischen Fähigkeiten einzusetzen und zu erweitern, während ich Entwicklungsteams wertvolle und innovative Lösungen liefere.",
      "Mein langfristiges Ziel ist es, Softwarearchitekt zu werden. Ich lerne und verbessere mich dafür kontinuierlich weiter. Ich glaube fest an das Potenzial von Technologie, Unternehmen voranzubringen, und es motiviert mich, an Lösungen mitzuwirken, die wirklich etwas bewirken.",
    ],
    appPromoLabel: "Meine App",
    appPromoTitle: "The Coffee Timer",
    appPromoDescription: "Produktivität mit Stil — ein Pomodoro-Timer, den ich selbst gebaut habe und täglich nutze.",
    recentPosts: "Neueste Artikel",
    allPosts: "Alle ansehen",
    builtWith: "Diese Website wurde gebaut mit",
    reactivityCredit: "Für Reaktivität und Zustand sorgt als Special Guest",
    recentProjects: "Neueste Projekte",
    allProjects: "Alle ansehen",
  },
  readingTime: (minutes) => `${minutes} Min. Lesezeit`,
  dateLocale: "de-DE",
}

const DICTIONARIES: Record<Locale, UiStrings> = { en, es, fr, de }

export function getUiStrings(locale: Locale): UiStrings {
  return DICTIONARIES[locale]
}
```

- [ ] **Step 2:** Run `pnpm astro check`. Expected: no type errors.
- [ ] **Step 3:** Commit.

```bash
git add src/i18n/ui.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add UI string dictionary for en/es/fr/de"
```

---

## Task 6: Localize `formatDate` and `readingTime`

**Files:**
- Modify: `src/lib/utils.ts`

- [ ] **Step 1:** Replace the two functions (keep `cn` untouched):

```ts
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(date: Date, locale: Locale = DEFAULT_LOCALE) {
  return Intl.DateTimeFormat(getUiStrings(locale).dateLocale, {
    month: "short",
    day: "2-digit",
    year: "numeric"
  }).format(date)
}

export function readingTime(html: string, locale: Locale = DEFAULT_LOCALE) {
  const noCode = html
    .replace(/```[\s\S]*?```/g, "")   // fenced code blocks
    .replace(/`[^`]*`/g, "")           // inline code
    .replace(/<[^>]+>/g, "")           // html tags
  const wordCount = noCode.trim().split(/\s+/).filter(Boolean).length
  const minutes = Math.max(1, Math.ceil(wordCount / 238))
  return getUiStrings(locale).readingTime(minutes)
}
```

Note the `Locale = DEFAULT_LOCALE` default parameter: every existing call site (`formatDate(date)`, `readingTime(body)`) keeps compiling and behaving exactly as before without being touched in this task.

- [ ] **Step 2:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds, output unchanged (all existing callers still pass no locale, so they get English, same as today).
- [ ] **Step 3:** Commit.

```bash
git add src/lib/utils.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Make formatDate and readingTime locale-aware"
```

---

## Task 7: `LanguageSwitcher.astro`

**Files:**
- Create: `src/components/LanguageSwitcher.astro`

- [ ] **Step 1:** Create the component. It takes the current locale and the list of `{locale, href}` alternates (built by the caller via `alternateLinks`, Task 2) — it does no data fetching itself, keeping it trivially correct and consistent everywhere it's used.

```astro
---
import { LOCALES, type Locale } from "@lib/i18n"

type Props = {
  currentLocale: Locale
  alternates: { locale: Locale; href: string }[]
}

const { currentLocale, alternates } = Astro.props

const LABELS: Record<Locale, string> = { en: "EN", es: "ES", fr: "FR", de: "DE" }

const byLocale = new Map(alternates.map((a) => [a.locale, a.href]))
---

<div class="flex items-center gap-1 text-xs font-semibold uppercase">
  {LOCALES.map((locale) => {
    const href = byLocale.get(locale)
    const isCurrent = locale === currentLocale
    return href ? (
      <a
        href={href}
        aria-current={isCurrent ? "true" : undefined}
        class:list={[
          "px-2 py-1 rounded transition-colors duration-300 ease-in-out",
          isCurrent
            ? "bg-black dark:bg-white text-white dark:text-black pointer-events-none"
            : "hover:bg-black/5 dark:hover:bg-white/20",
        ]}
      >
        {LABELS[locale]}
      </a>
    ) : (
      <span
        aria-disabled="true"
        class="px-2 py-1 rounded text-black/25 dark:text-white/25 cursor-not-allowed"
        title="Not translated yet"
      >
        {LABELS[locale]}
      </span>
    )
  })}
</div>
```

- [ ] **Step 2:** Run `pnpm astro check`. Expected: no errors (not wired into a page yet, so this just type-checks in isolation).
- [ ] **Step 3:** Commit.

```bash
git add src/components/LanguageSwitcher.astro
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add LanguageSwitcher component"
```

---

## Task 8: hreflang + `<html lang>` in `BaseHead` / `PageLayout`

**Files:**
- Modify: `src/components/BaseHead.astro`
- Modify: `src/layouts/PageLayout.astro`

- [ ] **Step 1:** In `BaseHead.astro`, add an optional `alternates` prop and emit the tags. Full updated file:

```astro
---
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"

interface Props {
  title: string
  description: string
  image?: string
  ogTitle?: string
  ogType?: "website" | "article"
  publishedTime?: Date
  structuredData?: Record<string, unknown>
  alternates?: { locale: Locale; href: string }[]
}

const canonicalURL = new URL(Astro.url.pathname, Astro.site)

const { title, description, image = "/adrian.jpg", ogTitle, ogType = "website", publishedTime, structuredData, alternates } = Astro.props

// OG title: use raw article title if provided, otherwise strip the site suffix
const resolvedOgTitle = ogTitle ?? title.replace(/\s*\|.*$/, "").trim()

// OG description: truncate to 155 chars for optimal previews
const ogDescription = description.length > 155
  ? description.slice(0, 152) + "..."
  : description

const xDefaultAlternate = alternates?.find((a) => a.locale === DEFAULT_LOCALE)
---

<!-- Global Metadata -->
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<meta name="generator" content={Astro.generator} />

<link rel="preload" href="/fonts/atkinson-regular.woff" as="font" type="font/woff" crossorigin>
<link rel="preload" href="/fonts/atkinson-bold.woff" as="font" type="font/woff" crossorigin>

<!-- Canonical URL -->
<link rel="canonical" href={canonicalURL} />

<!-- Language alternates -->
{alternates?.map((alt) => (
  <link rel="alternate" hreflang={alt.locale} href={new URL(alt.href, Astro.site)} />
))}
{xDefaultAlternate && (
  <link rel="alternate" hreflang="x-default" href={new URL(xDefaultAlternate.href, Astro.site)} />
)}

<!-- Primary Meta Tags -->
<title>{title}</title>
<meta name="title" content={title} />
<meta name="description" content={description} />

<!-- Open Graph / Facebook -->
<meta property="og:type" content={ogType} />
<meta property="og:url" content={Astro.url} />
<meta property="og:title" content={resolvedOgTitle} />
<meta property="og:description" content={ogDescription} />
<meta property="og:image" content={new URL(image, Astro.url)} />
{publishedTime && <meta property="article:published_time" content={publishedTime.toISOString()} />}

<!-- Twitter -->
<meta property="twitter:card" content="summary_large_image" />
<meta property="twitter:url" content={Astro.url} />
<meta property="twitter:title" content={resolvedOgTitle} />
<meta property="twitter:description" content={ogDescription} />
<meta property="twitter:image" content={new URL(image, Astro.url)} />

<!-- Sitemap -->
<link rel="sitemap" href="/sitemap-index.xml" />

<!-- RSS Feed -->
<link rel="alternate" type="application/rss+xml" title={title} href={`${Astro.site}rss.xml`}/>

<!-- Structured Data -->
{structuredData && (
  <script is:inline type="application/ld+json" set:html={JSON.stringify(structuredData)} />
)}

<!-- Analytics -->
{import.meta.env.PROD && import.meta.env.PUBLIC_UMAMI_WEBSITE_ID && (
  <script is:inline defer src="https://cloud.umami.is/script.js" data-website-id={import.meta.env.PUBLIC_UMAMI_WEBSITE_ID}></script>
)}

<!-- Global Scripts -->
<script is:inline src="/js/theme.js"></script>
<script is:inline src="/js/scroll.js"></script>
<script is:inline src="/js/animate.js"></script>
<script defer is:inline src="/js/copy.js"></script>

<script>
  import type { TransitionBeforeSwapEvent } from "astro:transitions/client"
  document.addEventListener("astro:before-swap", (e) =>
    [
      ...(e as TransitionBeforeSwapEvent).newDocument.head.querySelectorAll(
        "link[as=\"font\"]"
      ),
    ].forEach((link) => link.remove())
  )
</script>
```

- [ ] **Step 2:** In `PageLayout.astro`, accept and forward `lang` and `alternates`:

```astro
---
import AIWidget from '@components/AIWidget.astro'
import "@styles/global.css"
import BaseHead from "@components/BaseHead.astro"
import Header from "@components/Header.astro"
import Footer from "@components/Footer.astro"
import Drawer from "@components/Drawer.astro"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
const { title, description, image, ogType, publishedTime, structuredData, alternates, lang = DEFAULT_LOCALE } = Astro.props as {
  title: string
  description: string
  image?: string
  ogType?: "website" | "article"
  publishedTime?: Date
  structuredData?: Record<string, unknown>
  alternates?: { locale: Locale; href: string }[]
  lang?: Locale
}
import { SITE } from "@consts"

const pageTitle = title === SITE.TITLE ? title : `${title} | ${SITE.TITLE}`
---

<!doctype html>
<html lang={lang}>
  <head>
    <BaseHead title={pageTitle} description={description} image={image} ogType={ogType} publishedTime={publishedTime} structuredData={structuredData} alternates={alternates} />
  </head>
  <body>
    <Header lang={lang} alternates={alternates} />
    <Drawer lang={lang} alternates={alternates} />
    <main>
      <slot />
    </main>
    <Footer lang={lang} />
    <AIWidget />
  </body>
</html>
```

- [ ] **Step 3:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds. `Header`/`Drawer`/`Footer` don't declare a typed `Props` interface yet, so passing `lang`/`alternates` into them type-checks fine but has no visible effect until Task 9 makes those components actually read the props — the English site should look and behave exactly as before.
- [ ] **Step 4:** Commit (this task's changes only; Task 9 wires the new props into Header/Drawer/Footer in the next commit).

```bash
git add src/components/BaseHead.astro src/layouts/PageLayout.astro
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add hreflang and html-lang plumbing to BaseHead/PageLayout"
```

---

## Task 9: Localize `Header`, `Drawer`, `Footer`

**Files:**
- Modify: `src/components/Header.astro`
- Modify: `src/components/Drawer.astro`
- Modify: `src/components/Footer.astro`

- [ ] **Step 1:** Replace `Header.astro`:

```astro
---
import { SITE } from "@consts"
import { cn } from "@lib/utils"
import { DEFAULT_LOCALE, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"
import LanguageSwitcher from "@components/LanguageSwitcher.astro"
const { lang = DEFAULT_LOCALE, alternates = [] } = Astro.props as {
  lang?: Locale
  alternates?: { locale: Locale; href: string }[]
}
const strings = getUiStrings(lang)
const links = [
  { TEXT: strings.nav.home, HREF: localizePath("/", lang) },
  { TEXT: strings.nav.blog, HREF: localizePath("/blog", lang) },
  { TEXT: strings.nav.series, HREF: localizePath("/series", lang) },
  { TEXT: strings.nav.courses, HREF: localizePath("/courses", lang) },
  { TEXT: strings.nav.projects, HREF: localizePath("/projects", lang) },
]
const searchHref = localizePath("/search", lang)
const { pathname } = Astro.url
import Container from "@components/Container.astro"
---

<header id="header" class="fixed top-0 w-full h-16 z-50 ">
  <Container size="md">
    <div class="relative h-full w-full">
      <div class="absolute left-0 top-1/2 -translate-y-1/2 flex gap-1 font-semibold">
        <a href={localizePath("/", lang)} class="flex gap-1 text-current hover:text-black dark:hover:text-white transition-colors duration-300 ease-in-out">
          <svg class="size-6 fill-current">
            <use href="/brand.svg#brand"></use>
          </svg>
          <div>
            {SITE.TITLE}
          </div>
        </a>
      </div>

    <div class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
      <nav class="hidden md:flex items-center justify-center text-sm gap-1">
        {
          links.map((LINK) => (
            <a href={LINK.HREF} class={cn("h-8 rounded-full px-3 text-current", "flex items-center justify-center", "transition-colors duration-300 ease-in-out", pathname === LINK.HREF ? "bg-black dark:bg-white text-white dark:text-black" : "hover:bg-black/5 dark:hover:bg-white/20 hover:text-black dark:hover:text-white")}>
              {LINK.TEXT}
            </a>
          ))
        }
      </nav>
    </div>

    <div class="buttons absolute right-0 top-1/2 -translate-y-1/2 flex gap-1 items-center">
      <div class="hidden md:flex">
        <LanguageSwitcher currentLocale={lang} alternates={alternates} />
      </div>

      <a href={searchHref} aria-label={strings.aria.search(SITE.TITLE)} class={cn("hidden md:flex", "size-9 rounded-full p-2 items-center justify-center", "bg-transparent hover:bg-black/5 dark:hover:bg-white/20", "stroke-current hover:stroke-black hover:dark:stroke-white", "border border-black/10 dark:border-white/25", "transition-colors duration-300 ease-in-out", pathname === searchHref ? "pointer-events-none bg-black dark:bg-white text-white dark:text-black" : "")}>
        <svg class="size-full">
          <use href="/ui.svg#search"></use>
        </svg>
      </a>

      <a href="/rss.xml" target="_blank" aria-label={strings.aria.rss(SITE.TITLE)} class={cn("hidden md:flex", "size-9 rounded-full p-2 items-center justify-center", "bg-transparent hover:bg-black/5 dark:hover:bg-white/20", "stroke-current hover:stroke-black hover:dark:stroke-white", "border border-black/10 dark:border-white/25", "transition-colors duration-300 ease-in-out")}>
        <svg class="size-full">
          <use href="/ui.svg#rss"></use>
        </svg>
      </a>

      <button id="header-theme-button" aria-label={strings.aria.theme} class={cn("hidden md:flex", "size-9 rounded-full p-2 items-center justify-center", "bg-transparent hover:bg-black/5 dark:hover:bg-white/20", "stroke-current hover:stroke-black hover:dark:stroke-white", "border border-black/10 dark:border-white/25", "transition-colors duration-300 ease-in-out")}>
        <svg class="size-full block dark:hidden">
          <use href="/ui.svg#sun"></use>
        </svg>
        <svg class="size-full hidden dark:block">
          <use href="/ui.svg#moon"></use>
        </svg>
      </button>

      <button id="header-drawer-button" aria-label={strings.aria.menu} aria-expanded="false" aria-controls="drawer" class={cn("flex md:hidden", "size-9 rounded-full p-2 items-center justify-center", "bg-transparent hover:bg-black/5 dark:hover:bg-white/20", "stroke-current hover:stroke-black hover:dark:stroke-white", "border border-black/10 dark:border-white/25", "transition-colors duration-300 ease-in-out")}>
        <svg id="drawer-open" class="size-full">
          <use href="/ui.svg#menu"></use>
        </svg>
        <svg id="drawer-close" class="size-full">
          <use href="/ui.svg#x"></use>
        </svg>
      </button>
    </div>
  </div>
  </Container>
</header>

<style>
  #header-drawer-button > #drawer-open {
    @apply block;
  }

  #header-drawer-button > #drawer-close {
    @apply hidden;
  }

  #header-drawer-button.open > #drawer-open {
    @apply hidden;
  }

  #header-drawer-button.open > #drawer-close {
    @apply block;
  }
</style>

<script is:inline>
  function toggleDrawer() {
    const drawer = document.getElementById("drawer")
    const drawerButton = document.getElementById("header-drawer-button")
    const isOpen = drawer?.classList.toggle("open")
    drawerButton?.classList.toggle("open")
    drawerButton?.setAttribute("aria-expanded", String(Boolean(isOpen)))
  }

  function initializeDrawerButton() {
    const drawerButton = document.getElementById("header-drawer-button")
    drawerButton?.addEventListener("click", toggleDrawer)
  }

  document.addEventListener("astro:after-swap", initializeDrawerButton)
  initializeDrawerButton()
</script>
```

Note: the old active-link check also matched on `subpath` (`"/" + subpath?.[0] === LINK.HREF`) to highlight `/blog/some-post` while on `/blog`. Since blog/projects/courses articles now get their own view components in later tasks, that nicety is preserved there instead (the nav links in the header still do an exact match against the listing page URL, same as before for the common case of being on the listing page itself).

- [ ] **Step 2:** Replace `Drawer.astro`:

```astro
---
import { SITE } from "@consts"
import { cn } from "@lib/utils"
import { DEFAULT_LOCALE, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"
import LanguageSwitcher from "@components/LanguageSwitcher.astro"
const { lang = DEFAULT_LOCALE, alternates = [] } = Astro.props as {
  lang?: Locale
  alternates?: { locale: Locale; href: string }[]
}
const strings = getUiStrings(lang)
const links = [
  { TEXT: strings.nav.home, HREF: localizePath("/", lang) },
  { TEXT: strings.nav.blog, HREF: localizePath("/blog", lang) },
  { TEXT: strings.nav.series, HREF: localizePath("/series", lang) },
  { TEXT: strings.nav.courses, HREF: localizePath("/courses", lang) },
  { TEXT: strings.nav.projects, HREF: localizePath("/projects", lang) },
]
const searchHref = localizePath("/search", lang)
const { pathname } = Astro.url
---

<div id="drawer" class="fixed inset-0 h-0 z-40 overflow-hidden flex flex-col items-center justify-center md:hidden bg-neutral-100 dark:bg-neutral-900 transition-[height] duration-300 ease-in-out">
  <nav class="flex flex-col items-center space-y-2">
    {
      links.map((LINK) => (
        <a href={LINK.HREF} class={cn("flex items-center justify-center px-3 py-1 rounded-full", "text-current hover:text-black dark:hover:text-white", "hover:bg-black/5 dark:hover:bg-white/20", "transition-colors duration-300 ease-in-out", pathname === LINK.HREF ? "pointer-events-none bg-black dark:bg-white text-white dark:text-black" : "")}>
          {LINK.TEXT}
        </a>
      ))
    }
  </nav>

  <div class="flex gap-1 mt-5">
    <a href={searchHref} aria-label={strings.aria.search(SITE.TITLE)} class={cn("size-9 rounded-full p-2 items-center justify-center bg-transparent hover:bg-black/5 dark:hover:bg-white/20 stroke-current hover:stroke-black hover:dark:stroke-white border border-black/10 dark:border-white/25 transition-colors duration-300 ease-in-out", pathname === searchHref ? "pointer-events-none bg-black dark:bg-white text-white dark:text-black" : "")}>
      <svg class="size-full">
        <use href="/ui.svg#search"></use>
      </svg>
    </a>

    <a href="/rss.xml" target="_blank" aria-label={strings.aria.rss(SITE.TITLE)} class="size-9 rounded-full p-2 items-center justify-center bg-transparent hover:bg-black/5 dark:hover:bg-white/20 stroke-current hover:stroke-black hover:dark:stroke-white border border-black/10 dark:border-white/25 transition-colors duration-300 ease-in-out">
      <svg class="size-full">
        <use href="/ui.svg#rss"></use>
      </svg>
    </a>

    <button id="drawer-theme-button" aria-label={strings.aria.theme} class="size-9 rounded-full p-2 items-center justify-center bg-transparent hover:bg-black/5 dark:hover:bg-white/20 stroke-current hover:stroke-black hover:dark:stroke-white border border-black/10 dark:border-white/25 transition-colors duration-300 ease-in-out">
      <svg class="block dark:hidden size-full">
        <use href="/ui.svg#sun"></use>
      </svg>
      <svg class="hidden dark:block size-full">
        <use href="/ui.svg#moon"></use>
      </svg>
    </button>
  </div>

  <div class="mt-5">
    <LanguageSwitcher currentLocale={lang} alternates={alternates} />
  </div>
</div>

<style>
  #drawer.open {
    @apply h-full;
  }
</style>
```

Header hides its own `LanguageSwitcher` below the `md` breakpoint (Step 1), so this is the only place mobile visitors can switch language — don't drop it.

- [ ] **Step 3:** Replace `Footer.astro`:

```astro
---
import { SITE, SOCIALS } from "@consts"
import Container from "@components/Container.astro"
import { DEFAULT_LOCALE, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"
const { lang = DEFAULT_LOCALE } = Astro.props as { lang?: Locale }
const strings = getUiStrings(lang)
---

<footer class="relative bg-white dark:bg-black">
  <div class="animate">
    <section class="py-5">
      <Container size="md">
        <div class="flex items-center justify-center sm:justify-end">
          <button id="back-to-top" aria-label={strings.aria.backToTop} class="group flex w-fit p-1.5 gap-1.5 text-sm items-center border rounded hover:bg-black/5 hover:dark:bg-white/10 border-black/15 dark:border-white/20 transition-colors duration-300 ease-in-out">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white rotate-90">
              <line x1="19" y1="12" x2="5" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-3 group-hover:translate-x-0 transition-all duration-300 ease-in-out" />
              <polyline points="12 19 5 12 12 5" class="translate-x-1 group-hover:translate-x-0 transition-all duration-300 ease-in-out" />
            </svg>
            <div class="w-full group-hover:text-black group-hover:dark:text-white transition-colors duration-300 ease-in-out">
              {strings.footer.backToTop}
            </div>
          </button>
        </div>
      </Container>
    </section>

    <section class=" py-5 overflow-hidden whitespace-nowrap border-t border-black/10 dark:border-white/25">
      <Container size="md">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="flex flex-col items-center sm:items-start">
            <a href={localizePath("/", lang)} class="flex gap-1 w-fit font-semibold text-current hover:text-black dark:hover:text-white transition-colors duration-300 ease-in-out">
              <svg class="size-6 fill-current">
                <use href="/brand.svg#brand"/>
              </svg>
              {SITE.TITLE}
            </a>
          </div>
          <div class="flex gap-2 justify-center sm:justify-end items-center">
            <span class="relative flex h-3 w-3">
              <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-300"></span>
              <span class="relative inline-flex rounded-full h-3 w-3 bg-green-500"></span>
            </span>
            {strings.footer.allSystemsNormal}
          </div>
        </div>
      </Container>
    </section>

    <section class=" py-5 overflow-hidden whitespace-nowrap border-t border-black/10 dark:border-white/25">
      <Container size="md">
        <div class="h-full grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="order-2 sm:order-1 flex flex-col items-center justify-center sm:items-start">
            <div class="legal">
              <a href={localizePath("/legal/terms", lang)} class="text-current hover:text-black dark:hover:text-white transition-colors duration-300 ease-in-out">
                {strings.footer.terms}
              </a> |
              <a href={localizePath("/legal/privacy", lang)} class="text-current hover:text-black dark:hover:text-white transition-colors duration-300 ease-in-out">
                {strings.footer.privacy}
              </a>
            </div>
            <div class="text-sm mt-2">
              &copy; 2026 | {strings.footer.rights}
            </div>
          </div>

          <div class="order-1 sm:order-2 flex justify-center sm:justify-end">
            <div class="flex flex-wrap gap-1 items-center justify-center">
              {
                SOCIALS.map((SOCIAL) => (
                  <a
                    href={SOCIAL.HREF}
                    target="_blank"
                    aria-label={strings.aria.socialLink(SITE.TITLE, SOCIAL.NAME)}
                    class="group size-10 rounded-full p-2 items-center justify-center hover:bg-black/5 dark:hover:bg-white/20  blend"
                  >
                    <svg class="size-full fill-current group-hover:fill-black group-hover:dark:fill-white blend">
                      <use href={`/social.svg#${SOCIAL.ICON}`} />
                    </svg>
                  </a>
                ))
              }
              </div>
          </div>
        </div>
      </Container>
    </section>
  </div>

</footer>

<script is:inline>
  function goBackToTop(event) {
    event.preventDefault()
    window.scrollTo({
        top: 0,
        behavior: "smooth"
    })
  }

  function inintializeBackToTop() {
    const backToTop = document.getElementById("back-to-top")
    backToTop?.addEventListener("click", goBackToTop)
  }

  document.addEventListener("astro:after-swap", inintializeBackToTop)
  inintializeBackToTop()
</script>
```

Note: the `/legal/terms` and `/legal/privacy` links now go through `localizePath`, but those two legal docs won't have es/fr/de translations yet (Phase 2) — until they do, those links on a translated page will 404. That's an accepted, temporary Phase-1 gap, not a bug: Task 15 builds the legal route infrastructure, but translating `terms`/`privacy` content is Phase 2 work. Flag it to the user when this task is reviewed.

- [ ] **Step 4:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds, English site renders identically to before (same labels, same unprefixed URLs).
- [ ] **Step 5:** Run `pnpm dev` and manually open the English home page. Verify: header/drawer/footer look and behave exactly as before, and a language switcher now appears in the header showing EN active and ES/FR/DE greyed out (no translations exist yet).
- [ ] **Step 6:** Commit.

```bash
git add src/components/Header.astro src/components/Drawer.astro src/components/Footer.astro
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Localize Header, Drawer and Footer"
```

---

## Task 10: Fix `ArrowCard.tsx` locale-aware links and labels

**Files:**
- Modify: `src/components/ArrowCard.tsx`

- [ ] **Step 1:** Replace the file:

```tsx
import { formatDate } from "@lib/utils"
import { localizePath } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"
import type { CollectionEntry } from "astro:content"

type Props = {
  entry: CollectionEntry<"blog"> | CollectionEntry<"projects"> | CollectionEntry<"courses">
  pill?: boolean
}

export default function ArrowCard({entry, pill}: Props) {
    const lang = entry.data.lang
    const strings = getUiStrings(lang)
    const href = localizePath(`/${entry.collection}/${entry.data.slug}`, lang)
    const pillLabel = entry.collection === "blog" ? strings.card.post : entry.collection === "projects" ? strings.card.project : strings.card.course
    return (
      <a href={href} class="group p-4 gap-3 flex items-center border rounded-lg hover:bg-black/5 hover:dark:bg-white/10 border-black/15 dark:border-white/20 transition-colors duration-300 ease-in-out">
      <div class="w-full group-hover:text-black group-hover:dark:text-white blend">
        <div class="flex flex-wrap items-center gap-2">
          {pill &&
            <div class="text-sm capitalize px-2 py-0.5 rounded-full border border-black/15 dark:border-white/25">
              {pillLabel}
            </div>
          }
          <div class="text-sm uppercase">
            {formatDate(entry.data.date, lang)}
          </div>
        </div>
        <div class="font-semibold mt-3 text-black dark:text-white">
          {entry.data.title}
        </div>

        <div class="text-sm line-clamp-2">
          {entry.data.summary}
        </div>
        <ul class="flex flex-wrap mt-2 gap-1">
          {entry.data.tags.map((tag: string) => (
            <li class="text-xs uppercase py-0.5 px-1 rounded bg-black/5 dark:bg-white/20 text-black/75 dark:text-white/75">
              {tag}
            </li>
          ))}
        </ul>
      </div>
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white">
        <line x1="5" y1="12" x2="19" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-4 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
        <polyline points="12 5 19 12 12 19" class="translate-x-0 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
      </svg>
    </a>
   )
}
```

- [ ] **Step 2:** Run `pnpm astro check`. Expected: no new errors.
- [ ] **Step 3:** Commit.

```bash
git add src/components/ArrowCard.tsx
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Make ArrowCard build locale-correct links and labels"
```

---

## Task 11: Localize `Blog.tsx`, `Projects.tsx`, `Search.tsx`

**Files:**
- Modify: `src/components/Blog.tsx`
- Modify: `src/components/Projects.tsx`
- Modify: `src/components/Search.tsx`

- [ ] **Step 1:** In `Blog.tsx`, add a `locale` prop and swap every hardcoded string for the matching `strings.blogFilter.*` entry. Replace the file:

```tsx
import type { CollectionEntry } from "astro:content"
import { createMemo, createSignal, For, Show } from "solid-js"
import ArrowCard from "@components/ArrowCard"
import { cn } from "@lib/utils"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  tags: string[]
  data: CollectionEntry<"blog">[]
  locale?: Locale
}

type SortOption = "date-desc" | "date-asc" | "title-asc" | "title-desc"

export default function Blog({ data, tags, locale = DEFAULT_LOCALE }: Props) {
  const strings = getUiStrings(locale).blogFilter
  const [filter, setFilter] = createSignal(new Set<string>())
  const [isFilterOpen, setIsFilterOpen] = createSignal(false)
  const [searchQuery, setSearchQuery] = createSignal("")
  const [sortBy, setSortBy] = createSignal<SortOption>("date-desc")

  const posts = createMemo(() => {
    let filteredPosts = data.filter((entry) => {
      // Filter by tags
      const tagMatch = Array.from(filter()).every((value) =>
        entry.data.tags.some((tag: string) =>
          tag.toLowerCase() === String(value).toLowerCase()
        )
      )

      // Filter by search query
      const searchLower = searchQuery().toLowerCase()
      const searchMatch = searchLower === "" ||
        entry.data.title.toLowerCase().includes(searchLower) ||
        entry.data.summary?.toLowerCase().includes(searchLower) ||
        entry.data.tags.some((tag: string) => tag.toLowerCase().includes(searchLower))

      return tagMatch && searchMatch
    })

    // Sort posts
    return [...filteredPosts].sort((a, b) => {
      switch (sortBy()) {
        case "date-desc":
          return new Date(b.data.date).getTime() - new Date(a.data.date).getTime()
        case "date-asc":
          return new Date(a.data.date).getTime() - new Date(b.data.date).getTime()
        case "title-asc":
          return a.data.title.localeCompare(b.data.title)
        case "title-desc":
          return b.data.title.localeCompare(a.data.title)
        default:
          return 0
      }
    })
  })

  function toggleTag(tag: string) {
    setFilter((prev) => 
      new Set(prev.has(tag) 
        ? [...prev].filter((t) => t !== tag) 
        : [...prev, tag]
      )
    )
  }

  function toggleFilterMenu() {
    setIsFilterOpen(!isFilterOpen())
  }

  function clearAllFilters() {
    setFilter(new Set<string>())
    setSearchQuery("")
  }

  function handleSearchInput(e: Event) {
    const target = e.target as HTMLInputElement
    setSearchQuery(target.value)
  }

  function handleSortChange(e: Event) {
    const target = e.target as HTMLSelectElement
    setSortBy(target.value as SortOption)
  }

  return (
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-6">
      {/* Desktop Filter - Sidebar */}
      <div class="hidden sm:block col-span-1">
        <div class="sticky top-24">
          {/* Search Bar - Desktop */}
          <div class="mb-4">
            <label class="text-sm font-semibold uppercase mb-2 text-black dark:text-white block">
              {strings.searchLabel}
            </label>
            <div class="relative">
              <input
                type="text"
                placeholder={strings.searchPlaceholder}
                value={searchQuery()}
                onInput={handleSearchInput}
                class={cn(
                  "w-full px-3 py-2 pr-10 rounded-lg",
                  "bg-black/5 dark:bg-white/10",
                  "border border-black/10 dark:border-white/20",
                  "focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/30",
                  "placeholder:text-black/40 dark:placeholder:text-white/40",
                  "transition-all duration-200"
                )}
              />
              <Show when={searchQuery()}>
                <button
                  onClick={() => setSearchQuery("")}
                  class="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-black/10 dark:hover:bg-white/20 rounded"
                  aria-label={strings.clearSearch}
                >
                  ✕
                </button>
              </Show>
            </div>
          </div>

          {/* Filter Tags - Desktop */}
          <div class="flex items-center justify-between mb-2">
            <div class="text-sm font-semibold uppercase text-black dark:text-white">
              {strings.filterLabel}
            </div>
            <Show when={filter().size > 0}>
              <button
                onClick={clearAllFilters}
                class={cn(
                  "text-xs px-2 py-1 rounded",
                  "bg-black/5 dark:bg-white/10",
                  "hover:bg-black/10 hover:dark:bg-white/15",
                  "transition-colors duration-200"
                )}
              >
                {strings.clearAll}
              </button>
            </Show>
          </div>
          <ul class="flex flex-col gap-1.5">
            <For each={tags}>
              {(tag) => (
                <li>
                  <button 
                    onClick={() => toggleTag(tag)} 
                    class={cn(
                      "w-full px-2 py-1 rounded",
                      "whitespace-nowrap overflow-hidden overflow-ellipsis",
                      "flex gap-2 items-center",
                      "bg-black/5 dark:bg-white/10",
                      "hover:bg-black/10 hover:dark:bg-white/15",
                      "transition-colors duration-300 ease-in-out",
                      filter().has(tag) && "text-black dark:text-white"
                    )}
                  >
                    <svg class={cn(
                      "size-5 fill-black/50 dark:fill-white/50",
                      "transition-colors duration-300 ease-in-out",
                      filter().has(tag) && "fill-black dark:fill-white"
                    )}>
                      <use href={`/ui.svg#square`} class={cn(!filter().has(tag) ? "block" : "hidden")} />
                      <use href={`/ui.svg#square-check`} class={cn(filter().has(tag) ? "block" : "hidden")} />
                    </svg>
                    {tag}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>

      {/* Mobile Search & Filter */}
      <div class="sm:hidden col-span-1 space-y-3">
        {/* Search Bar - Mobile */}
        <div class="relative">
          <input
            type="text"
            placeholder={strings.searchPlaceholder}
            value={searchQuery()}
            onInput={handleSearchInput}
            class={cn(
              "w-full px-4 py-3 pr-10 rounded-lg",
              "bg-black/5 dark:bg-white/10",
              "border border-black/10 dark:border-white/20",
              "focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/30",
              "placeholder:text-black/40 dark:placeholder:text-white/40",
              "transition-all duration-200"
            )}
          />
          <Show when={searchQuery()}>
            <button
              onClick={() => setSearchQuery("")}
              class="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-black/10 dark:hover:bg-white/20 rounded"
              aria-label={strings.clearSearch}
            >
              ✕
            </button>
          </Show>
        </div>

        {/* Filter Collapsible - Mobile */}
        <button
          onClick={toggleFilterMenu}
          class={cn(
            "w-full px-4 py-3 rounded-lg",
            "flex justify-between items-center",
            "bg-black/5 dark:bg-white/10",
            "hover:bg-black/10 hover:dark:bg-white/15",
            "transition-all duration-300 ease-in-out",
            "text-sm font-semibold uppercase"
          )}
        >
          <span class="flex items-center gap-2">
            🔍 {strings.filterTagsMobile}
            {filter().size > 0 && (
              <span class="ml-2 px-2 py-0.5 rounded-full bg-black dark:bg-white text-white dark:text-black text-xs font-bold">
                {filter().size}
              </span>
            )}
          </span>
          <span class="text-lg">{isFilterOpen() ? "▲" : "▼"}</span>
        </button>

        <div class={cn(
          "overflow-hidden transition-all duration-300 ease-in-out",
          isFilterOpen() ? "max-h-[600px] opacity-100" : "max-h-0 opacity-0"
        )}>
          <div class="p-3 bg-black/5 dark:bg-white/5 rounded-lg space-y-3">
            <Show when={filter().size > 0}>
              <button
                onClick={clearAllFilters}
                class={cn(
                  "w-full text-sm px-3 py-2 rounded-lg",
                  "bg-black/10 dark:bg-white/15",
                  "hover:bg-black/15 hover:dark:bg-white/20",
                  "transition-colors duration-200",
                  "font-medium"
                )}
              >
                {strings.clearAllFiltersMobile}
              </button>
            </Show>
            <ul class="flex flex-wrap gap-1.5">
              <For each={tags}>
                {(tag) => (
                  <li>
                    <button 
                      onClick={() => toggleTag(tag)} 
                      class={cn(
                        "px-3 py-1.5 rounded-full text-sm",
                        "whitespace-nowrap",
                        "flex gap-2 items-center",
                        "bg-black/5 dark:bg-white/10",
                        "hover:bg-black/10 hover:dark:bg-white/15",
                        "transition-colors duration-300 ease-in-out",
                        filter().has(tag) && "bg-black dark:bg-white text-white dark:text-black font-semibold"
                      )}
                    >
                      {tag}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </div>
      </div>

      {/* Posts Section */}
      <div class="col-span-1 sm:col-span-2">
        <div class="flex flex-col">
          {/* Header with count and sort */}
          <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div class="text-sm uppercase">
              {strings.showing(posts().length, data.length)}
            </div>
            
            {/* Sort Dropdown */}
            <div class="flex items-center gap-2">
              <label for="sort-select" class="text-sm uppercase whitespace-nowrap">
                {strings.sortBy}
              </label>
              <select
                id="sort-select"
                value={sortBy()}
                onChange={handleSortChange}
                class={cn(
                  "px-3 py-1.5 rounded-lg text-sm",
                  "bg-black/5 dark:bg-white/10",
                  "border border-black/10 dark:border-white/20",
                  "focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/30",
                  "cursor-pointer",
                  "transition-all duration-200"
                )}
              >
                <option value="date-desc">{strings.sortNewest}</option>
                <option value="date-asc">{strings.sortOldest}</option>
                <option value="title-asc">{strings.sortTitleAsc}</option>
                <option value="title-desc">{strings.sortTitleDesc}</option>
              </select>
            </div>
          </div>

          {/* Posts List */}
          <Show 
            when={posts().length > 0}
            fallback={
              <div class="text-center py-12">
                <p class="text-lg text-black/50 dark:text-white/50 mb-2">
                  {strings.noPostsFound}
                </p>
                <Show when={filter().size > 0 || searchQuery()}>
                  <button
                    onClick={clearAllFilters}
                    class={cn(
                      "text-sm px-4 py-2 rounded-lg",
                      "bg-black/5 dark:bg-white/10",
                      "hover:bg-black/10 hover:dark:bg-white/15",
                      "transition-colors duration-200"
                    )}
                  >
                    {strings.clearFilters}
                  </button>
                </Show>
              </div>
            }
          >
            <ul class="flex flex-col gap-3">
              <For each={posts()}>
                {(post) => (
                  <li>
                    <ArrowCard entry={post} />
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2:** In `Projects.tsx`, add the same kind of `locale` prop:

```tsx
import type { CollectionEntry } from "astro:content"
import { createMemo, createSignal, For } from "solid-js"
import ArrowCard from "@components/ArrowCard"
import { cn } from "@lib/utils"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  tags: string[]
  data: CollectionEntry<"projects">[]
  locale?: Locale
}

export default function Projects({ data, tags, locale = DEFAULT_LOCALE }: Props) {
  const strings = getUiStrings(locale).projectsFilter
  const [filter, setFilter] = createSignal(new Set<string>())

  const projects = createMemo(() =>
    data.filter((entry) =>
      Array.from(filter()).every((value) =>
        entry.data.tags.some((tag: string) =>
          tag.toLowerCase() === String(value).toLowerCase()
        )
      )
    )
  )

  function toggleTag(tag: string) {
    setFilter((prev) => 
      new Set(prev.has(tag) 
        ? [...prev].filter((t) => t !== tag) 
        : [...prev, tag]
      )
    )
  }

  return (
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-6">
      <div class="col-span-3 sm:col-span-1">
        <div class="sticky top-24">
          <div class="text-sm font-semibold uppercase mb-2 text-black dark:text-white">{strings.filterLabel}</div>
          <ul class="flex flex-wrap sm:flex-col gap-1.5">
            <For each={tags}>
              {(tag) => (
                <li>
                  <button onClick={() => toggleTag(tag)} class={cn("w-full px-2 py-1 rounded", "whitespace-nowrap overflow-hidden overflow-ellipsis", "flex gap-2 items-center", "bg-black/5 dark:bg-white/10", "hover:bg-black/10 hover:dark:bg-white/15", "transition-colors duration-300 ease-in-out", filter().has(tag) && "text-black dark:text-white")}>
                    <svg class={cn("size-5 fill-black/50 dark:fill-white/50", "transition-colors duration-300 ease-in-out", filter().has(tag) && "fill-black dark:fill-white")}>
                      <use href={`/ui.svg#square`} class={cn(!filter().has(tag) ? "block" : "hidden")} />
                      <use href={`/ui.svg#square-check`} class={cn(filter().has(tag) ? "block" : "hidden")} />
                    </svg>
                    {tag}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </div>
      <div class="col-span-3 sm:col-span-2">
        <div class="flex flex-col">
          <div class="text-sm uppercase mb-2">
            {strings.showing(projects().length, data.length)}
          </div>
          <ul class="flex flex-col gap-3">
            {projects().map((project) => (
              <li>
                <ArrowCard entry={project} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 3:** In `Search.tsx`, add `locale`:

```tsx
import type { CollectionEntry } from "astro:content"
import { createEffect, createSignal } from "solid-js"
import Fuse from "fuse.js"
import ArrowCard from "@components/ArrowCard"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  data: (CollectionEntry<"blog"> | CollectionEntry<"projects"> | CollectionEntry<"courses">)[]
  locale?: Locale
}

export default function Search({data, locale = DEFAULT_LOCALE}: Props) {
  const strings = getUiStrings(locale).search
  const [query, setQuery] = createSignal("")
  const [results, setResults] = createSignal<Props["data"]>([])

  const fuse = new Fuse(data, {
    keys: ["slug", "data.title", "data.summary", "data.tags"],
    includeMatches: true,
    minMatchCharLength: 2,
    threshold: 0.4,
  })

  createEffect(() => {
    if (query().length < 2) {
      setResults([])
    } else {
      setResults(fuse.search(query()).map((result) => result.item))
    }
  })

  const onInput = (e: Event) => {
    const target = e.target as HTMLInputElement
    setQuery(target.value)
  }

  return (
    <div class="flex flex-col">
      <div class="relative">
        <input name="search" type="text" value={query()} onInput={onInput} autocomplete="off" spellcheck={false} placeholder={strings.placeholder} class="w-full px-2.5 py-1.5 pl-10 rounded outline-none text-black dark:text-white bg-black/5 dark:bg-white/15 border border-black/10 dark:border-white/20 focus:border-black focus:dark:border-white"/>
        <svg class="absolute size-6 left-1.5 top-1/2 -translate-y-1/2 stroke-current">
          <use href={`/ui.svg#search`}/>
        </svg>
      </div>
      {(query().length >= 2 && results().length >= 1) && (
        <div class="mt-12">
          <div class="text-sm uppercase mb-2">
            {strings.foundResults(results().length, query())}
          </div>
          <ul class="flex flex-col gap-3">
            {results().map(result => (
              <li>
                <ArrowCard entry={result} pill={true} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 4:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds (every caller still omits `locale`, so English behavior is unchanged — wiring the prop into the English index pages happens in Tasks 12/13/16, which pass `locale="en"` explicitly for clarity even though it's also the default).
- [ ] **Step 5:** Commit.

```bash
git add src/components/Blog.tsx src/components/Projects.tsx src/components/Search.tsx
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Localize Blog, Projects and Search island components"
```

---

## Task 12: Localize `ArticleTopLayout`, `ArticleBottomLayout`, `SeriesNav`

These three are shared by every article page built in Tasks 13–16, so they're fixed first.

**Files:**
- Modify: `src/layouts/ArticleTopLayout.astro`
- Modify: `src/layouts/ArticleBottomLayout.astro`
- Modify: `src/components/SeriesNav.astro`

- [ ] **Step 1:** Replace `ArticleTopLayout.astro`. It now takes an explicit `sectionHref`/`sectionLabel` (the caller already knows the right localized nav link, no need to re-derive it here) instead of guessing from `entry.collection`:

```astro
---
import type { CollectionEntry } from "astro:content"
import { formatDate, readingTime } from "@lib/utils"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  entry: CollectionEntry<"projects"> | CollectionEntry<"blog"> | CollectionEntry<"courses">
  lang?: Locale
  sectionHref: string
  sectionLabel: string
}

const { entry, lang = DEFAULT_LOCALE, sectionHref, sectionLabel } = Astro.props
const { data, body } = entry
const { title, summary, date } = data
const strings = getUiStrings(lang)

const demoUrl = entry.collection === "projects" ? data.demoUrl : null
const repoUrl = entry.collection === "projects" ? data.repoUrl : null
---

<div>
  <a href={sectionHref} class="group w-fit p-1.5 gap-1.5 text-sm flex items-center border rounded hover:bg-black/5 hover:dark:bg-white/10 border-black/15 dark:border-white/20 transition-colors duration-300 ease-in-out">
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white">
      <line x1="19" y1="12" x2="5" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-3 group-hover:translate-x-0 transition-all duration-300 ease-in-out" />
      <polyline points="12 19 5 12 12 5" class="translate-x-1 group-hover:translate-x-0 transition-all duration-300 ease-in-out" />
    </svg>
    <div class="w-full group-hover:text-black group-hover:dark:text-white transition-colors duration-300 ease-in-out">
      {strings.article.backTo(sectionLabel)}
    </div>
  </a>
  <div class="flex flex-wrap text-sm uppercase mt-12 gap-3 opacity-75">
    <div class="flex items-center gap-2">
      <svg class="size-5 stroke-current">
        <use href="/ui.svg#calendar"/>
      </svg>
      {formatDate(date, lang)}
    </div>
    <div class="flex items-center gap-2">
      <svg class="size-5 stroke-current">
        <use href="/ui.svg#book-open"/>
      </svg>
      {readingTime(body ?? "", lang)}
    </div>
  </div>
  <h1 class="text-3xl font-semibold text-black dark:text-white mt-2">
    {title}
  </h1>
  <div class="mt-1">
    {summary}
  </div>
  {(demoUrl || repoUrl) && 
  <div class="mt-4 flex flex-wrap gap-2">
    {demoUrl && 
      <a href={demoUrl} target="_blank" class="group flex gap-2 items-center px-3 py-1.5 truncate rounded text-xs md:text-sm lg:text-base border border-black/25 dark:border-white/25 hover:bg-black/5 hover:dark:bg-white/15 blend">
        <svg class="size-4">
          <use href="/ui.svg#globe" class="fill-current group-hover:fill-black group-hover:dark:fill-white blend"/>
        </svg>
        <span class="text-current group-hover:text-black group-hover:dark:text-white blend">
          {strings.article.seeDemo}
        </span>
      </a>
    }
    {repoUrl && 
      <a href={repoUrl} target="_blank" class="group flex gap-2 items-center px-3 py-1.5 truncate rounded text-xs md:text-sm lg:text-base border border-black/25 dark:border-white/25 hover:bg-black/5 hover:dark:bg-white/15 blend">
        <svg class="size-4">
          <use href="/ui.svg#link" class="fill-current group-hover:fill-black group-hover:dark:fill-white blend"/>
        </svg>
        <span class="text-current group-hover:text-black group-hover:dark:text-white blend">
          {strings.article.seeRepository}
        </span>
      </a>
    }
  </div> 
  }
</div>
```

- [ ] **Step 2:** Replace `ArticleBottomLayout.astro`. Prev/next now stay within the same locale and build locale-correct hrefs from `data.slug`:

```astro
---
import { type CollectionEntry, getCollection, render } from "astro:content"
import Comments from "@components/Comments.astro"
import Newsletter from "@components/Newsletter.astro"
import AppPromo from "@components/AppPromo.astro"
import { DEFAULT_LOCALE, filterByLocale, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  entry: CollectionEntry<"blog"> | CollectionEntry<"projects"> | CollectionEntry<"courses">
  lang?: Locale
}

const { entry, lang = DEFAULT_LOCALE } = Astro.props
const { collection } = entry
const { Content } = await render(entry)
const strings = getUiStrings(lang)

const allItems = await getCollection(collection)
const items = filterByLocale(allItems, lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())
const index = items.findIndex(x => x.data.slug === entry.data.slug)
const prev = items[(index - 1 + items.length) % items.length]
const next = items[(index + 1) % items.length]
const prevHref = localizePath(`/${prev?.collection}/${prev?.data.slug}`, lang)
const nextHref = localizePath(`/${next?.collection}/${next?.data.slug}`, lang)
---

<div>
  <article>
    <Content/>
  </article>
  {items.length > 1 && (
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <a href={prevHref} class="group p-4 gap-3 flex items-center border rounded-lg hover:bg-black/5 hover:dark:bg-white/10 border-black/15 dark:border-white/20 blend">
        <div class="order-2 w-full h-full group-hover:text-black group-hover:dark:text-white blend">
          <div class="flex flex-wrap gap-2">
            <div class="text-sm uppercase">
              {strings.article.prev}
            </div>
          </div>
          <div class="font-semibold mt-3 text-black dark:text-white">
            {prev.data.title}
          </div>
        </div>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="order-1 stroke-current group-hover:stroke-black group-hover:dark:stroke-white rotate-180">
          <line x1="5" y1="12" x2="19" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-4 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
          <polyline points="12 5 19 12 12 19" class="translate-x-0 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
        </svg>
      </a>
      <a href={nextHref} class="group p-4 gap-3 flex items-center border rounded-lg hover:bg-black/5 hover:dark:bg-white/10 border-black/15 dark:border-white/20 transition-colors duration-300 ease-in-out">
        <div class="w-full h-full text-right group-hover:text-black group-hover:dark:text-white blend">
          <div class="text-sm uppercase">
            {strings.article.next}
          </div>
          <div class="font-semibold mt-3 text-black dark:text-white">
            {next.data.title}
          </div>
        </div>
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white">
          <line x1="5" y1="12" x2="19" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-4 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
          <polyline points="12 5 19 12 12 19" class="translate-x-0 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
        </svg>
      </a>
    </div>
  )}
  {collection === "blog" && <AppPromo />}
  {(collection === "blog" || collection === "courses") && <Newsletter />}
  {collection === "blog" && <Comments />}
</div>
```

Note: `AppPromo`, `Newsletter`, `Comments` (Giscus) keep their English copy — documented scope cut, see File Structure section above.

- [ ] **Step 3:** Replace `SeriesNav.astro`:

```astro
---
import type { CollectionEntry } from "astro:content"
import { DEFAULT_LOCALE, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  currentPost: CollectionEntry<"blog">
  seriesPosts: CollectionEntry<"blog">[]
  lang?: Locale
}

const { currentPost, seriesPosts, lang = DEFAULT_LOCALE } = Astro.props
const seriesName = currentPost.data.series!
const strings = getUiStrings(lang)
---

<div class="my-8 p-5 border border-black/15 dark:border-white/20 rounded-lg bg-black/[0.02] dark:bg-white/[0.02]">
  <p class="text-xs font-semibold uppercase tracking-widest text-black/40 dark:text-white/40 mb-4">
    {strings.series.heading} — {seriesName}
  </p>
  <ol class="space-y-3">
    {seriesPosts.map((post) => {
      const isCurrent = post.data.slug === currentPost.data.slug
      return (
        <li class="flex items-start gap-3">
          <span class:list={[
            "shrink-0 mt-0.5 w-5 h-5 flex items-center justify-center rounded-full text-xs font-medium border",
            isCurrent
              ? "bg-black dark:bg-white text-white dark:text-black border-black dark:border-white"
              : "border-black/20 dark:border-white/20 text-black/40 dark:text-white/40"
          ]}>
            {post.data.seriesPart}
          </span>
          {isCurrent ? (
            <span class="text-sm font-medium text-black dark:text-white leading-snug">
              {post.data.title}
            </span>
          ) : (
            <a
              href={localizePath(`/blog/${post.data.slug}`, lang)}
              class="text-sm text-black/50 dark:text-white/50 hover:text-black hover:dark:text-white leading-snug blend"
            >
              {post.data.title}
            </a>
          )}
        </li>
      )
    })}
  </ol>
</div>
```

- [ ] **Step 4:** Run `pnpm astro check`. Expected: errors in whatever still calls `ArticleTopLayout`/`ArticleBottomLayout` with the old prop shape (`src/pages/blog/[...slug].astro`, `src/pages/projects/[...slug].astro`, `src/pages/courses/[...slug].astro`, `src/pages/legal` doesn't use these) — expected, fixed in Tasks 13–15.
- [ ] **Step 5:** Commit.

```bash
git add src/layouts/ArticleTopLayout.astro src/layouts/ArticleBottomLayout.astro src/components/SeriesNav.astro
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Localize ArticleTopLayout, ArticleBottomLayout and SeriesNav"
```

---

## Task 13: Split the blog pages into English + `[lang]` routes

**Files:**
- Create: `src/components/articles/BlogPostView.astro`
- Modify: `src/pages/blog/[...slug].astro`
- Create: `src/pages/[lang]/blog/[...slug].astro`
- Modify: `src/pages/blog/index.astro`
- Create: `src/pages/[lang]/blog/index.astro`

- [ ] **Step 1:** Create `src/components/articles/BlogPostView.astro` — this is the actual rendering body, shared by both routes:

```astro
---
import { type CollectionEntry, getCollection, render } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import ArticleTopLayout from "@layouts/ArticleTopLayout.astro"
import ArticleBottomLayout from "@layouts/ArticleBottomLayout.astro"
import ReadingProgress from "@components/ReadingProgress.astro"
import TableOfContents from "@components/TableOfContents.astro"
import SeriesNav from "@components/SeriesNav.astro"
import AppPromo from "@components/AppPromo.astro"
import { SITE } from "@consts"
import { DEFAULT_LOCALE, alternateLinks, filterByLocale, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  post: CollectionEntry<"blog">
  lang?: Locale
}

const { post, lang = DEFAULT_LOCALE } = Astro.props
const { title, summary, date } = post.data
const strings = getUiStrings(lang)
// post.id (not post.data.slug) on purpose: src/pages/og/[...slug].png.ts generates one
// OG image per post.id, so an "es" post's id ("slug/es") gets its own translated-title
// image instead of silently reusing the English one at the plain slug.
const ogImage = post.data.heroImage?.src ?? `/og/${post.id}.png`
const { headings } = await render(post)

const canonicalURL = new URL(localizePath(`/blog/${post.data.slug}`, lang), Astro.site).href
const blogPostingSchema = {
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: title,
  description: summary,
  datePublished: date.toISOString(),
  image: new URL(ogImage, Astro.site).href,
  mainEntityOfPage: canonicalURL,
  author: {
    "@type": "Person",
    name: SITE.AUTHOR,
    url: Astro.site?.href,
  },
}

const allPosts = await getCollection("blog")
const alternates = alternateLinks(allPosts, post.data.slug, (locale) => localizePath(`/blog/${post.data.slug}`, locale))

// Load series posts, same locale only, if this article belongs to a series
const seriesPosts = post.data.series
  ? filterByLocale(allPosts, lang)
      .filter(p => p.data.series === post.data.series)
      .sort((a, b) => (a.data.seriesPart ?? 0) - (b.data.seriesPart ?? 0))
  : []
---

<PageLayout title={title} description={summary} image={ogImage} ogType="article" publishedTime={date} structuredData={blogPostingSchema} lang={lang} alternates={alternates}>
  <ReadingProgress />
  <TopLayout>
    <div class="animate">
      <ArticleTopLayout entry={post} lang={lang} sectionHref={localizePath("/blog", lang)} sectionLabel={strings.nav.blog} />
    </div>
  </TopLayout>
  <div class="flex-1 py-5">
    <div class="w-full h-full mx-auto px-5 max-w-screen-lg">
      <div class="animate grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-10">
        <div>
          <TableOfContents headings={headings} variant="mobile" />
          {seriesPosts.length > 1 && (
            <SeriesNav currentPost={post} seriesPosts={seriesPosts} lang={lang} />
          )}
          <ArticleBottomLayout entry={post} lang={lang} />
        </div>
        <aside class="hidden lg:block space-y-6">
          <AppPromo variant="sidebar" />
          <TableOfContents headings={headings} variant="desktop" />
        </aside>
      </div>
    </div>
  </div>
</PageLayout>
```

- [ ] **Step 2:** Replace `src/pages/blog/[...slug].astro` with a thin English wrapper:

```astro
---
import { getCollection } from "astro:content"
import BlogPostView from "@components/articles/BlogPostView.astro"
import { filterByLocale } from "@lib/i18n"

export async function getStaticPaths() {
  const all = await getCollection("blog")
  return filterByLocale(all, "en").map((post) => ({
    params: { slug: post.data.slug },
    props: post,
  }))
}

const post = Astro.props
---
<BlogPostView post={post} lang="en" />
```

- [ ] **Step 3:** Create `src/pages/[lang]/blog/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import BlogPostView from "@components/articles/BlogPostView.astro"
import { filterByLocale, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export async function getStaticPaths() {
  const all = await getCollection("blog")
  return TRANSLATED_LOCALES.flatMap((lang) =>
    filterByLocale(all, lang).map((post) => ({
      params: { lang, slug: post.data.slug },
      props: post,
    }))
  )
}

const post = Astro.props
const lang = Astro.params.lang as Locale
---
<BlogPostView post={post} lang={lang} />
```

- [ ] **Step 4:** Replace `src/pages/blog/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Blog from "@components/Blog"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const all = await getCollection("blog")
const posts = filterByLocale(all, "en")
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const tags = [...new Set(posts.flatMap(post => post.data.tags))]
  .sort((a, b) => a.localeCompare(b))

const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/blog", locale) }))
---

<PageLayout title={strings.pages.blog.title} description={strings.pages.blog.description} lang="en" alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.blog.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Blog client:load tags={tags} data={posts} locale="en" />
    </div>
  </BottomLayout>
</PageLayout>
```

Note the `alternates` here are NOT built with `alternateLinks()` — that function is for one specific article's slug. A listing page exists in all four locales regardless of how much content is translated yet, so its hreflang set is just the four fixed locale roots.

- [ ] **Step 5:** Create `src/pages/[lang]/blog/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Blog from "@components/Blog"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale
const all = await getCollection("blog")
const posts = filterByLocale(all, lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const tags = [...new Set(posts.flatMap(post => post.data.tags))]
  .sort((a, b) => a.localeCompare(b))

const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/blog", locale) }))
---

<PageLayout title={strings.pages.blog.title} description={strings.pages.blog.description} lang={lang} alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.blog.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Blog client:load tags={tags} data={posts} locale={lang} />
    </div>
  </BottomLayout>
</PageLayout>
```

Until Task 21 translates the pilot post, `/es/blog`, `/fr/blog`, `/de/blog` will correctly render with zero posts and the already-localized "No posts found" message — that's expected, not a bug.

- [ ] **Step 6:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds. English blog post count and URLs unchanged; `/es/blog`, `/fr/blog`, `/de/blog` now exist and build.
- [ ] **Step 7:** Run `pnpm dev`, open `/blog` and one English post, confirm they look exactly as before. Open `/es/blog`, confirm it renders with the Spanish UI chrome and an empty post list.
- [ ] **Step 8:** Commit.

```bash
git add src/components/articles/BlogPostView.astro src/pages/blog/[...slug].astro "src/pages/[lang]/blog/[...slug].astro" src/pages/blog/index.astro "src/pages/[lang]/blog/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split blog pages into English and [lang] routes"
```

---

## Task 14: Split the projects pages

Same pattern as Task 13, one collection over.

**Files:**
- Create: `src/components/articles/ProjectView.astro`
- Modify: `src/pages/projects/[...slug].astro`
- Create: `src/pages/[lang]/projects/[...slug].astro`
- Modify: `src/pages/projects/index.astro`
- Create: `src/pages/[lang]/projects/index.astro`

- [ ] **Step 1:** Create `src/components/articles/ProjectView.astro`:

```astro
---
import { type CollectionEntry, getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import ArticleTopLayout from "@layouts/ArticleTopLayout.astro"
import ArticleBottomLayout from "@layouts/ArticleBottomLayout.astro"
import ReadingProgress from "@components/ReadingProgress.astro"
import { DEFAULT_LOCALE, alternateLinks, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  project: CollectionEntry<"projects">
  lang?: Locale
}

const { project, lang = DEFAULT_LOCALE } = Astro.props
const { title, summary } = project.data
const strings = getUiStrings(lang)

const allProjects = await getCollection("projects")
const alternates = alternateLinks(allProjects, project.data.slug, (locale) => localizePath(`/projects/${project.data.slug}`, locale))
---

<PageLayout title={title} description={summary} lang={lang} alternates={alternates}>
  <ReadingProgress />
  <TopLayout>
    <div class="animate">
      <ArticleTopLayout entry={project} lang={lang} sectionHref={localizePath("/projects", lang)} sectionLabel={strings.nav.projects} />
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <ArticleBottomLayout entry={project} lang={lang} />
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 2:** Replace `src/pages/projects/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import ProjectView from "@components/articles/ProjectView.astro"
import { filterByLocale } from "@lib/i18n"

export async function getStaticPaths() {
  const all = await getCollection("projects")
  return filterByLocale(all, "en").map((project) => ({
    params: { slug: project.data.slug },
    props: project,
  }))
}

const project = Astro.props
---
<ProjectView project={project} lang="en" />
```

- [ ] **Step 3:** Create `src/pages/[lang]/projects/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import ProjectView from "@components/articles/ProjectView.astro"
import { filterByLocale, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export async function getStaticPaths() {
  const all = await getCollection("projects")
  return TRANSLATED_LOCALES.flatMap((lang) =>
    filterByLocale(all, lang).map((project) => ({
      params: { lang, slug: project.data.slug },
      props: project,
    }))
  )
}

const project = Astro.props
const lang = Astro.params.lang as Locale
---
<ProjectView project={project} lang={lang} />
```

- [ ] **Step 4:** Replace `src/pages/projects/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Projects from "@components/Projects"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const all = await getCollection("projects")
const projects = filterByLocale(all, "en")
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const tags = [...new Set(projects.flatMap(project => project.data.tags))]
  .sort((a, b) => a.localeCompare(b))

const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/projects", locale) }))
---

<PageLayout title={strings.pages.projects.title} description={strings.pages.projects.description} lang="en" alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.projects.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Projects client:load tags={tags} data={projects} locale="en" />
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 5:** Create `src/pages/[lang]/projects/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Projects from "@components/Projects"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale
const all = await getCollection("projects")
const projects = filterByLocale(all, lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const tags = [...new Set(projects.flatMap(project => project.data.tags))]
  .sort((a, b) => a.localeCompare(b))

const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/projects", locale) }))
---

<PageLayout title={strings.pages.projects.title} description={strings.pages.projects.description} lang={lang} alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.projects.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Projects client:load tags={tags} data={projects} locale={lang} />
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 6:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds; English project URLs unchanged; `/es/projects`, `/fr/projects`, `/de/projects` build with an empty list (no project translations in Phase 1).
- [ ] **Step 7:** Commit.

```bash
git add src/components/articles/ProjectView.astro src/pages/projects/[...slug].astro "src/pages/[lang]/projects/[...slug].astro" src/pages/projects/index.astro "src/pages/[lang]/projects/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split projects pages into English and [lang] routes"
```

---

## Task 15: Split the courses pages

**Files:**
- Create: `src/components/articles/CourseView.astro`
- Modify: `src/pages/courses/[...slug].astro`
- Create: `src/pages/[lang]/courses/[...slug].astro`
- Modify: `src/pages/courses/index.astro`
- Create: `src/pages/[lang]/courses/index.astro`

- [ ] **Step 1:** Create `src/components/articles/CourseView.astro`. `ShareButtons.astro` keeps its existing (English) copy — out of scope, same as `AppPromo`/`Newsletter`/`Comments`.

```astro
---
import { type CollectionEntry, getCollection, render } from "astro:content"
import { Image } from "astro:assets"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import ArticleTopLayout from "@layouts/ArticleTopLayout.astro"
import ArticleBottomLayout from "@layouts/ArticleBottomLayout.astro"
import ReadingProgress from "@components/ReadingProgress.astro"
import TableOfContents from "@components/TableOfContents.astro"
import ShareButtons from "@components/ShareButtons.astro"
import { DEFAULT_LOCALE, alternateLinks, localizePath, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"

type Props = {
  course: CollectionEntry<"courses">
  lang?: Locale
}

const { course, lang = DEFAULT_LOCALE } = Astro.props
const { title, summary, lessons, date, heroImage } = course.data
const strings = getUiStrings(lang)
const { headings } = await render(course)
const canonicalURL = new URL(localizePath(`/courses/${course.data.slug}`, lang), Astro.site).href

const allCourses = await getCollection("courses")
const alternates = alternateLinks(allCourses, course.data.slug, (locale) => localizePath(`/courses/${course.data.slug}`, locale))
---

<PageLayout title={title} description={summary} image={heroImage?.src} ogType="article" publishedTime={date} lang={lang} alternates={alternates}>
  <ReadingProgress />
  <TopLayout>
    <div class="animate">
      <ArticleTopLayout entry={course} lang={lang} sectionHref={localizePath("/courses", lang)} sectionLabel={strings.nav.courses} />
      {heroImage && (
        <Image
          src={heroImage}
          alt={title}
          class="mt-6 w-full rounded-lg border border-black/10 dark:border-white/15"
        />
      )}
    </div>
  </TopLayout>
  <div class="flex-1 py-5">
    <div class="w-full h-full mx-auto px-5 max-w-screen-lg">
      <div class="animate grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-10">
        <div>
          <TableOfContents headings={headings} variant="mobile" />

          <div class="mt-8 p-4 sm:p-5 border rounded-lg border-black/15 dark:border-white/20">
            <div class="text-sm uppercase text-black/60 dark:text-white/60 mb-3">
              {strings.course.syllabus}
            </div>
            <ol class="space-y-2">
              {lessons.map((lesson, i) => (
                <li class="flex items-center justify-between gap-3 text-sm">
                  <span class="flex items-center gap-3 text-black dark:text-white">
                    <span class="shrink-0 w-6 h-6 flex items-center justify-center rounded-full text-xs font-medium border border-black/20 dark:border-white/20 text-black/50 dark:text-white/50">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {lesson.title}
                  </span>
                  {lesson.repoUrl ? (
                    <a
                      href={lesson.repoUrl}
                      target="_blank"
                      class="shrink-0 text-xs px-2 py-1 rounded border border-black/20 dark:border-white/20 hover:bg-black/5 hover:dark:bg-white/10 blend"
                    >
                      {strings.course.repo}
                    </a>
                  ) : (
                    <span class="shrink-0 text-xs text-black/30 dark:text-white/30">
                      {strings.course.soon}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>

          <div class="mt-8">
            <ArticleBottomLayout entry={course} lang={lang} />
          </div>

          <ShareButtons title={title} url={canonicalURL} />
        </div>
        <aside class="hidden lg:block">
          <TableOfContents headings={headings} variant="desktop" />
        </aside>
      </div>
    </div>
  </div>
</PageLayout>
```

- [ ] **Step 2:** Replace `src/pages/courses/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import CourseView from "@components/articles/CourseView.astro"
import { filterByLocale } from "@lib/i18n"

export async function getStaticPaths() {
  const all = await getCollection("courses")
  return filterByLocale(all, "en").map((course) => ({
    params: { slug: course.data.slug },
    props: course,
  }))
}

const course = Astro.props
---
<CourseView course={course} lang="en" />
```

- [ ] **Step 3:** Create `src/pages/[lang]/courses/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import CourseView from "@components/articles/CourseView.astro"
import { filterByLocale, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export async function getStaticPaths() {
  const all = await getCollection("courses")
  return TRANSLATED_LOCALES.flatMap((lang) =>
    filterByLocale(all, lang).map((course) => ({
      params: { lang, slug: course.data.slug },
      props: course,
    }))
  )
}

const course = Astro.props
const lang = Astro.params.lang as Locale
---
<CourseView course={course} lang={lang} />
```

- [ ] **Step 4:** Replace `src/pages/courses/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Container from "@components/Container.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const all = await getCollection("courses")
const courses = filterByLocale(all, "en")
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/courses", locale) }))
---

<PageLayout title={strings.pages.courses.title} description={strings.pages.courses.description} lang="en" alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.courses.title}
    </div>
  </TopLayout>

  <BottomLayout>
    <div class="animate">
      <Container size="md">
        <p class="text-black/60 dark:text-white/60 mb-10">
          {strings.pages.courses.description}
        </p>
        <div class="space-y-6">
          {courses.map(course => (
            <a
              href={localizePath(`/courses/${course.data.slug}`, "en")}
              class="group block p-5 border rounded-lg border-black/15 dark:border-white/20 hover:bg-black/5 hover:dark:bg-white/5 blend"
            >
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-semibold text-black dark:text-white group-hover:text-black group-hover:dark:text-white blend">
                  {course.data.title}
                </h2>
                <span class="shrink-0 text-xs uppercase text-black/40 dark:text-white/40 tracking-widest">
                  {strings.course.lessons(course.data.lessons.length)}
                </span>
              </div>
              <p class="mt-2 text-sm text-black/60 dark:text-white/60">
                {course.data.summary}
              </p>
            </a>
          ))}
        </div>
      </Container>
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 5:** Create `src/pages/[lang]/courses/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Container from "@components/Container.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale
const all = await getCollection("courses")
const courses = filterByLocale(all, lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/courses", locale) }))
---

<PageLayout title={strings.pages.courses.title} description={strings.pages.courses.description} lang={lang} alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.courses.title}
    </div>
  </TopLayout>

  <BottomLayout>
    <div class="animate">
      <Container size="md">
        <p class="text-black/60 dark:text-white/60 mb-10">
          {strings.pages.courses.description}
        </p>
        <div class="space-y-6">
          {courses.map(course => (
            <a
              href={localizePath(`/courses/${course.data.slug}`, lang)}
              class="group block p-5 border rounded-lg border-black/15 dark:border-white/20 hover:bg-black/5 hover:dark:bg-white/5 blend"
            >
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-semibold text-black dark:text-white group-hover:text-black group-hover:dark:text-white blend">
                  {course.data.title}
                </h2>
                <span class="shrink-0 text-xs uppercase text-black/40 dark:text-white/40 tracking-widest">
                  {strings.course.lessons(course.data.lessons.length)}
                </span>
              </div>
              <p class="mt-2 text-sm text-black/60 dark:text-white/60">
                {course.data.summary}
              </p>
            </a>
          ))}
        </div>
      </Container>
    </div>
  </BottomLayout>
</PageLayout>
```

Since Task 21 translates the course's `index.es.md`/`index.fr.md`/`index.de.md`, `/es/courses`, `/fr/courses`, `/de/courses` will show the translated course in their listing too, not just an empty shell — a second end-to-end confirmation alongside the blog pilot.

- [ ] **Step 6:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds.
- [ ] **Step 7:** Commit.

```bash
git add src/components/articles/CourseView.astro src/pages/courses/[...slug].astro "src/pages/[lang]/courses/[...slug].astro" src/pages/courses/index.astro "src/pages/[lang]/courses/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split courses pages into English and [lang] routes"
```

---

## Task 16: Split the legal pages

No legal document gets translated in Phase 1 (Task 21 only covers the two pilot articles), so this task only builds the routing shell — `/es/legal/*` etc. will generate zero pages until Phase 2 translates `terms`/`privacy`. That's expected, not a bug.

**Files:**
- Create: `src/components/articles/LegalView.astro`
- Modify: `src/pages/legal/[...slug].astro`
- Create: `src/pages/[lang]/legal/[...slug].astro`

- [ ] **Step 1:** Create `src/components/articles/LegalView.astro`. The "Last updated:" label stays in English for now — it's dead code until Phase 2 adds a translated legal doc, and Phase 2 should localize it alongside translating `terms`/`privacy` themselves.

```astro
---
import { type CollectionEntry, render } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import { formatDate } from "@lib/utils"
import { SITE } from "@consts"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"

type Props = {
  doc: CollectionEntry<"legal">
  lang?: Locale
}

const { doc, lang = DEFAULT_LOCALE } = Astro.props
const { title, date } = doc.data
const { Content } = await render(doc)
---

<PageLayout title={title} description={`${title} for ${SITE.TITLE}`} lang={lang}>
  <TopLayout>
    <div class="animate">
      <div class="page-heading">
        {title}
      </div>
      <p class="font-normal opacity-75">
        Last updated: {formatDate(date, lang)}
      </p>
    </div>
  </TopLayout>
  <BottomLayout>
    <article class="animate">
      <Content/>
    </article>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 2:** Replace `src/pages/legal/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import LegalView from "@components/articles/LegalView.astro"
import { filterByLocale } from "@lib/i18n"

export async function getStaticPaths() {
  const all = await getCollection("legal")
  return filterByLocale(all, "en").map((doc) => ({
    params: { slug: doc.data.slug },
    props: doc,
  }))
}

const doc = Astro.props
---
<LegalView doc={doc} lang="en" />
```

- [ ] **Step 3:** Create `src/pages/[lang]/legal/[...slug].astro`:

```astro
---
import { getCollection } from "astro:content"
import LegalView from "@components/articles/LegalView.astro"
import { filterByLocale, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export async function getStaticPaths() {
  const all = await getCollection("legal")
  return TRANSLATED_LOCALES.flatMap((lang) =>
    filterByLocale(all, lang).map((doc) => ({
      params: { lang, slug: doc.data.slug },
      props: doc,
    }))
  )
}

const doc = Astro.props
const lang = Astro.params.lang as Locale
---
<LegalView doc={doc} lang={lang} />
```

- [ ] **Step 4:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds; `/legal/terms` and `/legal/privacy` unchanged; no `/es/legal/*` pages generated yet (empty `getStaticPaths` result), which is correct.
- [ ] **Step 5:** Commit.

```bash
git add src/components/articles/LegalView.astro src/pages/legal/[...slug].astro "src/pages/[lang]/legal/[...slug].astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Add legal pages routing shell for future locales"
```

---

## Task 17: Split the search page

**Files:**
- Modify: `src/pages/search/index.astro`
- Create: `src/pages/[lang]/search/index.astro`

- [ ] **Step 1:** Replace `src/pages/search/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Search from "@components/Search"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const posts = filterByLocale(await getCollection("blog"), "en")
const projects = filterByLocale(await getCollection("projects"), "en")
const courses = filterByLocale(await getCollection("courses"), "en")

const data = [...posts, ...projects, ...courses]
const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/search", locale) }))
---

<PageLayout title={strings.pages.search.title} description={strings.pages.search.description} lang="en" alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.search.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Search client:load data={data} locale="en" />
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 2:** Create `src/pages/[lang]/search/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Search from "@components/Search"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale
const posts = filterByLocale(await getCollection("blog"), lang)
const projects = filterByLocale(await getCollection("projects"), lang)
const courses = filterByLocale(await getCollection("courses"), lang)

const data = [...posts, ...projects, ...courses]
const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/search", locale) }))
---

<PageLayout title={strings.pages.search.title} description={strings.pages.search.description} lang={lang} alternates={alternates}>
  <TopLayout>
    <div class="animate page-heading">
      {strings.pages.search.title}
    </div>
  </TopLayout>
  <BottomLayout>
    <div class="animate">
      <Search client:load data={data} locale={lang} />
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 3:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds.
- [ ] **Step 4:** Commit.

```bash
git add src/pages/search/index.astro "src/pages/[lang]/search/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split search page into English and [lang] routes"
```

---

## Task 18: Split the series page

**Files:**
- Modify: `src/pages/series/index.astro`
- Create: `src/pages/[lang]/series/index.astro`

- [ ] **Step 1:** Replace `src/pages/series/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Container from "@components/Container.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const allPosts = filterByLocale(await getCollection("blog"), "en")
  .filter(p => p.data.series)
  .sort((a, b) => (a.data.seriesPart ?? 0) - (b.data.seriesPart ?? 0))

const seriesMap = allPosts.reduce((acc, post) => {
  const name = post.data.series!
  if (!acc[name]) acc[name] = []
  acc[name].push(post)
  return acc
}, {} as Record<string, typeof allPosts>)

const seriesList = Object.entries(seriesMap).sort(([a], [b]) => a.localeCompare(b))
const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/series", locale) }))
---

<PageLayout title={strings.series.metaTitle} description={strings.series.metaDescription} lang="en" alternates={alternates}>
  <TopLayout>
    <div class="animate">
      <Container size="md">
        <div class="space-y-1">
          <h1 class="text-2xl font-semibold text-black dark:text-white">{strings.series.heading}</h1>
          <p class="text-black/60 dark:text-white/60">
            {strings.series.subtitle}
          </p>
        </div>
      </Container>
    </div>
  </TopLayout>

  <BottomLayout>
    <div class="animate">
      <Container size="md">
        <div class="space-y-10">
          {seriesList.map(([name, posts]) => (
            <div>
              <h2 class="text-base font-semibold text-black dark:text-white mb-4">
                {name}
                <span class="ml-2 text-xs font-normal text-black/40 dark:text-white/40 uppercase tracking-widest">
                  {strings.series.partsCount(posts.length)}
                </span>
              </h2>
              <ol class="space-y-3">
                {posts.map(post => (
                  <li class="flex items-start gap-3">
                    <span class="shrink-0 mt-0.5 w-5 h-5 flex items-center justify-center rounded-full text-xs font-medium border border-black/20 dark:border-white/20 text-black/40 dark:text-white/40">
                      {post.data.seriesPart}
                    </span>
                    <a
                      href={localizePath(`/blog/${post.data.slug}`, "en")}
                      class="group flex-1 p-3 border border-black/10 dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 blend"
                    >
                      <div class="text-sm font-medium text-black dark:text-white group-hover:text-black dark:group-hover:text-white blend">
                        {post.data.title}
                      </div>
                      <div class="text-xs text-black/50 dark:text-white/50 mt-1 line-clamp-1">
                        {post.data.summary}
                      </div>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Container>
    </div>
  </BottomLayout>
</PageLayout>
```

Note: the series name itself (`name`, e.g. "Clean Architecture Series") is article content, not UI chrome — it keeps whatever language it was authored in until a series' member articles are translated (Phase 2 content work), not something this infra task localizes.

- [ ] **Step 2:** Create `src/pages/[lang]/series/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import PageLayout from "@layouts/PageLayout.astro"
import TopLayout from "@layouts/TopLayout.astro"
import BottomLayout from "@layouts/BottomLayout.astro"
import Container from "@components/Container.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale
const allPosts = filterByLocale(await getCollection("blog"), lang)
  .filter(p => p.data.series)
  .sort((a, b) => (a.data.seriesPart ?? 0) - (b.data.seriesPart ?? 0))

const seriesMap = allPosts.reduce((acc, post) => {
  const name = post.data.series!
  if (!acc[name]) acc[name] = []
  acc[name].push(post)
  return acc
}, {} as Record<string, typeof allPosts>)

const seriesList = Object.entries(seriesMap).sort(([a], [b]) => a.localeCompare(b))
const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/series", locale) }))
---

<PageLayout title={strings.series.metaTitle} description={strings.series.metaDescription} lang={lang} alternates={alternates}>
  <TopLayout>
    <div class="animate">
      <Container size="md">
        <div class="space-y-1">
          <h1 class="text-2xl font-semibold text-black dark:text-white">{strings.series.heading}</h1>
          <p class="text-black/60 dark:text-white/60">
            {strings.series.subtitle}
          </p>
        </div>
      </Container>
    </div>
  </TopLayout>

  <BottomLayout>
    <div class="animate">
      <Container size="md">
        <div class="space-y-10">
          {seriesList.map(([name, posts]) => (
            <div>
              <h2 class="text-base font-semibold text-black dark:text-white mb-4">
                {name}
                <span class="ml-2 text-xs font-normal text-black/40 dark:text-white/40 uppercase tracking-widest">
                  {strings.series.partsCount(posts.length)}
                </span>
              </h2>
              <ol class="space-y-3">
                {posts.map(post => (
                  <li class="flex items-start gap-3">
                    <span class="shrink-0 mt-0.5 w-5 h-5 flex items-center justify-center rounded-full text-xs font-medium border border-black/20 dark:border-white/20 text-black/40 dark:text-white/40">
                      {post.data.seriesPart}
                    </span>
                    <a
                      href={localizePath(`/blog/${post.data.slug}`, lang)}
                      class="group flex-1 p-3 border border-black/10 dark:border-white/15 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 blend"
                    >
                      <div class="text-sm font-medium text-black dark:text-white group-hover:text-black dark:group-hover:text-white blend">
                        {post.data.title}
                      </div>
                      <div class="text-xs text-black/50 dark:text-white/50 mt-1 line-clamp-1">
                        {post.data.summary}
                      </div>
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Container>
    </div>
  </BottomLayout>
</PageLayout>
```

- [ ] **Step 3:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds.
- [ ] **Step 4:** Commit.

```bash
git add src/pages/series/index.astro "src/pages/[lang]/series/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split series page into English and [lang] routes"
```

---

## Task 19: Split the home page

**Files:**
- Modify: `src/pages/index.astro`
- Create: `src/pages/[lang]/index.astro`

- [ ] **Step 1:** Replace `src/pages/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import { Image } from "astro:assets"
import PageLayout from "@layouts/PageLayout.astro"
import coffeeTimerScreenshot from "../content/projects/project-16/screenshot.png"
import ArrowCard from "@components/ArrowCard"
import StackCard from "@components/StackCard.astro"
import { SITE, SOCIALS } from "@consts"
import TwinklingStars from "@components/TwinklingStars.astro"
import MeteorShower from "@components/MeteorShower.astro"
import Rocket from "@components/Rocket.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES } from "@lib/i18n"

const posts = filterByLocale(await getCollection("blog"), "en")
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())
  .slice(0,3)

const projects = filterByLocale(await getCollection("projects"), "en")
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())
  .slice(0,3)

const strings = getUiStrings("en")
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/", locale) }))

const personSchema = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: SITE.AUTHOR,
  url: Astro.site?.href,
  jobTitle: "Senior Software Engineer",
  sameAs: SOCIALS
    .filter(social => social.HREF.startsWith("http"))
    .map(social => social.HREF),
}

const stack = [
  { text: "Astro", icon: "astro", href: "https://astro.build" },
  { text: "Javascript", icon: "javascript", href: "https://www.javascript.com" },
  { text: "Typescript", icon: "typescript", href: "https://www.typescriptlang.org" },
  { text: "Tailwind", icon: "tailwind", href: "https://tailwindcss.com" },
]
---

<PageLayout title={SITE.TITLE} description={SITE.DESCRIPTION} structuredData={personSchema} lang="en" alternates={alternates}>

  <!-- Light Mode: Particles -->
  <div class='absolute inset-0 block dark:hidden'>
    <div id='particles1' class='fixed inset-0'></div>
    <div id='particles2' class='fixed inset-0'></div>
    <div id='particles3' class='fixed inset-0'></div>
  </div>

  <!-- Dark Theme: Stars -->
  <div class='absolute inset-0 bg-black hidden dark:block'>
    <div id='stars1' class='fixed inset-0'></div>
    <div id='stars2' class='fixed inset-0'></div>
    <div id='stars3' class='fixed inset-0'></div>
  </div>

  <!-- Dark Theme: Twinkling Stars / Metors -->
  <div id="galaxy" class="fixed inset-0">
    <div class="hidden dark:block">
      <TwinklingStars/>
      <MeteorShower/>
      <Rocket/>
    </div>
  </div>

  <script is:inline src="/js/bg.js"></script>

  <!-- HERO -->
  <section class="relative h-screen w-full">
    <div id="planetcont" class='animate absolute inset-0 top-1/4 overflow-hidden'>
      <div id="crescent" class='absolute top-0 left-1/2 -translate-x-1/2 w-[250vw] min-h-[100vh] aspect-square rounded-full p-[1px] bg-gradient-to-b from-black/25 dark:from-white/75 from-0% to-transparent to-5%'>
        <div id="planet" class='w-full h-full bg-white dark:bg-black rounded-full p-[1px] overflow-hidden flex justify-center'>
          <div id="blur" class='w-full h-20 rounded-full bg-neutral-900/25 dark:bg-white/25 blur-3xl'/>
        </div>
      </div>
    </div>
    <div class="animate absolute h-full w-full flex items-center justify-center">
      <div class='relative w-full h-full flex items-center justify-center'>
        <div class='p-5 text-center'>
          <p class='animated text-lg md:text-xl lg:text-2xl font-semibold opacity-75'>
            {strings.home.greeting}
          </p>
          <p class='animated text-2xl md:text-3xl lg:text-4xl font-bold uppercase text-black dark:text-white'>
            Adrian Bailador Panero
          </p>
          <p class='animated text-sm md:text-base lg:text-lg opacity-75'>
            {strings.home.tagline}
          </p>
          <div id="ctaButtons" class='animated flex flex-wrap gap-4 justify-center mt-5'>
            <a href={localizePath("/blog", "en")} class='py-2 px-4 rounded truncate text-xs md:text-sm lg:text-base bg-black dark:bg-white text-white dark:text-black hover:opacity-75 blend'>
              {strings.home.readBlog}
            </a>
            <a href={localizePath("/projects", "en")} class='py-2 px-4 truncate rounded text-xs md:text-sm lg:text-base border border-black/25 dark:border-white/25 hover:bg-black/5 hover:dark:bg-white/15 blend'>
              {strings.home.viewProjects}
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>

  <div class="relative bg-white dark:bg-black">
    <div class="mx-auto max-w-screen-sm p-5 space-y-24 pb-16">

      <!-- About Section -->
      <section class="animate">
        <article>
          {strings.home.about[0]}
          <br />
          <br />
          {strings.home.about[1]}
          <br />
          <br />
          {strings.home.about[2]}
        </article>
      </section>

      <!-- The Coffee Timer Banner -->
      <section class="animate">
        <a href="https://thecoffeetimer.com/" target="_blank" rel="noopener" class="group block rounded-lg border border-black/15 dark:border-white/20 overflow-hidden hover:bg-black/5 hover:dark:bg-white/10 transition-colors duration-300 ease-in-out">
          <Image src={coffeeTimerScreenshot} alt="The Coffee Timer — a Pomodoro-style focus timer with task tracking and a productivity calendar" class="w-full aspect-[1523/784] object-cover object-top" />
          <div class="p-4 flex items-center gap-3">
            <div class="w-full group-hover:text-black group-hover:dark:text-white blend">
              <div class="text-sm uppercase">
                {strings.home.appPromoLabel}
              </div>
              <div class="font-semibold mt-1 text-black dark:text-white">
                {strings.home.appPromoTitle}
              </div>
              <div class="text-sm line-clamp-2">
                {strings.home.appPromoDescription}
              </div>
            </div>
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white shrink-0">
              <line x1="5" y1="12" x2="19" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-4 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
              <polyline points="12 5 19 12 12 19" class="translate-x-0 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
            </svg>
          </div>
        </a>
      </section>

      <!-- Blog Preview Section -->
      <section class="animate">
        <div class="space-y-4">
          <div class="flex justify-between">
            <p class="font-semibold text-black dark:text-white">
              {strings.home.recentPosts}
            </p>
            <a href={localizePath("/blog", "en")} class="w-fit col-span-3 group flex gap-1 items-center underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                {strings.home.allPosts}
              </span>
            </a>
          </div>
          <ul class="space-y-4">
            {posts.map((post) => (
              <li>
                <ArrowCard entry={post} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <!-- Tech Stack Section -->
      <section class="animate">
        <div class="space-y-4">
          <p class="font-semibold text-black dark:text-white">
            {strings.home.builtWith}
          </p>
          <div class="flex flex-wrap items-center gap-2 mt-5">
            {stack.map(item => (
              <StackCard 
                text={item.text}
                icon={item.icon}
                href={item.href}
              />
            ))}
          </div>
          <div>
            {strings.home.reactivityCredit}
            <a href="https://www.solidjs.com/" target="_blank" class="w-fit group underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                SolidJS
              </span>
            </a>
          </div>
        </div>
      </section>

      <!-- Project Preview Section -->
      <section class="animate">
        <div class="space-y-4">
          <div class="flex justify-between">
            <p class="font-semibold text-black dark:text-white">
              {strings.home.recentProjects}
            </p>
            <a href={localizePath("/projects", "en")} class="w-fit col-span-3 group flex gap-1 items-center underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                {strings.home.allProjects}
              </span>
            </a>
          </div>
          <ul class="space-y-4">
            {projects.map((project) => (
              <li>
                <ArrowCard entry={project} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <!-- Contact Section -->

    </div>
  </div>
</PageLayout>
```

- [ ] **Step 2:** Create `src/pages/[lang]/index.astro`. Note the relative import of `coffeeTimerScreenshot` goes up two directories from here, not one, since this file lives one level deeper than `src/pages/index.astro`:

```astro
---
import { getCollection } from "astro:content"
import { Image } from "astro:assets"
import PageLayout from "@layouts/PageLayout.astro"
import coffeeTimerScreenshot from "../../content/projects/project-16/screenshot.png"
import ArrowCard from "@components/ArrowCard"
import StackCard from "@components/StackCard.astro"
import { SITE, SOCIALS } from "@consts"
import TwinklingStars from "@components/TwinklingStars.astro"
import MeteorShower from "@components/MeteorShower.astro"
import Rocket from "@components/Rocket.astro"
import { getUiStrings } from "@i18n/ui"
import { filterByLocale, localizePath, LOCALES, type Locale } from "@lib/i18n"

const TRANSLATED_LOCALES = ["es", "fr", "de"] as const

export function getStaticPaths() {
  return TRANSLATED_LOCALES.map((lang) => ({ params: { lang } }))
}

const lang = Astro.params.lang as Locale

const posts = filterByLocale(await getCollection("blog"), lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())
  .slice(0,3)

const projects = filterByLocale(await getCollection("projects"), lang)
  .sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())
  .slice(0,3)

const strings = getUiStrings(lang)
const alternates = LOCALES.map((locale) => ({ locale, href: localizePath("/", locale) }))

const personSchema = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: SITE.AUTHOR,
  url: Astro.site?.href,
  jobTitle: "Senior Software Engineer",
  sameAs: SOCIALS
    .filter(social => social.HREF.startsWith("http"))
    .map(social => social.HREF),
}

const stack = [
  { text: "Astro", icon: "astro", href: "https://astro.build" },
  { text: "Javascript", icon: "javascript", href: "https://www.javascript.com" },
  { text: "Typescript", icon: "typescript", href: "https://www.typescriptlang.org" },
  { text: "Tailwind", icon: "tailwind", href: "https://tailwindcss.com" },
]
---

<PageLayout title={SITE.TITLE} description={SITE.DESCRIPTION} structuredData={personSchema} lang={lang} alternates={alternates}>

  <!-- Light Mode: Particles -->
  <div class='absolute inset-0 block dark:hidden'>
    <div id='particles1' class='fixed inset-0'></div>
    <div id='particles2' class='fixed inset-0'></div>
    <div id='particles3' class='fixed inset-0'></div>
  </div>

  <!-- Dark Theme: Stars -->
  <div class='absolute inset-0 bg-black hidden dark:block'>
    <div id='stars1' class='fixed inset-0'></div>
    <div id='stars2' class='fixed inset-0'></div>
    <div id='stars3' class='fixed inset-0'></div>
  </div>

  <!-- Dark Theme: Twinkling Stars / Metors -->
  <div id="galaxy" class="fixed inset-0">
    <div class="hidden dark:block">
      <TwinklingStars/>
      <MeteorShower/>
      <Rocket/>
    </div>
  </div>

  <script is:inline src="/js/bg.js"></script>

  <!-- HERO -->
  <section class="relative h-screen w-full">
    <div id="planetcont" class='animate absolute inset-0 top-1/4 overflow-hidden'>
      <div id="crescent" class='absolute top-0 left-1/2 -translate-x-1/2 w-[250vw] min-h-[100vh] aspect-square rounded-full p-[1px] bg-gradient-to-b from-black/25 dark:from-white/75 from-0% to-transparent to-5%'>
        <div id="planet" class='w-full h-full bg-white dark:bg-black rounded-full p-[1px] overflow-hidden flex justify-center'>
          <div id="blur" class='w-full h-20 rounded-full bg-neutral-900/25 dark:bg-white/25 blur-3xl'/>
        </div>
      </div>
    </div>
    <div class="animate absolute h-full w-full flex items-center justify-center">
      <div class='relative w-full h-full flex items-center justify-center'>
        <div class='p-5 text-center'>
          <p class='animated text-lg md:text-xl lg:text-2xl font-semibold opacity-75'>
            {strings.home.greeting}
          </p>
          <p class='animated text-2xl md:text-3xl lg:text-4xl font-bold uppercase text-black dark:text-white'>
            Adrian Bailador Panero
          </p>
          <p class='animated text-sm md:text-base lg:text-lg opacity-75'>
            {strings.home.tagline}
          </p>
          <div id="ctaButtons" class='animated flex flex-wrap gap-4 justify-center mt-5'>
            <a href={localizePath("/blog", lang)} class='py-2 px-4 rounded truncate text-xs md:text-sm lg:text-base bg-black dark:bg-white text-white dark:text-black hover:opacity-75 blend'>
              {strings.home.readBlog}
            </a>
            <a href={localizePath("/projects", lang)} class='py-2 px-4 truncate rounded text-xs md:text-sm lg:text-base border border-black/25 dark:border-white/25 hover:bg-black/5 hover:dark:bg-white/15 blend'>
              {strings.home.viewProjects}
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>

  <div class="relative bg-white dark:bg-black">
    <div class="mx-auto max-w-screen-sm p-5 space-y-24 pb-16">

      <!-- About Section -->
      <section class="animate">
        <article>
          {strings.home.about[0]}
          <br />
          <br />
          {strings.home.about[1]}
          <br />
          <br />
          {strings.home.about[2]}
        </article>
      </section>

      <!-- The Coffee Timer Banner -->
      <section class="animate">
        <a href="https://thecoffeetimer.com/" target="_blank" rel="noopener" class="group block rounded-lg border border-black/15 dark:border-white/20 overflow-hidden hover:bg-black/5 hover:dark:bg-white/10 transition-colors duration-300 ease-in-out">
          <Image src={coffeeTimerScreenshot} alt="The Coffee Timer — a Pomodoro-style focus timer with task tracking and a productivity calendar" class="w-full aspect-[1523/784] object-cover object-top" />
          <div class="p-4 flex items-center gap-3">
            <div class="w-full group-hover:text-black group-hover:dark:text-white blend">
              <div class="text-sm uppercase">
                {strings.home.appPromoLabel}
              </div>
              <div class="font-semibold mt-1 text-black dark:text-white">
                {strings.home.appPromoTitle}
              </div>
              <div class="text-sm line-clamp-2">
                {strings.home.appPromoDescription}
              </div>
            </div>
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="stroke-current group-hover:stroke-black group-hover:dark:stroke-white shrink-0">
              <line x1="5" y1="12" x2="19" y2="12" class="scale-x-0 group-hover:scale-x-100 translate-x-4 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
              <polyline points="12 5 19 12 12 19" class="translate-x-0 group-hover:translate-x-1 transition-all duration-300 ease-in-out" />
            </svg>
          </div>
        </a>
      </section>

      <!-- Blog Preview Section -->
      <section class="animate">
        <div class="space-y-4">
          <div class="flex justify-between">
            <p class="font-semibold text-black dark:text-white">
              {strings.home.recentPosts}
            </p>
            <a href={localizePath("/blog", lang)} class="w-fit col-span-3 group flex gap-1 items-center underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                {strings.home.allPosts}
              </span>
            </a>
          </div>
          <ul class="space-y-4">
            {posts.map((post) => (
              <li>
                <ArrowCard entry={post} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <!-- Tech Stack Section -->
      <section class="animate">
        <div class="space-y-4">
          <p class="font-semibold text-black dark:text-white">
            {strings.home.builtWith}
          </p>
          <div class="flex flex-wrap items-center gap-2 mt-5">
            {stack.map(item => (
              <StackCard 
                text={item.text}
                icon={item.icon}
                href={item.href}
              />
            ))}
          </div>
          <div>
            {strings.home.reactivityCredit}
            <a href="https://www.solidjs.com/" target="_blank" class="w-fit group underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                SolidJS
              </span>
            </a>
          </div>
        </div>
      </section>

      <!-- Project Preview Section -->
      <section class="animate">
        <div class="space-y-4">
          <div class="flex justify-between">
            <p class="font-semibold text-black dark:text-white">
              {strings.home.recentProjects}
            </p>
            <a href={localizePath("/projects", lang)} class="w-fit col-span-3 group flex gap-1 items-center underline decoration-[.5px] decoration-black/25 dark:decoration-white/50 hover:decoration-black dark:hover:decoration-white text-black dark:text-white underline-offset-2 blend">
              <span class="text-black/75 dark:text-white/75 group-hover:text-black group-hover:dark:text-white blend">
                {strings.home.allProjects}
              </span>
            </a>
          </div>
          <ul class="space-y-4">
            {projects.map((project) => (
              <li>
                <ArrowCard entry={project} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <!-- Contact Section -->

    </div>
  </div>
</PageLayout>
```

- [ ] **Step 3:** Run `pnpm astro check && pnpm astro build`. Expected: succeeds; English home page unchanged; `/es`, `/fr`, `/de` now exist.
- [ ] **Step 4:** Run `pnpm dev`, open `/`, `/es`, `/fr`, `/de` and spot-check the hero/about/section text renders in the right language.
- [ ] **Step 5:** Commit.

```bash
git add src/pages/index.astro "src/pages/[lang]/index.astro"
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Split home page into English and [lang] routes"
```

---

## Task 20: Keep RSS and the posts.json feed English-only

`rss.xml.ts` and `posts.json.ts` are machine-consumed feeds (RSS readers, the `/posts.json` endpoint), not something a human picks a language for via the site's switcher. Mixing four languages into one feed, or trying to pick "the right" locale for a feed with no request-time language signal, adds complexity with no real benefit — so both stay English-only by deliberate decision, same scope as `AppPromo`/`Newsletter`/`Comments`. They do, however, need fixing: `item.id` now contains a `/es` suffix for translated entries, which would have produced a broken link if these weren't filtered to English. Using `filterByLocale` (Task 2) fixes that and conveniently also replaces the old separate `!item.data.draft` filters, since `filterByLocale` already excludes drafts.

**Files:**
- Modify: `src/pages/rss.xml.ts`
- Modify: `src/pages/posts.json.ts`

- [ ] **Step 1:** Replace `src/pages/rss.xml.ts`:

```ts
import rss from "@astrojs/rss"
import { getCollection } from "astro:content"
import { SITE } from "@consts"
import { filterByLocale } from "@lib/i18n"

type Context = {
  site: string
}

export async function GET(context: Context) {
  const posts = filterByLocale(await getCollection("blog"), "en")
  const projects = filterByLocale(await getCollection("projects"), "en")
  const courses = filterByLocale(await getCollection("courses"), "en")

  const items = [...posts, ...projects, ...courses]

  items.sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime())

  return rss({
    title: SITE.TITLE,
    description: SITE.DESCRIPTION,
    site: context.site,
    items: items.map((item) => ({
      title: item.data.title,
      description: item.data.summary,
      pubDate: item.data.date,
      link: `/${item.collection}/${item.data.slug}/`,
    })),
  })
}
```

- [ ] **Step 2:** Replace `src/pages/posts.json.ts`:

```ts
import type { APIRoute } from "astro"
import { getCollection } from "astro:content"
import { filterByLocale } from "@lib/i18n"

export const GET: APIRoute = async () => {
  const posts = filterByLocale(await getCollection("blog"), "en")
  const projects = filterByLocale(await getCollection("projects"), "en")
  const courses = filterByLocale(await getCollection("courses"), "en")

  const items = [
    ...posts.map(p => ({
      titulo: p.data.title,
      resumen: p.data.summary,
      url: `/blog/${p.data.slug.toLowerCase()}`,
    })),
    ...projects.map(p => ({
      titulo: p.data.title,
      resumen: p.data.summary,
      url: `/projects/${p.data.slug.toLowerCase()}`,
    })),
    ...courses.map(p => ({
      titulo: p.data.title,
      resumen: p.data.summary,
      url: `/courses/${p.data.slug.toLowerCase()}`,
    })),
  ].sort((a, b) => a.titulo.localeCompare(b.titulo))

  return new Response(JSON.stringify(items, null, 2), {
    headers: { "Content-Type": "application/json" },
  })
}
```

- [ ] **Step 3:** Run `pnpm astro build`, then check the generated `dist/rss.xml` and `dist/posts.json` contain the same items as before the i18n work (same count, same links, no `/es`/`/fr`/`/de` entries and no `/slug/es` malformed links).
- [ ] **Step 4:** Commit.

```bash
git add src/pages/rss.xml.ts src/pages/posts.json.ts
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Keep RSS and posts.json feeds English-only and slug-correct"
```

---

## Task 21: Translate the two pilot entries

This is content work, not logic — unlike every prior task, there's no single correct byte sequence to pre-write here. The procedure below is exact about the mechanical part (file naming, frontmatter shape, what must stay identical) and defers the actual translation text to whoever executes this task, with explicit quality bar and a required read-the-source-first step so nothing is invented.

**Files:**
- Create: `src/content/blog/78-netconf-2026-recap-dotnet-11/index.es.md`, `index.fr.md`, `index.de.md`
- Create: `src/content/courses/01-software-architecture-fundamentals/index.es.md`, `index.fr.md`, `index.de.md`

- [ ] **Step 1:** Read the full source file `src/content/blog/78-netconf-2026-recap-dotnet-11/index.md` (frontmatter and body).
- [ ] **Step 2:** For each of `es`, `fr`, `de`, create `index.<locale>.md` in the same folder. Frontmatter rules (this part is exact, not a judgment call):
  - `title`, `summary`: translated.
  - `pubDate`/`date`, `tags`, `categories`, `series`, `seriesPart`, `heroImage`: copied byte-for-byte from the English file — these are not language-dependent (the `generateId`/`lang`/`slug` fields from Task 3 are derived automatically; never add `lang`/`slug` by hand in the frontmatter).
  - `author`: unchanged.
- [ ] **Step 3:** Translate the body. Do not do a literal/mechanical translation — read it, understand the point being made, and write the equivalent in natural, idiomatic Spanish/French/German a native tech writer would use, the same bar already applied to this project's own prose (see `humanizador` skill guidance already used elsewhere in this project: no stiff, over-formal phrasing; keep code blocks, inline code, and any external links/URLs unchanged). Section headings get translated like any other text; code blocks and literal command/CLI output do not.
- [ ] **Step 4:** Repeat Steps 1–3 for `src/content/courses/01-software-architecture-fundamentals/index.md`. This file has two differences from the blog post:
  - The `lessons` frontmatter array (one entry per lesson, each with a `title` and optional `repoUrl`) must have its `title` fields translated too — `repoUrl` stays unchanged (repos aren't translated).
  - The body currently contains **two** lesson sections (`## 01. ...` and `## 02. ...`). Translate both in the same file — this project has one file per course covering every lesson (see `docs/superpowers/specs/2026-12-04-i18n-translations-design.md`), so a half-translated course page (one lesson in the target language, one still in English) would look broken. Keep all code blocks (C#, bash, etc.) unchanged.
- [ ] **Step 5:** Run `pnpm astro check`. Expected: no schema errors (confirms the frontmatter shape matches what `content.config.ts` expects).
- [ ] **Step 6:** Run `pnpm astro build`. Expected: succeeds, and the build output now includes `/es/blog/78-netconf-2026-recap-dotnet-11/`, `/fr/blog/78-netconf-2026-recap-dotnet-11/`, `/de/blog/78-netconf-2026-recap-dotnet-11/`, and the equivalent three course pages.
- [ ] **Step 7:** Run `pnpm dev` and manually review all three languages of both pieces of content in the browser: correct text, working language switcher (all 4 languages now active, none greyed out, for these two pieces specifically), working hreflang (view source, check the `<link rel="alternate">` tags in `<head>`), and that `/es/blog`, `/fr/blog`, `/de/blog` and `/es/courses`, `/fr/courses`, `/de/courses` now list the translated entry instead of showing empty.
- [ ] **Step 8:** Commit.

```bash
git add src/content/blog/78-netconf-2026-recap-dotnet-11/index.es.md src/content/blog/78-netconf-2026-recap-dotnet-11/index.fr.md src/content/blog/78-netconf-2026-recap-dotnet-11/index.de.md src/content/courses/01-software-architecture-fundamentals/index.es.md src/content/courses/01-software-architecture-fundamentals/index.fr.md src/content/courses/01-software-architecture-fundamentals/index.de.md
git -c user.name="Adrian Bailador" -c user.email="abailador.dev@gmail.com" commit -m "Translate pilot blog post and course into es/fr/de"
```

---

## Task 22: Final validation

**Files:** none (verification only)

- [ ] **Step 1:** Run the full check sequence from a clean state:

```bash
pnpm install
pnpm test
pnpm astro check
pnpm astro build
```

Expected: Vitest all green, zero type errors, build succeeds. Compare the build's page count against the Task 3 baseline — it should be the original count plus: 4 new `[lang]` listing pages × 4 (home/blog/projects/courses/search/series — 6 pages × 3 locales = 18) plus 2 new pilot articles × 3 locales (6) plus their own alternate-locale listing entries (already counted). The exact number matters less than: no English page disappeared or changed URL, and the new pages are exactly the ones Tasks 13–21 describe — eyeball the `astro build` output listing for anything unexpected.

- [ ] **Step 2:** Run `pnpm dev` and manually click through: English home/blog/projects/courses/search/series pages (must look and behave identically to before this branch existed), the language switcher on an untranslated article (ES/FR/DE greyed out), the language switcher on the pilot blog post and pilot course lesson (all four active and linking correctly both ways), and `/es`, `/fr`, `/de` home pages.
- [ ] **Step 3:** Performance comparison, per the design spec's performance section: run a Lighthouse pass (Chrome DevTools → Lighthouse, or `npx lighthouse http://localhost:4321/blog/78-netconf-2026-recap-dotnet-11 --view` against `pnpm preview`) on the English pilot post and compare Performance/CLS/LCP scores against the same metrics on `/es/blog/78-netconf-2026-recap-dotnet-11`. Expected: scores within noise of each other (same templates/assets, only text differs) — if the Spanish page is meaningfully worse, investigate before calling Phase 1 done rather than assuming Task 21's content is the cause.
- [ ] **Step 4:** Report results to the user and stop. Do not push to `origin` or merge to `main` — that happens only on the user's explicit go-ahead, per the approved design spec.


