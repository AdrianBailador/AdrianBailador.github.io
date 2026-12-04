---
title: "Machines à états en .NET : modéliser le cycle de vie d'une course façon Uber avec EF Core"
summary: "Une course n'est pas qu'une donnée — c'est un cycle de vie. Demandée, assignée, en route, terminée, annulée. Se tromper sur les transitions, et deux chauffeurs acceptent la même course, ou un paiement se déclenche deux fois. Voici comment le modéliser correctement en .NET."
date: "2026-05-17"
tags: ["dotnet", "csharp", "efcore", "architecture", "patterns", "production"]
series: "Conception d'un système façon Uber en .NET"
seriesPart: 2
---

![State Machines in .NET: Modelling Uber's Trip Lifecycle – by Adrian Bailador Panero](trip-state-machine.png)

Un passager ouvre l'application et demande une course. Un chauffeur accepte. Le chauffeur est déjà en route vers le point de prise en charge quand un bug dans le service d'assignation se déclenche une seconde fois — et assigne un chauffeur différent à la même course.

Maintenant, deux chauffeurs se dirigent vers la même adresse, chacun pensant avoir la course. L'un d'eux arrivera, attendra, et partira confus. L'autre terminera la course. Selon lequel est marqué comme terminé en premier, le passager pourrait être facturé deux fois — ou pas du tout.

Voilà ce qui arrive quand on stocke les données d'une course comme une simple ligne dans une base de données sans imposer de transitions d'état valides. Ce n'est pas un problème théorique. C'est le genre de bug qui apparaît en production à 2h du matin un vendredi, après des mois de bon fonctionnement en développement.

Les machines à états résolvent cela. Pas parce qu'elles sont élégantes (bien qu'elles le soient) — mais parce qu'elles rendent les transitions illégales impossibles, pas seulement improbables.

Ceci est la Partie 2 de la série Conception d'un système façon Uber en .NET. Dans la [Partie 1](/blog/58-realtime-driver-location-dotnet), nous avons construit le pipeline de localisation en temps réel. Ici, nous modélisons le cycle de vie de la course : les états, les transitions, la persistance et les conditions de course (race conditions).

## Le cycle de vie de la course

Une course traverse une séquence définie d'états. Chaque état a un ensemble limité de transitions valides — et toute autre transition est un bug.

![The Trip Lifecycle – by Adrian Bailador Panero](diagram-serie2.png)

Les transitions qui comptent le plus sont celles qui *ne sont pas* autorisées. Une course ne peut pas repasser de `Completed` à `InProgress`. Une course `Cancelled` ne peut pas se voir assigner de chauffeur. Un paiement ne peut pas se déclencher sur une course `Requested`. Ce ne sont pas des cas limites — ce sont les frontières qui définissent ce qu'*est* une course.

## Étape 1 : Modéliser les états

Commencez par une énumération qui exprime le cycle de vie complet :

```csharp
public enum TripStatus
{
    Requested,
    DriverAssigned,
    DriverEnRoute,
    InProgress,
    Completed,
    Cancelled,
    PaymentFailed
}
```

Et un record pour les transitions que vous voulez lever comme événements de domaine :

```csharp
public abstract record TripEvent
{
    public Guid TripId { get; init; }
    public DateTimeOffset OccurredAt { get; init; } = DateTimeOffset.UtcNow;
}

public record DriverAssigned(Guid TripId, string DriverId) : TripEvent;
public record TripStarted(Guid TripId) : TripEvent;
public record TripCompleted(Guid TripId, decimal FareAmount) : TripEvent;
public record TripCancelled(Guid TripId, string Reason, string CancelledBy) : TripEvent;
public record PaymentFailed(Guid TripId, string Reason) : TripEvent;
```

## Étape 2 : Les règles de transition

La machine à états n'est qu'un ensemble de règles : étant donné l'état actuel, quelles transitions sont valides ?

