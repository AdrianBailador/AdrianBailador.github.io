---
title: "Fondamentaux de l'architecture logicielle : styles, patterns et pratiques"
summary: "Un parcours gratuit et assumé à travers les styles architecturaux, les patterns et les pratiques qui se retrouvent vraiment dans du code .NET en production — du monolithe aux systèmes orientés événements."
date: "2026-11-23"
tags: ["architecture", "clean-architecture", "ddd", "software-design"]
heroImage: "hero.png"
lessons:
  - title: "Clean Architecture : expliquée et passée au crible"
    repoUrl: "https://github.com/AdrianBailador/clean-architecture-dotnet10"
  - title: "Architecture Hexagonale : l'essentiel"
    repoUrl: "https://github.com/AdrianBailador/hexagonal-architecture-dotnet10"
  - title: "Architecture centrée domaine (Onion)"
  - title: "MVC : ce que c'est et comment ça marche"
  - title: "Le pattern MVVM en 10 minutes"
  - title: "Vertical Slice Architecture : un regard honnête"
  - title: "CQRS : séparer lectures et écritures"
  - title: "L'architecture orientée événements expliquée"
  - title: "Domain-Driven Design sans le jargon"
  - title: "Test-Driven Development, appliqué honnêtement"
---

L'architecture est le parapluie qui façonne toutes les autres décisions de conception d'un système. En dessous, on trouve plusieurs couches distinctes dont on parle comme si elles étaient interchangeables, et elles ne le sont pas :

- **Architectures et styles architecturaux** — monolithe, microservices, hexagonal, clean, onion, orienté événements, etc. Ils décrivent comment un système est découpé et où se situent ses frontières.
- **Patterns** — CQRS, Event Sourcing, MVVM. Ils décrivent une forme récurrente précise que l'on applique à l'intérieur ou à travers ces frontières.
- **Pratiques** — Domain-Driven Design, Test-Driven Development. Ce ne sont pas des architectures du tout, mais elles changent la façon dont une architecture est réellement construite et reste honnête dans le temps.

Ces catégories ne forment pas une taxonomie figée — il est légitime de ne pas être d'accord sur où s'arrête Onion et où commence Clean, ou sur le fait que l'orienté événements soit une architecture ou un style. Considérez le regroupement ci-dessus comme la façon dont ce cours organise la matière, pas comme une classification définitive.

Ce cours parcourt les trois couches, une leçon à la fois. L'objectif n'est pas de couronner une "meilleure" architecture — c'est de pouvoir regarder un projet réel et savoir laquelle de ces approches lui correspond vraiment, lesquelles sont du cargo-culting, et comment les combiner sans créer une usine à indirections que plus personne ne saura naviguer six mois plus tard.

Chaque leçon est courte, assumée, et accompagnée d'un dépôt que vous pouvez cloner et exécuter — du code, pas seulement des diagrammes. Les dépôts sont publiés leçon par leçon ; une leçon qui n'en a pas encore un est signalée ci-dessous.

## 01. Clean Architecture : expliquée et passée au crible

La vraie contribution de Clean Architecture n'est pas le diagramme en cercles concentriques — c'est la Dependency Rule : les dépendances du code source ne pointent que vers l'intérieur, vers le domaine, jamais vers l'extérieur, vers les frameworks ou l'infrastructure. Tout le reste, les noms précis des couches, que vous l'appeliez "Application" ou "UseCases", c'est de la nomenclature, pas de la substance.

Elle justifie sa complexité dans les systèmes avec une vraie logique métier qui mérite d'être protégée des changements de framework : des bases de code durables, des équipes assez grandes pour que "où va ce code" ait besoin d'une réponse sur laquelle tout le monde s'accorde. C'est excessif pour des services de type CRUD sans véritables règles métier, où vous passerez plus de temps à mapper entre les couches que ce mapping ne vous en fera jamais gagner.

