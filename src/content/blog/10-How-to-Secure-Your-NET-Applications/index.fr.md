---
title: "Comment sécuriser vos applications .NET"
summary: "La sécurité est l'un des aspects les plus critiques du développement d'applications modernes. À une époque où les violations de données et les cybermenaces sont de plus en plus fréquentes, sécuriser vos applications .NET n'est pas une option : c'est essentiel. Ce guide présente des stratégies et des outils pratiques que vous pouvez appliquer dès maintenant pour rendre vos applications plus sûres et plus résilientes."
date: "2025-04-19"
tags: ["security", ".NET", ".NET Core", "authentication", "authorization"]
---

![How to Secure Your .NET Applications](secure.png)

## 1. Mettez en place une authentification et une autorisation robustes

La sécurité commence par la garantie que seules les bonnes personnes accèdent à votre application. .NET propose des options solides pour gérer l'identité et le contrôle d'accès.

- **Utilisez ASP.NET Core Identity** pour la gestion des utilisateurs et des rôles.
- **Intégrez des fournisseurs externes** comme Microsoft, Google ou GitHub via OAuth 2.0 ou OpenID Connect.
- Préférez l'**autorisation basée sur des politiques** aux simples vérifications de rôle, pour un contrôle plus granulaire.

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

## 2. Protégez les données sensibles

Votre application manipule probablement des données personnelles ou confidentielles. Il est crucial de les protéger à la fois pendant la transmission et pendant le stockage.

- Utilisez **HTTPS** pour chiffrer les données en transit (voir section 4).
- Stockez les mots de passe en utilisant le **hachage intégré d'ASP.NET Identity**.
- Utilisez la **Data Protection API** pour chiffrer des données personnalisées comme les tokens.

```csharp
var protector = _dataProtectionProvider.CreateProtector("MyApp.Purpose");
var protectedData = protector.Protect("my-secret-data");
var unprotected = protector.Unprotect(protectedData);
```

## 3. Prévenez les attaques courantes

De nombreuses attaques peuvent être atténuées en utilisant correctement les fonctionnalités de sécurité de .NET.

- **Injection SQL** : utilisez **Entity Framework Core** avec LINQ ou des requêtes paramétrées.
- **Cross-Site Scripting (XSS)** : les vues Razor encodent automatiquement le contenu. Évitez `@Html.Raw()` sauf si nécessaire.
- **Cross-Site Request Forgery (CSRF)** : activé par défaut avec `[ValidateAntiForgeryToken]`.
- **Content Security Policy (CSP)** : mettez en place des en-têtes CSP pour atténuer les attaques XSS avancées.

```csharp
var user = await _context.Users
    .Where(u => u.Email == email)
    .FirstOrDefaultAsync();
```

## 4. Imposez HTTPS et des en-têtes sécurisés

Garantir une communication chiffrée et des en-têtes HTTP appropriés est essentiel pour protéger les données des utilisateurs.

```csharp
app.UseHttpsRedirection();
app.UseHsts(); // Ajoute HTTP Strict Transport Security
```

### Exemple de production (appsettings.json + Startup)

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

Ajoutez des en-têtes sécurisés à l'aide d'un middleware comme [NWebsec](https://github.com/NWebsec/NWebsec).

## 5. Gérez les secrets de manière sécurisée

Évitez de coder en dur des secrets comme les chaînes de connexion ou les clés API dans votre code.

- Utilisez le **Secret Manager de .NET** pour le développement local.
- Utilisez des **variables d'environnement** en staging ou en production.
- Utilisez **Azure Key Vault** pour une gestion des secrets sécurisée et évolutive.

```csharp
var secret = configuration["MySecret"];
```

### Exemple avec Azure Key Vault

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://<your-vault>.vault.azure.net/"),
    new DefaultAzureCredential());
```

## 6. Maintenez vos dépendances à jour

Les paquets obsolètes constituent un point d'entrée fréquent pour les attaquants. Restez à jour grâce à des outils automatisés :

- `dotnet list package --vulnerable`
- GitHub Dependabot
- [OWASP Dependency-Check](https://owasp.org/www-project-dependency-check/)

## 7. Ajoutez du logging et de la surveillance

Un logging proactif vous aide à détecter et à réagir face à une activité suspecte.

- Enregistrez les échecs de connexion, les refus d'accès et autres événements.
- Utilisez **Serilog**, **NLog**, ou le logging intégré avec `Microsoft.Extensions.Logging`.

```csharp
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateLogger();
```

### Options de surveillance dans le cloud

- **Azure Application Insights**
- **Sentry**, **Datadog**, **Seq**

## ✅ Checklist de sécurité

Avant de déployer votre application .NET, vérifiez les points suivants :

- [ ] HTTPS est imposé
- [ ] Les secrets ne sont pas dans le contrôle de version
- [ ] L'authentification et l'autorisation sont en place
- [ ] Les protections CSRF et XSS sont actives
- [ ] L'accès SQL est paramétré ou passe par EF Core
- [ ] Les en-têtes sécurisés (CSP, HSTS, etc.) sont configurés
- [ ] Les dépendances sont à jour
- [ ] La surveillance/le logging sont actifs

## Outils et ressources

- [Documentation sécurité d'ASP.NET Core](https://learn.microsoft.com/en-gb/aspnet/core/security/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Microsoft Threat Modelling Tool](https://learn.microsoft.com/en-us/security/compass/threat-modeling-tool)

## Pour conclure

La sécurité est un parcours, pas une destination. En suivant ces bonnes pratiques, vous réduirez considérablement les risques et renforcerez la confiance de vos utilisateurs. Les menaces évoluant, vos défenses doivent évoluer elles aussi. Maintenez vos connaissances à jour, revoyez régulièrement votre code et ne cessez jamais de progresser.
