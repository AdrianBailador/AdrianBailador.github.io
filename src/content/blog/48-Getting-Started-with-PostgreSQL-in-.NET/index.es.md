---
title: "Primeros pasos con PostgreSQL en .NET: de cero a producción"
summary: "Aprende a conectar PostgreSQL con tu aplicación .NET usando Entity Framework Core y Dapper, levanta el entorno local con Docker, ejecuta migraciones, y aprovecha funcionalidades propias de PostgreSQL como JSONB, arrays y tipos enum"
date: "2026-02-22"
tags: ["dotnet", "csharp", "database", "postgresql", "efcore", "dapper", "sql"]
---

![Primeros pasos con PostgreSQL en .NET: de cero a producción – por Adrian Bailador Panero](PostgreSQL.png)

Primeros pasos con PostgreSQL en .NET usando Entity Framework Core y Dapper. Aprende a levantar PostgreSQL con Docker, ejecutar migraciones, usar JSONB y arrays, y conectar tu API de ASP.NET Core a una base de datos lista para producción.

---

## Introducción: ¿por qué PostgreSQL frente a SQL Server?

Si llevas tiempo trabajando con SQL Server, cambiar a PostgreSQL puede parecer innecesario. Pero cada vez más equipos .NET dan el salto, y por buenas razones.

PostgreSQL es open source, gratuito, y corre en cualquier plataforma. Está probado a gran escala por empresas como Apple, Instagram y Spotify. Maneja datos relacionales tan bien como SQL Server, pero además soporta almacenamiento nativo de JSON, búsqueda full-text, arrays, tipos personalizados, y búsqueda vectorial mediante la extensión `pgvector`, todo sin costes adicionales de licencia.

Para los desarrolladores .NET, el ecosistema está maduro. El driver Npgsql ofrece soporte de primera clase para Entity Framework Core y Dapper, y la experiencia de desarrollo es prácticamente idéntica a la que ya conoces.

En este artículo te acompaño por todo lo necesario para pasar de cero a una aplicación .NET funcionando con PostgreSQL: en local con Docker, a través de migraciones, y hasta llegar a un entorno listo para producción.

---

## Levantando PostgreSQL en local con Docker

La forma más rápida de tener PostgreSQL funcionando en local es con Docker. Sin instalaciones, sin conflictos de PATH, sin quebraderos de cabeza con versiones.

Crea un `docker-compose.yml` en la raíz de tu proyecto:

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

Arráncalo con:

```bash
docker compose up -d
```

Verifica que está en marcha:

```bash
docker exec -it pg_dev psql -U admin -d myapp
```

También puedes usar una GUI como **pgAdmin** o **DBeaver** si prefieres una interfaz visual. Conéctate con:

- **Host:** `localhost`
- **Puerto:** `5432`
- **Usuario:** `admin`
- **Contraseña:** `yourpassword`
- **Base de datos:** `myapp`

---

## Conectando con PostgreSQL mediante Entity Framework Core (Npgsql)

### Instala los paquetes

```bash
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
dotnet add package Microsoft.EntityFrameworkCore.Design
```

### Crea tus modelos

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

### Configura el DbContext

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

### Regístralo en Program.cs

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));
```

### Añade la cadena de conexión a appsettings.json

```json
{
  "ConnectionStrings": {
    "Postgres": "Host=localhost;Port=5432;Database=myapp;Username=admin;Password=yourpassword"
  }
}
```

---

## Conectando con Dapper

Para escenarios donde necesitas SQL en crudo —informes, joins complejos, procedimientos almacenados—, Dapper es un gran complemento para EF Core.

### Instala el paquete

```bash
dotnet add package Dapper
dotnet add package Npgsql
```

### Crea una factoría de conexiones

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

Regístrala en `Program.cs`:

```csharp
builder.Services.AddSingleton<IDbConnectionFactory, PostgresConnectionFactory>();
```

### Consulta con Dapper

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

## Funcionalidades propias de PostgreSQL que te van a encantar

Aquí es donde PostgreSQL empieza a destacar frente a las bases de datos relacionales estándar.

### JSONB — almacenando datos flexibles

JSONB almacena JSON en formato binario, lo que hace que sea rápido de consultar e indexar. Perfecto para atributos dinámicos, metadatos, o datos de configuración.

```csharp
public class Order
{
    public int Id { get; set; }
    public string CustomerEmail { get; set; } = string.Empty;
    public JsonDocument Metadata { get; set; } = JsonDocument.Parse("{}");
}
```

Configúralo en tu `DbContext`:

```csharp
modelBuilder.Entity<Order>()
    .Property(o => o.Metadata)
    .HasColumnType("jsonb");
```

Consulta claves concretas de JSONB con Dapper:

```sql
SELECT * FROM orders
WHERE metadata->>'region' = 'EU'
  AND (metadata->>'total')::numeric > 500;
```

### Arrays — soporte nativo de listas

No necesitas tablas intermedias para listas simples de valores primitivos.

```csharp
public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string[] Tags { get; set; } = [];
}
```

Configúralo:

```csharp
modelBuilder.Entity<Article>()
    .Property(a => a.Tags)
    .HasColumnType("text[]");
```

Consulta artículos que tengan un tag concreto:

```csharp
var articles = await context.Articles
    .Where(a => a.Tags.Contains("dotnet"))
    .ToListAsync();
