---
title: "Traçage distribué dans ASP.NET Core : du HTTP à la file d'attente avec OpenTelemetry"
summary: "OpenTelemetry gère automatiquement la moitié HTTP d'une trace distribuée : deux services, une trace, zéro câblage manuel. L'échec intéressant se situe un saut plus loin, au moment où cette même requête bascule vers une file d'attente. Deux vrais services ASP.NET Core, une trace capturée dans Jaeger, et le point exact où le contexte arrête de se propager silencieusement, sauf si vous le transportez vous-même."
date: "2026-08-24"
tags: ["dotnet", "csharp", "aspnetcore", "opentelemetry", "observability", "distributed-tracing", "microservices", "devops"]
heroImage: "Distributed.png"
---

![Traçage distribué dans ASP.NET Core : du HTTP à la file d'attente avec OpenTelemetry – par Adrian Bailador Panero](Distributed.png)

Chaque health check que j'ai écrit [répond bien à une question](/blog/54-health-checks-aspnetcore) : est-ce que cette dépendance est accessible en ce moment. Chaque [probe Kubernetes](/blog/55-kubernetes-probes-dotnet) répond à une question plus étroite : ce pod doit-il continuer à recevoir du trafic. Aucune des deux ne répond à la question qui réveille vraiment quelqu'un à 2h du matin : *cette requête précise a pris 900ms, et lequel des quatre services qu'elle a traversés a passé ce temps à faire quoi ?*

Cet article a un seul objectif : suivre une seule requête à travers un appel HTTP entre deux vrais services, puis trouver le point exact où ce suivi arrête de fonctionner. Ce n'est pas l'appel HTTP. OpenTelemetry gère ça gratuitement, et je vais le montrer. C'est un saut plus loin, au moment où cette même requête transmet du travail via une file d'attente. Cette frontière est l'endroit où la plupart des configurations de traçage deviennent aveugles en production, et c'est la partie qu'aucun guide de démarrage ne couvre, parce que ces guides n'appellent jamais qu'un seul service depuis un autre en HTTP.

Tout ce qui suit vient d'une exécution réelle : deux API ASP.NET Core et Jaeger, connectées avec `docker compose up`, sans compte cloud ni agent impliqué. Le dépôt est lié en bas de page.

## De quoi une trace est réellement constituée

Une **trace** est un arbre de **spans**. Chaque span est une unité de travail (une requête HTTP, un appel base de données, un bloc de logique métier), avec une heure de début, une durée et un parent. Ce qui en fait une trace *distribuée* plutôt qu'un tas de logs sans lien, c'est le standard **W3C Trace Context** : un en-tête HTTP `traceparent` portant l'ID de trace et l'ID du span appelant, attaché à chaque requête sortante et lu par le serveur receveur pour rattacher ses propres spans au même arbre.

Vous n'écrivez pas cet en-tête à la main. `OpenTelemetry.Instrumentation.AspNetCore` le lit à l'entrée, `OpenTelemetry.Instrumentation.Http` l'écrit à la sortie, et les deux paquets s'accordent sur le format parce que c'est une spécification, pas une convention de fournisseur. Câblez les deux dans deux services et la trace traverse la frontière des processus gratuitement.

## Le dispositif : deux services, une trace

La démo est délibérément petite : `OrdersApi` reçoit une requête, appelle `PricingApi` en HTTP, enregistre le résultat dans SQLite via EF Core, et met en file une notification. `PricingApi` fait une seule chose : calculer un prix, assez lentement pour que cela apparaisse comme un vrai span. Voici l'enregistrement OpenTelemetry complet d'`OrdersApi` :

```csharp
const string ServiceName = "orders-api";
var activitySource = new ActivitySource(ServiceName);

builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService(
        serviceName: ServiceName,
        serviceVersion: "1.0.0"))
    .WithTracing(tracing => tracing
        .AddSource(ServiceName)
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddEntityFrameworkCoreInstrumentation()
        .AddOtlpExporter(otlp =>
        {
            otlp.Endpoint = new Uri(builder.Configuration["Otlp:Endpoint"] ?? "http://localhost:4317");
        }));
```

`AddAspNetCoreInstrumentation` et `AddHttpClientInstrumentation` forment la paire qui rend automatique la propagation entre processus, et `AddEntityFrameworkCoreInstrumentation` (encore en version bêta du paquet au moment de l'écriture) transforme `SaveChangesAsync` en son propre span sans toucher une seule ligne du `DbContext`. `AddOtlpExporter` envoie tout vers Jaeger en gRPC sur le port 4317, le même endpoint OTLP que n'importe quel autre backend (Tempo, Application Insights, Honeycomb) accepterait aussi. Rien ici n'est spécifique à Jaeger.

L'auto-instrumentation couvre "une requête a eu lieu". Elle n'a aucune idée de ce que votre code faisait *réellement*, et c'est à cela que sert `ActivitySource`. Le mode de défaillance quand on se trompe ici est silencieux, et c'est exactement pourquoi il faut être prudent. `new ActivitySource(ServiceName)` crée une source sur laquelle votre code appelle `StartActivity` ; `.AddSource(ServiceName)` est ce qui abonne le SDK OpenTelemetry à cette source précise, par son nom. Si les deux chaînes se désynchronisent — une faute de frappe, un copier-coller venu d'un autre service — `StartActivity` ne lèvera pas d'exception, ne loggera rien, elle retournera simplement `null`. `ActivitySource.StartActivity`, dans la bibliothèque de base, vérifie si un listener est abonné avant de créer quoi que ce soit, et s'il n'y en a aucun, il n'y a rien à créer. Chaque appel `activity?.SetTag(...)` qui suit devient alors un no-op silencieux, et le span n'a tout simplement jamais existé du point de vue de Jaeger. Utiliser la même constante `ServiceName` pour les deux appels, comme le fait l'extrait ci-dessus, n'est pas un choix de style. C'est toute la correction de cette classe de bug.

Une fois la source câblée, un span manuel ressemble à ceci :

```csharp
using var activity = activitySource.StartActivity("CalculatePrice");
activity?.SetTag("product.id", productId);
activity?.SetTag("order.quantity", quantity);

var delayMs = Random.Shared.Next(80, 260);
await Task.Delay(delayMs);

activity?.SetTag("pricing.total", (double)total);
```

Le span manuel de `PricingApi` enveloppe la logique de calcul de prix elle-même, étiqueté avec les données métier qui ont fait que cet appel précis a pris le temps qu'il a pris. `OrdersApi` fait la même chose autour de son étape de validation. `SetStatus(ActivityStatusCode.Error, ...)` marque un span comme échoué quand la validation rejette la requête ; ce statut est ce qui fait apparaître une mauvaise requête visiblement en rouge dans la cascade de la trace, au lieu d'être juste une case verte de plus.

## Lire la trace réelle

```bash
docker compose up --build
curl -X POST http://localhost:5080/orders \
  -H "Content-Type: application/json" \
  -d '{"productId": 42, "quantity": 3}'
```

Ouvrez `http://localhost:16686`, choisissez `orders-api` dans le menu déroulant des services, et ouvrez la trace `POST /orders`. Voici une capture réelle de cette requête exacte, pas une maquette :

![Cascade de trace Jaeger pour POST /orders, montrant six spans entre orders-api et pricing-api avec des durées réelles](jaeger-trace.png)

Sous forme d'arbre étiqueté, avec les durées réellement rapportées par Jaeger :

```
POST /orders (429.41ms)
├── ValidateOrder (76µs)
├── GET (261.62ms)                          — orders-api, instrumentation HttpClient
│   └── GET /pricing/{productId:int} (236.3ms)  — pricing-api
│       └── CalculatePrice (192.81ms)           — pricing-api
└── main → /app/orders.db (13.13ms)          — orders-api, EF Core SaveChangesAsync
```

Deux choses sont faciles à mal interpréter ici.

Le span `GET` (261.62ms) appartient à `orders-api` : c'est la vue de `HttpClient` sur l'appel, chronométrée depuis juste avant l'envoi de la requête jusqu'à juste après le retour de la réponse. Le span `GET /pricing/{productId:int}` imbriqué à l'intérieur (236.3ms) appartient à `pricing-api` : c'est la vue du serveur, chronométrée depuis la réception de la requête jusqu'à l'envoi de la réponse. Les ~25ms d'écart entre les deux correspondent aux deux allers-retours réseau, et dans la cascade cela apparaît exactement comme ça : un petit espace avant que la barre interne ne commence et un autre après qu'elle se termine, pas un span étiqueté séparément. W3C Trace Context garantit que les deux spans se relient en une seule trace ; il ne garantit pas que le temps réseau obtienne sa propre case.

L'autre, c'est ce nom, `main`. L'étiquette de peer de Jaeger explique pourquoi : `orders-api → /app/orders.db main`. J'ai vérifié plutôt que supposé : `new SqliteConnection("Data Source=orders.db").Database` renvoie la chaîne littérale `"main"`, toujours, quel que soit le nom du fichier. C'est le nom propre de SQLite pour la base de données principale attachée à une connexion, et le paquet d'instrumentation EF Core lit cette propriété `Database` telle quelle comme nom de span. Le chemin réel du fichier se trouve dans l'annotation de peer juste à côté. Le vôtre dira aussi `main`, sur n'importe quelle base SQLite, jusqu'au jour où vous ferez un `ATTACH` d'une seconde base. Petit détail, mais exactement le genre qui piège les gens s'ils n'ont jamais vérifié.

## Là où ça casse réellement

Les systèmes réels n'appellent pas seulement un service depuis un autre en HTTP ; ils transmettent aussi du travail via une file d'attente : publier maintenant, un autre processus consomme plus tard. Cette frontière ne propage pas le contexte de trace automatiquement, et la raison est simple : il n'y a pas de contexte d'exécution partagé entre "la requête qui a écrit le message" et "la boucle en arrière-plan qui le lit", même quand les deux s'exécutent dans le même processus.

J'ai construit exactement cette frontière dans `OrdersApi`. Après avoir enregistré la commande, le handler écrit une notification sur un `Channel<T>` en mémoire, et un `BackgroundService` la lit séparément, un substitut délibérément minimal pour un vrai broker de messages, choisi spécifiquement parce qu'il rend l'échec reproductible sans RabbitMQ ni Service Bus dans la boucle :

```csharp
// dans le handler POST /orders
var parentContext = propagateTraceContext ? Activity.Current?.Context : null;
await notifications.Writer.WriteAsync(new OrderNotification(order.Id, parentContext));
```

```csharp
// dans NotificationBackgroundService
using var activity = activitySource.StartActivity(
    "ProcessOrderNotification",
    ActivityKind.Consumer,
    parentContext: notification.ParentContext ?? default);
```

`OrdersApi__PropagateTraceContext` vaut `false` par défaut dans `docker-compose.yml`. Quand c'est désactivé, `parentContext` est toujours `null`, `StartActivity` reçoit `default(ActivityContext)`, et OpenTelemetry traite cela comme "pas de parent" : une toute nouvelle trace racine. Même commande, deux traces déconnectées dans Jaeger :

```
SANS PROPAGATION (par défaut)

  POST /orders ─────────────────────────  Trace A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  └── main

  ProcessOrderNotification ──────────────  Trace B — pas de parent, pas de lien retour


AVEC PROPAGATION (OrdersApi__PropagateTraceContext=true)

  POST /orders ─────────────────────────  Trace A
  ├── ValidateOrder
  ├── GET → CalculatePrice
  ├── main
  └── ProcessOrderNotification            — même trace, liée
```

Je l'ai exécuté dans les deux sens et confirmé les deux arbres dans l'interface Jaeger. Basculer le flag ne change rien à `Channel<T>` ni au `BackgroundService`. La seule chose qui change, c'est si `Activity.Current?.Context`, capturé *alors qu'on est encore à l'intérieur de la requête*, est transporté à travers la frontière comme donnée, au lieu d'être laissé tomber.

Capturez l'`ActivityContext` avant de transmettre le travail, transportez-le avec le message (un en-tête, dans un vrai broker), et passez-le explicitement à `StartActivity` du côté consommateur : voilà la version honnête de "propager le contexte de trace à travers une file d'attente". Un message Service Bus ou un enregistrement Kafka nécessitent exactement le même traitement que ce canal en mémoire, parce que le problème sous-jacent est identique dans les deux cas. Le contexte d'exécution du consommateur n'a jamais été connecté à celui du producteur en premier lieu, et rien dans l'infrastructure de messagerie ne corrige ça tout seul.

## Corréler les logs avec la trace

Une fois qu'`Activity.Current` existe, l'utiliser dans une ligne de log ne coûte rien :

```csharp
logger.LogInformation(
    "Created order {OrderId} for product {ProductId} (traceId={TraceId})",
    order.Id, order.ProductId, Activity.Current?.TraceId);
```

Un seul champ, et vous pouvez passer de "j'ai trouvé une ligne de log lente" à "voici la trace exacte dans Jaeger" sans un second backend d'observabilité. Collez l'ID de trace dans la barre de recherche et vous regardez la même requête.

## Ce que je n'ai pas couvert

Ceci porte sur l'instrumentation et la propagation : ce qu'une trace contient réellement et où cela casse. Ça ne couvre pas la stratégie d'échantillonnage pour un volume de production, les exemplaires reliant les métriques aux traces, ni une vraie intégration avec un broker de messages à la place du substitut en mémoire. Ce sont les couches suivantes une fois que la forme de base est solide, et le pattern de capture d'`ActivityContext` ci-dessus est celui que vous réutiliseriez dans chaque cas.

Le code complet et fonctionnel (les deux services, les Dockerfiles, `docker-compose.yml`, et le bouton pour basculer entre la trace cassée et la trace corrigée) est dans le dépôt compagnon : [opentelemetry-tracing-dotnet](https://github.com/AdrianBailador/opentelemetry-tracing-dotnet).
