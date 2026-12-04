---
title: "So sicherst du deine .NET-Anwendungen ab"
summary: "Sicherheit ist einer der kritischsten Aspekte moderner Anwendungsentwicklung. In einer Zeit, in der Datenschutzverletzungen und Cyberbedrohungen immer häufiger werden, ist die Absicherung deiner .NET-Anwendungen keine Option, sondern unverzichtbar. Dieser Leitfaden zeigt praktische Strategien und Tools, die du sofort einsetzen kannst, um deine Anwendungen sicherer und widerstandsfähiger zu machen."
date: "2025-04-19"
tags: ["security", ".NET", ".NET Core", "authentication", "authorization"]
---

![How to Secure Your .NET Applications](secure.png)

## 1. Starke Authentifizierung und Autorisierung implementieren

Sicherheit beginnt damit, sicherzustellen, dass nur die richtigen Personen auf deine Anwendung zugreifen. .NET bietet robuste Optionen zur Verwaltung von Identität und Zugriffskontrolle.

- **Nutze ASP.NET Core Identity** für die Verwaltung von Nutzern und Rollen.
- **Integriere externe Anbieter** wie Microsoft, Google oder GitHub über OAuth 2.0 oder OpenID Connect.
- Bevorzuge **richtlinienbasierte Autorisierung** gegenüber einfachen Rollenprüfungen, um eine feinere Kontrolle zu erreichen.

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

## 2. Sensible Daten schützen

Deine App verarbeitet wahrscheinlich persönliche oder vertrauliche Daten. Es ist entscheidend, sie sowohl während der Übertragung als auch während der Speicherung zu schützen.

- Nutze **HTTPS**, um Daten während der Übertragung zu verschlüsseln (siehe Abschnitt 4).
- Speichere Passwörter mit dem **integrierten Hashing von ASP.NET Identity**.
- Nutze die **Data Protection API**, um benutzerdefinierte Daten wie Tokens zu verschlüsseln.

```csharp
var protector = _dataProtectionProvider.CreateProtector("MyApp.Purpose");
var protectedData = protector.Protect("my-secret-data");
var unprotected = protector.Unprotect(protectedData);
```

## 3. Häufige Angriffe verhindern

Viele Angriffe lassen sich abmildern, wenn die Sicherheitsfunktionen von .NET korrekt eingesetzt werden.

- **SQL-Injection**: Nutze **Entity Framework Core** mit LINQ oder parametrisierten Abfragen.
- **Cross-Site Scripting (XSS)**: Razor-Views kodieren Inhalte automatisch. Vermeide `@Html.Raw()`, außer es ist notwendig.
- **Cross-Site Request Forgery (CSRF)**: standardmäßig aktiviert mit `[ValidateAntiForgeryToken]`.
- **Content Security Policy (CSP)**: Implementiere CSP-Header, um fortgeschrittene XSS-Angriffe abzuschwächen.

```csharp
var user = await _context.Users
    .Where(u => u.Email == email)
    .FirstOrDefaultAsync();
```

## 4. HTTPS und sichere Header erzwingen

Verschlüsselte Kommunikation und korrekte HTTP-Header sicherzustellen ist entscheidend für den Schutz der Nutzerdaten.

```csharp
app.UseHttpsRedirection();
app.UseHsts(); // Fügt HTTP Strict Transport Security hinzu
```

### Produktionsbeispiel (appsettings.json + Startup)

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

Füge sichere Header mithilfe von Middleware wie [NWebsec](https://github.com/NWebsec/NWebsec) hinzu.

## 5. Secrets sicher verwalten

Vermeide es, Secrets wie Connection-Strings oder API-Schlüssel direkt im Code fest zu hinterlegen.

- Nutze den **.NET Secret Manager** für die lokale Entwicklung.
- Nutze **Umgebungsvariablen** in Staging oder Produktion.
- Nutze **Azure Key Vault** für eine sichere, skalierbare Secret-Verwaltung.

```csharp
var secret = configuration["MySecret"];
```

### Beispiel mit Azure Key Vault

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://<your-vault>.vault.azure.net/"),
    new DefaultAzureCredential());
```

## 6. Abhängigkeiten aktuell halten

Veraltete Pakete sind ein häufiger Angriffspunkt. Bleibe mit automatisierten Tools auf dem Laufenden:

- `dotnet list package --vulnerable`
- GitHub Dependabot
- [OWASP Dependency-Check](https://owasp.org/www-project-dependency-check/)

## 7. Logging und Monitoring einrichten

Proaktives Logging hilft dir, verdächtige Aktivitäten zu erkennen und darauf zu reagieren.

- Protokolliere fehlgeschlagene Anmeldungen, Zugriffsverweigerungen und andere Ereignisse.
- Nutze **Serilog**, **NLog** oder das integrierte Logging mit `Microsoft.Extensions.Logging`.

```csharp
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateLogger();
```

### Cloud-basierte Monitoring-Optionen

- **Azure Application Insights**
- **Sentry**, **Datadog**, **Seq**

## ✅ Sicherheits-Checkliste

Prüfe Folgendes, bevor du deine .NET-App bereitstellst:

- [ ] HTTPS wird erzwungen
- [ ] Secrets befinden sich nicht in der Versionskontrolle
- [ ] Authentifizierung & Autorisierung sind eingerichtet
- [ ] CSRF- und XSS-Schutz sind aktiv
- [ ] SQL-Zugriffe sind parametrisiert oder laufen über EF Core
- [ ] Sichere Header (CSP, HSTS usw.) sind konfiguriert
- [ ] Abhängigkeiten sind aktuell
- [ ] Monitoring/Logging ist aktiv

## Tools & Ressourcen

- [ASP.NET Core Security Docs](https://learn.microsoft.com/en-gb/aspnet/core/security/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Microsoft Threat Modelling Tool](https://learn.microsoft.com/en-us/security/compass/threat-modeling-tool)

## Abschließende Gedanken

Sicherheit ist eine Reise, kein Ziel. Wenn du diese Best Practices befolgst, reduzierst du das Risiko erheblich und schaffst Vertrauen bei deinen Nutzern. Da sich Bedrohungen weiterentwickeln, sollten sich auch deine Verteidigungsmaßnahmen weiterentwickeln. Halte dein Wissen aktuell, überprüfe deinen Code regelmäßig und höre nie auf, dich zu verbessern.
