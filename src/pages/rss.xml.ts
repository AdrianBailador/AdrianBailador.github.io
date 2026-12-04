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
