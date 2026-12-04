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
