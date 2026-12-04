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

  it("handles a flat file with no parent folder (e.g. legal docs)", () => {
    const data: Record<string, unknown> = {}
    const id = generateLocalizedId({ entry: "terms.md", data })
    expect(id).toBe("terms")
    expect(data.lang).toBe("en")
    expect(data.slug).toBe("terms")
  })

  it("handles a translated flat file", () => {
    const data: Record<string, unknown> = {}
    const id = generateLocalizedId({ entry: "terms.es.md", data })
    expect(id).toBe("terms/es")
    expect(data.lang).toBe("es")
    expect(data.slug).toBe("terms")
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
