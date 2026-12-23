/**
 * Cloudflare Worker — Blog AI Assistant proxy
 *
 * Uses Cloudflare Workers AI (free, no external API key needed).
 * Requires `[ai] binding = "AI"` in wrangler.toml.
 *
 * Deploy:
 *   npx wrangler deploy
 */

const ALLOWED_ORIGINS = [
  "https://adrianbailador.github.io",
  "http://localhost:4321",
  "http://localhost:4322",
];

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(body, status, request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(request), "Content-Type": "application/json" },
  });
}

function truncate(text, maxLength) {
  if (!text || text.length <= maxLength) return text;
  return text.slice(0, maxLength - 1).trimEnd() + "…";
}

// Extra words injected into the match haystack so a query like "what
// courses do you offer?" can find the one course even though its title
// and summary never say the word "course".
function typeKeywords(url) {
  if (url.startsWith("/courses/")) return "course courses lesson lessons curriculum tutorial class";
  if (url.startsWith("/projects/")) return "project projects app demo repo repository side-project";
  return "post article blog";
}

function pickRelevantPosts(posts, query, limit) {
  const terms = query.toLowerCase().split(/\s+/).filter(t => t.length > 1);

  const scored = posts.map(p => {
    const haystack = `${p.titulo} ${p.resumen} ${typeKeywords(p.url)}`.toLowerCase();
    const score = terms.reduce((sum, term) => sum + (haystack.includes(term) ? 1 : 0), 0);
    return { post: p, score };
  });

  const matched = scored.filter(s => s.score > 0).sort((a, b) => b.score - a.score);

  // Vague or non-matching query: fall back to a sample of the catalog
  // instead of sending everything.
  const chosen = matched.length > 0 ? matched : scored;

  let picks = chosen.slice(0, limit).map(s => s.post);

  // With ~80 blog posts but only a handful of courses/projects, a query that
  // explicitly asks about one of those kinds can still lose the keyword-score
  // race to incidental substring matches elsewhere in the much bigger blog
  // catalog. Guarantee at least one matching item of the asked-about kind.
  const lowerQuery = query.toLowerCase();
  const ensureKind = (prefix, wordPattern) => {
    if (!wordPattern.test(lowerQuery)) return;
    if (picks.some(p => p.url.startsWith(prefix))) return;
    const candidate = posts.find(p => p.url.startsWith(prefix));
    if (candidate) picks = [candidate, ...picks].slice(0, limit);
  };
  ensureKind("/courses/", /\bcourses?\b/);
  ensureKind("/projects/", /\bprojects?\b/);

  return picks;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: getCorsHeaders(request) });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON" }, 400, request);
    }

    const { query, posts } = body;
    if (!query || !Array.isArray(posts)) {
      return json({ error: "Missing query or posts" }, 400, request);
    }

    // The full catalog grows with every new post/project and can blow past the
    // model's tokens-per-minute limit if sent whole on every request. Score
    // posts by simple keyword overlap with the query and only send the most
    // relevant ones (falling back to a slice of everything for vague queries).
    const relevantPosts = pickRelevantPosts(posts, query, 12);

    const typeOf = (url) =>
      url.startsWith("/courses/") ? "course" :
      url.startsWith("/projects/") ? "project" : "blog post";

    const prompt =
      `You are a helpful assistant for Adrián Bailador's .NET and C# developer website.\n` +
      `The site has three kinds of content: blog posts, courses, and side projects.\n` +
      `Recommend the most relevant items based on the user's query, whatever their kind.\n\n` +
      `Available content:\n` +
      relevantPosts.map(p => `- [${typeOf(p.url)}] "${p.titulo}": ${truncate(p.resumen, 160)} → https://adrianbailador.github.io${p.url}`).join("\n") +
      `\n\nUser query: "${query}"\n\n` +
      `Be concise and friendly. Include the full URL of the recommended item(s) as plain text (no markdown, no parentheses around URLs).`;

    try {
      const result = await env.AI.run("@cf/ibm-granite/granite-4.0-h-micro", {
        messages: [{ role: "user", content: prompt }],
        max_tokens: 512,
        temperature: 0.2,
      });

      const answer = result?.response ?? result?.choices?.[0]?.message?.content ?? "No response received.";
      return json({ answer }, 200, request);

    } catch (err) {
      return json({ error: "AI error: " + err.message }, 502, request);
    }
  },
};
