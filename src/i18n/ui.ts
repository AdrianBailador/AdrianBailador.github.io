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
    language: string
    notTranslatedYet: string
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
    language: "Change language",
    notTranslatedYet: "Not translated yet",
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
    language: "Cambiar idioma",
    notTranslatedYet: "Todavía no traducido",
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
    language: "Changer de langue",
    notTranslatedYet: "Pas encore traduit",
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
    language: "Sprache ändern",
    notTranslatedYet: "Noch nicht übersetzt",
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
