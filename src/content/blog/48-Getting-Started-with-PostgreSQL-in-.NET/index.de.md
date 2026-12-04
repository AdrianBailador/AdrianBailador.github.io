---
title: "Einstieg in PostgreSQL mit .NET: von null bis Produktion"
summary: "Erfahre, wie du PostgreSQL mit Entity Framework Core und Dapper an deine .NET-Anwendung anbindest, eine lokale Umgebung mit Docker aufsetzt, Migrationen ausführst und PostgreSQL-spezifische Features wie JSONB, Arrays und Enum-Typen nutzt"
date: "2026-02-22"
tags: ["dotnet", "csharp", "database", "postgresql", "efcore", "dapper", "sql"]
---

![Einstieg in PostgreSQL mit .NET: von null bis Produktion – von Adrian Bailador Panero](PostgreSQL.png)

Der Einstieg in PostgreSQL mit .NET über Entity Framework Core und Dapper. Lerne, wie du PostgreSQL mit Docker aufsetzt, Migrationen ausführst, JSONB und Arrays nutzt, und deine ASP.NET-Core-API an eine produktionsreife Datenbank anbindest.

---

## Einführung: Warum PostgreSQL statt SQL Server?

Wer schon länger mit SQL Server arbeitet, für den mag der Wechsel zu PostgreSQL unnötig wirken. Aber immer mehr .NET-Teams vollziehen diesen Schritt – und das aus gutem Grund.

PostgreSQL ist Open Source, kostenlos, und läuft auf jeder Plattform. Es ist bei Unternehmen wie Apple, Instagram und Spotify im großen Maßstab im Einsatz. Es verarbeitet relationale Daten genauso gut wie SQL Server, unterstützt aber zusätzlich native JSON-Speicherung, Volltextsuche, Arrays, benutzerdefinierte Typen und über die `pgvector`-Extension sogar Vektorsuche – alles ohne zusätzliche Lizenzkosten.

Für .NET-Entwickler ist das Ökosystem ausgereift. Der Npgsql-Treiber bietet erstklassige Unterstützung für Entity Framework Core und Dapper, und die Entwicklungserfahrung unterscheidet sich kaum von dem, was man bereits gewohnt ist.

In diesem Artikel führe ich dich durch alles, was du brauchst, um von null zu einer funktionierenden .NET-Anwendung mit PostgreSQL im Hintergrund zu kommen – lokal mit Docker, über Migrationen, bis hin zur Produktionsreife.

---

## PostgreSQL lokal mit Docker aufsetzen

Der schnellste Weg, PostgreSQL lokal laufen zu lassen, ist Docker. Keine Installation, keine PATH-Konflikte, kein Ärger mit Versionen.

Erstelle eine `docker-compose.yml` im Wurzelverzeichnis deines Projekts:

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

Starte es mit:

```bash
docker compose up -d
```

Prüfe, ob es läuft:

```bash
docker exec -it pg_dev psql -U admin -d myapp
```

Du kannst auch eine GUI wie **pgAdmin** oder **DBeaver** nutzen, falls du eine visuelle Oberfläche bevorzugst. Verbinde dich mit:

- **Host:** `localhost`
- **Port:** `5432`
- **Benutzer:** `admin`
- **Passwort:** `yourpassword`
- **Datenbank:** `myapp`

---

## Verbindung zu PostgreSQL mit Entity Framework Core (Npgsql)

### Pakete installieren

```bash
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
dotnet add package Microsoft.EntityFrameworkCore.Design
```

### Modelle erstellen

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

### DbContext konfigurieren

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

