---
title: "Comment j'ai résolu le rate limiting de Supabase en production"
summary: "Les appels directs à Supabase depuis le frontend de The Coffee Timer déclenchaient des erreurs 429 sous charge. Voici comment déplacer les opérations critiques vers un backend .NET, utiliser des RPC Supabase, un cache côté serveur et un cache TTL en localStorage a définitivement réglé le problème."
date: "2026-03-28"
tags: ["supabase", "dotnet", "csharp", "backend", "performance", "architecture", "frontend"]
---

![Comment j'ai résolu le rate limiting de Supabase en production – par Adrian Bailador Panero](supabase.png)

The Coffee Timer atteignait les limites de rate limiting de Supabase en production. Voici le problème exact, pourquoi il s'est produit, et la correction en quatre parties qui l'a résolu.

---

## Le problème : le frontend qui appelle Supabase directement

The Coffee Timer est une application web par abonnement. L'architecture d'origine était simple — le frontend appelait Supabase directement pour tout : authentification, vérification d'abonnement, feature flags et lecture de données. Cela fonctionnait bien en développement et au début de la production, avec une petite base d'utilisateurs.

Puis ça ne fonctionnait plus.

Sous charge réelle, le frontend effectuait plusieurs appels à Supabase par rendu de page. Un utilisateur connecté qui ouvrait l'application déclenchait :

1. Un appel pour récupérer le profil utilisateur
2. Un appel pour vérifier le statut d'abonnement
3. Un appel pour charger ses minuteurs enregistrés
4. Un appel pour récupérer les feature flags

Cela fait quatre requêtes Supabase pour un seul chargement de page. Multipliez cela par des utilisateurs concurrents qui rafraîchissent l'application, et vous atteignez vite le HTTP 429 — Too Many Requests.

```
POST https://[project].supabase.co/rest/v1/rpc/check_subscription
→ 429 Too Many Requests
Retry-After: 60
```

L'interface se figeait, les abonnements apparaissaient comme expirés, et les utilisateurs se retrouvaient privés de fonctionnalités qu'ils avaient payées. Pas génial.

---

## Comprendre les limites de rate limiting de Supabase

Les limites de rate limiting de Supabase s'appliquent à plusieurs niveaux. Celles qui comptent le plus pour ce problème sont :

- **Requêtes REST API par seconde** — par projet, tous clients confondus
- **Requêtes Auth par heure** — par IP et par utilisateur
- **Connexions Realtime** — abonnements concurrents

L'idée clé est que Supabase est conçu pour un usage modéré, côté serveur — pas pour agir comme une connexion directe à la base de données depuis des milliers d'onglets de navigateur. Quand vous appelez Supabase directement depuis le frontend, le navigateur de chaque utilisateur est un client distinct qui tape dans le même quota de limites.

La correction est architecturale : **le navigateur ne devrait jamais être celui qui parle à Supabase pour quoi que ce soit de critique.**

---

## Correction 1 — Déplacer les opérations critiques vers le backend .NET

Le changement le plus impactant a été de sortir les vérifications d'abonnement et les opérations d'écriture du frontend pour les placer derrière une API .NET. Le navigateur appelle désormais mon API, et l'API appelle Supabase avec une clé de niveau service. Une connexion serveur-à-serveur, pas des centaines de connexions navigateur-à-Supabase.

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly ILogger<SubscriptionService> _logger;

    public SubscriptionService(SupabaseClient supabase, ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        if (response is null)
            return SubscriptionStatus.Free;

        return response.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };
    }
}
```

Le point de terminaison de l'API que le frontend appelle :

```csharp
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class SubscriptionController : ControllerBase
{
    private readonly SubscriptionService _subscriptionService;

    public SubscriptionController(SubscriptionService subscriptionService)
    {
        _subscriptionService = subscriptionService;
    }

    [HttpGet("status")]
    public async Task<IActionResult> GetStatus()
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (userId is null) return Unauthorized();

        var status = await _subscriptionService.GetSubscriptionStatusAsync(userId);
        return Ok(new { status = status.ToString().ToLower() });
    }
}
```

Le frontend ne fait désormais qu'un seul appel à `GET /api/subscription/status`, qui renvoie une réponse propre. Supabase ne revoit plus jamais le navigateur pour les vérifications d'abonnement.

> **Une remarque sur le SDK .NET de Supabase :** le SDK officiel `supabase-csharp` fonctionne, mais il est moins activement maintenu que le client JavaScript, et son API de requêtes fluide a des cas limites connus autour des filtres complexes et de la désérialisation des RPC. Pour des backends en production, il peut être préférable de se replier sur un `HttpClient` brut face au point de terminaison REST de Supabase — c'est plus explicite, plus facile à déboguer, et pas sujet aux bugs au niveau du SDK. J'utilise le SDK pour les opérations CRUD simples, mais je passe à `HttpClient` pour tout ce qui implique des RPC ou des en-têtes personnalisés.

---

## Correction 2 — Utiliser les RPC Supabase pour les opérations groupées

Même avec le backend en place, il restait des cas où une seule opération devait lire et écrire sur plusieurs tables. Faire cela en appels séquentiels distincts depuis le backend génère toujours N requêtes vers Supabase.

La solution, ce sont les RPC Supabase — des fonctions PostgreSQL exposées comme un seul appel HTTP. Au lieu de trois lectures et une écriture, un seul appel de fonction gère toute l'opération de façon atomique.

```sql
-- Éditeur SQL de Supabase : création de la fonction
CREATE OR REPLACE FUNCTION get_user_dashboard(p_user_id UUID)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    result JSON;
BEGIN
    SELECT json_build_object(
        'subscription', (
            SELECT row_to_json(s)
            FROM subscriptions s
            WHERE s.user_id = p_user_id AND s.is_active = true
            LIMIT 1
        ),
        'timers', (
            SELECT json_agg(t)
            FROM timers t
            WHERE t.user_id = p_user_id
            ORDER BY t.updated_at DESC
            LIMIT 20
        ),
        'feature_flags', (
            SELECT json_agg(f)
            FROM feature_flags f
            WHERE f.user_id = p_user_id OR f.is_global = true
        )
    ) INTO result;

    RETURN result;
