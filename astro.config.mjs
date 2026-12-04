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
