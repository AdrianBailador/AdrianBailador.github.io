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