```csharp
public static class TripTransitions
{
    private static readonly Dictionary<TripStatus, HashSet<TripStatus>> _allowed = new()
    {
        [TripStatus.Requested]      = [TripStatus.DriverAssigned, TripStatus.Cancelled],
        [TripStatus.DriverAssigned] = [TripStatus.DriverEnRoute, TripStatus.Cancelled],
        [TripStatus.DriverEnRoute]  = [TripStatus.InProgress, TripStatus.Cancelled],
        [TripStatus.InProgress]     = [TripStatus.Completed, TripStatus.Cancelled],
        [TripStatus.Completed]      = [TripStatus.PaymentFailed],
        [TripStatus.PaymentFailed]  = [TripStatus.Completed, TripStatus.Cancelled],
        [TripStatus.Cancelled]      = [],
    };

    public static bool IsAllowed(TripStatus from, TripStatus to)
        => _allowed.TryGetValue(from, out var targets) && targets.Contains(to);

    public static void Validate(TripStatus from, TripStatus to)
    {
        if (!IsAllowed(from, to))
            throw new InvalidTripTransitionException(from, to);
    }
}

public class InvalidTripTransitionException : Exception
{
    public InvalidTripTransitionException(TripStatus from, TripStatus to)
        : base($"Cannot transition trip from {from} to {to}.") { }
}
```

C'est la machine à états en entier. Un dictionnaire. Quand vous ajoutez un nouvel état ou une nouvelle transition, vous changez une ligne. Quand quelqu'un tente une transition illégale, il obtient immédiatement une exception — pas une corruption de données silencieuse.

Une remarque de conception : `Validate` lève une exception, ce qui signifie que sous forte charge concurrente, la génération de la pile d'appels a un coût faible mais mesurable. Si des transitions illégales sont véritablement *attendues* à volume élevé (par exemple, une tempête de réessais frappant une course déjà annulée), envisagez de remplacer l'exception par un type `Result` — le même motif utilisé dans la couche service ci-dessous. La méthode `IsAllowed` existe déjà précisément pour cette vérification sans allouer d'exception. Pour la plupart des systèmes, le chemin par exception convient ; pour des services à très haut débit, cela vaut la peine d'y réfléchir.

## Étape 3 : L'agrégat Trip

La classe `Trip` possède les transitions d'état et lève les événements de domaine. Rien d'extérieur ne peut changer son statut directement. Le `private set` sur chaque propriété n'est pas qu'une question d'encapsulation — c'est une garantie de cohérence des invariants. `DriverId` n'est défini que pendant `AssignDriver`, `FareAmount` seulement pendant `Complete`, `CompletedAt` seulement quand la course se termine réellement. Il n'y a aucun moyen de créer un `Trip` dans un état où `Status` vaut `Completed` mais où `FareAmount` est null, ou où `DriverId` est défini sur une course `Cancelled`. La classe rend ces combinaisons structurellement impossibles :

```csharp
public class Trip
{
    public Guid Id { get; private set; }
    public string RiderId { get; private set; }
    public string? DriverId { get; private set; }
    public TripStatus Status { get; private set; }
    public decimal? FareAmount { get; private set; }
    public DateTimeOffset RequestedAt { get; private set; }
    public DateTimeOffset? CompletedAt { get; private set; }
    public byte[] RowVersion { get; private set; } = [];

    private readonly List<TripEvent> _events = [];
    public IReadOnlyList<TripEvent> Events => _events.AsReadOnly();

    private Trip() { }

    public static Trip Create(Guid riderId)
    {
        return new Trip
        {
            Id = Guid.NewGuid(),
            RiderId = riderId.ToString(),
            Status = TripStatus.Requested,
            RequestedAt = DateTimeOffset.UtcNow
        };
    }

    public void AssignDriver(string driverId)
    {
        TripTransitions.Validate(Status, TripStatus.DriverAssigned);
        DriverId = driverId;
        Status = TripStatus.DriverAssigned;
        _events.Add(new DriverAssigned(Id, driverId));
    }

    public void DriverEnRoute()
    {
        TripTransitions.Validate(Status, TripStatus.DriverEnRoute);
        Status = TripStatus.DriverEnRoute;
    }

    public void Start()
    {
        TripTransitions.Validate(Status, TripStatus.InProgress);
        Status = TripStatus.InProgress;
        _events.Add(new TripStarted(Id));
    }

    public void Complete(decimal fareAmount)
    {
        TripTransitions.Validate(Status, TripStatus.Completed);
        Status = TripStatus.Completed;
        FareAmount = fareAmount;
        CompletedAt = DateTimeOffset.UtcNow;
        _events.Add(new TripCompleted(Id, fareAmount));
    }

    public void FailPayment(string reason)
    {
        TripTransitions.Validate(Status, TripStatus.PaymentFailed);
        Status = TripStatus.PaymentFailed;
        _events.Add(new PaymentFailed(Id, reason));
    }

    public void Cancel(string reason, string cancelledBy)
    {
        TripTransitions.Validate(Status, TripStatus.Cancelled);
        Status = TripStatus.Cancelled;
        _events.Add(new TripCancelled(Id, reason, cancelledBy));
    }
}
```

