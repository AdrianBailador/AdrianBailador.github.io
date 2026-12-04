---
title: "9 Möglichkeiten, die URLs einer ASP.NET Core-Anwendung festzulegen"
summary: "In diesem Artikel stellen wir 9 Möglichkeiten vor, die URLs deiner ASP.NET Core-Anwendung festzulegen, mit praktischen Beispielen, die dir helfen, die passende Methode für deine Anforderungen zu wählen."
date: "JAN 20 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---

#### Einführung

In ASP.NET Core ist die Konfiguration der URLs, auf denen deine Anwendung lauscht, entscheidend, um sich an unterschiedliche Umgebungen anzupassen, egal ob lokal, auf einem Server oder in Containern. Wenn du die verfügbaren Methoden verstehst, kannst du Flexibilität, Skalierbarkeit und einwandfreie Funktion in verschiedenen Szenarien sicherstellen. In diesem Artikel stellen wir 9 Möglichkeiten vor, die URLs deiner ASP.NET Core-Anwendung festzulegen, mit praktischen Beispielen, die dir helfen, die passende Methode für deine Anforderungen zu wählen.



### 1. `appsettings.json`
Die Datei `appsettings.json` erlaubt es dir, URLs pro Umgebung festzulegen, indem du sie unter der Eigenschaft `urls` angibst. Dieser Ansatz ist ideal, um umgebungsspezifische Konfigurationen strukturiert zu pflegen.

**Beispiel:**
```json
{
  "urls": "http://localhost:5000;https://localhost:5001"
}
```
**Vorteile:**
- Einfach zu pflegen und zu versionieren.
- Funktioniert gut mit dem Konfigurationssystem von ASP.NET Core.





### 2. Umgebungsvariablen
Die Umgebungsvariable `ASPNETCORE_URLS` ist besonders nützlich bei dynamischen Deployments, etwa in Containern oder CI/CD-Pipelines. Sie überschreibt die Einstellungen aus `appsettings.json`.

**Beispiel:**
```bash
export ASPNETCORE_URLS="http://+:5000"
```
**Anwendungsfall:**
- Ideal für Cloud- oder containerisierte Anwendungen, bei denen umgebungsspezifische Variablen benötigt werden.



### 3. Kommandozeilenargumente
Du kannst URLs beim Start deiner Anwendung direkt als Kommandozeilenargumente übergeben. Das ist nützlich für temporäre Änderungen oder schnelle Tests.

**Beispiel:**
```bash
dotnet run --urls "http://localhost:5000"
```
**Vorteile:**
- Hat gegenüber anderen Methoden hohe Priorität.
- Praktisch für einmalige Anpassungen.





### 4. `UseUrls` im Code
Du kannst URLs programmatisch konfigurieren, indem du `UseUrls` in deiner `Program.cs` aufrufst. Diese Methode ist unkompliziert, kann aber von anderen Konfigurationen überschrieben werden.

**Beispiel:**
```csharp
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5000", "https://localhost:5001");
var app = builder.Build();
app.Run();
```
**Einschränkungen:**
- Hartcodierte URLs machen die Lösung weniger flexibel.



### 5. Kestrel-Konfiguration
Kestrel bietet erweiterte Optionen, um sich an bestimmte IPs, Ports oder Protokolle zu binden. Besonders nützlich für fortgeschrittene Setups, etwa das Binden an mehrere IPs oder die Nutzung von HTTPS.

**Beispiel:**
```csharp
builder.WebHost.ConfigureKestrel(serverOptions =>
{
    serverOptions.Listen(IPAddress.Any, 5000); // Alle Schnittstellen
    serverOptions.Listen(IPAddress.Parse("192.168.1.10"), 6000); // Bestimmte IP
});
```
**Anwendungsfall:**
- Fortgeschrittene Szenarien, die eine feingranulare Kontrolle erfordern.


### 6. Docker-Konfiguration
Beim Ausführen einer ASP.NET Core-Anwendung in Docker konfigurierst du die URLs über Umgebungsvariablen und das Mapping der Container-Ports.

**Beispiel:**
```yaml
services:
  myapp:
    build: .
    ports:
      - "8080:5000"
    environment:
      ASPNETCORE_URLS: "http://+:5000"
```
**Vorteile:**
- Unverzichtbar für containerisierte Anwendungen.

**Profi-Tipp:** Stelle sicher, dass die Docker-Netzwerkkonfiguration die Kommunikation zwischen Containern erlaubt, wenn du mehrere Dienste einsetzt.



### 7. Reverse Proxys (IIS, NGINX, Apache)
In Produktionsumgebungen ist es üblich, Reverse Proxys einzusetzen, um eingehenden Traffic zu verwalten. Konfiguriere den Reverse Proxy so, dass er Anfragen an deine Anwendung weiterleitet, und stelle sicher, dass die passenden Header (`X-Forwarded-*`) korrekt verarbeitet werden.

**Beispiel (NGINX):**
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
**Anwendungsfall:**
- Empfohlen für Produktions-Setups.


**Profi-Tipp:** Stelle sicher, dass `ForwardedHeadersOptions` in deiner Anwendung so konfiguriert ist, dass die Header vom Proxy korrekt verarbeitet werden:
```csharp
app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});
```



### 8. Visual Studio Launch Profiles
Du kannst URLs für Entwicklungszwecke direkt in der Launch-Settings-Datei (`launchSettings.json`) festlegen.

**Beispiel:**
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
**Vorteile:**
- Praktisch für das lokale Debugging.



### 9. Eigene Middleware
Für fortgeschrittene Szenarien kannst du Middleware implementieren, um die URLs dynamisch anzupassen oder spezielle Routing-Anforderungen zu behandeln.

*Beispiel:*
```csharp
app.Use(async (context, next) =>
{
    Console.WriteLine($"Request URL: {context.Request.Path}");
    await next();
});
```
**Anwendungsfall:**
- Sonderfälle, die dynamische Logik erfordern.



### Konflikte und Priorität

Werden mehrere Methoden gleichzeitig verwendet, gilt folgende Priorität (von höchster zu niedrigster):

1. Kommandozeilenargumente.
2. Umgebungsvariablen.
3. `appsettings.json`.
4. Standardwerte im Code.
