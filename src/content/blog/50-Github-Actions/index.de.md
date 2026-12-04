---
title: "GitHub Actions für .NET: Build, Test und Deployment deiner API"
summary: "Lerne, wie du mit GitHub Actions eine komplette CI/CD-Pipeline für deine .NET-Anwendungen aufbaust — von Build und Tests bei jedem Push bis zum Deployment von Docker-Containern auf Azure"
date: "2026-03-15"
tags: ["dotnet", "csharp", "devops", "github-actions", "cicd", "docker", "azure", "testing"]
---

![GitHub Actions for .NET: Build, Test, and Deploy Your API – von Adrian Bailador Panero](Actions.png)

Ein vollständiger Leitfaden zu CI/CD für .NET-Entwickler — automatisierte Builds, Testläufe, Docker-Images und Deployments auf Azure mit GitHub Actions, von Grund auf.

---

## Einführung: Warum CI/CD kein Nice-to-have ist

Jedes Mal, wenn du manuell pushst, Tests per Hand ausführst oder per Dateikopie auf einen Server deployst, bringst du Risiko ins System. Manuelle Schritte schlagen fehl. Sie werden unter Zeitdruck übersprungen. Sie sind nicht reproduzierbar.

CI/CD (Continuous Integration / Continuous Deployment) löst das, indem der gesamte Weg von einem Git-Push bis zur laufenden Anwendung automatisiert wird. Jeder Commit wird gebaut. Jeder Build wird getestet. Jeder erfolgreiche Build auf main kann automatisch deployt werden.

GitHub Actions ist für .NET-Entwickler auf GitHub das naheliegendste CI/CD-Tool. Es ist für öffentliche Repositories kostenlos, tief in das GitHub-Ökosystem integriert und verfügt über einen wachsenden Marketplace vorgefertigter Actions. Du schreibst Workflows in YAML, sie laufen auf von Microsoft bereitgestellten Runnern mit vorinstalliertem .NET, und für die meisten Anwendungsfälle zahlst du nichts.

In diesem Artikel baue ich mit dir eine vollständige Pipeline: automatisierte Builds, Testläufe mit Coverage, Erstellung von Docker-Images, NuGet-Caching und Deployment auf Azure App Service.

---

## Die Grundkonzepte von GitHub Actions

Bevor du auch nur eine Zeile YAML schreibst, solltest du die vier Grundbausteine verstehen:

**Workflow** — eine YAML-Datei in `.github/workflows/`, die deine Automatisierung definiert. Ein Repository kann mehrere Workflows haben.

**Event** — das, was den Workflow auslöst. Ein Push, eine Pull Request, ein Zeitplan oder ein manueller Trigger.

**Job** — eine Arbeitseinheit, die auf einem Runner (einer virtuellen Maschine) läuft. Jobs laufen standardmäßig parallel; mit `needs` kannst du sie sequenziell machen.

**Step** — ein einzelner Befehl oder eine Action innerhalb eines Jobs. Steps laufen innerhalb eines Jobs sequenziell ab.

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

## Dein erster .NET-Workflow: Build + Test bei jedem Push

Erstelle `.github/workflows/ci.yml` in deinem Repository:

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

Dieser Workflow läuft bei jedem Push auf `main` oder `develop` und bei jeder Pull Request gegen `main`. Er checkt deinen Code aus, richtet .NET 8 ein, stellt die NuGet-Pakete wieder her, baut im Release-Modus und führt alle Tests aus.

Pushe diese Datei in dein Repository, und du siehst sie sofort unter dem Tab **Actions** auftauchen.

---

## NuGet-Pakete cachen für schnellere Builds

Standardmäßig werden NuGet-Pakete bei jedem Lauf neu heruntergeladen. Bei einem Projekt mit vielen Abhängigkeiten kostet das 30–90 Sekunden pro Build. Caching behebt das:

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

Der Cache-Key basiert auf dem Hash aller `.csproj`-Dateien. Fügst du ein Paket hinzu oder aktualisierst du es, ändert sich der Hash, der Cache trifft nicht, und die Pakete werden neu heruntergeladen. Andernfalls werden die zwischengespeicherten Pakete sofort verwendet.

---

## Tests ausführen und Coverage-Reports veröffentlichen