La propriété `RowVersion` n'est pas qu'une métadonnée — c'est la clé pour empêcher la condition de course par laquelle nous avons ouvert cet article. Nous l'utiliserons dans un instant.

## Étape 4 : Persister l'état avec EF Core

La course a besoin d'une table. La colonne `RowVersion` est ce qui rend les mises à jour concurrentes sûres :

```csharp
public class TripConfiguration : IEntityTypeConfiguration<Trip>
{
    public void Configure(EntityTypeBuilder<Trip> builder)
    {
        builder.HasKey(t => t.Id);

        builder.Property(t => t.Status)
            .HasConversion<string>();

        builder.Property(t => t.RowVersion)
            .IsRowVersion();

        builder.Property(t => t.RiderId).IsRequired();
        builder.Property(t => t.FareAmount).HasColumnType("decimal(10,2)");
    }
}
```

`IsRowVersion()` indique à EF Core d'inclure cette colonne dans la clause `WHERE` de chaque instruction `UPDATE`. SQL Server utilise `rowversion` ; PostgreSQL utilise `xmin`. Dans les deux cas, si la ligne a été modifiée depuis sa lecture, la mise à jour affectera 0 ligne et EF Core lèvera `DbUpdateConcurrencyException`.

Pour les événements de domaine, ajoutez une table séparée qui fait office de piste d'audit :

```csharp
public class TripEventLog
{
    public long Id { get; set; }
    public Guid TripId { get; set; }
    public string EventType { get; set; } = string.Empty;
    public string Payload { get; set; } = string.Empty;
    public DateTimeOffset OccurredAt { get; set; }
}
```

## Étape 5 : Gérer la condition de course

C'est ici que la plupart des implémentations s'effondrent. Deux requêtes arrivent à la même milliseconde — l'une du passager qui annule, l'autre du service d'assignation qui assigne un chauffeur. Les deux lisent la course comme `Requested`. Les deux tentent une transition. Sans protection, les deux réussissent, laissant la course dans un état indéfini.

Le service qui assigne un chauffeur :

```csharp
public class TripService
{
    private readonly AppDbContext _db;
    private readonly IEventBus _events;

    public TripService(AppDbContext db, IEventBus events)
    {
        _db = db;
        _events = events;
    }

    public async Task<Result> AssignDriverAsync(
        Guid tripId,
        string driverId,
        CancellationToken ct = default)
    {
        const int maxRetries = 3;

        for (var attempt = 0; attempt < maxRetries; attempt++)
        {
            var trip = await _db.Trips.FindAsync([tripId], ct);

            if (trip is null)
                return Result.Fail("Trip not found.");

            if (trip.Status == TripStatus.Cancelled)
                return Result.Fail("Trip was already cancelled.");

            try
            {
                trip.AssignDriver(driverId);
                await _db.SaveChangesAsync(ct);

                // Publie les événements de domaine après un enregistrement réussi
                foreach (var evt in trip.Events)
                    await _events.PublishAsync(evt, ct);

                return Result.Ok();
            }
            catch (InvalidTripTransitionException ex)
            {
                return Result.Fail(ex.Message);
            }
            catch (DbUpdateConcurrencyException)
            {
                // Un autre processus a modifié cette course entre notre lecture et notre écriture.
                // On rafraîchit et on réessaie — l'état lu est périmé.
                if (attempt == maxRetries - 1)
                    return Result.Fail("Trip is being modified concurrently. Please retry.");

                await Task.Delay(TimeSpan.FromMilliseconds(50 * (attempt + 1)), ct);
            }
        }

        return Result.Fail("Failed to assign driver after retries.");
    }
}
```

