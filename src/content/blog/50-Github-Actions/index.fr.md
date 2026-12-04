---
title: "GitHub Actions pour .NET : compiler, tester et déployer votre API"
summary: "Apprenez à mettre en place un pipeline CI/CD complet pour vos applications .NET avec GitHub Actions — de la compilation et des tests à chaque push jusqu'au déploiement de conteneurs Docker sur Azure"
date: "2026-03-15"
tags: ["dotnet", "csharp", "devops", "github-actions", "cicd", "docker", "azure", "testing"]
---

![GitHub Actions for .NET: Build, Test, and Deploy Your API – par Adrian Bailador Panero](Actions.png)

Un guide complet du CI/CD pour les développeurs .NET — builds automatisés, exécution de tests, images Docker et déploiements sur Azure avec GitHub Actions, de zéro.

---

## Introduction : pourquoi le CI/CD n'est pas optionnel

Chaque fois que vous poussez du code manuellement, exécutez des tests à la main ou déployez en copiant des fichiers sur un serveur, vous introduisez un risque. Les étapes manuelles échouent. Elles sont sautées sous pression. Elles ne sont pas reproductibles.

Le CI/CD (Intégration Continue / Déploiement Continu) résout ce problème en automatisant tout le chemin entre un git push et une application en production. Chaque commit est compilé. Chaque build est testé. Chaque build réussi sur main peut être déployé automatiquement.

GitHub Actions est l'outil de CI/CD le plus naturel pour les développeurs .NET sur GitHub. Il est gratuit pour les dépôts publics, profondément intégré à l'écosystème GitHub, et dispose d'un marketplace croissant d'actions prêtes à l'emploi. Vous écrivez des workflows en YAML, ils s'exécutent sur des runners hébergés par Microsoft avec .NET préinstallé, et vous ne payez rien pour la plupart des usages.

Dans cet article, je vous guide dans la construction d'un pipeline complet : builds automatisés, exécution de tests avec couverture, création d'images Docker, mise en cache de NuGet et déploiement sur Azure App Service.

---

## Les concepts clés de GitHub Actions

Avant d'écrire la moindre ligne de YAML, il faut comprendre les quatre briques de base :

**Workflow** — un fichier YAML dans `.github/workflows/` qui définit votre automatisation. Vous pouvez avoir plusieurs workflows par dépôt.

**Event** — ce qui déclenche le workflow. Un push, une pull request, une planification ou un déclenchement manuel.

**Job** — une unité de travail exécutée sur un runner (une machine virtuelle). Les jobs s'exécutent en parallèle par défaut ; vous pouvez les rendre séquentiels avec `needs`.

**Step** — une commande ou une action unique au sein d'un job. Les steps s'exécutent séquentiellement à l'intérieur d'un job.

```
Workflow
  └── Job A (runs on ubuntu-latest)
        ├── Step 1: Checkout code
        ├── Step 2: Setup .NET
        ├── Step 3: Restore packages
        ├── Step 4: Build
        └── Step 5: Test
  └── Job B (runs after Job A)
        ├── Step 1: Build Docker image
        └── Step 2: Deploy to Azure
```

---

## Votre premier workflow .NET : build + test à chaque push

Créez `.github/workflows/ci.yml` dans votre dépôt :

```yaml
name: CI

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]

jobs:
  build-and-test:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup .NET
        uses: actions/setup-dotnet@v4
        with:
          dotnet-version: '8.0.x'

      - name: Restore dependencies
        run: dotnet restore

      - name: Build
        run: dotnet build --no-restore --configuration Release

      - name: Test
        run: dotnet test --no-build --configuration Release --verbosity normal
```

Ce workflow s'exécute à chaque push sur `main` ou `develop`, et sur chaque pull request visant `main`. Il récupère votre code, installe .NET 8, restaure les paquets NuGet, compile en mode Release et exécute tous les tests.

Poussez ce fichier dans votre dépôt et vous le verrez apparaître immédiatement sous l'onglet **Actions**.

---

## Mettre en cache les paquets NuGet pour des builds plus rapides

Par défaut, les paquets NuGet sont téléchargés à neuf à chaque exécution. Pour un projet avec de nombreuses dépendances, cela ajoute 30 à 90 secondes par build. La mise en cache corrige cela :

