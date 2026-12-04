---
title: "SQL Server als Configuration Provider in .NET Core"
summary: "Lernen Sie, wie Sie eine SQL-Server-Datenbank als Konfigurationsquelle in ASP.NET Core einsetzen. Dieser Guide behandelt benutzerdefinierte Provider, Unterstützung für dynamisches Reload und Best Practices für ein sicheres, skalierbares Konfigurationsmanagement."
date: "2025-07-21"
tags: [".NET", "Configuration", "ASP.NET Core", "SQL Server", "architecture", "Dependency Injection", "IConfiguration"]
---

![SQL Server als Configuration Provider in .NET Core – von Adrián Bailador Panero](ConfigurationProvider.png)

## Einführung

Standardmäßig laden ASP.NET-Core-Anwendungen ihre Konfiguration aus JSON-Dateien, Umgebungsvariablen oder Secret Stores wie Azure Key Vault. Es gibt jedoch Szenarien, in denen das Speichern der Konfiguration in einer **relationalen Datenbank wie SQL Server** von Vorteil sein kann — besonders wenn Werte zur Laufzeit geändert werden müssen oder Einstellungen für mehrere Umgebungen oder Tenants verwaltet werden sollen.

Dieser Artikel zeigt Ihnen, wie Sie einen **benutzerdefinierten `IConfigurationProvider`** bauen, der die Konfiguration aus einer SQL-Server-Datenbank lädt. Wir behandeln das Setup, die Integration mit `IConfiguration`, Reload-Unterstützung und Sicherheitsaspekte, damit die Lösung robust und produktionsreif wird.

## Warum Konfiguration in SQL Server Speichern?

Einige typische Anwendungsfälle:

* App-Einstellungen müssen dynamisch aktualisiert werden, ohne die App neu zu starten.
* Zentralisiertes Konfigurationsmanagement für mehrere Apps oder Tenants.
* Business-User wünschen eine UI zur Verwaltung von Einstellungen (z. B. Feature Flags).
* DevOps-Workflows erfordern Live-Änderungen in bestimmten Umgebungen.

## Die Konfigurationstabelle Erstellen

Beginnen Sie mit einer einfachen Tabelle, die Key-Value-Paare speichert:

```sql
CREATE TABLE AppConfiguration (
    [Key] NVARCHAR(200) PRIMARY KEY,
    [Value] NVARCHAR(MAX) NOT NULL
);
```

Beispieldatensätze:

| Key                | Value            |
| ------------------ | ---------------- |
| AppSettings\:Theme | dark             |
| FeatureFlags\:Beta | true             |
| Smtp\:Host         | smtp.example.com |

Die Verwendung von `:` in den Keys erlaubt es, hierarchische Werte wie in `appsettings.json` abzubilden.

## Einen Benutzerdefinierten Configuration Provider Implementieren

Wir implementieren zwei Kernkomponenten:

### `SqlConfigurationSource`

```csharp
public class SqlConfigurationSource : IConfigurationSource
{
    public string ConnectionString { get; set; }
    public SqlConfigurationProvider ProviderInstance { get; set; }

    public IConfigurationProvider Build(IConfigurationBuilder builder)
    {
        var provider = new SqlConfigurationProvider(ConnectionString);
        ProviderInstance = provider;
        return provider;
    }
}
```

### `SqlConfigurationProvider`

```csharp
public class SqlConfigurationProvider : ConfigurationProvider
{
    private readonly string _connectionString;

    public SqlConfigurationProvider(string connectionString)
    {
        _connectionString = connectionString;
    }

    public override void Load()
    {
        using var connection = new SqlConnection(_connectionString);
        connection.Open();

        using var command = new SqlCommand("SELECT [Key], [Value] FROM AppConfiguration", connection);
        using var reader = command.ExecuteReader();

        var data = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        while (reader.Read())
        {
            data[reader.GetString(0)] = reader.GetString(1);
        }

        Data = data;
    }
}
```

## Integration in den Host

Fügen Sie in `Program.cs` den benutzerdefinierten Provider hinzu, bevor die App erstellt wird:

