---
title: "Bien démarrer avec PostgreSQL en .NET : de zéro à la production"
summary: "Apprenez à connecter PostgreSQL à votre application .NET avec Entity Framework Core et Dapper, à mettre en place un environnement local avec Docker, à exécuter des migrations, et à exploiter les fonctionnalités propres à PostgreSQL comme JSONB, les tableaux et les types enum"
date: "2026-02-22"
tags: ["dotnet", "csharp", "database", "postgresql", "efcore", "dapper", "sql"]
---

![Bien démarrer avec PostgreSQL en .NET : de zéro à la production – par Adrian Bailador Panero](PostgreSQL.png)

Premiers pas avec PostgreSQL en .NET avec Entity Framework Core et Dapper. Apprenez à mettre en place PostgreSQL avec Docker, à exécuter des migrations, à utiliser JSONB et les tableaux, et à connecter votre API ASP.NET Core à une base de données prête pour la production.

---

## Introduction : pourquoi PostgreSQL plutôt que SQL Server ?

Si vous travaillez avec SQL Server depuis un moment, passer à PostgreSQL peut sembler superflu. Mais de plus en plus d'équipes .NET font le choix de migrer, et pour de bonnes raisons.

PostgreSQL est open source, gratuit, et fonctionne sur n'importe quelle plateforme. Il est éprouvé à grande échelle par des entreprises comme Apple, Instagram et Spotify. Il gère les données relationnelles aussi bien que SQL Server, mais prend aussi en charge le stockage JSON natif, la recherche full-text, les tableaux, les types personnalisés, et la recherche vectorielle via l'extension `pgvector` — tout cela sans coût de licence supplémentaire.

Pour les développeurs .NET, l'écosystème est mature. Le driver Npgsql offre un support de premier ordre pour Entity Framework Core et Dapper, et l'expérience de développement est pratiquement identique à celle que vous connaissez déjà.

Dans cet article, je vous accompagne pas à pas, de zéro jusqu'à une application .NET fonctionnelle adossée à PostgreSQL : en local avec Docker, à travers les migrations, et jusqu'à un terrain prêt pour la production.

---

## Mettre en place PostgreSQL en local avec Docker

Le moyen le plus rapide de faire tourner PostgreSQL en local, c'est Docker. Pas d'installation, pas de conflits de PATH, pas de prise de tête avec les versions.

Créez un fichier `docker-compose.yml` à la racine de votre projet :

```yaml
version: '3.8'

services:
  postgres:
    image: postgres:16
    container_name: pg_dev
    environment:
      POSTGRES_USER: admin
      POSTGRES_PASSWORD: yourpassword
      POSTGRES_DB: myapp
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

Lancez-le avec :

```bash
docker compose up -d
```

Vérifiez qu'il tourne :

```bash
docker exec -it pg_dev psql -U admin -d myapp
```

Vous pouvez aussi utiliser une interface graphique comme **pgAdmin** ou **DBeaver** si vous préférez. Connectez-vous avec :

- **Host :** `localhost`
- **Port :** `5432`
- **Utilisateur :** `admin`
- **Mot de passe :** `yourpassword`
- **Base de données :** `myapp`

---

## Se connecter à PostgreSQL avec Entity Framework Core (Npgsql)

### Installez les packages

```bash
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
dotnet add package Microsoft.EntityFrameworkCore.Design
```

### Créez vos modèles

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public decimal Price { get; set; }
    public DateTime CreatedAt { get; set; }
    public bool IsAvailable { get; set; }
}
```

### Configurez le DbContext

```csharp
public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<Product> Products => Set<Product>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Product>(entity =>
        {
            entity.HasKey(e => e.Id);
            entity.Property(e => e.Name).IsRequired().HasMaxLength(200);
            entity.Property(e => e.Price).HasColumnType("numeric(18,2)");
            entity.Property(e => e.CreatedAt).HasDefaultValueSql("NOW()");
        });
    }
}
```

### Enregistrez-le dans Program.cs

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));
```

### Ajoutez la chaîne de connexion dans appsettings.json

```json
{
  "ConnectionStrings": {
    "Postgres": "Host=localhost;Port=5432;Database=myapp;Username=admin;Password=yourpassword"
  }
}
```

---

## Se connecter avec Dapper

Pour les scénarios où vous avez besoin de SQL brut — rapports, jointures complexes, procédures stockées — Dapper est un excellent complément à EF Core.

### Installez le package

```bash
dotnet add package Dapper
dotnet add package Npgsql
```

### Créez une factory de connexion

```csharp
public interface IDbConnectionFactory
{
    NpgsqlConnection CreateConnection();
}

