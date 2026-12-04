---
title: "Zustandsmaschinen in .NET: Ubers Fahrt-Lebenszyklus mit EF Core modellieren"
summary: "Eine Fahrt ist nicht nur Daten — sie ist ein Lebenszyklus. Angefragt, zugewiesen, unterwegs, abgeschlossen, abgebrochen. Macht man die Übergänge falsch, akzeptieren zwei Fahrer dieselbe Fahrt, oder eine Zahlung löst zweimal aus. So modelliert man es korrekt in .NET."
date: "2026-05-17"
tags: ["dotnet", "csharp", "efcore", "architecture", "patterns", "production"]
series: "Entwurf eines Uber-ähnlichen Systems in .NET"
seriesPart: 2
---

![State Machines in .NET: Modelling Uber's Trip Lifecycle – by Adrian Bailador Panero](trip-state-machine.png)

Ein Fahrgast öffnet die App und fordert eine Fahrt an. Ein Fahrer akzeptiert. Der Fahrer ist schon auf dem Weg zur Abholung, als ein Bug im Zuweisungsdienst ein zweites Mal auslöst — und einen anderen Fahrer derselben Fahrt zuweist.

Jetzt fahren zwei Fahrer zur gleichen Adresse, beide glauben, die Fahrt zu haben. Einer von ihnen wird ankommen, warten und verwirrt wieder abfahren. Der andere wird die Fahrt abschließen. Je nachdem, welcher zuerst als abgeschlossen markiert wird, wird dem Fahrgast möglicherweise doppelt oder gar nicht berechnet.

Das passiert, wenn man Fahrtdaten als einfache Zeile in einer Datenbank speichert, ohne gültige Zustandsübergänge zu erzwingen. Es ist kein theoretisches Problem. Es ist die Art von Bug, die freitags um 2 Uhr nachts in Produktion auftaucht, nach Monaten reibungslosen Betriebs in der Entwicklung.

Zustandsmaschinen lösen das. Nicht weil sie elegant sind (obwohl sie es sind) — sondern weil sie illegale Übergänge unmöglich machen, nicht nur unwahrscheinlich.

Dies ist Teil 2 der Serie Entwurf eines Uber-ähnlichen Systems in .NET. In [Teil 1](/blog/58-realtime-driver-location-dotnet) haben wir die Echtzeit-Standort-Pipeline gebaut. Hier modellieren wir den Fahrt-Lebenszyklus: die Zustände, die Übergänge, die Persistenz und die Race Conditions.

## Der Fahrt-Lebenszyklus

Eine Fahrt durchläuft eine definierte Sequenz von Zuständen. Jeder Zustand hat eine begrenzte Menge gültiger Übergänge — und jeder andere Übergang ist ein Bug.

![The Trip Lifecycle – by Adrian Bailador Panero](diagram-serie2.png)

Die wichtigsten Übergänge sind die, die *nicht* erlaubt sind. Eine Fahrt kann nicht von `Completed` zurück zu `InProgress` wechseln. Einer `Cancelled`-Fahrt kann kein Fahrer zugewiesen werden. Eine Zahlung kann nicht auf einer `Requested`-Fahrt auslösen. Das sind keine Randfälle — das sind die Grenzen, die definieren, was eine Fahrt *ist*.

## Schritt 1: Die Zustände modellieren

Beginne mit einem Enum, das den vollständigen Lebenszyklus ausdrückt:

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

Und einem Record für die Übergänge, die man als Domain Events auslösen möchte:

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

## Schritt 2: Die Übergangsregeln

Die Zustandsmaschine ist nur eine Menge von Regeln: Gegeben den aktuellen Zustand, welche Übergänge sind gültig?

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

Das ist die gesamte Zustandsmaschine. Ein Dictionary. Fügt man einen neuen Zustand oder einen neuen Übergang hinzu, ändert man eine Zeile. Versucht jemand einen illegalen Übergang, erhält er sofort eine Exception — keine stille Datenkorruption.

Eine Design-Anmerkung: `Validate` wirft eine Exception, was bedeutet, dass die Stacktrace-Erzeugung unter hoher gleichzeitiger Last einen kleinen, aber messbaren Preis hat. Wenn illegale Übergänge bei hohem Volumen genuinely *erwartet* werden (z. B. ein Retry-Sturm, der auf eine bereits abgebrochene Fahrt trifft), erwäge, die Exception durch einen `Result`-Typ zu ersetzen — dasselbe Muster, das unten in der Service-Schicht verwendet wird. Die Methode `IsAllowed` existiert bereits genau für diese Prüfung, ohne eine Exception zu allozieren. Für die meisten Systeme ist der Exception-Pfad in Ordnung; bei sehr durchsatzstarken Diensten lohnt es sich, darüber nachzudenken.

## Schritt 3: Das Trip-Aggregat

Die Klasse `Trip` besitzt die Zustandsübergänge und löst Domain Events aus. Nichts von außerhalb kann ihren Status direkt ändern. Das `private set` auf jeder Eigenschaft ist nicht nur Kapselung — es ist eine Garantie für Invariantenkonsistenz. `DriverId` wird nur während `AssignDriver` gesetzt, `FareAmount` nur während `Complete`, `CompletedAt` nur, wenn die Fahrt tatsächlich endet. Es gibt keine Möglichkeit, einen `Trip` in einem Zustand zu erzeugen, in dem `Status` `Completed` ist, aber `FareAmount` null ist, oder in dem `DriverId` auf einer `Cancelled`-Fahrt gesetzt ist. Die Klasse macht diese Kombinationen strukturell unmöglich:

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

Die `RowVersion`-Eigenschaft ist nicht nur Metadaten — sie ist der Schlüssel, um die Race Condition zu verhindern, mit der wir eröffnet haben. Wir nutzen sie gleich.

## Schritt 4: Zustand mit EF Core persistieren

Die Fahrt braucht eine Tabelle. Die `RowVersion`-Spalte ist das, was gleichzeitige Updates sicher macht:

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

`IsRowVersion()` weist EF Core an, diese Spalte in die `WHERE`-Klausel jeder `UPDATE`-Anweisung einzubeziehen. SQL Server verwendet `rowversion`; PostgreSQL verwendet `xmin`. In jedem Fall: Wurde die Zeile seit dem Lesen geändert, betrifft das Update 0 Zeilen, und EF Core wirft `DbUpdateConcurrencyException`.

Für die Domain Events fügt man eine separate Tabelle hinzu, die als Audit-Trail dient:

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

## Schritt 5: Die Race Condition behandeln

Hier zerbrechen die meisten Implementierungen. Zwei Anfragen kommen in derselben Millisekunde an — eine vom Fahrgast, der abbricht, eine vom Zuweisungsdienst, der einen Fahrer zuweist. Beide lesen die Fahrt als `Requested`. Beide versuchen einen Übergang. Ohne Schutz gelingen beide, und die Fahrt bleibt in einem undefinierten Zustand.

Der Dienst, der einen Fahrer zuweist:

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

                // Domain Events nach erfolgreichem Speichern veröffentlichen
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
                // Ein anderer Prozess hat diese Fahrt zwischen unserem Lesen und Schreiben verändert.
                // Neu laden und erneut versuchen — der gelesene Zustand ist veraltet.
                if (attempt == maxRetries - 1)
                    return Result.Fail("Trip is being modified concurrently. Please retry.");

                await Task.Delay(TimeSpan.FromMilliseconds(50 * (attempt + 1)), ct);
            }
        }

        return Result.Fail("Failed to assign driver after retries.");
    }
}
```

Die Retry-Schleife ist wichtig. `DbUpdateConcurrencyException` bedeutet, dass *jemand anderes zuerst da war* — die Fahrt wurde zwischen unserem Lesen und unserem Schreibversuch verändert. Wir geben nicht auf: Wir laden den aktuellen Zustand neu und versuchen es erneut, bis zu dreimal. Wurde die Fahrt während des Wiederholens abgebrochen, stoppt uns die `InvalidTripTransitionException` sauber.

Dieses Muster — lesen, ändern, speichern, Concurrency-Exception abfangen, wiederholen — ist optimistische Nebenläufigkeit. Es setzt voraus, dass Konflikte selten sind, und behandelt sie, wenn sie auftreten, statt die Zeile für die Dauer der Operation zu sperren.

## Schritt 6: Domain Events als Treiber von Nebenwirkungen

Wenn eine Fahrt abgeschlossen wird, müssen mehrere Dinge passieren: das Zahlungsmittel belasten, die Quittung senden, die Statistiken des Fahrers aktualisieren, den Fahrer zurück in den verfügbaren Pool entlassen. Keines davon gehört in `TripService`. Das sind separate Belange, ausgelöst durch das `TripCompleted`-Event.

```csharp
public class TripCompletedHandler
{
    private readonly IPaymentService _payments;
    private readonly INotificationService _notifications;
    private readonly IDriverAvailabilityService _availability;