```

### Tipos enum — datos legibles en la base de datos

En lugar de almacenar números mágicos o cadenas sueltas, usa los enums nativos de PostgreSQL.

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

Registra el enum en Npgsql:

```csharp
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.MapEnum<OrderStatus>("order_status")));
```

Y en `OnModelCreating`:

```csharp
modelBuilder.HasPostgresEnum<OrderStatus>("order_status");
```

---

## Ejecutando migraciones con EF Core

### Instala la herramienta CLI (si aún no lo has hecho)

```bash
dotnet tool install --global dotnet-ef
```

### Crea y aplica tu primera migración

```bash
dotnet ef migrations add InitialCreate
dotnet ef database update
```

### Generando un script para producción

Nunca ejecutes `dotnet ef database update` directamente en producción. En su lugar, genera un script SQL y ejecútalo a través de tu pipeline de despliegue:

```bash
dotnet ef migrations script --idempotent -o migrations.sql
```

El flag `--idempotent` hace que el script se pueda ejecutar varias veces sin problemas: solo aplica las migraciones que todavía no se han aplicado.

### Aplicando migraciones de forma programática al arrancar

En entornos containerizados, puedes aplicar las migraciones pendientes automáticamente cuando arranca la aplicación:

```csharp
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
}
```

> ⚠️ Usa este patrón con cuidado en despliegues con varias instancias. Considera usar un init container o un job de migración dedicado en su lugar.

---

## Errores habituales y cómo evitarlos

**`Npgsql.PostgresException: column does not exist`**
PostgreSQL distingue mayúsculas y minúsculas por defecto. Los nombres de columnas y tablas creados sin comillas se pasan automáticamente a minúsculas. Si tu modelo tiene `CreatedAt`, EF Core lo mapea a `created_at` con las convenciones snake_case (activadas mediante `UseSnakeCaseNamingConvention()`). Actívalo de forma explícita:

```csharp
options.UseNpgsql(connectionString)
       .UseSnakeCaseNamingConvention();
```

---

**`System.InvalidOperationException: No suitable constructor found for entity type`**
EF Core necesita un constructor sin parámetros, o uno que pueda emparejar con las propiedades. Añade un constructor protegido sin parámetros si tienes uno personalizado:

```csharp
public class Product
{
    protected Product() { } // Para EF Core
    public Product(string name, decimal price) { ... }
}
```

---

**`NpgsqlException: SSL connection is required`**
Las instancias de PostgreSQL en producción (como Azure Database for PostgreSQL) exigen SSL. Actualiza tu cadena de conexión:

```
Host=myserver.postgres.database.azure.com;...;Ssl Mode=Require;Trust Server Certificate=true;
```

---

**La migración del enum falla con `type already exists`**
Si eliminas y recreas la base de datos durante el desarrollo, Npgsql puede intentar crear el tipo enum de nuevo. Envuelve la creación del enum en una comprobación dentro de la migración, o usa `HasPostgresEnum()`, que gestiona esto de forma segura.

---

**Consultas lentas tras una carga masiva de datos**
PostgreSQL depende de las estadísticas de las tablas para construir los planes de consulta. Después de inserciones masivas, ejecuta:

```sql
ANALYZE products;
```

O deja que el demonio autovacuum se encargue automáticamente en producción.

---

## Buenas prácticas

- **Usa convenciones snake_case** con `UseSnakeCaseNamingConvention()`: evita problemas constantes de comillas y se alinea con las convenciones de PostgreSQL.
- **No uses `dotnet ef database update` en producción**: genera y revisa siempre los scripts SQL antes de aplicarlos.
- **Indexa las claves foráneas**: PostgreSQL no crea índices en columnas de clave foránea automáticamente, al contrario que SQL Server.
- **Usa `NOW()` para timestamps del lado del servidor**: en lugar de establecer `DateTime.UtcNow` en C#, usa `HasDefaultValueSql("NOW()")` y deja que la base de datos se encargue.
- **Prefiere `jsonb` sobre `json`**: `jsonb` se almacena como binario ya parseado y soporta indexación. `json` almacena texto en crudo y es más lento de consultar.
- **Pool de conexiones**: Npgsql incluye pooling de conexiones por defecto. Evita crear instancias de `NpgsqlConnection` como singletons; ábrelas y libéralas por petición.
- **Monitoriza con `pg_stat_statements`**: activa esta extensión para rastrear las consultas lentas de tu aplicación en producción.

---

## Conclusión

PostgreSQL es una base de datos potente y probada en producción que se integra sin fricciones con el ecosistema .NET. Tanto si usas Entity Framework Core por su soporte de migraciones y LINQ, como si usas Dapper por el rendimiento del SQL en crudo, el tooling es maduro y la experiencia de desarrollo es excelente.

Las funcionalidades que hemos visto aquí —JSONB, arrays, tipos enum y migraciones de EF Core— son las que más usarás en proyectos reales. Empieza por ahí, y entenderás rápidamente por qué tantos equipos están dejando atrás SQL Server sin mirar hacia atrás.

En el próximo artículo de esta serie profundizaremos en el rendimiento de las consultas en PostgreSQL: entender `EXPLAIN ANALYZE`, construir los índices adecuados, y optimizar las consultas que EF Core genera por debajo.

---