La boucle de réessai est importante. `DbUpdateConcurrencyException` signifie que *quelqu'un d'autre est arrivé le premier* — la course a été modifiée entre notre lecture et notre tentative d'écriture. On n'abandonne pas : on recharge l'état actuel et on réessaie, jusqu'à trois fois. Si la course a été annulée pendant qu'on réessayait, l'`InvalidTripTransitionException` nous arrêtera proprement.

Ce motif — lire, modifier, enregistrer, intercepter l'exception de concurrence, réessayer — est la concurrence optimiste. Il suppose que les conflits sont rares et les gère quand ils surviennent, plutôt que de verrouiller la ligne pendant toute la durée de l'opération.

## Étape 6 : Les événements de domaine pilotant les effets de bord

Quand une course se termine, plusieurs choses doivent se produire : facturer le moyen de paiement, envoyer le reçu, mettre à jour les statistiques du chauffeur, libérer le chauffeur vers le pool disponible. Aucune de ces choses n'appartient à `TripService`. Ce sont des préoccupations séparées, déclenchées par l'événement `TripCompleted`.

```csharp
public class TripCompletedHandler
{
    private readonly IPaymentService _payments;
    private readonly INotificationService _notifications;
    private readonly IDriverAvailabilityService _availability;

    public async Task HandleAsync(TripCompleted evt, CancellationToken ct = default)
    {
        // Chacune de ces opérations est indépendante — un échec ne doit pas bloquer les autres
        var paymentResult = await _payments.ChargeAsync(evt.TripId, evt.FareAmount, ct);

        if (!paymentResult.Success)
        {
            // Publie PaymentFailed — TripService gérera la transition d'état
            await PublishPaymentFailedAsync(evt.TripId, paymentResult.Error, ct);
            return;
        }

        await Task.WhenAll(
            _notifications.SendReceiptAsync(evt.TripId, evt.FareAmount, ct),
            _availability.ReleaseDriverAsync(evt.TripId, ct));
    }
}
```

Le `TripCompletedHandler` ne sait pas comment fonctionnent les courses. Il sait quoi faire quand l'une se termine. Cette séparation signifie qu'on peut ajouter une nouvelle réaction à `TripCompleted` — une attribution de points de fidélité, un ajustement de tarification dynamique, un événement de pipeline de données — sans toucher à la logique des courses.

**L'écart qu'il faut connaître.** Diffuser les événements après `SaveChangesAsync` est le bon ordre — on ne veut jamais publier un événement pour une écriture qui n'a pas été validée. Mais cela laisse une fenêtre : si le processus plante après que l'écriture en base ait réussi mais avant que `IEventBus.PublishAsync` ne se termine, la course est `Completed` en base de données et l'événement de paiement n'a jamais été diffusé. Le passager ne sera pas facturé.

Pour une fiabilité à 100 %, utilisez le **Pattern Outbox** : au lieu de publier directement sur le bus d'événements, enregistrez la charge utile de l'événement dans une table `OutboxMessages` *dans la même transaction base de données que le changement d'état*. Un worker en arrière-plan lit ensuite et diffuse ces événements, marquant chacun comme traité. Si le processus plante en cours de diffusion, le worker réessaie. L'événement n'est jamais perdu car il a été validé de manière atomique avec l'état.

L'implémentation de cet article est correcte pour la plupart des systèmes. Si les paiements manqués ou les notifications manquées sont véritablement inacceptables, le Pattern Outbox est l'étape suivante.

## Étape 7 : Gérer les timeouts

Une course `Requested` qui n'obtient pas de chauffeur dans les 60 secondes devrait être automatiquement annulée. C'est une préoccupation d'arrière-plan, pas une partie de la logique propre de la course :