    public async Task HandleAsync(TripCompleted evt, CancellationToken ct = default)
    {
        // Jede dieser Aktionen ist unabhängig — ein Fehler sollte die anderen nicht blockieren
        var paymentResult = await _payments.ChargeAsync(evt.TripId, evt.FareAmount, ct);

        if (!paymentResult.Success)
        {
            // PaymentFailed veröffentlichen — TripService übernimmt den Zustandsübergang
            await PublishPaymentFailedAsync(evt.TripId, paymentResult.Error, ct);
            return;
        }

        await Task.WhenAll(
            _notifications.SendReceiptAsync(evt.TripId, evt.FareAmount, ct),
            _availability.ReleaseDriverAsync(evt.TripId, ct));
    }
}
```

Der `TripCompletedHandler` weiß nicht, wie Fahrten funktionieren. Er weiß, was zu tun ist, wenn eine abgeschlossen wird. Diese Trennung bedeutet, man kann eine neue Reaktion auf `TripCompleted` hinzufügen — eine Treuepunkte-Vergabe, eine Surge-Pricing-Anpassung, ein Datenpipeline-Event — ohne jegliche Fahrtlogik zu berühren.

**Die Lücke, die man kennen sollte.** Events nach `SaveChangesAsync` zu versenden ist die richtige Reihenfolge — man will niemals ein Event für einen Write veröffentlichen, der nicht committed wurde. Aber das lässt ein Fenster offen: Stürzt der Prozess ab, nachdem der Datenbank-Write erfolgreich war, aber bevor `IEventBus.PublishAsync` abgeschlossen ist, ist die Fahrt in der Datenbank `Completed`, und das Zahlungsevent wurde nie versendet. Der Fahrgast wird nicht belastet.

Für 100%ige Zuverlässigkeit nutzt man das **Outbox Pattern**: Statt direkt an den Event-Bus zu veröffentlichen, speichert man die Event-Payload in einer `OutboxMessages`-Tabelle *innerhalb derselben Datenbanktransaktion wie die Zustandsänderung*. Ein Hintergrund-Worker liest und versendet diese Events dann, markiert jedes als verarbeitet. Stürzt der Prozess mitten im Versand ab, versucht der Worker es erneut. Das Event geht nie verloren, weil es atomar zusammen mit dem Zustand committed wurde.

Die Implementierung in diesem Artikel ist für die meisten Systeme korrekt. Wenn verpasste Zahlungen oder verpasste Benachrichtigungen wirklich inakzeptabel sind, ist das Outbox Pattern der nächste Schritt.

## Schritt 7: Timeouts behandeln

Eine `Requested`-Fahrt, die innerhalb von 60 Sekunden keinen Fahrer bekommt, sollte automatisch abgebrochen werden. Das ist ein Hintergrundanliegen, kein Teil der eigenen Logik der Fahrt:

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
                    // Ein Fahrer wurde genau in dem Moment zugewiesen, als wir abbrechen wollten.
                    // Der Fahrer hat gewonnen — das ist das richtige Ergebnis. Überspringen.
                    _logger.LogInformation("Trip {TripId} was assigned during timeout window, skipping cancel.", trip.Id);
                }
                catch (InvalidTripTransitionException)
                {
                    // Die Fahrt wurde bereits von einem anderen Prozess überführt. Überspringen.
                }
            }
        }
    }
}
```

