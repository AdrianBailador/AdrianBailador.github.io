---
title: "HybridCache dans .NET 9 : une seule API de cache, protection anti-stampede incluse"
summary: "IMemoryCache est rapide mais local à chaque serveur. IDistributedCache est partagé mais lent et bourré de code répétitif. HybridCache de .NET 9 combine les deux dans une seule API : cache à deux niveaux, protection anti-stampede intégrée et invalidation par tags. Voici comment l'utiliser correctement."
date: "2026-06-02"
tags: ["dotnet", "csharp", "caching", "redis", "performance", "aspnetcore"]
---

![HybridCache in .NET 9: One Caching API, Stampede Protection Included – by Adrian Bailador Panero](hybrid-cache.png)

Une page produit reçoit 50 000 requêtes par minute. Derrière se cache une requête base de données qui prend 200 ms. Vous ajoutez `IMemoryCache` — une ligne — et la latence tombe quasiment à zéro. Vous déployez.

Puis le trafic augmente et vous passez à trois serveurs derrière un load balancer. Le taux de succès du cache s'effondre silencieusement. Chaque serveur garde sa propre copie, chacun échoue indépendamment, et votre base de données absorbe le triple de la charge que vous pensiez avoir éliminée. Alors vous vous tournez vers `IDistributedCache` et Redis — et maintenant chaque lecture de cache est un aller-retour réseau, vous écrivez le code de sérialisation à la main, et le jour où une entrée populaire expire, mille requêtes concurrentes échouent à la même milliseconde et provoquent un stampede sur votre base de données.

Aucun des deux caches n'a tort. Ils résolvent chacun une moitié du même problème. L'écart entre les deux, c'est exactement là où vit `HybridCache`.

Introduit dans .NET 9, `HybridCache` est une API unique qui repose sur les deux : une couche rapide en mémoire de processus adossée à une couche distribuée partagée, avec protection anti-stampede et sérialisation gérées pour vous. Cet article explique comment l'utiliser sans se tirer une balle dans le pied.

## Les deux problèmes qu'il résout

Avant cette nouvelle API, vous choisissiez entre deux outils, chacun avec une faiblesse connue.

**`IMemoryCache` est propre à chaque processus.** Il est extrêmement rapide — les objets vivent dans le tas, pas de sérialisation, pas de réseau. Mais chaque instance de serveur a sa propre copie. Avec trois instances, vous avez trois caches indépendants, trois taux d'échec indépendants, et aucun moyen d'invalider une entrée sur toutes les instances à la fois. Il ne survit pas non plus à un redémarrage.

**`IDistributedCache` est partagé mais brut.** Redis (ou SQL Server, ou Postgres) donne à chaque instance la même vue, survit aux redémarrages et monte en charge horizontalement. Le coût : chaque lecture traverse le réseau, vous sérialisez et désérialisez vous-même des `byte[]`, et — c'est le point critique — il n'y a aucune protection anti-stampede. Le code répétitif classique ressemble à ceci :

```csharp
public async Task<Product?> GetProductAsync(int id, CancellationToken ct)
{
    var key = $"product:{id}";
    var cached = await _distributedCache.GetAsync(key, ct);

    if (cached is not null)
        return JsonSerializer.Deserialize<Product>(cached);

    // Cache miss. Comme pour toutes les autres requêtes concurrentes en ce moment même.
    var product = await _db.Products.FindAsync([id], ct);
    if (product is null) return null;

    var bytes = JsonSerializer.SerializeToUtf8Bytes(product);
    await _distributedCache.SetAsync(key, bytes,
        new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5) }, ct);

    return product;
}
```

Ça fonctionne. Mais chaque récupération désérialise, vous maintenez la sérialisation vous-même, et la branche « cache miss » ne contient aucune coordination — quand l'entrée expire sous charge, chaque appelant concurrent exécute la requête base de données, sérialise le résultat et le réécrit. C'est un **cache stampede**, et c'est le mode de défaillance qui fait tomber un service exactement au moment où il est le plus sollicité.

## Ce qu'est réellement HybridCache

`HybridCache` est une abstraction unifiée au-dessus des deux couches :