```csharp
var builder = WebApplication.CreateBuilder(args);

var sqlSource = new SqlConfigurationSource
{
    ConnectionString = builder.Configuration.GetConnectionString("DefaultConnection")
};

builder.Configuration.Add(sqlSource);

// Provider für spätere Nutzung registrieren (optional)
builder.Services.AddSingleton(sqlSource.ProviderInstance);

var app = builder.Build();
```

Zur Vereinfachung erstellen Sie eine Extension-Methode:

```csharp
public static class SqlConfigurationExtensions
{
    public static IConfigurationBuilder AddSqlServerConfiguration(
        this IConfigurationBuilder builder,
        string connectionString,
        out SqlConfigurationProvider provider)
    {
        var source = new SqlConfigurationSource { ConnectionString = connectionString };
        builder.Add(source);
        provider = source.ProviderInstance;
        return builder;
    }
}
```

Damit erhalten Sie Zugriff auf die Provider-Instanz für Reloads oder Diagnosezwecke.

## Konfiguration aus SQL Konsumieren

Wenn Sie diesen Datensatz in der Tabelle haben:

```sql
INSERT INTO AppConfiguration ([Key], [Value]) VALUES ('AppSettings:Theme', 'dark');
```

Können Sie wie folgt darauf zugreifen:

```csharp
public class HomeController : Controller
{
    private readonly IConfiguration _config;

    public HomeController(IConfiguration config)
    {
        _config = config;
    }

    public IActionResult Index()
    {
        var theme = _config["AppSettings:Theme"];
        return View("Index", theme);
    }
}
```

Das funktioniert nahtlos, genau wie Werte aus `appsettings.json`.

## Konfiguration Dynamisch Neu Laden

Standardmäßig wird `IConfigurationProvider.Load()` nur einmal beim Start aufgerufen. Wenn Sie ein **Live-Reload** möchten, können Sie dies über einen Background Service umsetzen:

```csharp
public class ConfigReloadService : BackgroundService
{
    private readonly SqlConfigurationProvider _provider;

    public ConfigReloadService(SqlConfigurationProvider provider)
    {
        _provider = provider;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            _provider.Load();
            _provider.OnReload();
            await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
        }
    }
}
```

Registrieren Sie den Service:

```csharp
builder.Services.AddHostedService<ConfigReloadService>();
```

Damit lassen sich Konfigurationswerte zur Laufzeit aktualisieren, ohne die App neu starten zu müssen.

## `IOptions<T>` mit SQL-Konfiguration Verwenden

Das Options Pattern von ASP.NET Core funktioniert weiterhin mit Werten aus SQL. Zum Beispiel:

```csharp
builder.Services.Configure<MySettings>(builder.Configuration.GetSection("MySettings"));
```

Solange Ihre SQL-Keys dem Format der Section entsprechen, funktioniert das Binding korrekt.

## Sicherheit und Best Practices

* **Sensible Werte absichern**: Speichern Sie Secrets wie API-Keys oder SMTP-Passwörter niemals im Klartext. Verschlüsseln Sie sie oder nutzen Sie eine hybride Lösung (z. B. SQL + Azure Key Vault).
* **Zugriffskontrolle**: Nur vertrauenswürdige Benutzer sollten Konfigurationszeilen in der Datenbank ändern dürfen.
* **Ausfallsichere Defaults**: Stellen Sie sicher, dass Ihre App auf sichere Standardwerte zurückfallen kann, falls das Laden der SQL-Konfiguration fehlschlägt.
* **Caching**: Wenn sich die Konfiguration selten ändert, können Sie die Last mit Caching-Strategien reduzieren.
* **Migrationssicherheit**: Behandeln Sie Ihre Konfigurationstabelle als Teil Ihres Schemas. Nehmen Sie sie in Ihre EF-Core-Migrationen oder Provisioning-Skripte auf.


## Fazit

SQL Server kann ein leistungsfähiges Konfigurations-Backend für ASP.NET-Core-Anwendungen sein. Mit einem benutzerdefinierten `IConfigurationProvider` können Sie Einstellungen dynamisch laden, sie in das Options Pattern integrieren und sogar Live-Reload aktivieren.

Dieses Setup bietet Ihnen zentralisiertes Konfigurationsmanagement, ohne auf die leistungsstarken Funktionen des integrierten Konfigurationssystems zu verzichten.
