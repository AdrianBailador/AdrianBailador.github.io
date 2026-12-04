---
title: "SQL Server como Proveedor de Configuración en .NET Core"
summary: "Aprende a usar una base de datos SQL Server como fuente de configuración en ASP.NET Core. Esta guía cubre proveedores personalizados, soporte de recarga dinámica y buenas prácticas para una gestión de configuración segura y escalable."
date: "2025-07-21"
tags: [".NET", "Configuration", "ASP.NET Core", "SQL Server", "architecture", "Dependency Injection", "IConfiguration"]
---

![SQL Server como Proveedor de Configuración en .NET Core – por Adrián Bailador Panero](ConfigurationProvider.png)

## Introducción

Por defecto, las aplicaciones ASP.NET Core cargan la configuración desde ficheros JSON, variables de entorno o almacenes de secretos como Azure Key Vault. Sin embargo, hay escenarios en los que almacenar la configuración en una **base de datos relacional como SQL Server** puede ser ventajoso — especialmente cuando los valores necesitan cambiar en tiempo de ejecución, o cuando se gestionan ajustes para múltiples entornos o tenants.

Este artículo te muestra cómo construir un **`IConfigurationProvider` personalizado** que carga la configuración desde una base de datos SQL Server. Cubriremos la configuración inicial, la integración con `IConfiguration`, el soporte de recarga y las consideraciones de seguridad necesarias para que la solución sea robusta y lista para producción.

## ¿Por Qué Guardar la Configuración en SQL Server?

Algunos casos de uso habituales:

* Necesitas actualizar los ajustes de la aplicación dinámicamente sin reiniciarla.
* Gestión centralizada de configuración para múltiples aplicaciones o tenants.
* Los usuarios de negocio quieren una interfaz para gestionar ajustes (por ejemplo, feature flags).
* Los flujos de DevOps exigen cambios en vivo en entornos concretos.

## Creando la Tabla de Configuración

Empieza creando una tabla sencilla que almacene pares clave-valor:

```sql
CREATE TABLE AppConfiguration (
    [Key] NVARCHAR(200) PRIMARY KEY,
    [Value] NVARCHAR(MAX) NOT NULL
);
```

Registros de ejemplo:

| Key                | Value            |
| ------------------ | ---------------- |
| AppSettings\:Theme | dark             |
| FeatureFlags\:Beta | true             |
| Smtp\:Host         | smtp.example.com |

Usar `:` en las claves nos permite mapear valores jerárquicos como en `appsettings.json`.

## Implementando un Proveedor de Configuración Personalizado

Vamos a implementar dos componentes principales:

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

## Integrándolo con el Host

En `Program.cs`, añade el proveedor personalizado antes de construir la aplicación:

```csharp
var builder = WebApplication.CreateBuilder(args);

var sqlSource = new SqlConfigurationSource
{
    ConnectionString = builder.Configuration.GetConnectionString("DefaultConnection")
};

builder.Configuration.Add(sqlSource);

// Registra el proveedor para su uso posterior (opcional)
builder.Services.AddSingleton(sqlSource.ProviderInstance);

var app = builder.Build();
```

Para simplificarlo, crea un método de extensión:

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

Esto permite acceder a la instancia del proveedor para recargas o diagnósticos.

## Consumiendo la Configuración desde SQL

Si tienes este registro en la tabla:

```sql
INSERT INTO AppConfiguration ([Key], [Value]) VALUES ('AppSettings:Theme', 'dark');
```

Puedes acceder a él así:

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

Esto funciona sin fricciones, igual que los valores de `appsettings.json`.

## Recargando la Configuración Dinámicamente

Por defecto, `IConfigurationProvider.Load()` se llama una única vez al arrancar. Si quieres **recarga en vivo**, puedes implementarla con un background service:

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

Registra el servicio:

```csharp
builder.Services.AddHostedService<ConfigReloadService>();
```

Esto habilita actualizaciones en tiempo de ejecución de los valores de configuración sin necesidad de reiniciar la aplicación.

## Usando `IOptions<T>` con Configuración en SQL

El options pattern de ASP.NET Core sigue funcionando con valores procedentes de SQL. Por ejemplo:

```csharp
builder.Services.Configure<MySettings>(builder.Configuration.GetSection("MySettings"));
```

Siempre que tus claves SQL coincidan con el formato de la sección, el binding funcionará correctamente.

## Seguridad y Buenas Prácticas

* **Protege los valores sensibles**: Nunca guardes secretos como API keys o contraseñas SMTP en texto plano. Encríptalos o usa una configuración híbrida (por ejemplo, SQL + Azure Key Vault).
* **Control de acceso**: Solo usuarios de confianza deberían poder actualizar las filas de configuración en la base de datos.
* **Valores por defecto a prueba de fallos**: Asegúrate de que tu aplicación pueda recurrir a valores seguros por defecto si la carga de configuración desde SQL falla.
* **Caché**: Si la configuración no cambia a menudo, puedes reducir la carga con estrategias de caché.
* **Seguridad en migraciones**: Trata tu tabla de configuración como parte de tu esquema. Añádela a tus migraciones de EF Core o a tus scripts de provisioning.


## Conclusión

SQL Server puede ser un backend de configuración potente para aplicaciones ASP.NET Core. Con un `IConfigurationProvider` personalizado, puedes cargar ajustes dinámicamente, integrarlos con el options pattern e incluso habilitar recarga en vivo.

Esta configuración te da gestión centralizada sin sacrificar las potentes funcionalidades del sistema de configuración integrado.