### In Program.cs registrieren

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));
```

### Connection String in appsettings.json ergänzen

```json
{
  "ConnectionStrings": {
    "Postgres": "Host=localhost;Port=5432;Database=myapp;Username=admin;Password=yourpassword"
  }
}
```

---

## Verbindung mit Dapper

Für Szenarien, in denen du rohes SQL brauchst – Reports, komplexe Joins, Stored Procedures – ist Dapper eine großartige Ergänzung zu EF Core.

### Paket installieren

```bash
dotnet add package Dapper
dotnet add package Npgsql
```

### Eine Connection Factory erstellen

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

Registriere sie in `Program.cs`:

```csharp
builder.Services.AddSingleton<IDbConnectionFactory, PostgresConnectionFactory>();
```

### Abfragen mit Dapper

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

## PostgreSQL-spezifische Features, die du lieben wirst

Hier zeigt PostgreSQL, was es über eine Standard-relationale Datenbank hinaus kann.

### JSONB — flexible Daten speichern

JSONB speichert JSON binär, was Abfragen und Indexierung schnell macht. Perfekt für dynamische Attribute, Metadaten oder Konfigurationsdaten.

```csharp
public class Order
{
    public int Id { get; set; }
    public string CustomerEmail { get; set; } = string.Empty;
    public JsonDocument Metadata { get; set; } = JsonDocument.Parse("{}");
}
```

Konfiguriere es in deinem `DbContext`:

```csharp
modelBuilder.Entity<Order>()
    .Property(o => o.Metadata)
    .HasColumnType("jsonb");
```

Konkrete JSONB-Keys mit Dapper abfragen:

```sql
SELECT * FROM orders
WHERE metadata->>'region' = 'EU'
  AND (metadata->>'total')::numeric > 500;
```

### Arrays — native Listenunterstützung

Keine Zwischentabellen mehr nötig für einfache Listen primitiver Werte.

```csharp
public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string[] Tags { get; set; } = [];
}
```

Konfiguriere es:

```csharp
modelBuilder.Entity<Article>()
    .Property(a => a.Tags)
    .HasColumnType("text[]");
```

Artikel mit einem bestimmten Tag abfragen:

```csharp
var articles = await context.Articles
    .Where(a => a.Tags.Contains("dotnet"))
    .ToListAsync();
```

### Enum-Typen — lesbare Daten in der Datenbank

Statt magische Zahlen oder reine Strings zu speichern, nutze native PostgreSQL-Enums.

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

Registriere das Enum in Npgsql:

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.MapEnum<OrderStatus>("order_status")));
```

Und in `OnModelCreating`:

```csharp
modelBuilder.HasPostgresEnum<OrderStatus>("order_status");
```

---

## Migrationen mit EF Core ausführen

### CLI-Tool installieren (falls noch nicht geschehen)

```bash
dotnet tool install --global dotnet-ef
```

### Erste Migration erstellen und anwenden

```bash
dotnet ef migrations add InitialCreate
dotnet ef database update
```

### Ein Skript für die Produktion generieren

Führe `dotnet ef database update` niemals direkt in der Produktion aus. Generiere statt dessen ein SQL-Skript und führe es über deine Deployment-Pipeline aus:

```bash
dotnet ef migrations script --idempotent -o migrations.sql
```

Das Flag `--idempotent` macht das Skript sicher für mehrfache Ausführungen – es wendet nur Migrationen an, die noch nicht angewendet wurden.

### Migrationen beim Start programmatisch anwenden

In containerisierten Umgebungen kannst du ausstehende Migrationen beim Anwendungsstart automatisch anwenden lassen:

```csharp
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}
```

> ⚠️ Setze dieses Pattern in Multi-Instanz-Deployments nur mit Vorsicht ein. Ziehe stattdessen einen Init-Container oder einen eigenen Migrations-Job in Betracht.

---

## Häufige Fehler und wie man sie vermeidet

**`Npgsql.PostgresException: column does not exist`**
PostgreSQL unterscheidet standardmäßig zwischen Groß- und Kleinschreibung. Spalten- und Tabellennamen, die ohne Anführungszeichen erstellt werden, werden automatisch in Kleinbuchstaben umgewandelt. Hat dein Modell `CreatedAt`, mappt EF Core es mit den snake_case-Konventionen (aktiviert über `UseSnakeCaseNamingConvention()`) auf `created_at`. Aktiviere es explizit:

