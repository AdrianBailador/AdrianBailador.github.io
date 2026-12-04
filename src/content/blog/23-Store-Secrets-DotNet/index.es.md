---
title: "Cómo almacenar secretos de forma segura en .NET: variables de entorno, AppSettings, User Secrets y más"
summary: "Aprende las mejores prácticas para gestionar secretos en aplicaciones .NET usando variables de entorno, user secrets, ficheros de configuración y Azure Key Vault. Mantén tus credenciales a salvo y tu arquitectura limpia."
date: "2025-06-14"
tags: [".NET", "security", "Configuration", "devops", "C#", "azure"]
---

![How to Store Secrets Securely in .NET – by Adrián Bailador Panero](Secrets.png)

---

# 🔐 Cómo almacenar secretos de forma segura en .NET

Al construir aplicaciones .NET, a menudo necesitarás gestionar secretos como API keys, connection strings o credenciales. Almacenarlos de forma segura es esencial para evitar exposiciones accidentales o brechas de seguridad.

En esta guía exploraremos los principales métodos para gestionar secretos en .NET:

- Fuentes de configuración en .NET
- Cuándo usar cada método
- Buenas prácticas de seguridad
- Ejemplos prácticos usando `IOptions<T>`
- Gestión de secretos entre entornos (Dev, QA, Prod)

---

## 📁 1. `appsettings.json`

Más indicado para configuración general y **no sensible**.

```json
{
  "ApiSettings": {
    "BaseUrl": "https://api.mysite.com",
    "Timeout": 30
  }
}
````

Se accede así:

```csharp
var timeout = configuration["ApiSettings:Timeout"];
```

O usando `IOptions<T>` para un código más limpio:

```csharp
public class ApiSettings
{
    public string BaseUrl { get; set; }
    public int Timeout { get; set; }
}
```

En `Program.cs`:

```csharp
builder.Services.Configure<ApiSettings>(
    builder.Configuration.GetSection("ApiSettings"));
```

Y luego se inyecta:

```csharp
public class MyService
{
    private readonly ApiSettings _apiSettings;

    public MyService(IOptions<ApiSettings> options)
    {
        _apiSettings = options.Value;
    }

    public void CallApi()
    {
        var url = _apiSettings.BaseUrl;
        var timeout = _apiSettings.Timeout;
        // Úsalos
    }
}
```

---

## 🧑‍💻 2. User Secrets (solo para desarrollo)

Ideal para el desarrollo local sin hardcodear credenciales.

1. Añade un `UserSecretsId` a tu `.csproj`:

```xml
<PropertyGroup>
  <UserSecretsId>your-app-guid</UserSecretsId>
</PropertyGroup>
```

2. Define un secreto:

```bash
dotnet user-secrets set "ApiSettings:ApiKey" "super-secret"
```

> Se almacenan de forma segura en ubicaciones específicas del sistema operativo.

---

## 🌍 3. Variables de entorno

Lo más adecuado para producción y pipelines de CI/CD.

```bash
export ApiSettings__ApiKey="prod-secret-key"
```

.NET las lee automáticamente. El `__` se mapea a claves anidadas.

---

## ☁️ 4. Azure Key Vault

Almacenamiento de nivel empresarial con cifrado y controles de acceso.

Añade el paquete:

```bash
dotnet add package Azure.Extensions.AspNetCore.Configuration.Secrets
```

Y luego:

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://myvault.vault.azure.net/"),
    new DefaultAzureCredential()
);
```

Usa Managed Identity para un acceso seguro.

---

## 🌐 5. Ficheros de configuración por entorno

.NET permite cargar configuración por entorno:

* `appsettings.json`
* `appsettings.Development.json`
* `appsettings.Production.json`

Define el entorno:

```bash
export ASPNETCORE_ENVIRONMENT=Development
```

.NET los combina automáticamente.

---

## 📊 Precedencia de configuración

De menor a mayor prioridad:

1. `appsettings.json`
2. `appsettings.{Env}.json`
3. User Secrets
4. Variables de entorno
5. Argumentos de línea de comandos
6. Valores hardcodeados

---

## ✅ Buenas prácticas

* Usa `IOptions<T>` para facilitar el mantenimiento
* Nunca hagas commit de secretos
* Usa variables de entorno o Key Vault en producción
* Añade `secrets.json` al `.gitignore`
* Aprovecha `ASPNETCORE_ENVIRONMENT`
* Considera vaults o gestores de secretos a escala

---

## 📚 Referencias

* [User Secrets – Microsoft Docs](https://learn.microsoft.com/aspnet/core/security/app-secrets)
* [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/)
* [Options Pattern in ASP.NET Core](https://learn.microsoft.com/aspnet/core/fundamentals/configuration/options)

---

## 🏁 Conclusión

| Escenario          | Método recomendado         |
| ------------------ | --------------------------- |
| Desarrollo local   | User Secrets                |
| CI/CD o QA         | Variables de entorno        |
| Producción         | Env Vars + Azure Key Vault  |
| Configuración general | AppSettings + IOptions<T> |

Usa la herramienta adecuada en el contexto adecuado para evitar fugas y garantizar que tu aplicación sea robusta y segura.

---
