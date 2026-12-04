---
title: "SQL Server comme Fournisseur de Configuration dans .NET Core"
summary: "Apprenez à utiliser une base de données SQL Server comme source de configuration dans ASP.NET Core. Ce guide couvre les providers personnalisés, le support du rechargement dynamique et les bonnes pratiques pour une gestion de configuration sécurisée et évolutive."
date: "2025-07-21"
tags: [".NET", "Configuration", "ASP.NET Core", "SQL Server", "architecture", "Dependency Injection", "IConfiguration"]
---

![SQL Server comme Fournisseur de Configuration dans .NET Core – par Adrián Bailador Panero](ConfigurationProvider.png)

## Introduction

Par défaut, les applications ASP.NET Core chargent leur configuration depuis des fichiers JSON, des variables d'environnement ou des stores de secrets comme Azure Key Vault. Pourtant, il existe des scénarios où stocker la configuration dans une **base de données relationnelle comme SQL Server** peut s'avérer avantageux — en particulier lorsque les valeurs doivent changer à l'exécution, ou lorsqu'il faut gérer des paramètres pour plusieurs environnements ou tenants.

Cet article vous montre comment construire un **`IConfigurationProvider` personnalisé** qui charge la configuration depuis une base de données SQL Server. Nous verrons la mise en place, l'intégration avec `IConfiguration`, le support du rechargement et les considérations de sécurité nécessaires pour rendre la solution robuste et prête pour la production.

## Pourquoi Stocker la Configuration dans SQL Server ?

Quelques cas d'usage typiques :

* Besoin de mettre à jour les paramètres de l'application dynamiquement sans la redémarrer.
* Gestion centralisée de la configuration pour plusieurs applications ou tenants.
* Les utilisateurs métier souhaitent une interface pour gérer les paramètres (par exemple des feature flags).
* Les workflows DevOps exigent des changements en direct dans des environnements spécifiques.

## Créer la Table de Configuration

Commencez par créer une table simple qui stocke des paires clé-valeur :

```sql
CREATE TABLE AppConfiguration (
    [Key] NVARCHAR(200) PRIMARY KEY,
    [Value] NVARCHAR(MAX) NOT NULL
);
```

Exemples d'enregistrements :

| Key                | Value            |
| ------------------ | ---------------- |
| AppSettings\:Theme | dark             |
| FeatureFlags\:Beta | true             |
| Smtp\:Host         | smtp.example.com |

Utiliser `:` dans les clés permet de représenter des valeurs hiérarchiques comme dans `appsettings.json`.

## Implémenter un Provider de Configuration Personnalisé

Nous allons implémenter deux composants principaux :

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

## L'Intégrer au Host

Dans `Program.cs`, ajoutez le provider personnalisé avant de construire l'application :

```csharp
var builder = WebApplication.CreateBuilder(args);

var sqlSource = new SqlConfigurationSource
{
    ConnectionString = builder.Configuration.GetConnectionString("DefaultConnection")
};

builder.Configuration.Add(sqlSource);

// Enregistre le provider pour un usage ultérieur (optionnel)
builder.Services.AddSingleton(sqlSource.ProviderInstance);

var app = builder.Build();
```

Pour simplifier, créez une méthode d'extension :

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

Cela permet d'accéder à l'instance du provider pour les rechargements ou le diagnostic.

## Consommer la Configuration depuis SQL

Si vous avez cet enregistrement dans la table :

```sql
INSERT INTO AppConfiguration ([Key], [Value]) VALUES ('AppSettings:Theme', 'dark');
```

Vous pouvez y accéder ainsi :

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

Cela fonctionne de façon transparente, exactement comme des valeurs issues de `appsettings.json`.

## Recharger la Configuration Dynamiquement

Par défaut, `IConfigurationProvider.Load()` n'est appelé qu'une seule fois au démarrage. Si vous souhaitez un **rechargement en direct**, vous pouvez l'implémenter via un background service :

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

Enregistrez le service :

```csharp
builder.Services.AddHostedService<ConfigReloadService>();
```

Cela permet des mises à jour à l'exécution des valeurs de configuration sans avoir à redémarrer l'application.

## Utiliser `IOptions<T>` avec une Configuration SQL

Le options pattern d'ASP.NET Core fonctionne toujours avec des valeurs issues de SQL. Par exemple :

```csharp
builder.Services.Configure<MySettings>(builder.Configuration.GetSection("MySettings"));
```

Tant que vos clés SQL correspondent au format de la section, le binding se fera correctement.

## Sécurité et Bonnes Pratiques

* **Sécurisez les valeurs sensibles** : Ne stockez jamais de secrets comme des clés API ou des mots de passe SMTP en texte brut. Chiffrez-les ou utilisez une configuration hybride (par exemple SQL + Azure Key Vault).
* **Contrôle d'accès** : Seuls des utilisateurs de confiance devraient pouvoir modifier les lignes de configuration en base.
* **Valeurs par défaut de secours** : Assurez-vous que votre application puisse retomber sur des valeurs par défaut sûres si le chargement de la configuration SQL échoue.
* **Cache** : Si la configuration change rarement, vous pouvez réduire la charge grâce à des stratégies de cache.
* **Sécurité des migrations** : Traitez votre table de configuration comme faisant partie de votre schéma. Ajoutez-la à vos migrations EF Core ou à vos scripts de provisioning.


## Conclusion

SQL Server peut constituer un backend de configuration puissant pour les applications ASP.NET Core. Avec un `IConfigurationProvider` personnalisé, vous pouvez charger les paramètres dynamiquement, les intégrer au options pattern, et même activer le rechargement en direct.

Cette approche vous offre une gestion de configuration centralisée sans sacrifier les fonctionnalités puissantes du système de configuration natif.