1. **Cache à deux niveaux (L1 + L2).** L1 est la mémoire en processus — rapide, sans sérialisation. L2 est votre `IDistributedCache` configuré (Redis, SQL Server, Postgres). Une lecture vérifie L1, puis L2, puis la source. Une valeur calculée est écrite dans les deux.
2. **Protection anti-stampede.** Pour une clé donnée, un seul appelant concurrent exécute la factory. Tous les autres attendent ce résultat unique. La horde se transforme en une seule requête.
3. **Sérialisation gérée pour vous.** `string` et `byte[]` sont gérés en interne ; tout le reste utilise `System.Text.Json` par défaut, interchangeable avec protobuf, XML ou autre chose.
4. **Invalidation par tags.** Groupez des entrées liées sous des tags et invalidez-les en une seule opération.

Le détail le plus important d'entrée de jeu : **L2 est optionnel.** Sans aucun `IDistributedCache` enregistré, `HybridCache` vous donne quand même le cache en mémoire *et* la protection anti-stampede. Cela seul en fait un meilleur choix par défaut que `IMemoryCache` brut, même sur un seul serveur.

## Étape 1 : Configuration

Installez le package :

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

Enregistrez le service :

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHybridCache();

var app = builder.Build();
```

C'est le minimum. Vous pouvez configurer des valeurs par défaut et des limites globales à l'enregistrement :

```csharp
builder.Services.AddHybridCache(options =>
{
    options.MaximumPayloadBytes = 1024 * 1024; // 1 Mo — les entrées plus grandes ne sont pas mises en cache
    options.MaximumKeyLength = 1024;            // les clés plus longues contournent le cache plutôt que de le saturer

    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),       // durée de vie en L2
        LocalCacheExpiration = TimeSpan.FromMinutes(2) // durée de vie en L1
    };
});
```

`MaximumPayloadBytes` et `MaximumKeyLength` sont des garde-fous, pas des suggestions. Un payload surdimensionné est journalisé et *n'est pas stocké* — ça ne lève pas d'exception, ça ne sera simplement pas mis en cache silencieusement, un comportement qu'il vaut mieux connaître avant de déboguer un mystère « pourquoi ce n'est pas en cache ? » en production.

## Étape 2 : Utilisation de base

Toute l'API se réduit essentiellement à une méthode : `GetOrCreateAsync`. Elle prend une clé et une factory ; si la clé n'est pas en cache, elle exécute la factory, stocke le résultat et le retourne.

```csharp
public class ProductService(HybridCache cache, AppDbContext db)
{
    public async Task<Product?> GetProductAsync(int id, CancellationToken ct = default)
    {
        return await cache.GetOrCreateAsync(
            $"product:{id}", // clé unique
            async token => await db.Products.FindAsync([id], token),
            cancellationToken: ct);
    }
}
```

Comparez avec le bloc `IDistributedCache` précédent. Pas de sérialisation manuelle, pas de branche miss, pas de `SetAsync`. La factory ne s'exécute qu'en cas de miss réel, et une seule fois par clé même sous charge concurrente.

Une remarque sur les clés, directement issue des recommandations de conception : construisez-les par interpolation *en ligne* dans l'appel lui-même (`$"product:{id}"`), utilisez un délimiteur pour éviter l'ambiguïté (`order:42:123`, pas `order42123`, qui entre en collision avec `order:421:23`), et ne mettez **jamais** d'entrée utilisateur brute directement dans une clé. Les clés non fiables sont un vecteur de déni de service — un attaquant inonde le cache de clés bidon et évince tout ce qui compte.

## Étape 3 : Options d'entrée — Deux expirations, pas une

C'est le point sur lequel les gens se trompent. `HybridCacheEntryOptions` a deux expirations distinctes parce qu'il y a deux niveaux :

```csharp
var options = new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(30),         // durée de vie en L2 (distribué)
    LocalCacheExpiration = TimeSpan.FromMinutes(5) // durée de vie en L1 (ce serveur)
};

return await cache.GetOrCreateAsync(
    $"product:{id}",
    async token => await db.Products.FindAsync([id], token),
    options,
    cancellationToken: ct);
