import type { CollectionEntry } from "astro:content"
import { createEffect, createSignal } from "solid-js"
import Fuse from "fuse.js"
import ArrowCard from "@components/ArrowCard"
import { DEFAULT_LOCALE, type Locale } from "@lib/i18n"
import { getUiStrings } from "@i18n/ui"
import { matchesWithSynonyms } from "@lib/searchSynonyms"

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
      // Synonym matches first (e.g. "seguridad" also matches posts tagged
      // "security", "ia" also matches "ai"/"llm"), using whole-word matching
      // so short synonyms don't match substrings of unrelated words.
      const synonymMatches = data.filter((entry) => {
        const haystack = `${entry.data.title} ${entry.data.summary ?? ""} ${entry.data.tags.join(" ")} ${entry.id}`
        return matchesWithSynonyms(haystack, query())
      })
      // Then fuzzy/typo-tolerant matches on the literal query (e.g. "architecure").
      // Skipped for very short queries (2-3 chars), where edit-distance fuzzy
      // matching is too permissive and surfaces unrelated results.
      const fuzzyMatches = query().trim().length >= 4 ? fuse.search(query()).map((result) => result.item) : []

      const seen = new Set<string>()
      const merged: Props["data"] = []
      for (const entry of [...synonymMatches, ...fuzzyMatches]) {
        if (!seen.has(entry.id)) {
          seen.add(entry.id)
          merged.push(entry)
        }
      }
      setResults(merged)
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
