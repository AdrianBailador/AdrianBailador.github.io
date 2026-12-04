---
title: "9 formas de configurar las URLs de una aplicación ASP.NET Core"
summary: "En este artículo exploraremos 9 formas de configurar las URLs de tu aplicación ASP.NET Core, con ejemplos prácticos que te ayudarán a decidir qué método se adapta mejor a tus necesidades."
date: "JAN 20 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---

#### Introducción

En ASP.NET Core, configurar las URLs en las que escucha tu aplicación es fundamental para adaptarse a distintos entornos, ya sea en local, en un servidor o dentro de contenedores. Entender los métodos disponibles te permite garantizar flexibilidad, escalabilidad y un funcionamiento correcto en diferentes escenarios. En este artículo exploraremos 9 formas de configurar las URLs de tu aplicación ASP.NET Core, con ejemplos prácticos que te ayudarán a decidir qué método se adapta mejor a tus necesidades.



### 1. `appsettings.json`
El archivo `appsettings.json` te permite configurar las URLs por entorno especificándolas en la propiedad `urls`. Este enfoque es ideal para mantener configuraciones específicas de cada entorno de forma estructurada.

**Ejemplo:**
```json
{
  "urls": "http://localhost:5000;https://localhost:5001"
}
```
**Ventajas:**
- Fácil de mantener y versionar.
- Funciona bien con el sistema de configuración de ASP.NET Core.





### 2. Variables de entorno
Usar la variable de entorno `ASPNETCORE_URLS` resulta especialmente útil en despliegues dinámicos, como contenedores o pipelines de CI/CD. Esta variable sobrescribe lo definido en `appsettings.json`.

**Ejemplo:**
```bash
export ASPNETCORE_URLS="http://+:5000"
```
**Caso de uso:**
- Ideal para aplicaciones en la nube o en contenedores donde se requieren variables específicas por entorno.



### 3. Argumentos de línea de comandos
Puedes pasar las URLs directamente como argumentos de línea de comandos al arrancar tu aplicación. Esto resulta útil para cambios temporales o pruebas rápidas.

**Ejemplo:**
```bash
dotnet run --urls "http://localhost:5000"
```
**Ventajas:**
- Tiene prioridad alta frente a otros métodos.
- Genial para ajustes puntuales.





### 4. `UseUrls` en código
Puedes configurar las URLs de forma programática llamando a `UseUrls` en tu `Program.cs`. Este método es directo, aunque puede ser sobrescrito por otras configuraciones.

**Ejemplo:**
```csharp
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5000", "https://localhost:5001");
var app = builder.Build();
app.Run();
```
**Limitaciones:**
- Las URLs quedan fijadas en el código, lo que reduce la flexibilidad.



### 5. Configuración de Kestrel
Kestrel ofrece opciones avanzadas para enlazar a IPs, puertos o protocolos específicos. Resulta especialmente útil en configuraciones avanzadas, como enlazar a varias IPs o usar HTTPS.

**Ejemplo:**
```csharp
builder.WebHost.ConfigureKestrel(serverOptions =>
{
    serverOptions.Listen(IPAddress.Any, 5000); // Todas las interfaces
    serverOptions.Listen(IPAddress.Parse("192.168.1.10"), 6000); // IP específica
});
```
**Caso de uso:**
- Escenarios avanzados que requieren control granular.


### 6. Configuración en Docker
Al ejecutar una aplicación ASP.NET Core en Docker, configuras las URLs mediante variables de entorno y mapeo de puertos del contenedor.

**Ejemplo:**
```yaml
services:
  myapp:
    build: .
    ports:
      - "8080:5000"
    environment:
      ASPNETCORE_URLS: "http://+:5000"
```
**Ventajas:**
- Imprescindible para aplicaciones en contenedores.

**Consejo avanzado:** Asegúrate de que la configuración de red de Docker permite la comunicación entre contenedores cuando usas varios servicios.



### 7. Reverse proxies (IIS, NGINX, Apache)
En entornos de producción, es habitual usar reverse proxies para gestionar el tráfico entrante. Configura el reverse proxy para reenviar las peticiones a tu aplicación y asegúrate de que las cabeceras adecuadas (`X-Forwarded-*`) se gestionan correctamente.

**Ejemplo (NGINX):**
```nginx
server {
    listen 80;
    location / {
        proxy_pass http://localhost:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```
**Caso de uso:**
- Recomendado para configuraciones de producción.


**Consejo avanzado:** Asegúrate de que `ForwardedHeadersOptions` en tu aplicación esté configurado para gestionar las cabeceras que llegan desde el proxy:
```csharp
app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});
```



### 8. Perfiles de lanzamiento de Visual Studio
Puedes configurar las URLs directamente en el archivo de configuración de lanzamiento (`launchSettings.json`) con fines de desarrollo.

**Ejemplo:**
```json
{
  "profiles": {
    "MyApp": {
      "commandName": "Project",
      "applicationUrl": "http://localhost:5000;https://localhost:5001"
    }
  }
}
```
**Ventajas:**
- Cómodo para depurar en local.



### 9. Middleware personalizado
Para escenarios avanzados, puedes implementar middleware para ajustar las URLs dinámicamente o gestionar necesidades de enrutamiento específicas.

*Ejemplo:*
```csharp
app.Use(async (context, next) =>
{
    Console.WriteLine($"Request URL: {context.Request.Path}");
    await next();
});
```
**Caso de uso:**
- Casos especiales que requieren lógica dinámica.



### Conflictos y prioridad

Cuando se usan varios métodos simultáneamente, se aplica la siguiente prioridad (de mayor a menor):

1. Argumentos de línea de comandos.
2. Variables de entorno.
3. `appsettings.json`.
4. Valores por defecto en código.