```

`LocalCacheExpiration` devrait généralement être **plus courte** que `Expiration`. La raison : L1 est propre à chaque serveur et ne peut pas être invalidée depuis un autre serveur (on y revient plus bas), donc vous voulez qu'elle se rafraîchisse relativement souvent depuis la couche L2 partagée. Un L1 de 5 minutes sur un L2 de 30 minutes signifie que chaque serveur fait confiance à sa copie locale pendant 5 minutes, puis revérifie la vérité partagée — ce qui borne à quel point une instance donnée peut devenir périmée sans payer le coût de la base de données à chaque requête.

Si vous mettez les deux trop longues, une valeur périmée persiste par serveur. Si vous mettez L1 à zéro, vous avez jeté le chemin rapide à la poubelle. Le point d'équilibre est « L1 assez court pour que la péremption soit acceptable, L2 assez long pour que la source soit rarement sollicitée ».

## Étape 4 : Protection anti-stampede, la fonctionnalité phare

C'est la raison d'adopter `HybridCache` même si vous ne touchez jamais à un cache distribué.

Imaginez qu'une clé très demandée expire alors que 500 requêtes par seconde la sollicitent. Avec `IMemoryCache` ou `IDistributedCache` brut, les 500 requêtes de cette fenêtre voient un miss, les 500 exécutent la factory (la requête base de données), et les 500 réécrivent le résultat. Votre base de données reçoit 500 requêtes identiques et coûteuses en rafale.

`HybridCache` élimine cela : pour une clé donnée, exactement un appelant exécute la factory. Les 499 autres attendent la *même* opération en cours et en reçoivent le résultat. Une seule requête base de données, pas 500.

```csharp
// 500 appelants concurrents, même clé, l'entrée vient d'expirer.
// HybridCache exécute la factory UNE SEULE FOIS. Les autres attendent.
var product = await cache.GetOrCreateAsync(
    $"product:{id}",
    async token =>
    {
        // Ce corps s'exécute une fois, quel que soit le nombre d'appelants en course.
        return await db.Products.FindAsync([id], token);
    },
    cancellationToken: ct);
```

Une subtilité : le `CancellationToken` reçu par votre factory est le *combiné* de tous les appelants qui attendent sur cette clé. La factory n'est annulée que si **tous** les appelants en attente ont annulé. Un seul appelant qui abandonne n'interrompt pas le travail dont les 499 autres ont encore besoin — exactement le comportement souhaité.

## Étape 5 : Ajouter la couche distribuée (L2)

Tout ce qui précède fonctionne en mémoire sans configuration supplémentaire. Pour partager le cache entre serveurs, enregistrez un `IDistributedCache` — `HybridCache` le détecte automatiquement comme L2. Avec Redis :

```bash
dotnet add package Microsoft.Extensions.Caching.StackExchangeRedis
```

```csharp
builder.Services.AddStackExchangeRedisCache(options =>
{
    options.Configuration = builder.Configuration.GetConnectionString("Redis");
});

builder.Services.AddHybridCache(options =>
{
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(30),
        LocalCacheExpiration = TimeSpan.FromMinutes(5)
    };
});
```

Aucun changement dans votre code `GetProductAsync`. Le même appel exact à `GetOrCreateAsync` lit désormais L1 → L2 → source et écrit dans les deux niveaux. C'est le véritable atout de cette abstraction : vous développez contre un cache en mémoire et ajoutez Redis plus tard en enregistrant un seul service, sans aucun changement sur les points d'appel.

## Étape 6 : Invalidation — Par clé et par tag

Quand les données sous-jacentes changent, vous évincez explicitement. Par clé :

```csharp
public async Task UpdateProductAsync(Product product, CancellationToken ct = default)
{
    db.Products.Update(product);
    await db.SaveChangesAsync(ct);

    // Supprime à la fois de L1 (ce serveur) et de L2 (partagé).
    await cache.RemoveAsync($"product:{product.Id}", ct);
}
```

Les tags vous permettent d'invalider un *groupe* d'entrées en une fois. Vous les associez lors de la mise en cache, puis vous évincez par tag :

```csharp
public async Task<Product?> GetProductAsync(int id, int categoryId, CancellationToken ct = default)
{
    var tags = new[] { "products", $"category:{categoryId}" };

    return await cache.GetOrCreateAsync(
        $"product:{id}",
        async token => await db.Products.FindAsync([id], token),
        new HybridCacheEntryOptions { Expiration = TimeSpan.FromMinutes(30) },
        tags,
        cancellationToken: ct);
}