END;
$$;
```

Appeler la RPC depuis le backend .NET :

```csharp
public async Task<DashboardData> GetDashboardAsync(string userId)
{
    var response = await _supabase
        .Rpc("get_user_dashboard", new { p_user_id = userId });

    if (response.ResponseMessage?.IsSuccessStatusCode != true)
    {
        _logger.LogError("RPC get_user_dashboard failed for user {UserId}", userId);
        throw new InvalidOperationException("Failed to load dashboard data.");
    }

    return JsonSerializer.Deserialize<DashboardData>(response.Content!)
        ?? throw new InvalidOperationException("Empty response from dashboard RPC.");
}
```

Un seul appel HTTP à Supabase remplace les trois. La fonction s'exécute à l'intérieur de la base de données — aucun aller-retour réseau entre les tables.

> **Remarque sur la sécurité :** `SECURITY DEFINER` signifie que la fonction s'exécute avec les privilèges de son créateur, pas de l'appelant. C'est approprié ici parce que le backend utilise une clé de niveau service et que l'appel n'atteint jamais le frontend. Cependant, si vous exposez un jour une RPC directement depuis le frontend, `SECURITY DEFINER` contourne la Row Level Security — validez alors explicitement `p_user_id` par rapport à `auth.uid()` dans le corps de la fonction, ou passez à `SECURITY INVOKER` et appuyez-vous sur les politiques RLS.

> **Quand ne pas utiliser les RPC :** les RPC sont excellentes pour regrouper des lectures ou encapsuler une logique transactionnelle complexe. Elles ne sont pas idéales pour des opérations qui doivent être facilement testables unitairement ou déboguées isolément. Utilisez-les de façon sélective — une RPC pour le chargement du tableau de bord a du sens ; une RPC pour chaque opération de votre application crée une charge de maintenance.

---

## Correction 3 — Ajouter un cache côté serveur avec IMemoryCache

Un cache côté client élimine les appels redondants *par utilisateur*. Mais cela n'aide pas quand de nombreux utilisateurs font leur premier chargement simultanément — chacune de leurs requêtes atteint toujours Supabase indépendamment depuis le backend.

La couche manquante est un cache côté serveur utilisant `IMemoryCache`. Le statut d'abonnement est la même réponse pour un utilisateur donné, quelle que soit la requête qui le récupère. Le mettre en cache sur le backend signifie que 50 connexions concurrentes ne génèrent pas 50 appels Supabase — elles en génèrent un, et le reste est servi depuis la mémoire.

```csharp
// Program.cs
builder.Services.AddMemoryCache();
```

```csharp
// SubscriptionService.cs
public class SubscriptionService
{
    private readonly SupabaseClient _supabase;
    private readonly IMemoryCache _cache;
    private readonly ILogger<SubscriptionService> _logger;

    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(1);