```yaml
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup .NET
        uses: actions/setup-dotnet@v4
        with:
          dotnet-version: '8.0.x'

      - name: Cache NuGet packages
        uses: actions/cache@v4
        with:
          path: ~/.nuget/packages
          key: ${{ runner.os }}-nuget-${{ hashFiles('**/*.csproj') }}
          restore-keys: |
            ${{ runner.os }}-nuget-

      - name: Restore dependencies
        run: dotnet restore

      - name: Build
        run: dotnet build --no-restore --configuration Release

      - name: Test
        run: dotnet test --no-build --configuration Release
```

La clé de cache repose sur le hash de tous les fichiers `.csproj`. Lorsque vous ajoutez ou mettez à jour un paquet, le hash change, le cache est manqué, et les paquets sont téléchargés à nouveau. Sinon, les paquets déjà en cache sont utilisés immédiatement.

---

## Exécuter les tests et publier les rapports de couverture

Savoir que les tests passent, c'est bien. Savoir que la couverture ne baisse pas, c'est mieux. Ajoutez un rapport de couverture avec Coverlet :

D'abord, ajoutez le paquet à votre projet de tests :

```bash
dotnet add package coverlet.collector
```

Puis mettez à jour votre step de test :

```yaml
      - name: Test with coverage
        run: |
          dotnet test --no-build --configuration Release \
            --collect:"XPlat Code Coverage" \
            --results-directory ./coverage

      - name: Upload coverage report
        uses: actions/upload-artifact@v4
        with:
          name: coverage-report
          path: ./coverage
```

Pour une expérience plus riche, utilisez Codecov ou le résumé intégré de GitHub :

```yaml
      - name: Test with coverage summary
        run: |
          dotnet test --no-build --configuration Release \
            --logger "trx;LogFileName=test-results.trx" \
            --collect:"XPlat Code Coverage"

      - name: Publish test results
        uses: dorny/test-reporter@v1
        if: always()
        with:
          name: .NET Test Results
          path: '**/*.trx'
          reporter: dotnet-trx
```

Le `if: always()` garantit que les résultats des tests sont publiés même en cas d'échec — pour voir quels tests ont cassé.

---

## Matrix builds : tester sur plusieurs versions de .NET

Si votre bibliothèque ou votre API doit supporter plusieurs versions de .NET, les matrix builds les testent toutes en parallèle :

```yaml
jobs:
  build-and-test:
    runs-on: ubuntu-latest

    strategy:
      matrix:
        dotnet-version: [ '8.0.x', '9.0.x' ]

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup .NET ${{ matrix.dotnet-version }}
        uses: actions/setup-dotnet@v4
        with:
          dotnet-version: ${{ matrix.dotnet-version }}

      - name: Restore, Build, Test
        run: |
          dotnet restore
          dotnet build --no-restore --configuration Release
          dotnet test --no-build --configuration Release
```

Cela exécute deux jobs en parallèle — un pour .NET 8, un pour .NET 9 — et rapporte les résultats de chacun indépendamment.

---

## Construire et publier une image Docker

Une fois les tests passés, construisez une image Docker et publiez-la sur un registre de conteneurs. Assurez-vous d'abord d'avoir un `Dockerfile` dans votre projet :

```dockerfile
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS base
WORKDIR /app
EXPOSE 8080

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY ["MyApi/MyApi.csproj", "MyApi/"]
RUN dotnet restore "MyApi/MyApi.csproj"
COPY . .
WORKDIR "/src/MyApi"
RUN dotnet build --configuration Release --output /app/build

FROM build AS publish
RUN dotnet publish --configuration Release --output /app/publish /p:UseAppHost=false

FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "MyApi.dll"]
```

Ajoutez maintenant un job Docker à votre workflow, exécuté après la réussite des tests :

```yaml
  docker:
    runs-on: ubuntu-latest
    needs: build-and-test
    if: github.ref == 'refs/heads/main'

    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Log in to Docker Hub
        uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKER_USERNAME }}
          password: ${{ secrets.DOCKER_PASSWORD }}

      - name: Build and push Docker image
        uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: |
            yourusername/myapi:latest
            yourusername/myapi:${{ github.sha }}
```

Le `needs: build-and-test` garantit que Docker ne s'exécute que si les tests réussissent. Le `if: github.ref == 'refs/heads/main'` garantit que l'on ne publie des images que depuis la branche main, pas depuis chaque feature branch.

Ajoutez vos identifiants Docker Hub en tant que **repository secrets** dans Settings → Secrets and variables → Actions.

---

## Déployer sur Azure App Service

Pour déployer sur Azure App Service, utilisez l'action officielle d'Azure. Vous aurez besoin d'un publish profile Azure stocké en tant que secret :