// Invalide tous les produits d'une catégorie en un seul appel :
await cache.RemoveByTagAsync($"category:{categoryId}", ct);

// Ou efface tout (le caractère générique réservé) :
await cache.RemoveByTagAsync("*", ct);
```

Voici le modèle mental essentiel, celui qui surprend les gens : **l'invalidation par tag est *logique*, pas physique.** Ni `IMemoryCache` ni `IDistributedCache` ne comprennent les tags, donc `RemoveByTagAsync` ne va pas supprimer des entrées. Il enregistre que tout ce qui porte ce tag doit désormais être *traité comme un miss*. Les octets restent dans Redis et en mémoire jusqu'à ce qu'ils expirent naturellement — mais la prochaine lecture d'une clé taguée voit un miss et relance la factory. Fonctionnellement, cela se comporte comme une suppression ; opérationnellement, rien n'est purgé activement. Ne vous attendez pas à voir la mémoire Redis chuter à l'instant où vous appelez cette méthode.

## Étape 7 : Sérialisation

Pour L2, les valeurs doivent être sérialisées. `string` et `byte[]` sont gérés en interne ; tout le reste utilise `System.Text.Json` par défaut. Pour la plupart des applications, c'est tout ce dont vous avez besoin. Quand vous voulez quelque chose de plus rapide ou plus compact — protobuf, par exemple — enregistrez un sérialiseur, chaîné depuis `AddHybridCache` :

```csharp
// Sérialiseur spécifique à un type
builder.Services.AddHybridCache()
    .AddSerializer<ProductDto, ProductProtobufSerializer>();

// Ou une factory générique qui gère plusieurs types
builder.Services.AddHybridCache()
    .AddSerializerFactory<ProtobufSerializerFactory>();
```

Le sérialiseur ne compte que pour le niveau distribué — L1 stocke des objets vivants. Ce qui nous mène à la seule nuance de performance qu'il vaut la peine de comprendre.

## Performance : réutilisation d'objets

Par défaut, `HybridCache` désérialise une nouvelle instance pour chaque appelant, à l'image du comportement de `IDistributedCache`. C'est le comportement par défaut sûr : des instances séparées ne peuvent pas partager accidentellement un état mutable entre appelants concurrents.

Mais si votre type mis en cache est véritablement immuable, cette désérialisation par appel est du pur gaspillage. Vous pouvez indiquer à `HybridCache` qu'il est sûr de distribuer la *même* instance en faisant deux choses : marquer le type `sealed`, et appliquer `[ImmutableObject(true)]`.

```csharp
using System.ComponentModel; // ImmutableObjectAttribute se trouve ici

[ImmutableObject(true)]
public sealed record ProductDto(int Id, string Name, decimal Price);
```

Désormais `HybridCache` peut sauter la copie par appel et réutiliser une seule instance, réduisant le CPU et les allocations pour les objets volumineux et sollicités. Cela ne fonctionne que parce que vous avez promis que l'objet n'est jamais muté — rompez cette promesse et vous réintroduisez un bug d'état mutable partagé entre requêtes concurrentes. Utilisez cela pour des DTOs et des value objects, pas pour quoi que ce soit que vous mutez après la mise en cache.

Pour les chemins très sollicités, il existe aussi une surcharge de `GetOrCreateAsync` qui prend un *state* explicite plus une lambda `static`, évitant l'allocation de fermeture (closure) qu'une lambda normale capture :

```csharp
return await cache.GetOrCreateAsync(
    $"product:{id}",
    (id, db),                              // state, passé explicitement
    static async (state, token) =>         // static — ne capture rien
        await state.db.Products.FindAsync([state.id], token),
    cancellationToken: ct);
