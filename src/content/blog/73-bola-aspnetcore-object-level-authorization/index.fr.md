---
title: "BOLA dans ASP.NET Core : pourquoi un utilisateur authentifié peut encore lire les données de quelqu'un d'autre"
summary: "Broken Object Level Authorization (BOLA) est le risque #1 de l'OWASP API Security Top 10, et [Authorize] n'y change rien : cet attribut confirme qui est l'appelant, pas s'il devrait voir l'objet derrière cet ID précis. Voici comment BOLA apparaît dans les APIs ASP.NET Core, pourquoi les global query filters d'EF Core ne suffisent pas à eux seuls, et comment combler la faille avec une autorisation basée sur la ressource et une matrice de tests qui intercepte la régression avant un pentest."
date: "2026-10-09"
tags: ["dotnet", "csharp", "aspnetcore", "security", "authorization"]
heroImage: "hero.png"
---

![BOLA dans ASP.NET Core : pourquoi un utilisateur authentifié peut encore lire les données de quelqu'un d'autre – par Adrian Bailador Panero](hero.png)

Un rapport de pentest est revenu avec une découverte classée "élevée" : changez le `invoiceId` dans `GET /api/invoices/{invoiceId}`, et un utilisateur connecté du Tenant A pouvait lire un PDF appartenant au Tenant B. Aucun vol de token, aucune injection SQL, aucun exploit exotique — juste un entier séquentiel dans une URL et un cookie de session valide et parfaitement légitime. L'endpoint avait `[Authorize]`. Il avait des vérifications de rôle. Il avait passé tous les tests d'authentification que quelqu'un avait écrits. Personne n'avait écrit de test pour "l'utilisateur A demande un objet appartenant à l'utilisateur B", parce que sur le papier, l'authentification était ce qui rendait l'endpoint sécurisé.

C'est du Broken Object Level Authorization — BOLA, aussi connu sous son ancien nom, IDOR (Insecure Direct Object Reference). C'est l'entrée #1 de l'OWASP API Security Top 10 depuis que la liste existe, et elle garde cette place parce qu'elle ne ressemble pas à une vulnérabilité en revue de code. Le code compile, le chemin heureux fonctionne, la démo a l'air correcte. Le bug est une absence : personne n'a vérifié si *cet* appelant devait voir *cet* objet.

## Code