Zu wissen, dass Tests grün sind, ist gut. Zu wissen, dass die Coverage nicht sinkt, ist besser. Füge mit Coverlet Coverage-Reporting hinzu:

Füge zuerst das Paket zu deinem Testprojekt hinzu:

```bash
dotnet add package coverlet.collector
```

Aktualisiere dann deinen Test-Step:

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

Für ein reichhaltigeres Ergebnis nutze Codecov oder die integrierte GitHub-Zusammenfassung:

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

Das `if: always()` stellt sicher, dass Testergebnisse auch bei fehlgeschlagenen Tests veröffentlicht werden — so siehst du, welche Tests kaputt sind.

---

## Matrix Builds: Testen auf mehreren .NET-Versionen

Wenn deine Library oder API mehrere .NET-Versionen unterstützen muss, testen Matrix Builds alle parallel:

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

Das führt zwei parallele Jobs aus — einen für .NET 8, einen für .NET 9 — und meldet die Ergebnisse jeweils unabhängig.

---

## Ein Docker-Image bauen und pushen

Sobald die Tests grün sind, baust du ein Docker-Image und pushst es in eine Container-Registry. Stelle zunächst sicher, dass dein Projekt ein `Dockerfile` enthält:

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

Füge nun einen Docker-Job hinzu, der nach erfolgreichen Tests läuft:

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

Das `needs: build-and-test` stellt sicher, dass Docker nur läuft, wenn die Tests erfolgreich sind. Das `if: github.ref == 'refs/heads/main'` stellt sicher, dass wir Images nur vom main-Branch pushen, nicht von jedem Feature-Branch.

Lege deine Docker-Hub-Zugangsdaten als **repository secrets** unter Settings → Secrets and variables → Actions an.

---

## Deployment auf Azure App Service

Für das Deployment auf Azure App Service nutzt du die offizielle Azure-Action. Du benötigst ein Azure Publish Profile, das als Secret gespeichert ist:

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

Das `environment: production` fügt ein manuelles Freigabe-Gate hinzu — jemand muss das Deployment in der GitHub-Oberfläche genehmigen, bevor es fortgesetzt wird. Essenziell für Produktions-Deployments.

Um das Publish Profile zu erhalten, geh zu deinem App Service im Azure-Portal → **Get Publish Profile** → lade die Datei herunter → füge den Inhalt in ein GitHub-Secret mit dem Namen `AZURE_WEBAPP_PUBLISH_PROFILE` ein.

---

## Secrets und Umgebungsvariablen sicher verwenden

Schreibe niemals Connection Strings, API-Keys oder Zugangsdaten direkt in deine Workflow-Dateien. Verwende GitHub Secrets für sensible Werte und Umgebungsvariablen für nicht sensible Konfiguration:

```yaml
    steps:
      - name: Run integration tests
        env:
          # Nicht sensibel — kann in der Workflow-Datei stehen
          ASPNETCORE_ENVIRONMENT: Testing
          # Sensibel — immer Secrets verwenden
          ConnectionStrings__DefaultConnection: ${{ secrets.TEST_DB_CONNECTION }}
          ExternalApi__ApiKey: ${{ secrets.EXTERNAL_API_KEY }}
        run: dotnet test --filter Category=Integration
```

Für umgebungsspezifische Konfiguration über mehrere Jobs hinweg verwende Umgebungsvariablen auf Workflow-Ebene:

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

## Die komplette Pipeline: alles zusammengeführt

Hier ist der vollständige, produktionsreife Workflow, der alles oben Gezeigte vereint:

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

Das ergibt drei aufeinanderfolgende Jobs: Build und Test → Docker-Image bauen → Deployment auf Azure, mit manueller Freigabe im letzten Schritt.

---

## Häufige Fehler und wie du sie vermeidest

**`Error: Process completed with exit code 1` bei dotnet test**
Das bedeutet in der Regel, dass ein Test fehlgeschlagen ist, nicht dass ein Konfigurationsproblem vorliegt. Prüfe die Testausgabe im Actions-Log. Wenn Tests lokal grün sind, aber in der CI fehlschlagen, ist die häufigste Ursache eine fehlende Umgebungsvariable oder ein Test, der von lokalem Zustand abhängt (Dateisystem, lokale Datenbank). Nutze `--verbosity normal`, um die detaillierte Ausgabe zu sehen.

