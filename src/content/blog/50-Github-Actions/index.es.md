---
title: "GitHub Actions para .NET: compila, prueba y despliega tu API"
summary: "Aprende a configurar un pipeline de CI/CD completo para tus aplicaciones .NET con GitHub Actions — desde compilar y probar en cada push hasta desplegar contenedores Docker en Azure"
date: "2026-03-15"
tags: ["dotnet", "csharp", "devops", "github-actions", "cicd", "docker", "azure", "testing"]
---

![GitHub Actions for .NET: Build, Test, and Deploy Your API – por Adrian Bailador Panero](Actions.png)

Una guía completa de CI/CD para desarrolladores .NET — builds automatizados, ejecución de tests, imágenes Docker y despliegues a Azure con GitHub Actions desde cero.

---

## Introducción: por qué el CI/CD no es opcional

Cada vez que haces push a mano, ejecutas tests manualmente o despliegas copiando archivos a un servidor, estás introduciendo riesgo. Los pasos manuales fallan. Se saltan bajo presión. No son reproducibles.

El CI/CD (Integración Continua / Despliegue Continuo) resuelve esto automatizando todo el camino desde un git push hasta una aplicación en ejecución. Cada commit se compila. Cada build se prueba. Cada build exitoso en main puede desplegarse automáticamente.

GitHub Actions es la herramienta de CI/CD más natural para desarrolladores .NET que usan GitHub. Es gratuita para repositorios públicos, está profundamente integrada con el ecosistema de GitHub y cuenta con un marketplace creciente de actions ya construidas. Escribes workflows en YAML, se ejecutan en runners alojados por Microsoft con .NET preinstalado, y no pagas nada para la mayoría de los casos de uso.

En este artículo te guiaré en la construcción de un pipeline completo: builds automatizados, ejecución de tests con cobertura, creación de imágenes Docker, caché de NuGet y despliegue a Azure App Service.

---

## Conceptos clave de GitHub Actions

Antes de escribir YAML, entiende los cuatro bloques fundamentales:

**Workflow** — un archivo YAML en `.github/workflows/` que define tu automatización. Puedes tener varios workflows por repositorio.

**Evento** — lo que dispara el workflow. Un push, una pull request, una programación o un disparo manual.

**Job** — una unidad de trabajo que se ejecuta en un runner (una máquina virtual). Los jobs se ejecutan en paralelo por defecto; puedes hacerlos secuenciales con `needs`.

**Step** — un comando o action dentro de un job. Los steps se ejecutan secuencialmente dentro de un job.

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

## Tu primer workflow .NET: compilar y probar en cada push

Crea `.github/workflows/ci.yml` en tu repositorio:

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

Este workflow se ejecuta en cada push a `main` o `develop`, y en cada pull request dirigida a `main`. Hace checkout de tu código, configura .NET 8, restaura los paquetes NuGet, compila en modo Release y ejecuta todos los tests.

Sube este archivo a tu repositorio y lo verás aparecer inmediatamente bajo la pestaña **Actions**.

---

## Cachear paquetes NuGet para builds más rápidos

Por defecto, los paquetes NuGet se descargan de cero en cada ejecución. Para un proyecto con muchas dependencias, esto añade entre 30 y 90 segundos por build. El caché soluciona esto:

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

La clave de caché se basa en el hash de todos los archivos `.csproj`. Cuando añades o actualizas un paquete, el hash cambia, el caché falla, y los paquetes se descargan de nuevo. En caso contrario, se usan inmediatamente los paquetes cacheados.

---

## Ejecutar tests y publicar informes de cobertura

Saber que los tests pasan está bien. Saber que la cobertura no está bajando es mejor. Añade informes de cobertura con Coverlet:

Primero, añade el paquete a tu proyecto de tests:

```bash
dotnet add package coverlet.collector
```

Luego actualiza tu step de test:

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

Para una experiencia más rica, usa Codecov o el resumen integrado de GitHub:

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

El `if: always()` garantiza que los resultados de los tests se publiquen incluso cuando fallan — así puedes ver qué tests se rompieron.

---

## Matrix builds: probar en varias versiones de .NET

Si tu librería o API necesita soportar varias versiones de .NET, los matrix builds las prueban todas en paralelo:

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

Esto ejecuta dos jobs en paralelo — uno para .NET 8, otro para .NET 9 — y reporta los resultados de cada uno de forma independiente.

---

## Construir y publicar una imagen Docker

Una vez que los tests pasan, construye una imagen Docker y publícala en un registro de contenedores. Primero, asegúrate de tener un `Dockerfile` en tu proyecto:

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

Ahora añade un job de Docker a tu workflow que se ejecute después de que pasen los tests:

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

El `needs: build-and-test` garantiza que Docker solo se ejecute si los tests pasan. El `if: github.ref == 'refs/heads/main'` garantiza que solo publiquemos imágenes desde la rama main, no desde cada feature branch.

Añade tus credenciales de Docker Hub como **repository secrets** en Settings → Secrets and variables → Actions.

---

## Desplegar en Azure App Service

Para desplegar en Azure App Service, usa la action oficial de Azure. Necesitarás un publish profile de Azure almacenado como secret:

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

