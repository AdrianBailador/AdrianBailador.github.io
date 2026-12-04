---
title: "Comment stocker des secrets en toute sécurité en .NET : variables d'environnement, AppSettings, User Secrets et plus"
summary: "Découvrez les meilleures pratiques pour gérer les secrets dans les applications .NET à l'aide des variables d'environnement, des user secrets, des fichiers de configuration et d'Azure Key Vault. Protégez vos identifiants et gardez une architecture propre."
date: "2025-06-14"
tags: [".NET", "security", "Configuration", "devops", "C#", "azure"]
---

![How to Store Secrets Securely in .NET – by Adrián Bailador Panero](Secrets.png)

---

# 🔐 Comment stocker des secrets en toute sécurité en .NET

Lorsqu'on construit des applications .NET, il faut souvent gérer des secrets comme des API keys, des connection strings ou des identifiants. Les stocker de manière sécurisée est essentiel pour éviter toute exposition accidentelle ou faille de sécurité.

Dans ce guide, nous explorons les principales méthodes de gestion des secrets en .NET :

- Les sources de configuration en .NET
- Quand utiliser chaque méthode
- Les bonnes pratiques de sécurité
- Des exemples concrets avec `IOptions<T>`
- La gestion des secrets selon les environnements (Dev, QA, Prod)

---

## 📁 1. `appsettings.json`

Le plus adapté pour une configuration générale et **non sensible**.

```json
{
  "ApiSettings": {
    "BaseUrl": "https://api.mysite.com",
    "Timeout": 30
  }
}
````

Accès via :

```csharp
var timeout = configuration["ApiSettings:Timeout"];
```

Ou avec `IOptions<T>` pour un code plus propre :

```csharp
public class ApiSettings
{
    public string BaseUrl { get; set; }
    public int Timeout { get; set; }
}
```

Dans `Program.cs` :

```csharp
builder.Services.Configure<ApiSettings>(
    builder.Configuration.GetSection("ApiSettings"));
```

Puis injectez :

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
        // Utilisez-les
    }
}
```

---

## 🧑‍💻 2. User Secrets (développement uniquement)

Idéal pour le développement local sans coder les identifiants en dur.

1. Ajoutez un `UserSecretsId` à votre `.csproj` :

```xml
<PropertyGroup>
  <UserSecretsId>your-app-guid</UserSecretsId>
</PropertyGroup>
```

2. Définissez un secret :

```bash
dotnet user-secrets set "ApiSettings:ApiKey" "super-secret"
```

> Stocké en toute sécurité dans des emplacements spécifiques à l'OS.

---

## 🌍 3. Variables d'environnement

Idéales pour la production et les pipelines CI/CD.

```bash
export ApiSettings__ApiKey="prod-secret-key"
```

.NET les lit automatiquement. Le `__` correspond aux clés imbriquées.

---

## ☁️ 4. Azure Key Vault

Stockage de niveau entreprise avec chiffrement et contrôles d'accès.

Ajoutez le package :

```bash
dotnet add package Azure.Extensions.AspNetCore.Configuration.Secrets
```

Puis :

```csharp
builder.Configuration.AddAzureKeyVault(
    new Uri("https://myvault.vault.azure.net/"),
    new DefaultAzureCredential()
);
```

Utilisez une Managed Identity pour un accès sécurisé.

---

## 🌐 5. Fichiers de configuration par environnement

.NET permet de charger une configuration par environnement :

* `appsettings.json`
* `appsettings.Development.json`
* `appsettings.Production.json`

Définissez l'environnement :

```bash
export ASPNETCORE_ENVIRONMENT=Development
```

.NET les fusionne automatiquement.

---

## 📊 Ordre de priorité de la configuration

De la priorité la plus basse à la plus haute :

1. `appsettings.json`
2. `appsettings.{Env}.json`
3. User Secrets
4. Variables d'environnement
5. Arguments de ligne de commande
6. Valeurs codées en dur

---

## ✅ Bonnes pratiques

* Utilisez `IOptions<T>` pour une meilleure maintenabilité
* Ne commitez jamais de secrets
* Utilisez les variables d'environnement ou Key Vault en production
* Ajoutez `secrets.json` au `.gitignore`
* Tirez parti de `ASPNETCORE_ENVIRONMENT`
* Envisagez des vaults ou des gestionnaires de secrets à grande échelle

---

## 📚 Références

* [User Secrets – Microsoft Docs](https://learn.microsoft.com/aspnet/core/security/app-secrets)
* [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/)
* [Options Pattern in ASP.NET Core](https://learn.microsoft.com/aspnet/core/fundamentals/configuration/options)

---

## 🏁 Conclusion

| Scénario                 | Méthode recommandée        |
| ------------------------- | --------------------------- |
| Développement local       | User Secrets                |
| CI/CD ou QA                | Variables d'environnement   |
| Production                 | Env Vars + Azure Key Vault  |
| Configuration générale     | AppSettings + IOptions<T>  |

Utilisez le bon outil dans le bon contexte pour éviter les fuites et garantir que votre application reste robuste et sécurisée.

---