```csharp
public class TripTimeoutService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<TripTimeoutService> _logger;
    private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(60);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(CheckInterval);

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var events = scope.ServiceProvider.GetRequiredService<IEventBus>();

            var cutoff = DateTimeOffset.UtcNow - RequestTimeout;

            var timedOut = await db.Trips
                .Where(t => t.Status == TripStatus.Requested && t.RequestedAt < cutoff)
                .ToListAsync(stoppingToken);

            foreach (var trip in timedOut)
            {
                try
                {
                    trip.Cancel("No driver found within timeout.", "system");
                    await db.SaveChangesAsync(stoppingToken);

                    foreach (var evt in trip.Events)
                        await events.PublishAsync(evt, stoppingToken);
                }
                catch (DbUpdateConcurrencyException)
                {
                    // Un chauffeur a été assigné au moment même où on essayait d'annuler.
                    // Le chauffeur a gagné — c'est le bon résultat. On passe.
                    _logger.LogInformation("Trip {TripId} was assigned during timeout window, skipping cancel.", trip.Id);
                }
                catch (InvalidTripTransitionException)
                {
                    // La course a déjà été transitionnée par un autre processus. On passe.
                }
            }
        }
    }
}
```

Remarquez que `DbUpdateConcurrencyException` ici n'est pas une erreur — cela signifie que la course a été assignée juste au moment où on allait l'annuler. Le chauffeur a gagné la course. C'est exactement le bon résultat, et on le journalise avant de continuer.

## Étape 8 : Tout assembler

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));

builder.Services.AddScoped<TripService>();
builder.Services.AddHostedService<TripTimeoutService>();

var app = builder.Build();

// Demander une course
app.MapPost("/trips", async (
    RequestTripDto request,
    TripService service,
    AppDbContext db,
    CancellationToken ct) =>
{
    var trip = Trip.Create(request.RiderId);
    db.Trips.Add(trip);
    await db.SaveChangesAsync(ct);
    return Results.Created($"/trips/{trip.Id}", new { tripId = trip.Id });
});