Man beachte: `DbUpdateConcurrencyException` ist hier kein Fehler — es bedeutet, dass die Fahrt genau zugewiesen wurde, als wir sie abbrechen wollten. Der Fahrer hat das Rennen gewonnen. Das ist genau das richtige Ergebnis, und wir protokollieren es und machen weiter.

## Schritt 8: Alles verdrahten

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));

builder.Services.AddScoped<TripService>();
builder.Services.AddHostedService<TripTimeoutService>();

var app = builder.Build();

// Eine Fahrt anfragen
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

// Einen Fahrer zuweisen
app.MapPost("/trips/{tripId:guid}/assign", async (
    Guid tripId,
    AssignDriverDto request,
    TripService service,
    CancellationToken ct) =>
{
    var result = await service.AssignDriverAsync(tripId, request.DriverId, ct);
    return result.Success ? Results.Ok() : Results.Conflict(new { error = result.Error });
});

// Die Fahrt starten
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

// Die Fahrt abschließen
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

## Was Uber tatsächlich tut

Ubers Fahrt-Zustandsmaschine ist deutlich komplexer. Sie haben Zwischenzustände für die Bestätigung der Fahrerankunft, die Behandlung von Routenabweichungen, Zwischenstopp-Anfragen und teilweise Fahrtabbrüche. Ihre Nebenläufigkeit wird nicht mit Datenbank-Zeilenversionen behandelt, sondern mit verteilten Sperren und Event Sourcing — jede Zustandsänderung ist ein unveränderliches Event, das an einen Stream angehängt wird, und der aktuelle Zustand wird durch das Replaying dieser Events abgeleitet.