---

**Der Docker-Build schlägt mit `COPY failed: file not found` fehl**
Der Docker-Build-Kontext in GitHub Actions ist standardmäßig das Repository-Root. Wenn dein `Dockerfile` Dateien mit relativen Pfaden referenziert, achte darauf, dass diese Pfade relativ zum Root sind, nicht zum Speicherort des Dockerfiles. Setze `context: .` explizit im `docker/build-push-action`-Step.

---

**Secrets stehen in Pull Requests von Forks nicht zur Verfügung**
Aus Sicherheitsgründen gibt GitHub Secrets nicht an Workflows weiter, die durch Pull Requests von Forks ausgelöst werden. Das ist beabsichtigt. Führe Integrationstests, die Secrets benötigen, nur bei `push`-Events aus, nicht bei `pull_request` von externen Mitwirkenden.

---

**Der NuGet-Cache trifft nie**
Wenn sich der Cache-Key bei jedem Lauf ändert, prüfe, ob eine `.csproj`-Datei während des Builds verändert wird (z. B. durch einen Code-Generator). Nutze `restore-keys` als Fallback, um auch bei einem Miss des primären Keys einen teilweisen Cache-Hit zu erhalten.

---

**Deployment läuft auch bei fehlgeschlagenen Tests**
Verwende auf deinem Deployment-Job immer `needs: build-and-test`. Ohne das laufen Jobs parallel, und ein fehlgeschlagener Test verhindert kein Deployment. Füge für zusätzliche Sicherheit `if: success()` hinzu.

---

**`azure/webapps-deploy` schlägt mit 403 fehl**
Das Publish Profile ist möglicherweise abgelaufen oder stammt vom falschen Slot. Lade es erneut aus dem Azure-Portal herunter und aktualisiere das Secret. Prüfe außerdem, ob `app-name` exakt übereinstimmt — es wird zwischen Groß- und Kleinschreibung unterschieden.

---

## Best Practices

- **Überspringe Tests in der CI niemals.** Wenn sie langsam sind, behebe die Tests — deaktiviere sie nicht.
- **Pinne Action-Versionen mit einem vollständigen SHA** für sicherheitskritische Workflows. `actions/checkout@v4` ist bequem; `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683` ist sicherer.
- **Nutze Environments mit erforderlichen Reviewern** für Produktions-Deployments. Ein manuelles Freigabe-Gate verhindert Unfälle.
- **Tagge Docker-Images mit dem Git-SHA**, nicht nur mit `latest`. `latest` ist ein bewegliches Ziel, das Rollbacks erschwert.
- **Halte Secrets minimal.** Jedes Secret sollte nur die minimal nötigen Berechtigungen haben. Rotiere sie regelmäßig.
- **Füge deinem README einen Status-Badge hinzu.** Das signalisiert Professionalität und zeigt den aktuellen Build-Status auf einen Blick.
- **Nutze Concurrency Groups**, um laufende Runs abzubrechen, wenn ein neuer Push auf denselben Branch eingeht:

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

---

## Fazit

Eine CI/CD-Pipeline ist eine der Investitionen mit dem höchsten ROI, die du in einem .NET-Projekt machen kannst. Spätestens wenn sie einen kaputten Build abfängt, bevor er in Produktion landet, oder dich vor einem gescheiterten manuellen Deployment an einem Freitag um 18 Uhr rettet, hat sie sich amortisiert.

Der Workflow in diesem Artikel liefert dir alles, was du für ein echtes Projekt brauchst: schnelle Builds durch NuGet-Caching, Testergebnisse mit Coverage, Docker-Images getaggt mit der Commit-SHA, und ein Deployment auf Azure mit manuellem Freigabe-Gate.

Starte nur mit dem Build-and-Test-Job. Füge Docker und Deployment hinzu, sobald das stabil läuft. Komplexität kann immer später hinzukommen — entscheidend ist von Tag eins an die Gewohnheit, dass die CI immer läuft.

Im nächsten Artikel dieser Serie schauen wir uns das Deployment von .NET-Anwendungen auf Azure im Detail an — App Service, Container Apps, Managed Identity und Application Insights für das Monitoring in Produktion.

---
