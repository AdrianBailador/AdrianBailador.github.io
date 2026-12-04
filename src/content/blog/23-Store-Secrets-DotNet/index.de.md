---
title: "Secrets in .NET sicher speichern: Umgebungsvariablen, AppSettings, User Secrets und mehr"
summary: "Lerne die Best Practices zur Verwaltung von Secrets in .NET-Anwendungen mit Umgebungsvariablen, User Secrets, Konfigurationsdateien und Azure Key Vault. Halte deine Credentials sicher und deine Architektur saubere."
date: "2025-06-14"
tags: [".NET", "security", "Configuration", "devops", "C#", "azure"]
---

![How to Store Secrets Securely in .NET – by Adrián Bailador Panero](Secrets.png)

---

# 🔐 Secrets in .NET sicher speichern

Beim Erstellen von .NET-Anwendungen muss man häufig mit Secrets wie API Keys, Connection Strings oder Credentials umgehen. Diese sicher zu speichern ist entscheidend, um versehentliche Offenlegung oder Sicherheitslücken zu vermeiden.

In diesem Leitfaden werden die wichtigsten Methoden zur Verwaltung von Secrets in .NET vorgestellt:

- Konfigurationsquellen in .NET
- Wann welche Methode zum Einsatz kommt
- Best Practices für Sicherheit
- Praktische Beispiele mit `IOptions<T>`
- Verwaltung von Secrets über verschiedene Umgebungen (Dev, QA, Prod)

---

## 📁 1. `appsettings.json`

Am besten geeignet für allgemeine, **nicht sensible** Konfiguration.

```json
{
  "ApiSettings": {
    "BaseUrl": "https://api.mysite.com",
    "Timeout": 30
  }
}
````

Zugriff über:

```csharp
var timeout = configuration["ApiSettings:Timeout"];
```

Oder mit `IOptions<T>` für saubereren Code:

```csharp
public class ApiSettings
{
    public string BaseUrl { get; set; }
    public int Timeout { get; set; }
}
```

In `Program.cs`:

```csharp
builder.Services.Configure<ApiSettings>(
    builder.Configuration.GetSection("ApiSettings"));
```

Dann injizieren:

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
        // Verwenden
    }
}
```

---

## 🧑‍💻 2. User Secrets (nur für die Entwicklung)

Ideal für die lokale Entwicklung, ohne Credentials hart zu codieren.

1. Füge eine `UserSecretsId` zu deiner `.csproj` hinzu:

```xml
<PropertyGroup>
  <UserSecretsId>your-app-guid</UserSecretsId>
</PropertyGroup>
```

2. Lege ein Secret an:

```bash
dotnet user-secrets set "ApiSettings:ApiKey" "super-secret"
```

> Wird sicher an betriebssystemspezifischen Orten gespeichert.

---

## 🌍 3. Umgebungsvariablen

Am besten für Produktion und CI/CD-Pipelines geeignet.

```bash
export ApiSettings__ApiKey="prod-secret-key"
```

.NET liest diese automatisch ein. Das `__` entspricht verschachtelten Schlüsseln.

---

## ☁️ 4. Azure Key Vault

Speicherung auf Enterprise-Niveau mit Verschlüsselung und Zugriffskontrollen.

Füge das Paket hinzu:

```bash
dotnet add package Azure.Extensions.AspNetCore.Configuration.Secrets
```

Dann:

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://myvault.vault.azure.net/"),
    new DefaultAzureCredential()
);
```

Verwende Managed Identity für einen sicheren Zugriff.

---

## 🌐 5. Umgebungsspezifische Konfigurationsdateien

.NET unterstützt das Laden von Konfiguration pro Umgebung:

* `appsettings.json`
* `appsettings.Development.json`
* `appsettings.Production.json`

Setze die Umgebung:

```bash
export ASPNETCORE_ENVIRONMENT=Development
```

.NET führt sie automatisch zusammen.

---

## 📊 Konfigurationspriorität

Von der niedrigsten zur höchsten Priorität:

1. `appsettings.json`
2. `appsettings.{Env}.json`
3. User Secrets
4. Umgebungsvariablen
5. Kommandozeilenargumente
6. Hartcodierte Werte

---

## ✅ Best Practices

* Verwende `IOptions<T>` für bessere Wartbarkeit
* Committe niemals Secrets
* Nutze Umgebungsvariablen oder Key Vault in der Produktion
* Füge `secrets.json` zur `.gitignore` hinzu
* Nutze `ASPNETCORE_ENVIRONMENT`
* Ziehe Vaults oder Secret-Manager für größere Skalierung in Betracht

---

## 📚 Referenzen

* [User Secrets – Microsoft Docs](https://learn.microsoft.com/aspnet/core/security/app-secrets)
* [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/)
* [Options Pattern in ASP.NET Core](https://learn.microsoft.com/aspnet/core/fundamentals/configuration/options)

---

## 🏁 Fazit

| Szenario              | Empfohlene Methode          |
| --------------------- | ---------------------------- |
| Lokale Entwicklung    | User Secrets                 |
| CI/CD oder QA         | Umgebungsvariablen           |
| Produktion            | Env Vars + Azure Key Vault   |
| Allgemeine Konfiguration | AppSettings + IOptions<T> |

Verwende das richtige Werkzeug im richtigen Kontext, um Leaks zu vermeiden und deine Anwendung robust und sicher zu halten.

---
