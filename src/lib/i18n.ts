export const LOCALES = ["en", "es", "fr", "de"] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = "en"

const FILENAME_PARTS = /^(.*?)(?:\.(es|fr|de))?\.mdx?$/

/**
 * Custom `generateId` for the content layer's glob() loader.
 * Handles both layouts used in this project: a folder with `index.md`
 * (`dir/index.md`, `dir/index.es.md`) and a flat file (`terms.md`,
 * `terms.es.md`, used by the `legal` collection). An `index` basename
 * collapses into its parent directory name, matching Astro's own
 * default slug convention; any other basename becomes the slug itself.
 * Either way, `data.lang` and `data.slug` are set on the entry's
 * frontmatter object so every consumer can group translations of the
 * same article without re-parsing the id.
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
  const dirPath = segments.join("/")
  const match = fileName.match(FILENAME_PARTS)
  const baseName = match?.[1] ?? fileName
  const lang: Locale = (match?.[2] as Locale | undefined) ?? DEFAULT_LOCALE

  const dirSlug = baseName === "index" ? dirPath : dirPath ? `${dirPath}/${baseName}` : baseName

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