    public SubscriptionService(
        SupabaseClient supabase,
        IMemoryCache cache,
        ILogger<SubscriptionService> logger)
    {
        _supabase = supabase;
        _cache = cache;
        _logger = logger;
    }

    public async Task<SubscriptionStatus> GetSubscriptionStatusAsync(string userId)
    {
        var cacheKey = $"subscription:{userId}";

        if (_cache.TryGetValue(cacheKey, out SubscriptionStatus cached))
            return cached;

        var response = await _supabase
            .From<Subscription>()
            .Where(s => s.UserId == userId && s.IsActive)
            .Single();

        var status = response?.Plan switch
        {
            "pro"        => SubscriptionStatus.Pro,
            "enterprise" => SubscriptionStatus.Enterprise,
            _            => SubscriptionStatus.Free
        };

        _cache.Set(cacheKey, status, CacheTtl);
        return status;
    }

    public void InvalidateCache(string userId)
    {
        _cache.Remove($"subscription:{userId}");
    }
}
```

Récupérez toujours le `userId` depuis le claim JWT authentifié — jamais depuis le corps de la requête — lors de l'invalidation du cache. Accepter un `userId` venant du client permettrait à un utilisateur d'invalider l'entrée de cache d'un autre utilisateur :

```csharp
// ✅ userId provient du JWT, pas du corps de la requête
[HttpPost("checkout/complete")]
public async Task<IActionResult> CompleteCheckout([FromBody] CheckoutRequest request)
{
    var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
    if (userId is null) return Unauthorized();

    await _checkoutService.ProcessAsync(request.SessionId);
    _subscriptionService.InvalidateCache(userId);
    return Ok();
}
```

> **IMemoryCache contre IDistributedCache :** `IMemoryCache` est local au processus — si vous exécutez plusieurs instances de backend derrière un répartiteur de charge, chaque instance a son propre cache et un utilisateur peut tomber sur une entrée obsolète sur un autre nœud. Pour des déploiements à instance unique (comme le plan gratuit/starter de Render), `IMemoryCache` convient parfaitement. Si vous passez à l'échelle horizontale, basculez vers `IDistributedCache` adossé à Redis pour partager l'état du cache entre instances.

---

## Correction 4 — Mettre en cache l'état de l'abonnement dans localStorage avec un TTL

Même avec le cache côté serveur, le navigateur effectue encore un appel API par chargement de page et par utilisateur. Pour un statut d'abonnement qui ne change pas souvent, c'est superflu. Un cache côté client dans `localStorage` élimine les appels redondants pour les utilisateurs qui naviguent dans l'application.

```typescript
// subscriptionCache.ts
const CACHE_KEY = "subscription_status";
const TTL_MS = 60 * 1000; // 1 minute

interface CachedSubscription {
  status: string;
  cachedAt: number;
}

export function getCachedSubscription(): string | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;

    const cached: CachedSubscription = JSON.parse(raw);
    const age = Date.now() - cached.cachedAt;

    if (age > TTL_MS) {
      localStorage.removeItem(CACHE_KEY);
      return null;
    }

    return cached.status;
  } catch {
    localStorage.removeItem(CACHE_KEY);
    return null;
  }
}

export function setCachedSubscription(status: string): void {
  const entry: CachedSubscription = {
    status,
    cachedAt: Date.now(),
  };
  localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
}