public class PostgresConnectionFactory : IDbConnectionFactory
{
    private readonly string _connectionString;

    public PostgresConnectionFactory(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("Postgres")!;
    }

    public NpgsqlConnection CreateConnection()
    {
        return new NpgsqlConnection(_connectionString);
    }
}
```

Enregistrez-la dans `Program.cs` :

```csharp
builder.Services.AddSingleton<IDbConnectionFactory, PostgresConnectionFactory>();
```

### Interrogez la base avec Dapper

```csharp
public class ProductRepository
{
    private readonly IDbConnectionFactory _factory;

    public ProductRepository(IDbConnectionFactory factory)
    {
        _factory = factory;
    }

    public async Task<IEnumerable<Product>> GetAvailableAsync()
    {
        using var connection = _factory.CreateConnection();

        return await connection.QueryAsync<Product>(
            "SELECT * FROM products WHERE is_available = true ORDER BY created_at DESC");
    }

    public async Task<Product?> GetByIdAsync(int id)
    {
        using var connection = _factory.CreateConnection();

        return await connection.QuerySingleOrDefaultAsync<Product>(
            "SELECT * FROM products WHERE id = @Id",
            new { Id = id });
    }

    public async Task<int> CreateAsync(Product product)
    {
        using var connection = _factory.CreateConnection();

        return await connection.ExecuteScalarAsync<int>(
            """
            INSERT INTO products (name, price, is_available)
            VALUES (@Name, @Price, @IsAvailable)
            RETURNING id
            """,
            product);
    }
}
```

---

## Les fonctionnalités propres à PostgreSQL que vous allez adorer

C'est ici que PostgreSQL commence à se démarquer des bases de données relationnelles classiques.

### JSONB — stocker des données flexibles

JSONB stocke le JSON sous forme binaire, ce qui le rend rapide à interroger et à indexer. Parfait pour des attributs dynamiques, des métadonnées, ou des données de configuration.

```csharp
public class Order
{
    public int Id { get; set; }
    public string CustomerEmail { get; set; } = string.Empty;
    public JsonDocument Metadata { get; set; } = JsonDocument.Parse("{}");
}
```

Configurez-le dans votre `DbContext` :

```csharp
modelBuilder.Entity<Order>()
    .Property(o => o.Metadata)
    .HasColumnType("jsonb");
```

Interrogez des clés JSONB spécifiques avec Dapper :

```sql
SELECT * FROM orders
WHERE metadata->>'region' = 'EU'
  AND (metadata->>'total')::numeric > 500;
```

### Les tableaux — support natif des listes

Plus besoin de tables de jonction pour de simples listes de valeurs primitives.

```csharp
public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string[] Tags { get; set; } = [];
}
```

Configurez-le :

```csharp
modelBuilder.Entity<Article>()
    .Property(a => a.Tags)
    .HasColumnType("text[]");
```

Interrogez les articles portant un tag précis :

```csharp
var articles = await context.Articles
    .Where(a => a.Tags.Contains("dotnet"))
    .ToListAsync();
```

### Les types enum — des données lisibles en base

Plutôt que de stocker des nombres magiques ou de simples chaînes, utilisez les enums natifs de PostgreSQL.

```csharp
public enum OrderStatus
{
    Pending,
    Processing,
    Shipped,
    Delivered,
    Cancelled
}

public class Order
{
    public int Id { get; set; }
    public OrderStatus Status { get; set; }
}
```

Enregistrez l'enum dans Npgsql :

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.MapEnum<OrderStatus>("order_status")));
```

Et dans `OnModelCreating` :

```csharp
modelBuilder.HasPostgresEnum<OrderStatus>("order_status");
```

---

## Exécuter des migrations avec EF Core

### Installez l'outil CLI (si vous ne l'avez pas déjà fait)

```bash
dotnet tool install --global dotnet-ef
```

### Créez et appliquez votre première migration

```bash
dotnet ef migrations add InitialCreate
dotnet ef database update
```

### Générer un script pour la production

N'exécutez jamais `dotnet ef database update` directement en production. Générez plutôt un script SQL et exécutez-le via votre pipeline de déploiement :

```bash
dotnet ef migrations script --idempotent -o migrations.sql
```