```yaml
  deploy:
    runs-on: ubuntu-latest
    needs: docker
    if: github.ref == 'refs/heads/main'
    environment: production

    steps:
      - name: Deploy to Azure App Service
        uses: azure/webapps-deploy@v3
        with:
          app-name: 'my-dotnet-api'
          publish-profile: ${{ secrets.AZURE_WEBAPP_PUBLISH_PROFILE }}
          images: 'yourusername/myapi:${{ github.sha }}'
```

Le `environment: production` ajoute une porte d'approbation manuelle — quelqu'un doit approuver le déploiement dans l'interface GitHub avant qu'il ne se poursuive. Essentiel pour les déploiements en production.

Pour récupérer le publish profile, allez dans votre App Service sur le portail Azure → **Get Publish Profile** → téléchargez le fichier → collez son contenu dans un secret GitHub nommé `AZURE_WEBAPP_PUBLISH_PROFILE`.

---

## Utiliser les secrets et les variables d'environnement en toute sécurité

Ne codez jamais en dur de chaînes de connexion, clés d'API ou identifiants dans vos fichiers de workflow. Utilisez les secrets GitHub pour les valeurs sensibles et les variables d'environnement pour la configuration non sensible :

```yaml
    steps:
      - name: Run integration tests
        env:
          # Non sensible — peut rester dans le fichier du workflow
          ASPNETCORE_ENVIRONMENT: Testing
          # Sensible — toujours utiliser des secrets
          ConnectionStrings__DefaultConnection: ${{ secrets.TEST_DB_CONNECTION }}
          ExternalApi__ApiKey: ${{ secrets.EXTERNAL_API_KEY }}
        run: dotnet test --filter Category=Integration
```

Pour une configuration spécifique à l'environnement partagée entre plusieurs jobs, utilisez des variables d'environnement au niveau du workflow :

```yaml
env:
  DOTNET_VERSION: '8.0.x'
  BUILD_CONFIGURATION: Release
  AZURE_APP_NAME: 'my-dotnet-api'

jobs:
  build-and-test:
    runs-on: ubuntu-latest
    steps:
      - name: Setup .NET
        uses: actions/setup-dotnet@v4
        with:
          dotnet-version: ${{ env.DOTNET_VERSION }}

      - name: Build
        run: dotnet build --configuration ${{ env.BUILD_CONFIGURATION }}
```

---

## Pipeline complet : tout assembler

Voici le workflow complet, prêt pour la production, qui combine tout ce qui précède :

```yaml
name: CI/CD Pipeline

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]

env:
  DOTNET_VERSION: '8.0.x'
  BUILD_CONFIGURATION: Release
  DOCKER_IMAGE: yourusername/myapi

jobs:
  build-and-test:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - name: Setup .NET
        uses: actions/setup-dotnet@v4
        with:
          dotnet-version: ${{ env.DOTNET_VERSION }}

      - name: Cache NuGet packages
        uses: actions/cache@v4
        with:
          path: ~/.nuget/packages
          key: ${{ runner.os }}-nuget-${{ hashFiles('**/*.csproj') }}
          restore-keys: ${{ runner.os }}-nuget-

      - name: Restore
        run: dotnet restore

      - name: Build
        run: dotnet build --no-restore --configuration ${{ env.BUILD_CONFIGURATION }}

      - name: Test
        run: |
          dotnet test --no-build \
            --configuration ${{ env.BUILD_CONFIGURATION }} \
            --collect:"XPlat Code Coverage" \
            --logger "trx;LogFileName=test-results.trx"

      - name: Upload test results
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: test-results
          path: '**/*.trx'

  docker:
    runs-on: ubuntu-latest
    needs: build-and-test
    if: github.ref == 'refs/heads/main'

    steps:
      - uses: actions/checkout@v4

      - name: Login to Docker Hub
        uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKER_USERNAME }}
          password: ${{ secrets.DOCKER_PASSWORD }}

      - name: Build and push
        uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: |
            ${{ env.DOCKER_IMAGE }}:latest
            ${{ env.DOCKER_IMAGE }}:${{ github.sha }}

  deploy:
    runs-on: ubuntu-latest
    needs: docker
    if: github.ref == 'refs/heads/main'
    environment: production

    steps:
      - name: Deploy to Azure App Service
        uses: azure/webapps-deploy@v3
        with:
          app-name: 'my-dotnet-api'
          publish-profile: ${{ secrets.AZURE_WEBAPP_PUBLISH_PROFILE }}
          images: '${{ env.DOCKER_IMAGE }}:${{ github.sha }}'
```