export function invalidateSubscriptionCache(): void {
  localStorage.removeItem(CACHE_KEY);
}
```

L'utiliser au chargement de l'application :

```typescript
// useSubscription.ts
export async function getSubscriptionStatus(): Promise<string> {
  // Retourne la valeur en cache si elle est encore fraîche
  const cached = getCachedSubscription();
  if (cached) return cached;

  // Récupère les données depuis le backend, pas directement depuis Supabase
  const response = await fetch("/api/subscription/status", {
    headers: { Authorization: `Bearer ${await getAuthToken()}` },
  });

  if (!response.ok) throw new Error("Failed to fetch subscription status.");

  const { status } = await response.json();
  setCachedSubscription(status);
  return status;
}
```

Invalidez le cache chaque fois que l'abonnement change réellement — à la fin du paiement, lors d'une montée de gamme, à la déconnexion :

```typescript
// Après un paiement réussi
await completeCheckout(sessionId);
invalidateSubscriptionCache(); // Force une récupération fraîche au prochain chargement
```

> **Pourquoi 1 minute ?** Le TTL est un compromis entre fraîcheur et volume de requêtes. Trop court (< 30 s) et vous déclenchez encore des requêtes fréquentes pour les utilisateurs qui naviguent rapidement. Trop long (> 5 min) et un utilisateur qui vient de monter de gamme ne verra pas ses nouvelles fonctionnalités sans rafraîchissement manuel. Une minute fait qu'un changement d'abonnement semble quasi instantané tout en éliminant les appels redondants en usage normal. Si votre cas d'usage nécessite une propagation plus rapide, envisagez de pousser les changements d'abonnement vers le client via un WebSocket et d'invalider le cache explicitement — plutôt que de raccourcir le TTL.

> **Mise en garde importante :** le cache localStorage implique qu'un utilisateur qui *annule* son abonnement peut continuer à voir les fonctionnalités Pro pendant jusqu'à 1 minute côté client, jusqu'à l'expiration du TTL. C'est un compromis acceptable pour la plupart des applications SaaS — le backend applique le véritable contrôle d'accès, et le fait que l'état de l'UI côté client rattrape son retard en 60 secondes ne constitue pas une faille de sécurité significative. Cependant, si vous avez besoin d'une application plus stricte (par exemple un accès API mesuré ou des fonctionnalités à haute valeur soumises à contrôle d'accès), raccourcissez le TTL ou poussez les changements d'abonnement via WebSocket plutôt que de compter sur l'expiration du TTL.

---

## Le résultat : avant et après

**Avant :**
- 4 appels REST directs à Supabase par chargement de page, depuis chaque onglet de navigateur
- ~120 requêtes Supabase/minute au pic avec ~30 utilisateurs actifs concurrents
- Erreurs 429 apparaissant de façon constante au-delà de ~25 utilisateurs concurrents
- Vérifications d'abonnement échouant sur 8 à 12 % des requêtes pendant les périodes de forte affluence
- Temps médian jusqu'à l'interactivité : ~1 400 ms (en attente des appels Supabase séquentiels)

**Après :**
- 0 appel direct à Supabase depuis le navigateur
- Le backend fait 1 appel RPC à Supabase par échec de cache — la plupart des chargements de page sont servis depuis IMemoryCache
- Le volume de requêtes Supabase a chuté d'environ 85 % pour une charge d'utilisateurs équivalente
- Erreurs 429 : éliminées
- Temps médian jusqu'à l'interactivité : ~310 ms (un seul appel backend, majoritairement des hits de cache)

Le graphique d'utilisation de l'API du tableau de bord Supabase a rendu le changement visible immédiatement — le motif de pics à chaque déploiement s'est aplati le jour même où les couches de cache sont entrées en production.

---

## Erreurs courantes à éviter

**Appeler Supabase directement depuis le frontend pour les vérifications d'abonnement ou de facturation**
Le statut d'abonnement est à la fois critique et sensible. Il ne devrait jamais être calculé ou récupéré côté client. Un utilisateur peut intercepter et modifier la réponse d'un appel direct à Supabase. Faites-le passer par votre backend, où vous contrôlez la validation.

---

**Ne pas invalider le cache après des changements d'état**
Si vous mettez en cache le statut d'abonnement mais oubliez de l'invalider après le paiement, les utilisateurs termineront un paiement et se verront toujours sur le plan gratuit jusqu'à l'expiration du TTL. Appelez toujours `invalidateSubscriptionCache()` sur toute action qui change l'état de l'abonnement.

```typescript
// ❌ Invalidation oubliée — l'utilisateur voit un statut Free obsolète après la montée de gamme
await processUpgrade(userId);