**Dépôt :** [clean-architecture-dotnet10](https://github.com/AdrianBailador/clean-architecture-dotnet10) — une API de prise de commande en .NET 10 : `Domain` → `Application` → `Infrastructure` (EF Core) → `Api` (minimal APIs), 26 tests, CI à chaque push.

### La règle, imposée par un test, pas par un diagramme

La plupart des dépôts "Clean Architecture" imposent la Dependency Rule par convention et espèrent juste que personne ne la casse dans une PR faite dans la précipitation. Celui-ci l'impose avec un test par réflexion qui fait échouer le build dès qu'elle est violée :

```csharp
[Fact]
public void Domain_does_not_reference_any_Entity_Framework_package()
{
    Assert.DoesNotContain(
        ReferencedAssemblyNames(DomainAssembly),
        name => name.StartsWith("Microsoft.EntityFrameworkCore"));
}
```

Si dans six mois quelqu'un ajoute `using Microsoft.EntityFrameworkCore;` à une classe de `CleanArchitecture.Domain` parce que c'était la voie de moindre résistance, ce test échoue en CI — pas dans une revue de code que personne n'a eu le temps de faire correctement.

### Où vit l'unique règle métier

Cet exemple est construit autour d'une seule chose : une remise fidélité de 10 % sur les commandes de 100 $ ou plus, et l'endroit où elle vit — un seul endroit, exactement.

```csharp
public Money Total()
{
    var subtotal = Subtotal();
    return subtotal.Amount >= LoyaltyDiscountThreshold
        ? subtotal.ApplyDiscount(LoyaltyDiscountPercentage)
        : subtotal;
}
```

`PlaceOrderInteractor`, dans la couche Application, appelle `order.Total()`. Il n'a aucune idée qu'une remise existe. Ni le repository EF Core, ni l'endpoint de la minimal API non plus. C'est la Dependency Rule qui porte ses fruits d'une façon qu'un diagramme ne montre jamais : pour cette règle précise, le seul fichier à modifier est `Order.cs` — toutes les futures règles métier ne resteront pas aussi contenues, mais celles qui appartiennent vraiment au domaine le restent généralement.

### Ce que le dépôt ne cache pas : le piège EF Core

Une première version de cet exemple levait `No suitable constructor was found for the type 'OrderLine'` la première fois qu'elle s'exécutait vraiment, pas à la compilation. L'unique constructeur public d'`OrderLine` prend un paramètre `Money`, et `Money` est mappé comme référence owned, pas comme colonne scalaire — EF Core ne peut donc pas le lier via un constructeur comme il le fait pour un `string` ou un `int`. Le correctif est un constructeur privé, sans paramètre, réservé à EF, pour qu'EF se rabatte sur l'assignation des propriétés via leurs champs de sauvegarde :

```csharp
private OrderLine()
{
    ProductName = string.Empty;
    UnitPrice = Money.Zero;
}
```

C'est exactement le genre de friction que Clean Architecture est censée contenir dans une seule couche, et ici c'est le cas : le correctif vit entièrement dans `OrderLine.cs` au sein de `CleanArchitecture.Domain` et dans la configuration de mapping de `CleanArchitecture.Infrastructure`. `PlaceOrderInteractor`, les tests qui l'exercent et l'endpoint de l'API n'ont jamais eu besoin de changer.

## 02. Architecture Hexagonale : l'essentiel

L'Architecture Hexagonale (Ports et Adaptateurs) et Clean Architecture se recoupent pas mal — les deux imposent la même règle de dépendance vers l'intérieur — mais ce ne sont pas des noms interchangeables pour la même chose ; chacune a son propre vocabulaire et ses propres accents. Le vocabulaire propre à Hexagonal est utile en soi : les **ports** sont des interfaces qui expriment ce dont le cœur applicatif a besoin (un repository, une horloge, une passerelle de paiement) — les placer dans le domaine ou dans une couche application/cas d'usage est un choix de conception, pas une règle — et les **adaptateurs** sont les implémentations concrètes qui se branchent sur ces ports depuis l'extérieur.

Le gain pratique se voit dans les tests : remplacez un adaptateur de base de données par un en mémoire derrière le même port, et vos tests de domaine ne touchent jamais à l'infrastructure. Le piège à surveiller : définir des ports qui laissent fuiter des concepts d'infrastructure (un `IRepository` avec `IQueryable` dans sa signature n'est pas un port, c'est EF Core déguisé en imperméable).

**Dépôt :** [hexagonal-architecture-dotnet10](https://github.com/AdrianBailador/hexagonal-architecture-dotnet10) — une API de réservation de salles en .NET 10 : `Core` (domaine + ports + cas d'usage) occupe le centre, avec `Adapters.Persistence` (EF Core), `Adapters.Infrastructure` (horloge + notifications) et `Api` (minimal APIs) branchés depuis l'extérieur. 18 tests, CI à chaque push.

### Un port avec un fusible, pas juste un nom

La ligne ci-dessus sur l'imperméable d'EF Core n'est pas qu'un avertissement — c'est un test dans ce dépôt. `IBookingRepository` est un port sortant :

```csharp
public interface IBookingRepository
{
    Task<IReadOnlyList<Booking>> GetByRoomIdAsync(Guid roomId, CancellationToken ct = default);
    Task<Booking?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task AddAsync(Booking booking, CancellationToken ct = default);
}
```

Chaque méthode retourne une forme concrète que le cœur comprend déjà, jamais un accès requêtable vers la base de données qui se trouve derrière l'adaptateur. Un test par réflexion parcourt les méthodes de chaque port sortant à la recherche d'`IQueryable` dans un paramètre ou un type de retour, directement ou imbriqué dans un générique, et fait échouer le build dès qu'il en trouve un :

```csharp
[Fact]
public void Outbound_ports_do_not_expose_IQueryable()
{
    foreach (var port in OutboundPortInterfaces())
    {
        foreach (var method in port.GetMethods())
        {
            var typesInSignature = method.GetParameters()
                .Select(p => p.ParameterType)
                .Append(method.ReturnType);

            Assert.DoesNotContain(typesInSignature, LeaksIQueryable);
        }
    }
}
```

(Tronqué par souci de longueur — la version complète dans `PortLeakageTests.cs` inclut `OutboundPortInterfaces()`, qui trouve toutes les interfaces de ports sortants par namespace, et `LeaksIQueryable`, qui parcourt récursivement les arguments génériques pour qu'un `Task<PagedResult<IQueryable<Booking>>>` enfoui ne passe pas non plus entre les mailles.)

C'est la différence entre un principe qu'on écrit dans un README et un principe qu'on impose vraiment.

### Où vit la règle métier, et où elle ne vit pas

L'unique règle que protège cet exemple : une salle ne peut pas avoir deux réservations qui se chevauchent, et on ne peut pas réserver dans le passé. Les deux vivent dans `Booking.Create(...)`, dans le domaine, pas dans la couche API ni dans le repository :

```csharp
public static Booking Create(
    Guid roomId, TimeRange range, string bookedBy,
    DateTimeOffset now, IEnumerable<Booking> existingBookingsForRoom)
{
    if (range.Start < now)
        throw new BookingInPastException(roomId, range);

    if (existingBookingsForRoom.Any(b => b.Range.OverlapsWith(range)))
        throw new DoubleBookingException(roomId, range);

    return new Booking(Guid.NewGuid(), roomId, range, bookedBy);
}
```

Remarquez ce qui *n'est pas* là : aucun `IClock`. Le domaine reçoit un simple `DateTimeOffset now` en valeur — c'est l'interactor, la couche qui dépend vraiment des ports, qui lit `clock.UtcNow` et le transmet. Le domaine reste entièrement libre de tout port ; seul le cas d'usage qui l'orchestre sait que le monde extérieur existe. Cette distinction est facile à perdre dès qu'une base de code compte quelques dizaines d'entités et que quelqu'un décide que ce serait "plus propre" d'injecter `IClock` partout.

Une simplification qu'il vaut la peine de nommer honnêtement : `existingBookingsForRoom` est déjà limité à une seule salle par `GetByRoomIdAsync` avant d'atteindre le domaine, pas à toutes les réservations du système — mais ça reste *toute* la liste de cette salle, remise à une factory statique. C'est très bien tant que la liste de réservations d'une salle reste petite. Une salle avec des années d'historique voudrait que l'interactor réduise d'abord la requête par plage de dates, ou un `HasConflict(range)` dédié sur le repository, plutôt que de matérialiser toute la collection juste pour y chercher un chevauchement.

### Le bug de frontière que les tests existent pour attraper

Une première version de `TimeRange.OverlapsWith` comparait les plages avec `<=` au lieu de `<`, et rejetait chaque réservation consécutive : une réunion de 9h à 10h et une autre commençant à 10h étaient signalées comme un conflit, parce que la comparaison traitait l'instant partagé comme un chevauchement.

```csharp
public bool OverlapsWith(TimeRange other) =>
    Start < other.End && other.Start < End;
```

L'inégalité stricte corrige le problème, mais ce n'est pas le correctif qui est intéressant — c'est le test. `TimeRangeTests.Back_to_back_ranges_do_not_overlap` vérifie exactement le cas qui avait cassé, donc si quelqu'un "simplifie" un jour cette comparaison en revenant à `<=`, le build échoue au lieu de partir en production sans bruit.

## 03. Architecture centrée domaine (Onion)

L'Onion Architecture a été l'une des premières formulations de "les dépendances pointent vers l'intérieur", précédant Clean Architecture de quelques années. Imaginez des couches concentriques — le Modèle de Domaine au centre, les Services de Domaine autour, les Services d'Application ensuite, Infrastructure et UI à l'extérieur — où chaque anneau ne peut référencer que les anneaux qu'il contient.

Ce qu'elle apporte à la discussion et qui mérite d'être retenu : le modèle de domaine ne devrait pas dépendre de préoccupations d'infrastructure ou de framework qui façonnent la façon dont il est écrit. Pas d'interface `IRepository` posée dans la couche domaine mais secrètement modelée par un ORM précis. Une dépendance réellement neutre ne casse pas la règle à elle seule — l'objectif n'est pas "zéro package NuGet", c'est que rien en dehors du domaine ne puisse dicter sa conception.

Cela referme le trio : Clean, Hexagonal et Onion sont la même Dependency Rule décrite trois fois, chacune avec son propre vocabulaire. À partir d'ici, le cours passe aux patterns qui vivent à l'intérieur de ces couches, en commençant par celui que tout le monde pense déjà connaître.

*Dépôt : bientôt disponible.*

## 04. MVC : ce que c'est et comment ça marche

Model-View-Controller précède presque tous les patterns de ce cours, et la plupart des gens qui disent l'utiliser dans une API web utilisent en réalité un découpage Controller-Service-Repository sans aucune vraie "View" en vue — ce qui n'a rien de grave, mais ce n'est pas MVC. L'affirmation réelle du pattern est plus étroite : le Controller gère l'entrée, le Model possède l'état et le comportement, la View le rend, et aucun des trois ne devrait connaître les détails internes des deux autres.

Ça reste le bon choix par défaut pour tout ce qui a des pages rendues côté serveur ou une couche UI fortement couplée. Ça cesse d'être la bonne abstraction dès que votre "logique métier" commence à fuiter dans les contrôleurs parce qu'il n'y a jamais eu de couche explicite où elle aurait pu vivre à la place.

*Dépôt : bientôt disponible.*

## 05. Le pattern MVVM en 10 minutes

L'idée centrale de Model-View-ViewModel est de séparer la View de la logique de présentation via un ViewModel qui expose un état et des commandes auxquels la View se lie (binding). Le binding lui-même peut être à sens unique ou bidirectionnel selon la plateforme — mais c'est le binding bidirectionnel qui a fait de MVVM le choix évident par défaut dans WPF et MAUI, et c'est aussi pourquoi le pattern s'adapte mal à une API HTTP sans état qui n'a, par nature, aucun moteur de binding à exploiter.

Le piège qui mérite d'être nommé : un "ViewModel" qui accumule discrètement de la logique métier parce que c'est la seule classe facile à tester unitairement. Si votre ViewModel fait des appels HTTP ou applique des règles métier au lieu d'exposer un état pour la View, il a cessé d'être un ViewModel pour devenir une couche de service non déclarée.

*Dépôt : bientôt disponible.*

## 06. Vertical Slice Architecture : un regard honnête

Plutôt que de découper une base de code horizontalement par couche technique (contrôleurs, services, repositories), Vertical Slice Architecture la découpe par fonctionnalité : tout ce dont un cas d'usage a besoin — requête, handler, appel de persistance, réponse — vit ensemble, souvent dans un seul fichier. Les handlers façon MediatR sont la façon la plus courante de voir ça en .NET.

Le compromis honnête : on obtient un faible couplage entre fonctionnalités et très peu de cérémonie par cas d'usage, au prix d'une duplication entre slices qui partagent une logique similaire. Cette duplication est souvent le bon choix — partager prématurément entre des fonctionnalités qui vont diverger, c'est la recette pour se retrouver avec une abstraction partagée que plus personne ne peut changer sans risque. C'est le mauvais choix quand la duplication est vraiment une logique identique qui devra changer en même temps des deux côtés.

*Dépôt : bientôt disponible.*

## 07. CQRS : séparer lectures et écritures

CQRS — Command Query Responsibility Segregation — sépare le modèle qui gère les écritures (commandes qui changent l'état) du modèle qui gère les lectures (requêtes qui renvoient des données), plutôt que de faire porter les deux rôles par une seule entité. L'intuition derrière : un modèle d'écriture digne de ce nom impose des invariants et des règles métier, tandis qu'un bon modèle de lecture est dénormalisé et façonné exactement pour ce dont l'UI a besoin. Forcer les deux à passer par le même modèle est un compromis qui ne sert bien ni l'un ni l'autre.

Séparer les modèles ne signifie pas en soi des bases de données séparées — c'est une décision supplémentaire, pas une exigence de CQRS. L'avertissement de Martin Fowler à ce sujet vaut la peine d'être gardé en tête : CQRS est un pattern à utiliser quand la complexité qu'il ajoute se justifie réellement, pas un défaut à appliquer partout par habitude.

En .NET, cela se présente comme deux choses portant le même nom. Le **CQRS léger** — une seule base de données, des handlers de commandes et de requêtes séparés (façon MediatR) — n'est en réalité que l'organisation handler-par-cas-d'usage que Vertical Slice Architecture offre déjà, avec un vocabulaire pour la nommer. Le **CQRS complet** — des stores de lecture et d'écriture réellement séparés, synchronisés via des événements et souvent associés à l'Event Sourcing — est une infrastructure dont la plupart des applications métier n'ont pas besoin. Optez par défaut pour la version légère. Ne passez à des stores séparés que lorsque vos charges de lecture et d'écriture diffèrent assez en échelle ou en forme pour qu'une seule base de données ne puisse pas bien servir les deux.

*Dépôt : bientôt disponible.*

## 08. L'architecture orientée événements expliquée

L'Architecture Orientée Événements inverse le flux requête-réponse habituel : au lieu qu'un appelant demande à un service de faire quelque chose et attende un résultat, un service publie un fait ("OrderPlaced") et quiconque est intéressé y réagit, de façon asynchrone, sans que le publicateur sache ni se soucie de qui écoute. C'est ça qui découple vraiment les services à grande échelle — pas la frontière réseau, mais le fait que producteurs et consommateurs ne partagent aucun contrat au-delà de la forme de l'événement.

La partie qui ne survit pas au contact de la production sans une conception délibérée : la cohérence à terme, l'ordre des messages et les consommateurs idempotents (parce que la livraison "au moins une fois" est la garantie réaliste, pas "exactement une fois"). Adoptez ça quand vous avez besoin d'une déployabilité indépendante et d'un découplage réel entre bounded contexts — pas parce que les appels HTTP synchrones vous paraissent démodés.

*Dépôt : bientôt disponible.*

## 09. Domain-Driven Design sans le jargon

Enlevez le vocabulaire (Aggregates, Bounded Contexts, Ubiquitous Language) et le DDD est une pratique avec une seule exigence centrale : le code devrait utiliser les mêmes mots, et imposer les mêmes règles, que les véritables experts du domaine quand ils parlent du problème. Un `Shipment` qui peut repasser de `Delivered` à `Pending` est un échec DDD avant d'être un bug — le modèle de domaine a autorisé une transition d'état que le monde réel n'autorise pas.

Les patterns tactiques du DDD (les Aggregates comme frontières de cohérence, les Value Objects pour tout ce qui se définit entièrement par ses attributs, les Repositories par racine d'Aggregate) sont la partie que la plupart des équipes adoptent. Le volet stratégique — les Bounded Contexts, et la reconnaissance explicite que "Customer" ne signifie pas la même chose pour la Facturation que pour le Support — est la partie que la plupart des équipes sautent, et c'est généralement la moitié qui aurait évité le bazar d'intégration qu'elles sont en train de déboguer.

*Dépôt : bientôt disponible.*

## 10. Test-Driven Development, appliqué honnêtement

Le Test-Driven Development est une discipline de conception avant d'être une stratégie de test : écrivez un test qui échoue pour le comportement voulu, écrivez le minimum de code pour le faire passer, puis refactorez — rouge, vert, refactor, répété en cycles de quelques minutes, pas d'heures. Les tests qui sortent de cette boucle sont un effet de bord ; le véritable produit est une conception à laquelle on n'a jamais laissé la chance d'accumuler du code non testé dès le départ.

Là où le TDD se justifie vraiment : la logique avec de vraies ramifications et des cas limites — règles métier, calculs, machines à états — où écrire le test en premier vous oblige à nommer le comportement avant de l'implémenter. Là où c'est du cargo cult : le code de câblage, les DTO, tout ce qui n'est qu'un simple passe-plat vers un framework, où écrire le test en premier ajoute de la cérémonie sans ajouter de pression de conception. Le piège qui mérite d'être nommé : des équipes qui mesurent le succès du TDD au pourcentage de couverture plutôt qu'au fait que les tests aient un jour attrapé une régression — 100 % de couverture sur des getters triviaux prouve de la discipline, pas de la sécurité.

*Dépôt : bientôt disponible.*

---

De nouvelles leçons et de nouveaux dépôts sont ajoutés progressivement. Abonnez-vous ci-dessous pour être prévenu à la sortie de la prochaine.
