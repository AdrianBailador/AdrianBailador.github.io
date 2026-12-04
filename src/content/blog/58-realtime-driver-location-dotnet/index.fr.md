---
title: "Suivi en temps réel de la position des chauffeurs en .NET : Redis GEO, buffer d'état et SignalR"
summary: "Uber traite des millions de mises à jour GPS chaque seconde. Voici comment construire en .NET le même pipeline de suivi de position en temps réel — de la mise à jour du chauffeur à la carte du passager — avec Redis GEO, un buffer d'état mutable et SignalR."
date: "2026-05-11"
tags: ["dotnet", "csharp", "redis", "signalr", "architecture", "production"]
series: "Conception d'un système façon Uber en .NET"
seriesPart: 1
---

![Real-time Driver Location Tracking in .NET – by Adrian Bailador Panero](realtime-driver-location.png)

Toutes les quatre secondes, chaque chauffeur Uber actif envoie ses coordonnées GPS à un serveur.

Au pic, cela représente environ 5 millions de mises à jour par minute — avant même de compter les passagers qui regardent leur chauffeur se déplacer sur une carte en temps réel. Le pipeline de localisation est le cœur battant de toute la plateforme. S'il ralentit, chauffeurs et passagers se désynchronisent. S'il tombe, l'application devient inutilisable.

Construire quelque chose de ce genre en .NET est un bon exercice pour savoir quand *ne pas* se tourner vers une base de données. Les données de localisation sont à haute fréquence, de courte durée de vie, et géospatiales. Une base de données relationnelle s'effondrerait sous cette charge d'écriture. Ce dont on a besoin, c'est de Redis.

Ceci est le premier article d'une mini-série sur la conception d'un système façon Uber en .NET. Ici, nous construisons le pipeline de suivi de position. Dans les deux prochains articles, nous couvrirons la machine à états du trajet et la conception complète du système.

## Le problème en termes concrets

Avant d'écrire du code, il est utile de rendre les chiffres concrets :

