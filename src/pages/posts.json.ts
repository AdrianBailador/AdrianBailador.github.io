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
