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