- **5 millions de chauffeurs actifs** au pic, chacun envoyant une mise à jour GPS toutes les 4 secondes
- **~1,25 million d'écritures par seconde** au niveau de la couche Redis
- **Les passagers** regardent un point se déplacer sur une carte — les mises à jour doivent paraître instantanées (moins d'une seconde de latence)
- **L'appariement de chauffeurs** — quand un passager demande une course, le système doit trouver des chauffeurs disponibles dans un rayon donné, en quelques millisecondes

Une implémentation naïve stocke chaque mise à jour dans une table SQL. Après deux minutes de charge, cela devient une table de 150 millions de lignes avec une file d'écriture engorgée à perte de vue. Ce n'est pas le goulot d'étranglement qu'on veut déboguer à 23h.

L'architecture que nous allons construire à la place :

![Architecture – by Adrian Bailador Panero](diagram.png)
## Étape 1 : Modéliser la mise à jour de position

Restons simples. Une mise à jour de position est un message léger :

```csharp
public record LocationUpdate(
    string DriverId,
    double Latitude,
    double Longitude,
    DateTimeOffset Timestamp);
```

Le chauffeur envoie ceci toutes les quatre secondes. On ne stocke pas d'historique ici — c'est une préoccupation séparée pour l'analytique. Ce qu'on stocke, c'est la *position actuelle*.

## Étape 2 : Le buffer d'état de localisation

Le premier réflexe ici est d'utiliser une file — `Channel<T>`, un bus de messages, quelque chose qui retient les mises à jour jusqu'à ce qu'elles puissent être traitées. Ce réflexe est erroné pour ce problème.

Une file implique que chaque élément compte. Dans le suivi de position, seule la position *la plus récente* par chauffeur compte. Si un chauffeur envoie 10 mises à jour pendant que le processeur est occupé, 9 d'entre elles sont du bruit — on n'a besoin que de la plus récente. Une file conserve les 10 et les traite dans l'ordre ; au moment où elle atteint la mise à jour 10, elle traite de l'historique, pas du présent.

Le bon modèle est un état mutable par chauffeur. Un `ConcurrentDictionary<string, LocationUpdate>` où chaque écriture écrase simplement la valeur précédente :

```csharp
public class LocationStateBuffer
{
    private readonly ConcurrentDictionary<string, LocationUpdate> _latest = new();
    private readonly ConcurrentDictionary<string, byte> _dirty = new();

    public void Update(LocationUpdate update)
    {
        _latest[update.DriverId] = update;
        _dirty[update.DriverId] = 0;
    }

    public IReadOnlyList<LocationUpdate> TakeSnapshot()
    {
        var snapshot = new List<LocationUpdate>();
        foreach (var driverId in _dirty.Keys.ToArray())
        {
            if (_dirty.TryRemove(driverId, out _) && _latest.TryGetValue(driverId, out var update))
                snapshot.Add(update);
        }
        return snapshot;
    }
}
```

L'ensemble `_dirty` suit quels chauffeurs ont envoyé des mises à jour depuis le dernier vidage. `TakeSnapshot` ne retourne que ces chauffeurs — si un chauffeur n'a pas bougé, il n'y a rien à écrire dans Redis. Cela signifie que le vidage est proportionnel à l'activité, pas au nombre total de chauffeurs.

Les écritures du endpoint sont en O(1) et ne bloquent jamais, quoi que fasse le processeur en arrière-plan :

```csharp
app.MapPost("/drivers/{driverId}/location", (
    string driverId,
    LocationUpdateRequest request,
    LocationStateBuffer buffer) =>
{
    buffer.Update(new LocationUpdate(driverId, request.Latitude, request.Longitude, DateTimeOffset.UtcNow));
    return Results.Accepted();
});
```

Pas de débordement. Pas de mises à jour périmées bloquant les plus récentes. Une limitation de débit naturelle intégrée — si un chauffeur envoie 10 mises à jour entre deux vidages, une seule écriture Redis a lieu.

## Étape 3 : Redis GEO

Redis dispose d'un type de données géospatial natif adossé à des sorted sets. Les commandes clés :

- `GEOADD key longitude latitude member` — stocke ou met à jour une position
- `GEOSEARCH key FROMMEMBER member BYRADIUS radius unit` — trouve tous les membres dans un rayon
- `GEOPOS key member` — obtient la position actuelle d'un membre

Avec StackExchange.Redis :

```csharp
public class RedisLocationStore
{
    private readonly IDatabase _db;
    private const string DriversKey = "drivers:locations";

    public RedisLocationStore(IConnectionMultiplexer redis)
    {
        _db = redis.GetDatabase();
    }

    public async Task UpdateAsync(LocationUpdate update)
    {
        await _db.GeoAddAsync(DriversKey, new GeoEntry(
            longitude: update.Longitude,
            latitude: update.Latitude,
            member: update.DriverId));
    }

    public async Task<IEnumerable<NearbyDriver>> FindNearbyAsync(
        double latitude,
        double longitude,
        double radiusKm)
    {
        var results = await _db.GeoSearchAsync(
            DriversKey,
            longitude, latitude,
            new GeoSearchCircle(radiusKm, GeoUnit.Kilometers),
            options: GeoRadiusOptions.WithDistance | GeoRadiusOptions.WithCoordinates);

        return results.Select(r => new NearbyDriver(
            DriverId: r.Member.ToString(),
            DistanceKm: r.Distance ?? 0,
            Latitude: r.Position?.Latitude ?? 0,
            Longitude: r.Position?.Longitude ?? 0));
    }
}

public record NearbyDriver(string DriverId, double DistanceKm, double Latitude, double Longitude);
```

`GEOSEARCH` retourne les chauffeurs triés par distance et est suffisamment rapide pour être interrogé à chaque demande de passager — il s'exécute en O(N+log(M)) où N est la taille de l'ensemble de résultats, pas le nombre total de chauffeurs.

Une remarque importante : Redis GEO stocke les positions sous forme de flottants compressés, donc il y a une petite perte de précision (~0,6 mm d'erreur). Pour la navigation, c'est négligeable. Ce qui compte, c'est qu'une `GEOSEARCH` retournant les 10 chauffeurs les plus proches dans un rayon de 5 km se termine en moins d'une milliseconde, même avec des millions de positions stockées.

## Étape 4 : Le processeur en arrière-plan

Le `BackgroundService` vide le buffer d'état vers Redis toutes les 500 ms via `PeriodicTimer` :

```csharp
public class LocationProcessorService : BackgroundService
{
    private readonly LocationStateBuffer _buffer;
    private readonly ILocationStore _store;
    private readonly IHubContext<DriverLocationHub> _hub;
    private readonly ILogger<LocationProcessorService> _logger;

    private static readonly TimeSpan FlushInterval = TimeSpan.FromMilliseconds(500);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(FlushInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var updates = _buffer.TakeSnapshot();
            if (updates.Count == 0) continue;

            foreach (var update in updates)
            {
                try
                {
                    await _store.UpdateAsync(update);

                    await _hub.Clients
                        .Group($"watching:{update.DriverId}")
                        .SendAsync("DriverMoved", new
                        {
                            update.DriverId,
                            update.Latitude,
                            update.Longitude,
                            update.Timestamp
                        }, stoppingToken);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Failed flushing location for driver {DriverId}", update.DriverId);
                }
            }
        }
    }
}
```

`PeriodicTimer` est la manière idiomatique en .NET 6+ d'exécuter un travail périodique dans un service hébergé — il ne dérive pas (chaque tick est mesuré depuis le début du tick précédent, pas depuis sa fin) et l'annulation est gérée automatiquement.

Chaque vidage ne touche que les chauffeurs ayant envoyé des mises à jour depuis le dernier tick. Si aucun chauffeur n'a bougé, `TakeSnapshot` retourne une liste vide et la boucle passe immédiatement. L'écriture Redis et le push SignalR sont indépendants — un push échoué ne bloque pas la mise à jour Redis, et une seule notification UI manquée est invisible pour le passager.

## Étape 5 : Hub SignalR

Le passager ouvre une connexion WebSocket lorsqu'il suit une course. Il rejoint un groupe nommé d'après le chauffeur qu'il surveille :

```csharp
public class DriverLocationHub : Hub
{
    public async Task WatchDriver(string driverId)
    {
        // Quitte d'abord tout groupe précédent
        var previousDriver = Context.Items["watchingDriver"] as string;
        if (previousDriver is not null)
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"watching:{previousDriver}");

        await Groups.AddToGroupAsync(Context.ConnectionId, $"watching:{driverId}");
        Context.Items["watchingDriver"] = driverId;
    }

    public async Task StopWatching()
    {
        var driverId = Context.Items["watchingDriver"] as string;
        if (driverId is not null)
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"watching:{driverId}");
    }
}
```

Côté client (TypeScript minimal) :

```typescript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/driver-location")
    .withAutomaticReconnect()
    .build();

connection.on("DriverMoved", (data) => {
    updateDriverMarker(data.driverId, data.latitude, data.longitude);
});

await connection.start();
await connection.invoke("WatchDriver", driverId);
```

Le `withAutomaticReconnect()` est critique : les connexions mobiles coupent sans cesse. Sans lui, un bref accroc réseau laisse le passager avec une carte figée, sans aucune indication que quelque chose ne va pas.

## Étape 6 : Tout assembler

```csharp
var builder = WebApplication.CreateBuilder(args);

// Redis
var redis = await ConnectionMultiplexer.ConnectAsync(builder.Configuration["Redis:ConnectionString"]!);
builder.Services.AddSingleton<IConnectionMultiplexer>(redis);
builder.Services.AddSingleton<ILocationStore, RedisLocationStore>();

// Buffer d'état de localisation — état mutable par chauffeur, vidé périodiquement
builder.Services.AddSingleton<LocationStateBuffer>();

// SignalR — ajoutez .AddStackExchangeRedis(...) lors du passage à l'échelle horizontale
builder.Services.AddSignalR();

// Processeur en arrière-plan
builder.Services.AddHostedService<LocationProcessorService>();

var app = builder.Build();

app.MapPost("/drivers/{driverId}/location", (
    string driverId,
    LocationUpdateRequest request,
    LocationStateBuffer buffer) =>
{
    buffer.Update(new LocationUpdate(driverId, request.Latitude, request.Longitude, DateTimeOffset.UtcNow));
    return Results.Accepted();
});

app.MapHub<DriverLocationHub>("/hubs/driver-location");

app.MapGet("/drivers/nearby", async (
    double lat, double lon, double radius,
    ILocationStore store) =>
{
    var drivers = await store.FindNearbyAsync(lat, lon, radius);
    return Results.Ok(drivers);
});

app.Run();
```

## Gérer la montée en charge

La version mono-instance ci-dessus fonctionne bien jusqu'à quelques milliers de chauffeurs concurrents. Quand on a besoin de monter en charge horizontalement, deux choses changent :

**Le backplane SignalR.** Par défaut, SignalR ne pousse qu'aux connexions sur la même instance de serveur. Avec plusieurs instances, une mise à jour de chauffeur arrivant à l'instance A n'atteindra pas un passager connecté à l'instance B. La solution est un backplane Redis :

```csharp
builder.Services.AddSignalR()
    .AddStackExchangeRedis(builder.Configuration["Redis:ConnectionString"]!);
```

Une seule ligne, et SignalR utilise le pub/sub de Redis pour diffuser les messages à travers toutes les instances.

**Le buffer d'état est propre à chaque instance.** `LocationStateBuffer` est en mémoire — il ne survit pas aux redémarrages et ne s'étend pas sur plusieurs instances. Pour ce cas d'usage, c'est acceptable : les chauffeurs renvoient leur position toutes les 4 secondes, donc après un redémarrage, le buffer se remplit en quelques secondes sans impact visible pour l'utilisateur.

## Ce que fait réellement Uber

L'architecture réelle d'Uber est plus complexe — ils utilisent un système de partitionnement géospatial personnalisé appelé H3 (indexation géospatiale hiérarchique hexagonale), partitionnent les mises à jour des chauffeurs par ville et région, et traitent les données de localisation via un pipeline de streaming (Apache Kafka → Flink). Leur système de dispatch est un service séparé avec son propre algorithme d'appariement.

Ce que nous avons construit capture la forme essentielle : un chemin d'écriture rapide qui ne bloque pas sur la persistance, un index géospatial Redis qui répond « qui est à proximité ? » en quelques millisecondes, et un canal WebSocket qui maintient la carte du passager en direct.

Les différences portent sur l'échelle et la complexité opérationnelle, pas sur l'orientation architecturale. Les briques de base sont les mêmes.

## Erreurs courantes

### Erreur 1 : Écrire la position directement en SQL

```csharp
// ❌ Chaque mise à jour GPS frappe la base de données
await _dbContext.DriverLocations.AddAsync(new DriverLocation
{
    DriverId = update.DriverId,
    Latitude = update.Latitude,
    Longitude = update.Longitude,
    Timestamp = update.Timestamp
});
await _dbContext.SaveChangesAsync();
```

Cela fonctionne en développement et s'effondre en production. La position est une donnée éphémère — on n'a besoin que de la position actuelle, pas de chaque position. Si on a besoin d'un historique pour l'analytique, on écrit vers un entrepôt de séries temporelles ou un flux en append-only de façon asynchrone, pas en ligne dans le chemin de la requête.

### Erreur 2 : Bloquer le thread HTTP sur Redis

```csharp
// ❌ La requête du chauffeur bloque jusqu'à ce que Redis confirme l'écriture
await _redis.GeoAddAsync(DriversKey, new GeoEntry(lon, lat, driverId));
return Results.Ok();
```

Redis est rapide, mais ajouter des E/S réseau à chaque requête de chauffeur sérialise votre débit. Le buffer d'état découple le temps de réponse HTTP du temps d'écriture Redis — le chauffeur reçoit un `202` en microsecondes, et Redis se met à jour au prochain tick de vidage.

### Erreur 3 : Utiliser une file quand on a besoin d'un état mutable

```csharp
// ❌ Le Channel met en file chaque mise à jour — traite des positions périmées
Channel.CreateBounded<LocationUpdate>(new BoundedChannelOptions(10_000)
{
    FullMode = BoundedChannelFullMode.DropOldest
});
```

Une file avec `DropOldest` abandonne de manière imprévisible sous charge et traite des positions intermédiaires déjà obsolètes au moment où le consommateur les atteint. Le suivi de position est un problème d'état, pas de passage de messages. Modélisez-le comme un état.

### Erreur 4 : Un groupe SignalR par course plutôt que par chauffeur

```csharp
// ❌ Nommer le groupe d'après la course
await Groups.AddToGroupAsync(connectionId, $"trip:{tripId}");
```

Les ID de course changent avec les reprises et les réassignations. Les ID de chauffeur non. Nommez le groupe d'après le chauffeur, et le passager rejoint/quitte au fil des changements d'affectation.

### Erreur 5 : Oublier le backplane en montant en charge SignalR

```csharp
// ❌ Plusieurs instances, aucun backplane
// Les mises à jour du chauffeur arrivent à l'instance A, le passager est connecté à l'instance B
// → la carte du passager se gèle
builder.Services.AddSignalR(); // .AddStackExchangeRedis(...) manquant
```

C'est le bug de production le plus courant dans les déploiements SignalR. Tout fonctionne sur une seule instance en développement et se casse silencieusement quand on passe à deux.

## Conclusion

Le pipeline de suivi de position est un bon exemple de l'adéquation entre abstraction et problème. Les mises à jour GPS sont à haute fréquence, de courte durée de vie et géospatiales — on les modélise donc comme un état mutable (pas une file), on les indexe dans Redis GEO (pas une table relationnelle), et on pousse les changements en temps réel via SignalR (pas du polling).

Rien de tout cela n'a nécessité un framework lourd ou un doctorat en systèmes distribués. C'est un `ConcurrentDictionary`, un sorted set Redis, et un groupe WebSocket — des primitives .NET standards combinées pour traiter un problème de montée en charge authentiquement difficile.

Dans le prochain article, nous construirons la machine à états du trajet : comment une course passe de `Requested` à `Completed`, comment gérer des transitions d'état concurrentes, et comment persister le cycle de vie avec EF Core.

---

*Partie 1 de la série [Conception d'un système façon Uber en .NET](#).*

*Code source complet : [github.com/AdrianBailador/realtime-driver-location-dotnet](https://github.com/AdrianBailador/realtime-driver-location-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/realtime-driver-location-dotnet/issues).*