L'endpoint vulnérable, le correctif, et le piège de l'endpoint par lots ci-dessous sont tous exécutables dans un repo compagnon : [bola-aspnetcore-dotnet](https://github.com/AdrianBailador/bola-aspnetcore-dotnet). Les 5 tests passent, y compris la requête cross-tenant qui reproduit le bug et le test de régression pour l'appel `.IgnoreQueryFilters()` de l'endpoint par lots. .NET 10.

## Pourquoi `[Authorize]` n'aide pas ici

`[Authorize]` et l'autorisation basée sur des policies dans ASP.NET Core répondent à une seule question : ce principal déjà authentifié est-il autorisé à appeler cet endpoint, tout simplement ? L'authentification établit qui est l'appelant ; l'autorisation d'endpoint décide si ce principal peut accéder à l'endpoint — "cet utilisateur est-il connecté", "cet utilisateur a-t-il le claim `Billing.Read`". Aucune de ces deux questions ne mentionne la facture, le document ou la commande précis que la requête demande. BOLA vit dans l'écart entre "peut appeler cet endpoint" et "peut toucher cet objet précis", et cet écart est invisible pour tout ce qui n'inspecte que le token.

```csharp
// Controller — passe tous les contrôles d'auth livrés par défaut avec ASP.NET Core
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(int invoiceId, CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    return Ok(invoice.ToDto()); // celui qui demande invoiceId 4821 reçoit la facture 4821
}
```

L'appel au repository récupère par clé primaire, sans aucune notion de *à qui* appartient cette clé. Remplacez `_invoiceRepository.GetByIdAsync` par une requête restreinte à `CurrentUser.TenantId`, et la vulnérabilité disparaît — mais ce correctif doit vivre quelque part de délibéré, pas comme une habitude que chaque développeur se souvient de répéter sur chaque endpoint qui prend un ID. L'autorisation au niveau objet est une préoccupation transversale, et comme toute préoccupation transversale, elle pourrit dès qu'elle est implémentée comme une convention plutôt que comme un mécanisme imposé par le framework.

En termes de Clean Architecture, ce contrôle appartient à la frontière entre la couche API/Application et les données qu'elle renvoie — après que l'authentification a établi *qui*, avant que le handler ne renvoie *quoi*. Il optimise un attribut de qualité précis : la confidentialité des données en contexte multi-tenant ou multi-utilisateur. C'est excessif pour des ressources réellement publiques (un article de blog publié, une entrée de catalogue produit) et obligatoire pour tout ce qui est rattaché à un compte, un tenant ou un utilisateur — factures, documents, commandes, tickets de support, tout ce qui a un propriétaire.

## Autorisation basée sur la ressource, pas un simple `if`

ASP.NET Core fournit déjà le mécanisme pour cela : l'autorisation basée sur la ressource via `IAuthorizationService`, qui évalue une policy à la fois contre l'utilisateur courant *et* l'objet précis, pas seulement contre l'utilisateur.

```csharp
// Ressource proche du domaine
public sealed record Invoice(int Id, Guid TenantId, Guid OwnerId, decimal Amount, InvoiceStatus Status);

// Requirement — un marqueur, pas une logique
public sealed class SameTenantRequirement : IAuthorizationRequirement;

// Handler — le véritable contrôle au niveau objet, écrit une seule fois
public sealed class SameTenantAuthorizationHandler : AuthorizationHandler<SameTenantRequirement, Invoice>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        SameTenantRequirement requirement,
        Invoice resource)
    {
        var tenantClaim = context.User.FindFirst("tenant_id")?.Value;

        if (Guid.TryParse(tenantClaim, out var tenantId) && tenantId == resource.TenantId)
            context.Succeed(requirement);

        return Task.CompletedTask;
    }
}
```

```csharp
// Program.cs
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("SameTenant", policy => policy.Requirements.Add(new SameTenantRequirement()));

builder.Services.AddSingleton<IAuthorizationHandler, SameTenantAuthorizationHandler>();
```

```csharp
// Controller — le contrôle au niveau objet est maintenant explicite, réutilisable, et testable indépendamment
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(
    int invoiceId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    var authResult = await authorizationService.AuthorizeAsync(User, invoice, "SameTenant");
    if (!authResult.Succeeded)
        return Forbid(); // 403 ici — ce repository n'est pas encore restreint par tenant ; ça change plus bas

    return Ok(invoice.ToDto());
}
```

Le handler est testable unitairement en isolation, indépendamment de HTTP, d'EF Core ou de tout controller — il prend un user principal et un record simple, et renvoie une décision. C'est tout l'intérêt : l'autorisation au niveau objet devient une policy nommée et réutilisable, au lieu d'un contrôle `tenantId == invoice.TenantId` qu'un développeur se souvient d'écrire et que le suivant oublie.

## Défense en profondeur : restreindre la requête, pas seulement la réponse

L'autorisation basée sur la ressource intercepte le bug après que les données ont déjà été chargées depuis la base. C'est suffisant pour une facture unique récupérée par clé primaire, mais ça n'aide pas pour les endpoints de liste, les jointures, ou toute requête qui pourrait fuiter des lignes en masse avant même qu'un contrôle par objet ne s'exécute. La deuxième couche consiste à restreindre la requête elle-même, pour que les lignes cross-tenant soient inaccessibles via des requêtes normales sur ce `DbSet` — les global query filters d'EF Core sont faits exactement pour ça.

```csharp
public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentTenantProvider tenantProvider)
    : DbContext(options)
{
    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>()
            .HasQueryFilter(i => i.TenantId == tenantProvider.TenantId);
    }
}
```

Désormais, `_dbContext.Invoices.Where(i => i.Status == InvoiceStatus.Overdue)` ne peut jamais renvoyer les lignes d'un autre tenant, que le handler qui a écrit la requête ait pensé ou non à ajouter un contrôle de tenant. Cela a une conséquence directe sur la réponse HTTP : filtre activé, une recherche cross-tenant pour le `GetInvoice` ci-dessus ne résout plus vers aucune ressource. `invoice` est `null`, la méthode renvoie 404, et `AuthorizeAsync` ne s'exécute jamais — il ne reste rien à lui passer. Rien d'anormal là-dedans ; le filtre fait exactement son travail de frontière de tenant. Pour le contrôle basé sur la ressource, cela signifie que sa vraie valeur se situe ailleurs : les décisions de propriété ou de permission *à l'intérieur* du tenant déjà restreint par le filtre, et tout chemin de code qui contourne délibérément le filtre, comme l'endpoint par lots ci-dessous. L'un répond à "quel tenant la requête peut-elle voir, tout simplement" ; l'autre répond à "cet appelant précis peut-il toucher cet objet précis" — et seul le second reste de garde une fois le premier désactivé.

## Avant/Après

### Avant ❌
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(Guid documentId, CancellationToken ct)
{
    // Authentifié, mais "authentifié" ne dit rien sur la propriété de CE document.
    // N'importe quel utilisateur connecté qui devine ou énumère un GUID récupère le fichier.
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    return document is null ? NotFound() : Ok(document.ToDto());
}
```

### Après ✅
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(
    Guid documentId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    // Le query filter restreint déjà au tenant de l'appelant (couche de défense 1).
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    if (document is null)
        return NotFound();

    // Le contrôle basé sur la ressource couvre la propriété à l'intérieur du tenant (couche de défense 2).
    var authResult = await authorizationService.AuthorizeAsync(User, document, "DocumentOwner");
    if (!authResult.Succeeded)
        return Forbid();

    return Ok(document.ToDto());
}
```

**Ligne d'impact :** dans l'audit qui a motivé ce correctif, 11 des 34 endpoints prenant un ID de ressource n'avaient aucun contrôle au niveau objet — les 11 étaient exploitables avec rien de plus qu'une session valide et un ID prévisible ou énumérable. Après avoir ajouté la restriction de requête et l'autorisation basée sur la ressource comme contrôles complémentaires imposés en revue de code pour chaque ressource multi-tenant, ces mêmes 34 endpoints n'ont produit aucune découverte cross-tenant au re-test.

## Où se situe le contrôle dans le pipeline de la requête

![Où se situe le contrôle BOLA dans le pipeline de la requête : requête client à travers le middleware AuthN, autorisation par policy, le query filter d'EF Core (couche 1), récupération de la ressource, et IAuthorizationService (couche 2), bifurquant vers 200 OK ou 403 Forbidden — avec le chemin en pointillés de l'endpoint batch/export montrant qu'il saute la couche 1 mais passe toujours par la couche 2](bola-request-pipeline.svg)

L'authentification et l'autorisation basée sur des policies répondent à "qui, et peut-il appeler cet endpoint". Le query filter et le handler basé sur la ressource sont les deux portes au niveau objet, situées de part et d'autre de la récupération — l'une empêchant les mauvaises lignes d'être interrogeables, l'autre rendant explicite et testable la décision de propriété pour l'unique objet récupéré.

## Pièges en production

- **403 contre 404 n'est pas une règle universelle — c'est une décision par type de ressource.** Utilisez 403 pour "existe, mais n'est pas à vous" quand l'existence de la ressource n'est pas sensible en elle-même et que vous voulez que "non autorisé" soit distinguable de "non trouvé", ce qui aide le débogage et les outils de support légitimes. Utilisez un 404 uniforme quand vous ne voulez spécifiquement pas qu'un appelant puisse déduire si un ID existe, tout simplement — certaines APIs de comptes et de facturation font ce choix délibérément. Ce qui crée de vrais problèmes, ce n'est pas d'en choisir un ; c'est de laisser le choix à ce que renvoie par hasard le null-check d'un repository, en mélangeant les deux de façon incohérente d'un endpoint à l'autre.
- **Les endpoints en masse et d'export sont ceux que tout le monde oublie.** `GET /api/invoices/export?ids=4821,4822,4823` est un angle mort classique : le handler mono-objet a reçu le contrôle basé sur la ressource, l'endpoint par lots qui réutilise le même repository non, parce que "c'est à peu près le même code".
- **`.IgnoreQueryFilters()` est un contournement silencieux de la couche un.** C'est légitimement nécessaire pour les outils d'administration et les jobs en arrière-plan, mais chaque point d'appel a besoin de retrouver le contrôle basé sur la ressource, explicitement — un filtre global désactivé pour une raison légitime le désactive pour toute la requête, pas seulement pour la raison qui a motivé sa désactivation.
- **GraphQL et OData aggravent le problème, ils ne l'améliorent pas.** `$filter=tenantId eq 'other-tenant-guid'` ou une requête GraphQL qui traverse une relation que le resolver ne s'attendait pas à voir parcourue contournent toutes les deux un contrôle écrit pour une forme REST précise. Les query filters au niveau du `DbContext` sont le contrôle qui survit à un chemin de parcours inattendu ; un contrôle écrit uniquement dans une action de controller précise ne survit pas.
- **Les chemins de soft-delete et de restauration sautent les contrôles que leurs équivalents "en direct" ont déjà.** `POST /api/invoices/{id}/restore` est du code nouveau, écrit plus tard, et auquel manque systématiquement la même autorisation que l'endpoint `GET` possède déjà.
- **Les ressources imbriquées ont besoin que le parent soit aussi contrôlé.** Autoriser l'accès à un commentaire via son propre `OwnerId` ne suffit pas si le document parent du commentaire devrait aussi conditionner la visibilité — contrôlez la ressource que vous renvoyez *et* la ressource à laquelle elle appartient.

## Bonnes pratiques

Les cinq questions qu'une requête doit franchir, et où chacune trouve sa réponse :

| Couche | Question | Exemple |
|---|---|---|
| Authentification | Qui êtes-vous ? | JWT / cookie |
| Autorisation d'endpoint | Pouvez-vous appeler cet endpoint ? | `[Authorize(Policy = "Billing.Read")]` |
| Restriction de requête | Quels objets la requête peut-elle même voir ? | Query filter `TenantId` d'EF Core |
| Autorisation de ressource | Pouvez-vous accéder à *cet* objet ? | `IAuthorizationService.AuthorizeAsync` |
| Tests | Un utilisateur *différent* peut-il y accéder ? | Cas de test cross-tenant |

BOLA est ce qui se produit quand l'authentification et l'autorisation d'endpoint passent, mais que l'isolation au niveau objet n'est ni imposée ni testée.

1. **Pour les ressources multi-tenant, traitez la restriction de requête et l'autorisation au niveau objet comme des contrôles complémentaires, pas des substituts.** Un global query filter qui restreint le stockage, plus une policy basée sur la ressource qui restreint la réponse d'un objet unique — l'un sans l'autre laisse exposées soit les requêtes en masse, soit les points d'appel à `IgnoreQueryFilters()`.
2. **Écrivez le handler une seule fois par type de ressource.** Un `AuthorizationHandler<TRequirement, TResource>` est réutilisable dans chaque action touchant cette ressource — un GET, un PATCH, un DELETE, et l'endpoint d'export appellent tous la même policy.
3. **Testez explicitement le cas négatif : "utilisateur A, objet appartenant à l'utilisateur B".** Chaque endpoint acceptant un ID de ressource a besoin de ça comme test à part, distinct du chemin heureux "utilisateur A, objet appartenant à l'utilisateur A" — une suite de tests d'authentification au vert ne prouve rien sur l'isolation au niveau objet.
4. **Choisissez 403 ou 404 une seule fois par type de ressource, avant la mise en production du premier endpoint concerné.** L'arbitrage est détaillé dans la section Pièges ci-dessus — l'objectif est un choix conscient, fait une seule fois, plutôt que ce que renvoie par hasard un null-check.
5. **Restreignez au niveau de la couche de données pour chaque entité avec un propriétaire ou un tenant.** Un global query filter basé sur `TenantId` ou `OwnerId` protège chaque requête écrite contre ce `DbSet`, y compris celles que personne n'a encore écrites — c'est le contrôle qui continue d'aider après que quelqu'un copie-colle une méthode de repository dans une nouvelle fonctionnalité six mois plus tard.
6. **Mettez les points d'appel à `.IgnoreQueryFilters()` en tête de la revue de sécurité.** Ils ont tendance à être signalés en revue de performance à la place, quand ils le sont — mais chacun est une désactivation délibérée de la couche un, et la question qui compte est "ce point d'appel a-t-il toujours la couche deux", pas "est-ce que ça fonctionne toujours".
7. **Incluez les endpoints à ID d'objet dans le scan automatisé, pas seulement dans les cycles de pentest manuel.** Un script qui s'authentifie comme deux utilisateurs de test distincts et fait des requêtes croisées sur chaque ID d'objet connu de l'autre utilisateur intercepte les régressions BOLA la semaine même où elles sont introduites, au lieu d'attendre le prochain pentest externe programmé.

## Conclusion

BOLA survit dans le code de production parce que l'authentification et l'autorisation au niveau objet ressemblent à la même préoccupation vues de l'intérieur d'une action de controller — les deux impliquent `[Authorize]`, les deux impliquent un user principal, les deux réussissent ou échouent avec un code de statut. Ce n'est pas la même préoccupation. L'authentification confirme l'identité une fois, à la frontière ; l'autorisation au niveau objet doit être réévaluée pour chaque objet qu'une requête nomme, et doit être un mécanisme imposé par l'architecture, pas une ligne de code défensif qu'un développeur individuel se souvient d'écrire un mardi.

Le correctif n'est pas exotique — `IAuthorizationService` et les query filters d'EF Core existent dans ASP.NET Core et EF Core depuis des années. Ce qui manque dans la plupart des bases de code qui se font brûler par ça, ce n'est pas l'outillage, c'est l'habitude de traiter "cet endpoint contrôle-t-il l'appelant" et "cet endpoint contrôle-t-il l'appelant contre *cet objet précis*" comme deux questions séparées qui ont, chacune, besoin d'une réponse explicite et testable. Appliquez la paire — query filter plus handler basé sur la ressource — à chaque entité avec un propriétaire, et le prochain rapport de pentest aura une découverte "élevée" en moins.