Ihr Timeout-System ist Teil einer breiteren Orchestrierungsschicht (sie haben öffentlich darüber geschrieben, Cadence/Temporal dafür zu nutzen), die Retries, kompensierende Transaktionen und Saga-artige verteilte Koordination handhabt.

Was wir gebaut haben, ist die korrekte strukturelle Form: explizite Zustände, validierte Übergänge, optimistische Nebenläufigkeit, Domain Events als Integrationsmechanismus. In Ubers Größenordnung gelten dieselben Konzepte mit mehr bewegten Teilen und höheren Fehlertoleranzanforderungen.

## Häufige Fehler

### Fehler 1: Status als rohe Zeichenkette ohne erzwungene Übergänge

```csharp
// ❌ Nichts verhindert, dass ein beliebiger Wert gesetzt wird
public class Trip
{
    public string Status { get; set; } = "Requested";
}

// Irgendwo im Code...
trip.Status = "Completed"; // Keine Validierung. Keine Events. Stille Korruption.
```

Ist das Status-Feld öffentlich setzbar, hat man keine Zustandsmaschine — man hat eine Textspalte. Jeder Code überall kann die Fahrt in jeden Zustand versetzen und dabei jede Regel umgehen, die man zu haben glaubte.

### Fehler 2: Status im Service statt im Aggregat prüfen

```csharp
// ❌ Geschäftsregel, die aus der Domäne herausleckt
public async Task AssignDriverAsync(Guid tripId, string driverId)
{
    var trip = await _db.Trips.FindAsync(tripId);

    if (trip.Status != "Requested") // magische Zeichenkette
        throw new Exception("Cannot assign driver");

    trip.DriverId = driverId;
    trip.Status = "DriverAssigned"; // immer noch eine rohe Zeichenkette
}
```