Cela vous donne trois jobs en séquence : build et test → construction de l'image Docker → déploiement sur Azure, avec approbation manuelle à l'étape finale.

---

## Erreurs courantes et comment les éviter

**`Error: Process completed with exit code 1` sur dotnet test**
Cela signifie généralement qu'un test a échoué, pas qu'il y a un problème de configuration. Vérifiez la sortie des tests dans le log Actions. Si les tests passent en local mais échouent en CI, la cause la plus fréquente est une variable d'environnement manquante ou un test dépendant d'un état local (système de fichiers, base de données locale). Utilisez `--verbosity normal` pour voir la sortie détaillée.

---

**Le build Docker échoue avec `COPY failed: file not found`**
Le contexte de build Docker dans GitHub Actions est par défaut la racine du dépôt. Si votre `Dockerfile` référence des fichiers avec des chemins relatifs, assurez-vous que ces chemins sont relatifs à la racine, pas à l'emplacement du Dockerfile. Définissez explicitement `context: .` dans le step `docker/build-push-action`.

---

**Les secrets ne sont pas disponibles dans les pull requests issues de forks**
Pour des raisons de sécurité, GitHub n'expose pas les secrets aux workflows déclenchés par des pull requests provenant de forks. C'est intentionnel. N'exécutez les tests d'intégration nécessitant des secrets que sur les événements `push`, pas sur `pull_request` provenant de contributeurs externes.

---

**Le cache NuGet n'a jamais de hit**
Si la clé de cache change à chaque exécution, vérifiez si un fichier `.csproj` est modifié pendant le build (par exemple par un générateur de code). Utilisez `restore-keys` comme solution de repli pour obtenir un hit partiel même quand la clé principale échoue.

---

**Le déploiement s'exécute même quand les tests échouent**
Utilisez toujours `needs: build-and-test` sur votre job de déploiement. Sans cela, les jobs s'exécutent en parallèle et un test en échec n'arrêtera pas un déploiement. Ajoutez `if: success()` pour plus de sécurité.

---

**`azure/webapps-deploy` échoue avec une erreur 403**
Le publish profile est peut-être expiré ou provient du mauvais slot. Téléchargez-le à nouveau depuis le portail Azure et mettez à jour le secret. Vérifiez également que `app-name` correspond exactement — la casse compte.

---

## Bonnes pratiques

- **Ne sautez jamais les tests en CI.** S'ils sont lents, corrigez-les — ne les désactivez pas.
- **Épinglez les versions des actions avec un SHA complet** pour les workflows critiques en matière de sécurité. `actions/checkout@v4` est pratique ; `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683` est plus sûr.
- **Utilisez des environments avec des reviewers obligatoires** pour les déploiements en production. Une porte d'approbation manuelle évite les accidents.
- **Taguez les images Docker avec le SHA git**, pas seulement avec `latest`. `latest` est une cible mouvante qui complique les rollbacks.
- **Gardez les secrets au strict minimum.** Chaque secret doit avoir les permissions minimales nécessaires. Faites-les tourner régulièrement.
- **Ajoutez un badge de statut à votre README.** Cela témoigne de professionnalisme et montre l'état du build en un coup d'œil.
- **Utilisez des concurrency groups** pour annuler les exécutions en cours lorsqu'un nouveau push arrive sur la même branche :

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

---

## Conclusion

Un pipeline CI/CD est l'un des investissements au meilleur retour que vous puissiez faire sur un projet .NET. La première fois qu'il bloque un build cassé avant qu'il n'atteigne la production, ou qu'il vous évite un déploiement manuel raté un vendredi à 18h, il s'est déjà rentabilisé.

Le workflow de cet article vous donne tout ce dont vous avez besoin pour un vrai projet : des builds rapides grâce au cache NuGet, des résultats de tests avec couverture, des images Docker taguées par commit SHA, et un déploiement sur Azure avec porte d'approbation manuelle.

Commencez simplement par le job de build et de test. Ajoutez Docker et le déploiement une fois que c'est stable. La complexité peut toujours être ajoutée plus tard — ce qui compte dès le premier jour, c'est l'habitude d'avoir toujours un CI qui tourne.

Dans le prochain article de cette série, nous verrons en détail le déploiement d'applications .NET sur Azure — App Service, Container Apps, managed identity et Application Insights pour la supervision en production.

---