```csharp
options.UseNpgsql(connectionString)
       .UseSnakeCaseNamingConvention();
```

---

**`System.InvalidOperationException: No suitable constructor found for entity type`**
EF Core braucht entweder einen parameterlosen Konstruktor oder einen, den es den Properties zuordnen kann. Füge einen geschützten parameterlosen Konstruktor hinzu, wenn du einen eigenen hast:

```csharp
public class Product
{
    protected Product() { } // Für EF Core
    public Product(string name, decimal price) { ... }
}
```

---

**`NpgsqlException: SSL connection is required`**
PostgreSQL-Instanzen in Produktion (wie Azure Database for PostgreSQL) erzwingen SSL. Aktualisiere deinen Connection String:

```
Host=myserver.postgres.database.azure.com;...;Ssl Mode=Require;Trust Server Certificate=true;
```

---

**Enum-Migration schlägt fehl mit `type already exists`**
Wenn du die Datenbank während der Entwicklung löschst und neu erstellst, versucht Npgsql möglicherweise, den Enum-Typ erneut zu erstellen. Umschließe die Enum-Erstellung mit einer Prüfung in der Migration, oder nutze `HasPostgresEnum()`, das dies sicher handhabt.

---

**Langsame Abfragen nach einem großen Datenimport**
PostgreSQL verlässt sich auf Tabellenstatistiken, um Abfragepläne zu erstellen. Führe nach Bulk-Inserts aus:

```sql
ANALYZE products;
```

Oder lass den Autovacuum-Daemon das in Produktion automatisch übernehmen.

---

## Best Practices

- **Nutze snake_case-Namenskonventionen** mit `UseSnakeCaseNamingConvention()` — das vermeidet ständige Probleme mit Anführungszeichen und passt zu den PostgreSQL-Konventionen.
- **Verwende `dotnet ef database update` nicht in Produktion** — generiere und prüfe SQL-Skripte immer, bevor du sie anwendest.
- **Indexiere Foreign Keys** — PostgreSQL erstellt, anders als SQL Server, keine Indizes auf Foreign-Key-Spalten automatisch.
- **Nutze `NOW()` für serverseitige Timestamps** — statt `DateTime.UtcNow` in C# zu setzen, nutze `HasDefaultValueSql("NOW()")` und lass die Datenbank das übernehmen.
- **Bevorzuge `jsonb` statt `json`** — `jsonb` wird als bereits geparstes Binärformat gespeichert und unterstützt Indexierung. `json` speichert rohen Text und ist bei Abfragen langsamer.
- **Pool deine Connections** — Npgsql bringt Connection-Pooling standardmäßig mit. Vermeide es, `NpgsqlConnection`-Instanzen als Singletons anzulegen; öffne und entsorge sie pro Request.
- **Überwache mit `pg_stat_statements`** — aktiviere diese Extension, um langsame Abfragen deiner Anwendung in Produktion nachzuverfolgen.

---

## Fazit

PostgreSQL ist eine leistungsstarke, in Produktion erprobte Datenbank, die sich nahtlos ins .NET-Ökosystem einfügt. Egal ob du Entity Framework Core wegen seiner Migrations- und LINQ-Unterstützung nutzt oder Dapper wegen der Performance von rohem SQL — das Tooling ist ausgereift und die Entwicklererfahrung ausgezeichnet.

Die hier behandelten Features — JSONB, Arrays, Enum-Typen und EF-Core-Migrationen — sind diejenigen, die du in echten Projekten am häufigsten brauchen wirst. Fang damit an, und du wirst schnell verstehen, warum so viele Teams SQL Server hinter sich lassen und nicht zurückblicken.

Im nächsten Artikel dieser Serie gehen wir tiefer auf die Query-Performance von PostgreSQL ein: `EXPLAIN ANALYZE` verstehen, die richtigen Indizes bauen, und die Abfragen optimieren, die EF Core unter der Haube generiert.

---