Lebt die Übergangslogik im Service, wird sie dupliziert. Der zweite Endpoint, der einen Fahrer zuweist, wird die Prüfung entweder kopieren oder vergessen. Das Aggregat muss die Regeln besitzen.

### Fehler 3: Events versenden, bevor SaveChangesAsync erfolgreich war

```csharp
// ❌ Event veröffentlicht, bevor der Zustand bestätigt committed ist
await _events.PublishAsync(new TripCompleted(trip.Id, fare));
await db.SaveChangesAsync(); // schlägt dies fehl, ist das Event schon draußen
```

Schlägt der Datenbank-Write fehl, ist das Event bereits auf dem Bus. Irgendein Payment-Handler hat `TripCompleted` für eine Fahrt erhalten, die die Datenbank nicht als abgeschlossen erkennt. Der Fahrgast wird für eine Fahrt belastet, die nicht beendet wurde.

Immer zuerst den Zustand speichern, danach veröffentlichen. Aber sei ehrlich mit dir selbst: Der Versand nach `SaveChangesAsync` lässt immer noch eine Lücke — stirbt der Prozess nach dem DB-Write, aber vor dem Versand, geht das Event verloren. Diese Lücke ist in vielen Systemen akzeptabel. Wenn nicht — wenn eine verpasste Zahlung oder eine verpasste Benachrichtigung wirklich inakzeptabel ist — ist die Lösung das in Schritt 6 beschriebene Outbox Pattern.

### Fehler 4: DbUpdateConcurrencyException ignorieren

```csharp
// ❌ Die Exception propagiert als 500-Fehler
trip.AssignDriver(driverId);
await db.SaveChangesAsync(); // wirft DbUpdateConcurrencyException unter Last
```

Unter Last sind gleichzeitige Änderungen erwartet, nicht außergewöhnlich. Behandle sie explizit: mit frischem Zustand erneut versuchen, oder dem Aufrufer eine aussagekräftige Konfliktantwort zurückgeben.

### Fehler 5: Kein Timeout für hängende Fahrten

Eine Fahrt, die für immer in `Requested` hängen bleibt, weil kein Fahrer akzeptiert hat, ist ohne aktives Monitoring unsichtbar. Füge den Hintergrunddienst hinzu. Füge einen Alarm hinzu, wenn die Timeout-Warteschlange über einen Schwellenwert wächst.

## Fazit

Der Lebenszyklus einer Fahrt ist ein Vertrag. Er macht Versprechen: Eine `Completed`-Fahrt war einmal `InProgress`, eine `Cancelled`-Fahrt wird nie `Completed` werden, ein Fahrer wird nur einmal zugewiesen. Diese Versprechen auf Code-Ebene zu erzwingen — durch die Übergangsregeln des Aggregats, das RowVersion-Nebenläufigkeitstoken und Domain Events als Integrationspunkt — ist es, was aus einer Status-Spalte eine echte Zustandsmaschine macht.

Die Race Condition, mit der wir eröffnet haben, wird nicht durch weitere Prüfungen gepatcht. Sie wird strukturell gelöst: Die Datenbank lehnt den zweiten Write auf Datenebene ab, und die Retry-Logik behandelt ihn elegant. Keine Sperren. Keine verteilte Koordination. Nur eine `WHERE RowVersion = @expected`-Klausel, die ihre Arbeit tut.

Im nächsten Artikel bringen wir alles zusammen: das vollständige Design des Uber-ähnlichen Systems, das die Standort-Pipeline aus Teil 1 und den Fahrt-Lebenszyklus aus diesem Artikel zu einer vollständigen Architektur mit Fahrer-Matching, Surge Pricing und dem vollständigen Anfrageablauf verbindet.

---

*Teil 2 der Serie [Entwurf eines Uber-ähnlichen Systems in .NET](/series).*

*Vollständiger Quellcode: [github.com/AdrianBailador/trip-state-machine-dotnet](https://github.com/AdrianBailador/trip-state-machine-dotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/trip-state-machine-dotnet/issues).*
