---
title: "Cómo proteger tus aplicaciones .NET"
summary: "La seguridad es uno de los aspectos más críticos del desarrollo de aplicaciones modernas. En una era donde las brechas de datos y las ciberamenazas son cada vez más comunes, proteger tus aplicaciones .NET no es opcional: es esencial. Esta guía recoge estrategias y herramientas prácticas que puedes aplicar ya mismo para hacer tus aplicaciones más seguras y resilientes."
date: "2025-04-19"
tags: ["security", ".NET", ".NET Core", "authentication", "authorization"]
---

![How to Secure Your .NET Applications](secure.png)

## 1. Implementa autenticación y autorización robustas

La seguridad empieza por garantizar que solo las personas adecuadas acceden a tu aplicación. .NET ofrece opciones sólidas para gestionar la identidad y el control de acceso.

- **Usa ASP.NET Core Identity** para la gestión de usuarios y roles.
- **Integra proveedores externos** como Microsoft, Google o GitHub mediante OAuth 2.0 u OpenID Connect.
- Prefiere la **autorización basada en políticas** frente a las simples comprobaciones de rol, para lograr un control más granular.

```csharp
services.AddAuthentication("Cookies")
    .AddCookie("Cookies", options => {
        options.LoginPath = "/Account/Login";
    });
```

```csharp
[Authorize(Policy = "AdminOnly")]
public IActionResult AdminDashboard() => View();
```

## 2. Protege los datos sensibles

Es probable que tu aplicación gestione datos personales o confidenciales. Resulta crucial protegerlos tanto durante la transmisión como mientras están almacenados.

- Usa **HTTPS** para cifrar los datos en tránsito (ver sección 4).
- Almacena las contraseñas usando el **hashing integrado de ASP.NET Identity**.
- Usa la **Data Protection API** para cifrar datos personalizados como tokens.

```csharp
var protector = _dataProtectionProvider.CreateProtector("MyApp.Purpose");
var protectedData = protector.Protect("my-secret-data");
var unprotected = protector.Unprotect(protectedData);
```

## 3. Previene los ataques más comunes

Muchos ataques pueden mitigarse usando correctamente las funcionalidades de seguridad de .NET.

- **Inyección SQL**: usa **Entity Framework Core** con LINQ o consultas parametrizadas.
- **Cross-Site Scripting (XSS)**: las vistas Razor codifican el contenido automáticamente. Evita `@Html.Raw()` a menos que sea necesario.
- **Cross-Site Request Forgery (CSRF)**: habilitado por defecto con `[ValidateAntiForgeryToken]`.
- **Content Security Policy (CSP)**: implementa cabeceras CSP para mitigar ataques XSS avanzados.

```csharp
var user = await _context.Users
    .Where(u => u.Email == email)
    .FirstOrDefaultAsync();
```

## 4. Fuerza HTTPS y cabeceras seguras

Garantizar una comunicación cifrada y unas cabeceras HTTP adecuadas es vital para proteger los datos del usuario.

```csharp
app.UseHttpsRedirection();
app.UseHsts(); // Añade HTTP Strict Transport Security
```

### Ejemplo de producción (appsettings.json + Startup)

```json
"Kestrel": {
  "Endpoints": {
    "Https": {
      "Url": "https://*:5001",
      "Certificate": {
        "Path": "certs/yourcert.pfx",
        "Password": "yourpassword"
      }
    }
  }
}
```

Añade cabeceras seguras usando middleware como [NWebsec](https://github.com/NWebsec/NWebsec).

## 5. Gestiona los secretos de forma segura

Evita codificar directamente secretos como cadenas de conexión o claves API en tu código.

- Usa el **Secret Manager de .NET** para desarrollo local.
- Usa **variables de entorno** en staging o producción.
- Usa **Azure Key Vault** para una gestión de secretos segura y escalable.

```csharp
var secret = configuration["MySecret"];
```

### Ejemplo con Azure Key Vault

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://<your-vault>.vault.azure.net/"),
    new DefaultAzureCredential());
```

## 6. Mantén las dependencias actualizadas

Los paquetes obsoletos son un punto de entrada habitual para los atacantes. Mantente al día usando herramientas automatizadas:

- `dotnet list package --vulnerable`
- GitHub Dependabot
- [OWASP Dependency-Check](https://owasp.org/www-project-dependency-check/)

## 7. Añade logging y monitorización

El logging proactivo te ayuda a detectar y responder ante actividad sospechosa.

- Registra inicios de sesión fallidos, denegaciones de acceso y otros eventos.
- Usa **Serilog**, **NLog**, o el logging integrado con `Microsoft.Extensions.Logging`.

```csharp
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateLogger();
```

### Opciones de monitorización en la nube

- **Azure Application Insights**
- **Sentry**, **Datadog**, **Seq**

## ✅ Checklist de seguridad

Antes de desplegar tu aplicación .NET, revisa lo siguiente:

- [ ] HTTPS está forzado
- [ ] Los secretos no están en el control de versiones
- [ ] La autenticación y la autorización están implementadas
- [ ] Las protecciones CSRF y XSS están activas
- [ ] El acceso SQL está parametrizado o se realiza vía EF Core
- [ ] Las cabeceras seguras (CSP, HSTS, etc.) están configuradas
- [ ] Las dependencias están actualizadas
- [ ] La monitorización/logging está activa

## Herramientas y recursos

- [Documentación de seguridad de ASP.NET Core](https://learn.microsoft.com/en-gb/aspnet/core/security/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Microsoft Threat Modelling Tool](https://learn.microsoft.com/en-us/security/compass/threat-modeling-tool)

## Reflexión final

La seguridad es un viaje, no un destino. Si sigues estas buenas prácticas, reducirás significativamente el riesgo y generarás confianza con tus usuarios. A medida que las amenazas evolucionan, también deben hacerlo tus defensas. Mantén tu conocimiento al día, revisa tu código con regularidad y no dejes nunca de mejorar.