Le flag `--idempotent` rend le script sûr à exécuter plusieurs fois : il n'applique que les migrations qui n'ont pas encore été appliquées.

### Appliquer les migrations de façon programmatique au démarrage

Pour les environnements conteneurisés, vous pouvez appliquer automatiquement les migrations en attente au démarrage de l'application :

```csharp
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}
```

> ⚠️ Utilisez ce pattern avec précaution dans les déploiements multi-instances. Préférez plutôt un init container ou un job de migration dédié.

---

## Erreurs courantes et comment les éviter

**`Npgsql.PostgresException: column does not exist`**
PostgreSQL est sensible à la casse par défaut. Les noms de colonnes et de tables créés sans guillemets sont automatiquement convertis en minuscules. Si votre modèle a `CreatedAt`, EF Core le mappe vers `created_at` grâce aux conventions snake_case (activées via `UseSnakeCaseNamingConvention()`). Activez-la explicitement :

```csharp
options.UseNpgsql(connectionString)
       .UseSnakeCaseNamingConvention();
```

---

**`System.InvalidOperationException: No suitable constructor found for entity type`**
EF Core a besoin soit d'un constructeur sans paramètre, soit d'un constructeur qu'il peut faire correspondre aux propriétés. Ajoutez un constructeur protégé sans paramètre si vous en avez un personnalisé :

```csharp
public class Product
{
    protected Product() { } // Pour EF Core
    public Product(string name, decimal price) { ... }
}
```

---

**`NpgsqlException: SSL connection is required`**
Les instances PostgreSQL en production (comme Azure Database for PostgreSQL) imposent le SSL. Mettez à jour votre chaîne de connexion :

```
Host=myserver.postgres.database.azure.com;...;Ssl Mode=Require;Trust Server Certificate=true;
```

---

**La migration de l'enum échoue avec `type already exists`**
Si vous supprimez et recréez la base pendant le développement, Npgsql peut essayer de recréer le type enum. Encadrez la création de l'enum dans une vérification au sein de la migration, ou utilisez `HasPostgresEnum()`, qui gère cela proprement.

---

**Requêtes lentes après un import massif de données**
PostgreSQL s'appuie sur les statistiques des tables pour construire ses plans d'exécution. Après des insertions massives, exécutez :

```sql
ANALYZE products;
```

Ou laissez le daemon autovacuum s'en charger automatiquement en production.

---

## Bonnes pratiques

- **Utilisez les conventions snake_case** avec `UseSnakeCaseNamingConvention()` — cela évite les problèmes récurrents de guillemets et s'aligne avec les conventions PostgreSQL.
- **N'utilisez pas `dotnet ef database update` en production** — générez et relisez toujours les scripts SQL avant de les appliquer.
- **Indexez les clés étrangères** — PostgreSQL ne crée pas automatiquement d'index sur les colonnes de clé étrangère, contrairement à SQL Server.
- **Utilisez `NOW()` pour les timestamps côté serveur** — plutôt que de fixer `DateTime.UtcNow` en C#, utilisez `HasDefaultValueSql("NOW()")` et laissez la base de données s'en occuper.
- **Préférez `jsonb` à `json`** — `jsonb` est stocké sous forme binaire déjà parsée et supporte l'indexation. `json` stocke du texte brut et est plus lent à interroger.
- **Poolez vos connexions** — Npgsql inclut le pooling de connexions par défaut. Évitez de créer des instances de `NpgsqlConnection` en singleton ; ouvrez-les et libérez-les à chaque requête.
- **Surveillez avec `pg_stat_statements`** — activez cette extension pour suivre les requêtes lentes de votre application en production.

---

## Conclusion

PostgreSQL est une base de données puissante, éprouvée en production, qui s'intègre sans friction à l'écosystème .NET. Que vous utilisiez Entity Framework Core pour son support des migrations et de LINQ, ou Dapper pour la performance du SQL brut, l'outillage est mature et l'expérience de développement excellente.

Les fonctionnalités abordées ici — JSONB, tableaux, types enum, et migrations EF Core — sont celles que vous utiliserez le plus souvent dans de vrais projets. Commencez par là, et vous comprendrez vite pourquoi tant d'équipes abandonnent SQL Server sans se retourner.

Dans le prochain article de cette série, nous irons plus loin sur la performance des requêtes PostgreSQL : comprendre `EXPLAIN ANALYZE`, construire les bons index, et optimiser les requêtes qu'EF Core génère sous le capot.

---
