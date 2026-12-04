---
title: "Umstieg auf .NET 10: Die Breaking Changes, die zur Compile-Zeit nicht auffallen"
summary: "Sowohl .NET 8 als auch .NET 9 verlieren am 10. November 2026 den Security-Support — gleiches Datum, obwohl eines LTS und das andere STS ist. TargetFramework hochzusetzen dauert fünf Sekunden. Herauszufinden, was sich darunter geändert hat, dauert länger: die Query-Übersetzung von EF Core, ob ein fehlschlagender BackgroundService den Start aller anderen blockiert, und wie SQLite einen DateTimeOffset neu interpretiert, den es noch nie gesehen hat. Ich habe jeden Punkt dieser Liste selbst durchgespielt, auf beiden SDKs parallel, bevor ich davon auch nur eine Zeile aufgeschrieben habe."
date: "2026-08-14"
tags: ["dotnet", "dotnet10", "aspnetcore", "efcore", "migration", "csharp", "breaking-changes"]
heroImage: "dotnet10-migration.png"
---

![Umstieg auf .NET 10: Die Breaking Changes, die zur Compile-Zeit nicht auffallen – von Adrian Bailador Panero](dotnet10-migration.png)

Sowohl .NET 8 als auch .NET 9 erreichen am **10. November 2026** das Ende des Supports, was ein etwas seltsamer Zufall ist, wenn man bedenkt, dass .NET 8 LTS ist (36 Monate seit seinem Release im November 2023) und .NET 9 nur STS, selbst mit diesem auf 24 statt der üblichen 18 Monate gestreckten Fenster. Nach diesem Datum liefert Microsoft für keines der beiden mehr Sicherheitspatches — die Apps funktionieren nicht plötzlich nicht mehr, sie hören nur still und leise auf, irgendjemandes Problem zu sein, das behoben werden muss.

Wenn ihr also noch auf 8 oder 9 seid, bleiben weniger als drei Monate. Das Upgrade selbst ist nichts: `TargetFramework` auf `net10.0` hochsetzen, `dotnet restore`, erledigt in dreißig Sekunden. Was wirklich Arbeit macht, ist alles, was sich darunter ändert, ohne dass sich auch nur eine Zeile eures eigenen Codes bewegt: wie EF Core eine `.Contains()`-Query übersetzt, ob ein beim Start fehlschlagender `BackgroundService` alle anderen Hosted Services mit in den Abgrund zieht, wie `Microsoft.Data.Sqlite` einen `DateTimeOffset` parst, den es noch nie gesehen hat. Ich bin die Breaking-Change-Dokumentation von Microsoft für .NET 10, ASP.NET Core 10 und EF Core 10 durchgegangen und habe dann, statt dem Changelog einfach zu vertrauen, jeden einzelnen Punkt selbst auf beiden SDKs ausprobiert.

Jede SQL-Anweisung, jeder `DateTimeOffset`-Wert und jede Startup-Log-Zeile unten stammt genau daher — dasselbe ASP.NET-Core-+-EF-Core-Projekt, einmal auf dem .NET-9-SDK und einmal auf .NET 10 ausgeführt. Das Projekt selbst, Migrationen inklusive, ist ein begleitendes Repo, falls ihr selbst daran herumstochern wollt: [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).

Den größeren Teil der allgemeinen .NET-10-Breaking-Change-Liste könnt ihr überspringen. Entweder ist er wirklich obskur (Arm64-SVE-Nonfaulting-Loads, das Parsen von LDAP-`DirectoryControl`) oder eine quellcode-inkompatible Deprecation, auf die der Compiler direkt zeigt — `WebHostBuilder`, `IWebHost` und `WebHost` sind jetzt obsolet, nicht dass seit dem Minimal Hosting noch jemand `Program.cs` so geschrieben hätte, und `IActionContextAccessor` ebenfalls. Wenn euer Projekt auf .NET 9 schon warnungsfrei baut, betrifft euch das meiste davon schlicht nicht. Was folgt, ist das, was sich zur Compile-Zeit nicht ankündigt.

## EF Core 10

Fangen wir mit `Contains()` an. Eine Query wie `context.Blogs.Where(b => ids.Contains(b.Id))` wurde in EF 9 zu einem einzigen JSON-Array-Parameter übersetzt, der durch `OPENJSON` geleitet wurde. In EF 10 werden daraus standardmäßig mehrere skalare Parameter:

