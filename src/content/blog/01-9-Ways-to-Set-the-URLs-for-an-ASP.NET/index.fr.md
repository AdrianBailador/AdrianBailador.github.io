---
title: "9 façons de configurer les URLs d'une application ASP.NET Core"
summary: "Dans cet article, nous explorons 9 façons de configurer les URLs de votre application ASP.NET Core, avec des exemples pratiques pour vous aider à choisir la méthode adaptée à vos besoins."
date: "JAN 20 2025"
draft: false
tags:
- .NET
- C#
- .NET Core
---

#### Introduction

Dans ASP.NET Core, configurer les URLs sur lesquelles votre application écoute est essentiel pour s'adapter à différents environnements, qu'il s'agisse du local, d'un serveur ou de conteneurs. Comprendre les méthodes disponibles vous permet de garantir flexibilité, scalabilité et bon fonctionnement selon les scénarios. Dans cet article, nous explorons 9 façons de configurer les URLs de votre application ASP.NET Core, avec des exemples pratiques pour vous aider à choisir la méthode adaptée à vos besoins.



### 1. `appsettings.json`
Le fichier `appsettings.json` vous permet de définir les URLs par environnement en les spécifiant dans la propriété `urls`. Cette approche est idéale pour maintenir des configurations spécifiques à chaque environnement de façon structurée.

**Exemple :**
```json
{
  "urls": "http://localhost:5000;https://localhost:5001"
}
```
**Avantages :**
- Facile à maintenir et à versionner.
- Fonctionne bien avec le système de configuration d'ASP.NET Core.





### 2. Variables d'environnement
Utiliser la variable d'environnement `ASPNETCORE_URLS` est particulièrement utile dans les déploiements dynamiques, comme les conteneurs ou les pipelines CI/CD. Elle prend le pas sur les paramètres définis dans `appsettings.json`.

**Exemple :**
```bash
export ASPNETCORE_URLS="http://+:5000"
```
**Cas d'usage :**
- Idéal pour les applications cloud ou conteneurisées nécessitant des variables spécifiques à l'environnement.



### 3. Arguments de ligne de commande
Vous pouvez passer les URLs directement en arguments de ligne de commande au démarrage de votre application. Pratique pour des changements temporaires ou des tests rapides.

**Exemple :**
```bash
dotnet run --urls "http://localhost:5000"
```
**Avantages :**
- Priorité élevée par rapport aux autres méthodes.
- Idéal pour des ajustements ponctuels.





### 4. `UseUrls` dans le code
Vous pouvez configurer les URLs de manière programmatique en appelant `UseUrls` dans votre `Program.cs`. Cette méthode est simple, mais elle peut être écrasée par d'autres configurations.

**Exemple :**
```csharp
var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://localhost:5000", "https://localhost:5001");
var app = builder.Build();
app.Run();
```
**Limites :**
- Les URLs codées en dur réduisent la flexibilité.



### 5. Configuration de Kestrel
Kestrel propose des options avancées pour se lier à des IP, ports ou protocoles spécifiques. Particulièrement utile pour des configurations avancées, comme se lier à plusieurs IP ou utiliser HTTPS.

**Exemple :**
```csharp
builder.WebHost.ConfigureKestrel(serverOptions =>
{
    serverOptions.Listen(IPAddress.Any, 5000); // Toutes les interfaces
    serverOptions.Listen(IPAddress.Parse("192.168.1.10"), 6000); // IP spécifique
});
```
**Cas d'usage :**
- Scénarios avancés nécessitant un contrôle granulaire.


### 6. Configuration Docker
Lorsque vous exécutez une application ASP.NET Core dans Docker, vous configurez les URLs via des variables d'environnement et le mappage des ports du conteneur.

**Exemple :**
```yaml
services:
  myapp:
    build: .
    ports:
      - "8080:5000"
    environment:
      ASPNETCORE_URLS: "http://+:5000"
```
**Avantages :**
- Essentiel pour les applications conteneurisées.

**Astuce avancée :** Assurez-vous que la configuration réseau de Docker autorise la communication entre conteneurs lorsque vous utilisez plusieurs services.



### 7. Reverse proxies (IIS, NGINX, Apache)
En environnement de production, il est courant d'utiliser des reverse proxies pour gérer le trafic entrant. Configurez le reverse proxy pour transférer les requêtes vers votre application et assurez-vous que les en-têtes appropriés (`X-Forwarded-*`) sont bien gérés.

**Exemple (NGINX) :**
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
**Cas d'usage :**
- Recommandé pour les configurations de production.


**Astuce avancée :** Assurez-vous que `ForwardedHeadersOptions` dans votre application est configuré pour gérer les en-têtes provenant du proxy :
```csharp
app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});
```



### 8. Profils de lancement Visual Studio
Vous pouvez définir les URLs directement dans le fichier de paramètres de lancement (`launchSettings.json`) à des fins de développement.

**Exemple :**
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
**Avantages :**
- Pratique pour le débogage en local.



### 9. Middleware personnalisé
Pour des scénarios avancés, vous pouvez implémenter un middleware afin d'ajuster dynamiquement les URLs ou de gérer des besoins de routage spécifiques.

*Exemple :*
```csharp
app.Use(async (context, next) =>
{
    Console.WriteLine($"Request URL: {context.Request.Path}");
    await next();
});
```
**Cas d'usage :**
- Cas particuliers nécessitant une logique dynamique.



### Conflits et priorité

Lorsque plusieurs méthodes sont utilisées simultanément, la priorité suivante s'applique (de la plus haute à la plus basse) :

1. Arguments de ligne de commande.
2. Variables d'environnement.
3. `appsettings.json`.
4. Valeurs par défaut dans le code.