El `environment: production` añade una puerta de aprobación manual — alguien debe aprobar el despliegue en la interfaz de GitHub antes de que continúe. Esencial para despliegues a producción.

Para obtener el publish profile, ve a tu App Service en el portal de Azure → **Get Publish Profile** → descarga el archivo → pega el contenido en un secret de GitHub llamado `AZURE_WEBAPP_PUBLISH_PROFILE`.

---

## Usar secrets y variables de entorno de forma segura

Nunca escribas cadenas de conexión, API keys o credenciales directamente en tus archivos de workflow. Usa GitHub secrets para valores sensibles y variables de entorno para configuración no sensible:

```yaml
    steps:
      - name: Run integration tests
        env:
          # No sensible — se puede dejar en el archivo del workflow
          ASPNETCORE_ENVIRONMENT: Testing
          # Sensible — usa siempre secrets
          ConnectionStrings__DefaultConnection: ${{ secrets.TEST_DB_CONNECTION }}
          ExternalApi__ApiKey: ${{ secrets.EXTERNAL_API_KEY }}
        run: dotnet test --filter Category=Integration
```

Para configuración específica de entorno a través de varios jobs, usa variables de entorno a nivel de workflow:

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

## Pipeline completo: uniendo todas las piezas

Aquí está el workflow completo listo para producción que combina todo lo anterior:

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

Esto te da tres jobs en secuencia: compilar y probar → construir la imagen Docker → desplegar en Azure, con aprobación manual en el paso final.

---

## Errores comunes y cómo evitarlos

**`Error: Process completed with exit code 1` en dotnet test**
Esto suele significar que un test ha fallado, no que haya un problema de configuración. Revisa la salida del test en el log de Actions. Si los tests pasan en local pero fallan en CI, la causa más habitual es una variable de entorno que falta o un test que depende de estado local (sistema de archivos, base de datos local). Usa `--verbosity normal` para ver la salida detallada.

---

**El build de Docker falla con `COPY failed: file not found`**
El contexto de build de Docker en GitHub Actions es, por defecto, la raíz del repositorio. Si tu `Dockerfile` referencia archivos con rutas relativas, asegúrate de que esas rutas sean relativas a la raíz, no a la ubicación del Dockerfile. Define `context: .` explícitamente en el step de `docker/build-push-action`.

---

**Los secrets no están disponibles en pull requests desde forks**
Por seguridad, GitHub no expone secrets a los workflows disparados por pull requests desde forks. Esto es intencional. Ejecuta los tests de integración que necesitan secrets solo en eventos `push`, no en `pull_request` de colaboradores externos.

---

**La caché de NuGet nunca tiene aciertos**
Si la clave de caché cambia en cada ejecución, comprueba si algún archivo `.csproj` se está modificando durante el build (por ejemplo, por un generador de código). Usa `restore-keys` como fallback para conseguir un acierto parcial de caché incluso cuando falla la clave principal.

---

**El despliegue se ejecuta aunque los tests fallen**
Usa siempre `needs: build-and-test` en tu job de despliegue. Sin eso, los jobs se ejecutan en paralelo y un test fallido no detendrá un despliegue. Añade `if: success()` para mayor seguridad.

---

**`azure/webapps-deploy` falla con 403**
El publish profile puede haber caducado o ser del slot equivocado. Descárgalo de nuevo desde el portal de Azure y actualiza el secret. Verifica también que el `app-name` coincida exactamente — distingue mayúsculas y minúsculas.

---

## Buenas prácticas

- **Nunca te saltes los tests en CI.** Si los tests son lentos, arréglalos — no los deshabilites.
- **Fija las versiones de las actions con un SHA completo** en workflows críticos para la seguridad. `actions/checkout@v4` es cómodo; `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683` es más seguro.
- **Usa environments con revisores obligatorios** para los despliegues a producción. Una puerta de aprobación manual evita accidentes.
- **Etiqueta las imágenes Docker con el SHA de git**, no solo con `latest`. `latest` es un objetivo móvil que complica los rollbacks.
- **Mantén los secrets al mínimo.** Cada secret debe tener los permisos mínimos necesarios. Rótalos con regularidad.
- **Añade un badge de estado a tu README.** Transmite profesionalidad y muestra el estado actual del build de un vistazo.
- **Usa concurrency groups** para cancelar ejecuciones en curso cuando llega un nuevo push a la misma rama:

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

---

## Conclusión

Un pipeline de CI/CD es una de las inversiones con mayor retorno que puedes hacer en un proyecto .NET. La primera vez que detecta un build roto antes de que llegue a producción, o te salva de un despliegue manual fallido un viernes a las seis de la tarde, ya se ha pagado solo.

El workflow de este artículo te da todo lo que necesitas para un proyecto real: builds rápidos con caché de NuGet, resultados de tests con cobertura, imágenes Docker etiquetadas por commit SHA y un despliegue a Azure con puerta de aprobación manual.

Empieza solo con el job de build y test. Añade Docker y el despliegue cuando eso sea estable. La complejidad siempre se puede añadir después — lo que importa desde el primer día es el hábito de tener siempre un CI en ejecución.

En el próximo artículo de esta serie veremos en profundidad el despliegue de aplicaciones .NET en Azure — App Service, Container Apps, managed identity y Application Insights para monitorización en producción.

---