```

C'est plus verbeux et, pour la plupart du code, le coût en lisibilité n'en vaut pas la peine. N'y recourez que lorsqu'un profiler vous indique que l'allocation compte sur ce chemin — pas par défaut.

## Le piège dont personne ne parle

La conception à deux niveaux a un angle coupant qui finira par vous mordre. **L'invalidation n'atteint que le serveur courant et L2 — elle ne touche pas L1 sur les autres serveurs.**

Quand vous appelez `RemoveAsync` (ou `RemoveByTagAsync`) sur l'instance A, cela vide la mémoire locale de A et marque l'entrée comme périmée dans le cache distribué partagé. Mais les instances B et C conservent encore leurs propres copies L1, et continueront à les servir jusqu'à ce que *leur* `LocalCacheExpiration` s'écoule. Donc immédiatement après une mise à jour, des serveurs différents peuvent retourner des valeurs différentes pendant une fenêtre bornée par `LocalCacheExpiration`.

C'est la véritable raison de garder `LocalCacheExpiration` court. C'est la péremption maximale qu'un serveur donné peut présenter après une invalidation effectuée ailleurs. Si votre domaine ne peut vraiment pas tolérer cette fenêtre — une tarification pendant une vente flash, par exemple — gardez les données volatiles hors de L1 (appuyez-vous uniquement sur L2) ou invalidez via un backplane qui propage l'éviction à chaque instance. Pour l'immense majorité des données en lecture intensive, une fenêtre L1 courte est un compromis tout à fait acceptable.

C'est une limitation documentée et délibérée, pas un oubli — la documentation officielle indique clairement que « le cache en mémoire des autres serveurs n'est pas affecté » par une invalidation. La séparation L1/L2 est conçue pour qu'un backend L2 suffisamment capable *puisse* un jour diffuser des messages d'invalidation vers le cache local de chaque nœud — un backplane, la même idée que SignalR utilise pour propager des messages entre instances. À partir de .NET 9, cette propagation n'est pas câblée par défaut, donc la règle du `LocalCacheExpiration` court est votre filet de sécurité pratique aujourd'hui. La forme de l'API laisse la porte ouverte à une invalidation transparente entre nœuds plus tard.

## Erreurs courantes

### Erreur 1 : Mettre une entrée utilisateur directement dans la clé de cache

```csharp
// ❌ Clé non fiable — un vecteur de DoS
var key = $"search:{userProvidedQuery}";
await cache.GetOrCreateAsync(key, ...);
```

Un attaquant envoie des milliers de requêtes bidon uniques, chacune créant une entrée distincte, inondant le cache et évinçant les entrées qui comptent. Hachez ou contraignez les parties de clé issues de l'utilisateur, et ne basez vos clés que sur des valeurs que vous contrôlez ou avez validées contre un ensemble connu.

### Erreur 2 : Expirations L1 et L2 identiques

```csharp
// ❌ Aucune raison d'avoir deux niveaux s'ils expirent ensemble
new HybridCacheEntryOptions
{
    Expiration = TimeSpan.FromMinutes(10),
    LocalCacheExpiration = TimeSpan.FromMinutes(10)
};
```

Si L1 vit aussi longtemps que L2, chaque serveur fait confiance à sa copie locale pendant toute la durée de vie et ne revérifie jamais la couche partagée — donc la péremption inter-serveurs dure les 10 minutes complètes. Faites en sorte que `LocalCacheExpiration` soit nettement plus courte que `Expiration`. C'est le réglage sur lequel repose toute la conception.

### Erreur 3 : Attendre que RemoveByTagAsync libère de la mémoire

```csharp
// ❌ Appeler ceci en surveillant la mémoire Redis, en espérant qu'elle chute
await cache.RemoveByTagAsync("products");
```

L'invalidation par tag est logique. Les entrées sont *traitées* comme des miss à la prochaine lecture mais ne sont pas purgées physiquement — elles expirent selon leur propre calendrier. Elle empêche correctement de servir des données périmées ; elle ne récupère pas de stockage sur le champ.

### Erreur 4 : Réutiliser des instances d'un type mutable

```csharp
// ❌ Type mutable marqué réutilisable — les appelants concurrents partagent une instance
[ImmutableObject(true)]
public sealed class CartDto
{
    public List<string> Items { get; set; } = []; // mutable !
}
```

`[ImmutableObject(true)]` est une promesse que vous faites au runtime, pas quelque chose qu'il vérifie. Si l'objet « immuable » est en réalité muté, chaque appelant concurrent partage désormais la même instance et entre en compétition sur elle. N'appliquez cela qu'à des types véritablement immuables — records avec membres init-only, value objects, collections figées.

### Erreur 5 : Laisser les résultats négatifs hériter de votre TTL long

```csharp
// ❌ Un résultat null est mis en cache avec le MÊME TTL long qu'un vrai produit
async token => await db.Products.FindAsync([id], token); // retourne null pour un id manquant
```

C'est le contraire de ce que la plupart des gens supposent. `HybridCache` met en cache tout ce que la factory retourne — `null` inclus — en utilisant les *mêmes* options d'entrée qu'un hit valide. Pour des recherches répétées d'un seul id manquant, c'est en fait correct : la base de données ne sera pas réinterrogée. Le danger, c'est un *scan*. Un client (ou un attaquant) qui demande des milliers d'ids inexistants remplit les deux niveaux d'entrées `null`, chacune épinglée pour votre TTL complet de 30 minutes, évinçant les entrées qui comptent réellement pour faire de la place à rien.

Le problème, c'est que `GetOrCreateAsync` choisit ses options *avant* que la factory ne s'exécute, donc vous ne pouvez pas nativement donner à un résultat `null` un TTL plus court au sein du même appel. La mise en cache négative doit être une stratégie délibérée, pas quelque chose que vous acceptez aveuglément par défaut :

- **Validez l'entrée en premier** — vérifiez l'id contre une plage ou un ensemble connu avant qu'il n'atteigne le cache, pour que le bruit ne soit jamais stocké.
- **Gérez les résultats vides explicitement** — plutôt que de mettre en cache un `null` brut, faites un `RemoveAsync` de la clé quand vous savez qu'elle est manquante, ou stockez une sentinelle de courte durée via `SetAsync` avec sa propre expiration brève.

L'idée est de décider ce qui arrive à « introuvable » — pas de le laisser hériter silencieusement de la durée de vie que vous avez choisie pour les données réelles.

## Conclusion

`HybridCache` n'est pas une petite commodité par rapport aux anciennes API — il ferme l'écart précis qui rendait la mise en cache dans les applications .NET distribuées source d'erreurs. `IMemoryCache` offrait la vitesse sans le partage. `IDistributedCache` offrait le partage sans la vitesse, la protection anti-stampede ni l'ergonomie. `HybridCache` vous donne un L1 rapide adossé à un L2 partagé, une requête par clé sous charge au lieu d'une horde, la sérialisation gérée, et des tags pour l'invalidation groupée — derrière un unique appel `GetOrCreateAsync`.

Le chemin d'adoption est remarquablement propre. Commencez par `AddHybridCache()` et rien d'autre : même sans cache distribué, vous obtenez le cache en mémoire plus la protection anti-stampede, ce qui constitue déjà une amélioration nette par rapport à `IMemoryCache`. Quand vous montez en charge horizontalement, enregistrez un `IDistributedCache` Redis et vos points d'appel ne changent pas. Ajustez `LocalCacheExpiration` pour borner la péremption par serveur, marquez les DTOs immuables comme réutilisables, et vous obtenez une couche de cache qui tient sous le type de charge qui expose les failles de tout le reste.

Les fonctionnalités qui étaient auparavant votre travail — la branche miss, la sérialisation, la coordination qui empêche une horde — sont désormais le travail de la bibliothèque. C'est tout l'intérêt.

---

*Code source complet : [github.com/AdrianBailador/hybrid-cache-dotnet](https://github.com/AdrianBailador/hybrid-cache-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/hybrid-cache-dotnet/issues).*
