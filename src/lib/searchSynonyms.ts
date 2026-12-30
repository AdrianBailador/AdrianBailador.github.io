// Groups of interchangeable terms for the blog's tag filter and search box.
// Each group lists every spelling/synonym (English, Spanish, casing, aliases)
// that should be treated as the same concept when matching a free-text query
// against post titles, summaries and tags.
const SYNONYM_GROUPS: string[][] = [
  ["dotnet", ".net", "net", "dotnet10", "dotnet 10", "dotnet-10", "dotnet11", "dotnet-11", ".net core", "net core"],
  ["csharp", "c#", "csharp-15", "csharp15", "c# 15"],
  ["aspnetcore", "asp.net core", "asp.net", "aspnet"],
  ["ai", "ia", "llm", "llms", "inteligencia artificial", "artificial intelligence", "agents", "agentes", "openai", "anthropic", "claude", "machine learning", "ml"],
  ["security", "seguridad", "authorization", "authentication", "autenticacion", "autorizacion", "encryption", "cifrado", "owasp", "vulnerability", "vulnerabilidad"],
  ["architecture", "arquitectura", "clean architecture", "design patterns", "patrones", "patterns", "ddd", "domain-driven design", "cqrs", "mvvm", "mvc", "hexagonal", "onion"],
  ["performance", "rendimiento", "optimization", "optimizacion", "scalability", "escalabilidad", "concurrency", "concurrencia", "memory", "memoria", "async", "asincronia"],
  ["testing", "pruebas", "tdd", "unit tests", "tests", "test"],
  ["database", "base de datos", "bd", "sql", "sqlite", "entity framework", "ef core", "efcore", "redis", "mongodb", "mongo"],
  ["devops", "azure", "kubernetes", "k8s", "docker", "ci/cd", "cicd", "cloud"],
  ["best practices", "best-practices", "buenas practicas", "clean code", "codigo limpio", "code quality"],
  ["api", "apis", "web api", "microservices", "microservicios"],
];

let lookup: Map<string, string[]> | null = null;

function buildLookup(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const group of SYNONYM_GROUPS) {
    for (const term of group) {
      map.set(term.toLowerCase(), group);
    }
  }
  return map;
}

/**
 * Expands a raw search query into itself plus every synonym of any
 * recognized term it contains. Used to make tag/text filters match
 * related wording (e.g. "seguridad" also matches posts tagged "security").
 */
export function expandQueryTerms(query: string): string[] {
  if (!lookup) lookup = buildLookup();

  const raw = query.toLowerCase().trim();
  if (!raw) return [];

  const expanded = new Set<string>([raw]);

  // Whole-query match (covers multi-word synonyms like "clean architecture").
  const wholeMatch = lookup.get(raw);
  if (wholeMatch) wholeMatch.forEach((t) => expanded.add(t));

  // Per-word match.
  for (const word of raw.split(/\s+/).filter(Boolean)) {
    const group = lookup.get(word);
    if (group) group.forEach((t) => expanded.add(t));
  }

  return Array.from(expanded);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Builds a boundary-aware matcher for a term so short words like "ai" or "ml"
// don't match as substrings of unrelated words like "contain" or "html".
// A term that itself starts/ends with a symbol (".net", "c#") only needs a
// boundary on the alphanumeric side.
function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegExp(term);
  const before = /^[a-z0-9]/i.test(term) ? "(?<![a-z0-9])" : "";
  const after = /[a-z0-9]$/i.test(term) ? "(?![a-z0-9])" : "";
  return new RegExp(`${before}${escaped}${after}`, "i");
}

const termRegexCache = new Map<string, RegExp>();

function getTermRegex(term: string): RegExp {
  let regex = termRegexCache.get(term);
  if (!regex) {
    regex = buildTermRegex(term);
    termRegexCache.set(term, regex);
  }
  return regex;
}

/** True if `haystack` contains the query or any of its known synonyms. */
export function matchesWithSynonyms(haystack: string, query: string): boolean {
  return expandQueryTerms(query).some((term) => getTermRegex(term).test(haystack));
}