// ✅ Invalide immédiatement après le changement d'état
await processUpgrade(userId);
invalidateSubscriptionCache();
```

---

**Mettre en cache côté frontend mais pas côté backend**
Un cache localStorage élimine les appels redondants par utilisateur. Il ne fait rien pour les premiers chargements simultanés. Sans `IMemoryCache` côté backend, 50 utilisateurs se connectant en même temps génèrent toujours 50 appels Supabase. Les deux couches sont nécessaires.

---

**Utiliser un TTL court comme substitut à une invalidation de cache correcte**
Un TTL de 5 secondes n'est pas une stratégie de cache — c'est une stratégie de polling avec des étapes en plus. Soit vous mettez en cache avec un TTL raisonnable et invalidez au changement, soit vous ne mettez pas en cache du tout.

```typescript
// ❌ TTL de 5 secondes — vous faites simplement du polling sur Supabase toutes les 5 secondes
const TTL_MS = 5 * 1000;

// ✅ TTL de 1 minute + invalidation explicite au changement d'abonnement
const TTL_MS = 60 * 1000;
```

---

**Partager une clé Supabase de niveau service dans le frontend**
Le backend utilise une clé de rôle service qui contourne la Row Level Security. Cette clé ne doit jamais être exposée au navigateur. Gardez-la côté serveur, dans des variables d'environnement.

```csharp
// appsettings.json (côté serveur uniquement)
{
  "Supabase": {
    "Url": "https://[project].supabase.co",
    "ServiceKey": "eyJ..."  // Ne jamais exposer ceci dans le code frontend
  }
}
```

---

## Bonnes pratiques

- **N'appelez jamais Supabase directement depuis le navigateur pour l'abonnement, la facturation ou le contrôle d'accès.** Ces opérations appartiennent à votre backend.
- **Utilisez les RPC pour regrouper des lectures liées en un seul appel HTTP.** Moins d'appels = moins de risques d'atteindre les limites de rate limiting.
- **Ajoutez un cache côté serveur avec `IMemoryCache`** pour toute donnée coûteuse à récupérer et qui ne change pas par requête. Cela protège contre les pics de charge, pas seulement contre le trafic stable.
- **Mettez aussi en cache côté client**, mais uniquement pour un état d'UI non sensible comme le niveau d'abonnement. Appliquez toujours le vrai contrôle d'accès côté backend.
- **Invalidez toujours les deux caches lors des changements d'état** — le cache serveur et le cache localStorage — ne laissez pas simplement le TTL expirer.
- **Dérivez toujours le `userId` depuis le claim JWT côté serveur**, jamais depuis le corps de la requête, lors d'opérations sensibles comme l'invalidation de cache.
- **Utilisez la clé de rôle service de Supabase uniquement côté backend.** Le frontend devrait utiliser la clé anonyme restreinte par les politiques RLS.
- **Surveillez l'utilisation des limites de rate limiting de votre projet Supabase** dans le tableau de bord. Configurez des alertes avant d'atteindre les limites, pas après.
- **Si vous passez à l'échelle horizontale, basculez `IMemoryCache` vers `IDistributedCache` adossé à Redis** pour éviter des entrées de cache obsolètes entre instances.

---

## Conclusion

Le rate limiting n'est pas un problème Supabase — c'est un problème d'architecture. Supabase est un service hébergé avec des limites d'usage, et l'appeler directement depuis chaque onglet de navigateur le traite comme une base de données locale. Ce n'en est pas une.

La correction pour The Coffee Timer s'est résumée à quatre choses : déplacer les opérations critiques vers le backend, réduire le nombre d'appels grâce aux RPC, mettre en cache agressivement côté serveur avec `IMemoryCache`, et ajouter un cache TTL côté client comme optimisation de dernier kilomètre. Aucun de ces changements n'est complexe, mais ensemble, ils ont éliminé entièrement les erreurs 429, réduit le volume de requêtes Supabase d'environ 85 % et diminué le temps jusqu'à l'interactivité de plus de 4 fois.

Si votre frontend appelle Supabase directement pour quoi que ce soit d'important — statut d'abonnement, contrôle d'accès, facturation — déplacez-le vers votre backend. Puis mettez-le en cache. Le plus tôt sera le mieux.