```csharp
// EF 9: einzelner JSON-Parameter
// WHERE [b].[Id] IN (SELECT [value] FROM OPENJSON(@__ids_0))

// EF 10: mehrere skalare Parameter, gleiche Query, keine Codeänderung
// WHERE [b].[Id] IN (@ids1, @ids2, @ids3)
```

Funktional identisch, aber der SQL-Text ist es nicht, und der Plan-Cache von SQL Server ist über den exakten Text indiziert. Das bedeutet, jeder zwischengespeicherte Plan für diese Query wird in dem Moment, in dem ihr deployt, ungültig und wird beim nächsten Gebrauch neu kompiliert — für die meisten Workloads ist das eine einmalige Kosten, die über die erste Anfrage hinaus unsichtbar ist. Wenn die Query unter Last ständig läuft oder die Collection-Größen so stark variieren, dass ihr auf den Plan-Wiederverwendungseigenschaften der alten Übersetzung aufgebaut habt, lohnt es sich, das tatsächlich zu beobachten, statt es als unerheblich abzutun. Testet neu, wenn ihr aus einem bestimmten Grund auf der alten `OPENJSON`-Übersetzung aufgebaut habt. Auf SQLite zeigt sich derselbe Wandel darin, dass `json_each(@__ids_0)` zu `IN (@ids1, @ids2)` wird. Ich habe dieselbe LINQ-Query gegen dieselbe SQLite-Datenbank auf beiden EF-Core-Versionen im begleitenden Repo ausgeführt, und [EFCORE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/EFCORE.md#contains) enthält beide Ausgaben direkt aus dem Terminal eingefügt. Wenn eine bestimmte Query sich verschlechtert, könnt ihr das alte Verhalten festnageln:

```csharp
optionsBuilder.UseSqlServer(connectionString,
    o => o.UseParameterizedCollectionMode(ParameterTranslationMode.Parameter));
```

Parameternamen haben aus demselben zugrunde liegenden Grund ihre Form geändert. `@__city_0` ist jetzt einfach `@city`. Für die Datenbank selbst harmlos, aber es bricht alles, was Snapshot-Tests auf generiertem SQL macht, oder einen Interceptor, der `DbCommand.CommandText` nach einem bestimmten Namen durchsucht.

Auch `ExecuteUpdateAsync` nimmt keinen Expression-Tree mehr entgegen. Wenn euer Code das Column-Setters-Argument mit `Expression.Lambda<Func<...>>` aufgebaut hat, um `SetProperty`-Aufrufe bedingt zu machen, kompiliert das jetzt nicht mehr — der Parameter ist ein schlichtes `Func<...>`, was ehrlich gesagt ohnehin einfacher zu schreiben ist. Ihr braucht nicht einmal den dynamischen Expression-Fall, um den Unterschied zu sehen. Setzt ein nacktes `if` in eine `ExecuteUpdateAsync`-Lambda auf EF Core 9, und es schlägt rundweg fehl:

```
error CS1643: Not all code paths return a value in lambda expression of type
'Func<SetPropertyCalls<Blog>, SetPropertyCalls<Blog>>'
```

Der Parametertyp ist ein echter Expression-Tree, und C#-Expression-Trees können schlicht kein `if`-Statement enthalten, Punkt. Derselbe Code kompiliert auf EF Core 10 problemlos, wo der Parameter ein echtes Delegate ist:

```csharp
// EF 10 — bedingte Setter, ohne Expression-Tree-Akrobatik
await context.Blogs.ExecuteUpdateAsync(s =>
{
    s.SetProperty(b => b.Views, 8);
    if (nameChanged)
        s.SetProperty(b => b.Name, "foo");
});
```

Auch die Spaltennamen komplexer Typen wurden sicherer gemacht — eine weitere Art zu sagen, dass eure nächste Migration vielleicht nicht leer ist. EF 10 macht Spaltennamen für complex types eindeutig, die vorher kollidierten, und verschachtelte complex-type-Properties verwenden jetzt den vollen Pfad im Spaltennamen (`Complex_NestedComplex_Property` statt nur `NestedComplex_Property`). Wenn ihr owned oder complex types verwendet, führt nach dem Upgrade `dotnet ef migrations add` aus und lest den Diff wirklich, bevor ihr ihn anwendet. Er könnte Spalten umbenennen, um die niemand gebeten hat.

Noch etwas, das leicht übersehen wird, weil es nur im Terminal auftaucht, nicht im Code: `dotnet-ef` verlangt jetzt `--framework` bei jedem Projekt, das Multi-Targeting betreibt (`<TargetFrameworks>`, Plural, statt `<TargetFramework>`). Wenn ihr während der Migration selbst zwischen `net9.0` und `net10.0` hängt — genau dann, wenn ihr weiterhin Migrationen ausführen wollt — braucht jeder `dotnet ef`-Befehl zusätzlich `--framework net10.0`, sonst verweigert er schlicht mit "the project targets multiple frameworks".

Das Erste, was ich prüfen würde, ist `Microsoft.Data.Sqlite`. Microsoft markiert es als High Impact, nicht Low, und das mit gutem Grund: `GetDateTimeOffset` bei einem Timestamp ohne Offset nimmt jetzt UTC an statt der lokalen Zeitzone der Maschine, das Schreiben eines `DateTimeOffset` in eine `REAL`-Spalte konvertiert jetzt vor dem Schreiben nach UTC, und `GetDateTime` bei einem Timestamp, der *doch* einen Offset trägt, kommt jetzt als `DateTimeKind.Utc` statt `DateTimeKind.Local` zurück. Ob euch das tatsächlich beißt, hängt davon ab, wie diese Werte geschrieben wurden und wo sie wieder gelesen werden. Eine Single-Server-App, die offsetlose Timestamps immer unter der Zeitzone derselben Maschine geschrieben und gelesen hat, bleibt in beiden Fällen intern konsistent — es gibt nichts neu zu interpretieren, wenn Schreiber und Leser sich immer einig waren. Das eigentliche Risiko sind Zeilen, die unter einer Annahme geschrieben und unter der anderen gelesen wurden: historische Daten von vor dem Upgrade, oder eine Flotte von Maschinen in verschiedenen Zeitzonen, die "lokal" vorher jeweils anders aufgelöst haben. Das ist der Fall, den es sich lohnt aktiv zu suchen, nicht anzunehmen.

Ich wollte das nicht einfach glauben, also habe ich es direkt geprüft. Denselben offsetlosen Timestamp-String in dieselbe SQLite-Datenbankdatei geschrieben, einmal auf .NET 9 und einmal auf .NET 10 zurückgelesen — gleiche Zeile, gleiche Datei, nur das SDK ausgetauscht. Auf .NET 9 kam `+01:00` zurück, der lokale Offset meiner Maschine zu genau diesem Zeitpunkt. Auf .NET 10, `+00:00`. [SQLITE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/SQLITE.md) enthält die vollständige Schritt-für-Schritt-Erklärung, falls ihr es selbst nachstellen wollt. Während ihr prüft, was tatsächlich in eurer Datenbank liegt, gibt es ein temporäres Hintertürchen:

```csharp
AppContext.SetSwitch("Microsoft.Data.Sqlite.Pre10TimeZoneHandling", isEnabled: true);
```

## ASP.NET Core 10

Dasselbe Muster wie bei EF Core: der Großteil ist eine saubere Deprecation, auf die euch der Compiler hinweist (`WithOpenApi`, Razor Runtime Compilation, das Paket `Microsoft.Extensions.ApiDescription.Client`) — bis auf eine Sache, die das Laufzeitverhalten ändert, ohne jedes Compile-Zeit-Signal. Cookie-Login-Weiterleitungen sind jetzt für bekannte API-Endpunkte deaktiviert. Mischt man Cookie-Auth mit Minimal-API-Endpunkten in derselben App, hat ASP.NET Core 9 einen nicht authentifizierten Aufruf auf eine Login-Seite umgeleitet, was fast nie das ist, was man bei etwas, das JSON zurückgibt, wirklich will. .NET 10 gibt stattdessen 401 zurück. Genuinely korrektes Verhalten, aber wenn irgendetwas Nachgeschaltetes — ein Frontend, ein Test — sich still und leise auf diese Weiterleitung verlassen hat, zeigt sich das einfach als anderer Statuscode, ohne dass irgendetwas eine Exception wirft, um es zu markieren.

## BackgroundService und Konfiguration

Noch zwei, die in dieselbe Kategorie fallen — nichts, das nicht kompiliert, nichts, das einen Build scheitern lässt, nur anderes Laufzeitverhalten, sobald die App schon lebt. `BackgroundService` führt jetzt das gesamte `ExecuteAsync` auf einem Hintergrund-Thread aus, was früher nicht so war. Der synchrone Anteil — alles vor dem ersten `await` — lief als Teil des Host-Starts auf dem Haupt-Thread und blockierte den Start aller anderen `IHostedService`-Instanzen, bis er zurückkehrte. Meistens fiel das niemandem auf, weil dieser Anteil üblicherweise nur zwei Feldzuweisungen umfasst. Aber wenn ein Service vor seinem ersten `await` etwas Langsames tut oder eine Exception wirft, bleibt alles, was danach registriert ist, einfach hängen. Oder startet überhaupt nie.

Ich habe das ordentlich geprüft: zwei Hosted Services registriert, den ersten synchron vor jedem `await` werfen lassen. Auf .NET 9 läuft das `ExecuteAsync` des zweiten Services nie — der Host scheitert, bevor er an die Reihe kommt. Derselbe Code auf .NET 10, und der zweite Service startet und loggt, als wäre nichts passiert, weil der gesamte Methodenkörper jetzt von Anfang an auf einem Hintergrund-Thread läuft und der synchrone Throw im ersten ihn nicht mehr blockiert. Der Host stoppt in beiden Fällen trotzdem kurz darauf (`BackgroundServiceExceptionBehavior.StopHost` ist weiterhin die Standardeinstellung), aber die anderen Services bekommen jetzt eine faire Chance, zuerst zu starten, statt nie eine zu bekommen.

Ein separates Grep lohnt sich: Null-Werte werden jetzt in der Konfiguration erhalten. Code, der mit `IConfiguration["Key"] is null` prüft, um "nicht vorhanden" von "explizit auf null gesetzt" in einer JSON-Datei zu unterscheiden, bekommt jetzt eine echte Unterscheidung, statt dass beide Fälle in denselben zusammenfallen. Prüft alles, was `appsettings.json` liest, wenn ein Konfigurationsschlüssel legitim nullable ist.

## SDK und CI

Eine `PackageReference` ohne Version löst jetzt `NU1015` aus, statt sich still auf irgendetwas Beliebiges aufzulösen — eine nackte `<PackageReference Include="SomePackage" />`, die sich still auf eine Central Package Management verlassen hat, die ihr eigentlich nie verdrahtet habt, lässt den Restore jetzt schlicht scheitern, statt eine Version zu wählen und das Beste zu hoffen. NuGet-Audit-Quellen lassen außerdem standardmäßig kein unsicheres HTTP mehr zu — zieht eure CI also von einem internen Feed über schlichtes HTTP, schlägt `dotnet restore` genau dort fehl, und das fühlt sich eine Weile wie ein flatterndes Netzwerk an, bevor man merkt, dass es die Feed-URL ist.

## Reihenfolge der Migration

1. `TargetFramework` in einem Branch auf `net10.0` hochsetzen, restore, und jede Warnung lesen. Der größte Teil der "funktioniert einfach so"-Liste wird zu einer Compiler-Warnung, die genau auf die Lösung zeigt.
2. `dotnet ef migrations add CheckNet10` auf allem ausführen, das complex oder owned types verwendet, und den Diff lesen, bevor er angewendet wird — multi-targetet das Projekt mitten in der Migration noch `net9.0` und `net10.0`, `--framework net10.0` hinzufügen, sonst verweigert der Befehl schlicht die Ausführung.
3. Nach `Microsoft.Data.Sqlite` neben `DateTimeOffset` oder `DateTime` grep, wenn ihr irgendwo SQLite anfasst. Das ist der einzige Punkt dieser Liste, der still und leise Daten unter euch verschieben kann.
4. Nach Staging deployen und beobachten, wie sich eure meistgenutzten `Contains()`-basierten Queries unter Last verhalten — genau dort würde die Neukompilierung des Plan-Caches auftauchen, und für die meisten Workloads ist das eine einmalige Kosten, keine anhaltende Regression, aber "die meisten Workloads" ist nicht "eure", bis ihr tatsächlich nachgeschaut habt.
5. Mischt ihr Cookie-Auth und API-Endpunkte in derselben App, schickt von Hand einen nicht authentifizierten Request an eine API-Route und bestätigt, dass ihr einen 401 bekommt, keine Weiterleitung.

Nichts davon ist exotisch. Es ist einfach die Lücke zwischen "die App kompiliert" und "die App verhält sich wie auf .NET 9", und drei Monate reichen völlig, um diese Lücke ordentlich zu schließen — solange man jetzt danach sucht und nicht erst in der Woche vor dem 10. November.

## Code

Vollständiges, lauffähiges Projekt, Migrationen inklusive, mit jeder SQL-Anweisung und jeder Log-Zeile aus diesem Beitrag direkt aus einem echten `dotnet run` auf beiden SDKs erfasst: [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).