// Assigner un chauffeur
app.MapPost("/trips/{tripId:guid}/assign", async (
    Guid tripId,
    AssignDriverDto request,
    TripService service,
    CancellationToken ct) =>
{
    var result = await service.AssignDriverAsync(tripId, request.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// Démarrer la course
app.MapPost("/trips/{tripId:guid}/start", async (
    Guid tripId,
    AppDbContext db,
    IEventBus events,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();

    try
    {
        trip.Start();
        await db.SaveChangesAsync(ct);
        foreach (var evt in trip.Events)
            await events.PublishAsync(evt, ct);
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex)
    {
        return Results.Conflict(new { error = ex.Message });
    }
});

// Terminer la course
app.MapPost("/trips/{tripId:guid}/complete", async (
    Guid tripId,
    CompleteTripDto request,
    AppDbContext db,
    IEventBus events,
    CancellationToken ct) =>
{
    var trip = await db.Trips.FindAsync([tripId], ct);
    if (trip is null) return Results.NotFound();

    try
    {
        trip.Complete(request.FareAmount);
        await db.SaveChangesAsync(ct);
        foreach (var evt in trip.Events)
            await events.PublishAsync(evt, ct);
        return Results.Ok();
    }
    catch (InvalidTripTransitionException ex)
    {
        return Results.Conflict(new { error = ex.Message });
    }
});

app.Run();
```

## Ce que fait réellement Uber

La machine à états des courses d'Uber est significativement plus complexe. Ils ont des états intermédiaires pour la confirmation d'arrivée du chauffeur, la gestion des déviations d'itinéraire, les demandes d'arrêt, et les annulations partielles de course. Leur gestion de la concurrence ne repose pas sur des versions de ligne en base de données mais sur des verrous distribués et de l'event sourcing — chaque changement d'état est un événement immuable ajouté à un flux, et l'état actuel est dérivé en rejouant ces événements.

Leur système de timeout fait partie d'une couche d'orchestration plus large (ils ont publiquement écrit sur l'utilisation de Cadence/Temporal pour cela) qui gère les réessais, les transactions compensatoires, et la coordination distribuée de type saga.

Ce que nous avons construit est la bonne forme structurelle : états explicites, transitions validées, concurrence optimiste, événements de domaine comme mécanisme d'intégration. À l'échelle d'Uber, les mêmes concepts s'appliquent avec plus de rouages et des exigences de tolérance aux pannes plus élevées.

## Erreurs courantes

### Erreur 1 : Statut en chaîne brute sans application des transitions

```csharp
// ❌ Rien n'empêche de définir n'importe quelle valeur
public class Trip
{
    public string Status { get; set; } = "Requested";
}

// N'importe où dans le code...
trip.Status = "Completed"; // Pas de validation. Pas d'événements. Corruption silencieuse.
```

Si le champ de statut est modifiable publiquement, vous n'avez pas une machine à états — vous avez une colonne de texte. N'importe quel code n'importe où peut mettre la course dans n'importe quel état, contournant toutes les règles que vous croyiez avoir.

### Erreur 2 : Vérifier le statut dans le service plutôt que dans l'agrégat

```csharp
// ❌ Règle métier qui s'échappe du domaine
public async Task AssignDriverAsync(Guid tripId, string driverId)
{
    var trip = await _db.Trips.FindAsync(tripId);

    if (trip.Status != "Requested") // chaîne magique
        throw new Exception("Cannot assign driver");

    trip.DriverId = driverId;
    trip.Status = "DriverAssigned"; // toujours une chaîne brute
}
```

Quand la logique de transition vit dans le service, elle sera dupliquée. Le second point de terminaison qui assigne un chauffeur copiera la vérification ou l'oubliera. C'est l'agrégat qui doit posséder les règles.

### Erreur 3 : Diffuser les événements avant que SaveChangesAsync ne réussisse

```csharp
// ❌ Événement publié avant que l'état soit confirmé comme validé
await _events.PublishAsync(new TripCompleted(trip.Id, fare));
await db.SaveChangesAsync(); // si ceci échoue, l'événement est déjà sorti
```

Si l'écriture en base de données échoue, l'événement est déjà sur le bus. Un gestionnaire de paiement quelque part a reçu `TripCompleted` pour une course que la base de données ne reconnaît pas comme terminée. Le passager est facturé pour une course qui ne s'est pas terminée.

Enregistrez toujours l'état d'abord, publiez ensuite. Mais soyez honnête avec vous-même : diffuser après `SaveChangesAsync` laisse encore un écart — si le processus meurt après l'écriture en base mais avant la publication, l'événement est perdu. Cet écart est acceptable dans de nombreux systèmes. Quand il ne l'est pas — quand un paiement manqué ou une notification manquée sont véritablement inacceptables — la solution est le Pattern Outbox décrit à l'Étape 6.

### Erreur 4 : Ignorer DbUpdateConcurrencyException

```csharp
// ❌ L'exception se propage comme une erreur 500
trip.AssignDriver(driverId);
await db.SaveChangesAsync(); // lève DbUpdateConcurrencyException sous charge
```

Sous charge, les modifications concurrentes sont attendues, pas exceptionnelles. Gérez-les explicitement : réessayez avec un état frais, ou retournez une réponse de conflit significative à l'appelant.

### Erreur 5 : Aucun timeout pour les courses bloquées

Une course bloquée en `Requested` pour toujours parce qu'aucun chauffeur n'a accepté est invisible sans surveillance active. Ajoutez le service en arrière-plan. Ajoutez une alerte si la file de timeout dépasse un seuil.

## Conclusion

Le cycle de vie d'une course est un contrat. Il fait des promesses : une course `Completed` a un jour été `InProgress`, une course `Cancelled` ne deviendra jamais `Completed`, un chauffeur ne sera assigné qu'une seule fois. Faire respecter ces promesses au niveau du code — via les règles de transition de l'agrégat, le jeton de concurrence RowVersion, et les événements de domaine comme point d'intégration — c'est ce qui transforme une colonne de statut en véritable machine à états.

La condition de course par laquelle nous avons ouvert n'est pas corrigée en ajoutant plus de vérifications. Elle est résolue structurellement : la base de données rejette la seconde écriture au niveau de la couche de données, et la logique de réessai la gère avec élégance. Pas de verrous. Pas de coordination distribuée. Juste une clause `WHERE RowVersion = @expected` qui fait son travail.

Dans le prochain article, nous assemblerons le tout : la conception complète du système façon Uber, combinant le pipeline de localisation de la Partie 1 et le cycle de vie de la course de cet article en une architecture complète avec appariement de chauffeurs, tarification dynamique et le flux de requête complet.

---

*Partie 2 de la série [Conception d'un système façon Uber en .NET](/series).*

*Code source complet : [github.com/AdrianBailador/trip-state-machine-dotnet](https://github.com/AdrianBailador/trip-state-machine-dotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/trip-state-machine-dotnet/issues).*
