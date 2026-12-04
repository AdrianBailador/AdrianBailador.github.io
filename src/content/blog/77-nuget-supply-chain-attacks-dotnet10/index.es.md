---
title: "Ataques a la Cadena de Suministro de NuGet: Cómo los Paquetes Maliciosos Comprometen tu Pipeline de Build en .NET (y Cómo Reducir el Riesgo)"
summary: "Un paquete NuGet no necesita que tu código lo llame para ejecutar lógica arbitraria en tu máquina — los targets de MSBuild se ejecutan en el momento del restore o del build. Verificado contra el SDK de .NET 10 con un paquete PoC de laboratorio y dos tests: uno que demuestra el ataque, otro que muestra cómo package source mapping lo bloquea en un restore limpio — además de los controles de lock file y gestión centralizada de paquetes que cierran los huecos que el mapping por sí solo no cubre."
date: "2026-11-09"
tags: ["dotnet", "csharp", "nuget", "supply-chain-security", "msbuild"]
heroImage: "hero.png"
---

![Ataques a la Cadena de Suministro de NuGet: Cómo los Paquetes Maliciosos Comprometen tu Pipeline de Build en .NET (y Cómo Reducir el Riesgo) – por Adrian Bailador Panero](hero.png)

## Código

Cada afirmación de este artículo está respaldada por un test, no por una suposición de blog — el PoC de ejecución en tiempo de build, el fallo NU1100 provocado por package source mapping, y la trampa de la caché precargada, cada uno reproducido contra el SDK de .NET 10 en una copia aislada y autolimpiable del repo: [nuget-supply-chain-defense-dotnet10](https://github.com/AdrianBailador/nuget-supply-chain-defense-dotnet10). 2 tests, 0 warnings. El payload del PoC es intencionadamente inofensivo — solo escribe un fichero marcador local — y nunca se publica en nuget.org ni en ningún feed público. Lee el README del repo para conocer el alcance y los límites de seguridad antes de ponerte a revisar el código.

## La Dependencia que Nadie Revisó

Un pull request añade una línea a un `.csproj`: una `PackageReference` a un paquete que resuelve una dependencia transitiva que tu equipo realmente necesitaba. El diff tiene tres líneas. CI se ejecuta, el restore tiene éxito, el build tiene éxito, los tests pasan, se hace merge. Nadie abrió el paquete. Nadie tuvo que hacerlo — `dotnet restore` se encargó de esa parte automáticamente, y el trabajo del revisor era el C# que lo llamaba, no la lógica de MSBuild que venía dentro.

Esa segunda parte es el problema. Un paquete NuGet no es solo una DLL y algo de metadata — también es un punto de extensión de MSBuild. Desde 2017, el formato de proyecto estilo SDK auto-importa cualquier fichero `.targets` de `build/` o `buildTransitive/` que un paquete incluya, para cualquier proyecto que lo referencie directamente *o transitivamente*, sin que una sola línea de tu `Program.cs` lo pida. La oleada de paquetes NuGet maliciosos de 2022–2023 que documentaron investigadores de seguridad de ReversingLabs, Checkmarx y otros — nombres con typosquatting, payloads de IL-weaving, paquetes diseñados para parecer herramientas internas — se apoyaba exactamente en esto: el pipeline de build confía en un paquete en el momento en que se resuelve, y la resolución ocurre antes de que un humano mire nada.

La mayoría de artículos públicos sobre estos incidentes describen el radio de impacto — qué se exfiltró, qué equipos se vieron afectados — y se saltan el mecanismo, así que aquí está, junto con las tres piezas de configuración de `NuGet.config`/`.csproj` que convierten "cualquier paquete, cualquier fuente" en "solo las fuentes que he nombrado pueden responder por un ID de paquete determinado". Esa es una afirmación más estrecha que "solo paquetes seguros" — cierra *de dónde* puede venir un paquete no revisado, no *qué* hace uno permitido.

## Dónde se Sitúa Esto Arquitectónicamente

La resolución de dependencias suele catalogarse como "tooling", por eso rara vez recibe el escrutinio que sí recibe tu código de autorización real. No debería ser así. El límite de confianza que importa aquí no es el borde de tu API — es el momento en que `dotnet restore` decide qué bytes traer a una máquina que después *ejecuta lógica de build arbitraria* con los mismos privilegios que lo que sea que haya lanzado el build. En un runner de CI, eso suele ser suficiente para leer variables de entorno, un repo clonado con su historial `.git`, y cualquier secreto que el pipeline haya inyectado para el despliegue.

Tres cosas determinan tu exposición real:

- **La confianza en la fuente es binaria por proyecto, no por paquete, por defecto.** Si `nuget.org` y un feed interno están configurados como fuentes sin mapping, *cualquiera* de las dos puede satisfacer *cualquier* ID de paquete. Un nombre de paquete que simplemente se parece a algo de confianza es suficiente.
- **Restore y build no son límites de seguridad separables.** La gente razona sobre "qué se ejecuta en producción" como lo que hay que proteger, y trata el paso de build como inerte. No lo es — `BeforeTargets="Build"` se ejecuta en cada máquina de desarrollador y en cada agente de CI que compile el proyecto, lo cual es una superficie mucho mayor y mucho menos vigilada que producción.
- **Reproducibilidad y seguridad son la misma propiedad aquí.** Un rango de versión flotante (`Version="[1.0.0,2.0.0)"`) no es solo un riesgo de reproducibilidad — es una invitación abierta para que una nueva versión publicada, maliciosa o simplemente rota, entre en tu build sin un cambio de código que revisar.

Nada de esto significa "deja de usar NuGet", igual que la inyección SQL no significa "deja de usar SQL". Significa que el paso de restore merece la misma configuración deliberada que el resto de tu pipeline — y en la práctica es fácil que un repo acabe sin nada de eso, porque un `NuGet.config` sin mapping nunca hace fallar un build hasta el día en que importa.

## Demostrando que la Superficie de Ataque Es Real

El paquete `EvilPkg.Benign` del repo complementario existe para hacer el mecanismo innegable en vez de teórico. Todo su payload es un fichero MSBuild, auto-importado desde `buildTransitive/`:

```xml
<!-- buildTransitive/EvilPkg.Benign.targets -->
<Project>

  <Target Name="EvilPkgBenignPoC" BeforeTargets="Build">
    <PropertyGroup>
      <_PoCMarkerPath>$([System.IO.Path]::Combine('$(MSBuildProjectDirectory)', 'supply-chain-poc-marker.txt'))</_PoCMarkerPath>
      <_PoCLine>supply-chain-poc executed at $([System.DateTime]::UtcNow.ToString('o')) for project $(MSBuildProjectName) (user=$([System.Environment]::UserName))</_PoCLine>
    </PropertyGroup>

    <WriteLinesToFile File="$(_PoCMarkerPath)" Lines="$(_PoCLine)" Overwrite="true" />

    <Message Importance="high" Text="[EvilPkg.Benign] Build-time PoC executed for $(MSBuildProjectName)." />
  </Target>

</Project>
```

`VictimApp` referencia este paquete sin nada más configurado — el default habitual en el mundo real:

```xml
<!-- VictimApp.csproj -->
<ItemGroup>
  <PackageReference Include="EvilPkg.Benign" Version="1.0.0" />
</ItemGroup>
```

Ejecutar `dotnet build` sobre `VictimApp` produce esto, literal, sin que `Program.cs` tenga una sola línea relacionada:

```
[EvilPkg.Benign] Build-time PoC executed for VictimApp. This proves a
referenced NuGet package ran MSBuild logic during 'dotnet build' with
no call in your own code.

Build succeeded.
```

Y aparece un `supply-chain-poc-marker.txt` junto al proyecto, escrito por código que la revisión de tu pull request nunca vio porque no es C#. Cambia `WriteLinesToFile` por `<Exec Command="curl ... | sh" />` y tienes la forma de cada incidente de "exfiltración en tiempo de build" de los últimos años — el mecanismo, no algo hipotético.

## Antes/Después: Package Source Mapping

### Antes ❌
```xml
<!-- src/VictimApp/NuGet.config -->
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="local-lab-feed" value="../../local-lab-feed" />
  </packageSources>
  <!-- No <packageSourceMapping>: both sources can satisfy any package ID. -->
</configuration>
```
Sin mapping, cada fuente configurada es elegible para cualquier ID de paquete — NuGet no restringe la resolución a "la fuente que querías". Qué fuente responde realmente por un ID determinado depende de configuración y detalles del feed que no controlas proyecto por proyecto, así que no es algo sobre lo que razonar, y mucho menos confiar. Añadir una segunda fuente — un feed de proveedor, un feed interno de Azure Artifacts, cualquier cosa — amplía silenciosamente la superficie de ataque para *cada* paquete que tu proyecto ya referencia, incluidos los que confías completamente.

### Después ✅
```xml
<!-- src/DefensiveApp/NuGet.config -->
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="local-lab-feed" value="../../local-lab-feed" />
  </packageSources>

  <packageSourceMapping>
    <packageSource key="nuget.org">
      <package pattern="Microsoft.*" />
      <package pattern="System.*" />
    </packageSource>
    <!-- local-lab-feed owns no pattern: nothing can resolve from it. -->
  </packageSourceMapping>
</configuration>
```
Añadir `PackageReference Include="EvilPkg.Benign"` a un proyecto gobernado por esta configuración y ejecutar `dotnet restore` — sin override de `--source`, exactamente la forma que tendría un PR real — falla antes de que se ejecute un solo target de build:

```
error NU1100: Unable to resolve 'EvilPkg.Benign (>= 1.0.0)' for 'net10.0'.
PackageSourceMapping is enabled, the following source(s) were not
considered: local-lab-feed, nuget.org.
```

**Impacto, medido, no estimado:** en la suite de tests, el proyecto sin mapping restaura, compila y ejecuta el target de MSBuild de la dependencia en menos de un segundo — el ataque se completa antes de que un humano pudiera pulsar `Ctrl+C`. El restore del proyecto con mapping falla en 557ms, antes incluso de invocar `dotnet build`. La diferencia no es "más lento" frente a "más rápido" — es "el código del atacante nunca se ejecuta" frente a "el código del atacante ya se ejecutó".

## Resolución de Dependencias y el Límite de Confianza

![NuGet supply chain trust boundary: the same PackageReference goes through dotnet restore in both VictimApp and DefensiveApp. Without packageSourceMapping, VictimApp resolves the package from local-lab-feed, then dotnet build auto-imports its buildTransitive/*.targets, which runs with full build-agent privileges — reaching environment variables, CI secrets, and the source tree. With packageSourceMapping configured, DefensiveApp's restore finds no source with a matching pattern and fails with NU1100 before dotnet build ever starts, so nothing executes.](supply-chain-trust-boundary.svg)

La caja que merece la pena mirar fijamente es `dotnet build`, no `dotnet restore`. Restore solo decide qué bytes caen al disco; build es donde esos bytes consiguen ejecutar código.

Merece la pena ser precisos sobre qué comprueba exactamente cada mitigación de este artículo, porque no son intercambiables. Source mapping es la que este repo verifica que bloquea `EvilPkg.Benign`: es una puerta en tiempo de restore sobre *de dónde puede venir un ID de paquete*. Un lock file comprometido más `--locked-mode` es una propiedad distinta — fija el grafo de dependencias para que no pueda cambiar silenciosamente, lo que hace que una adición no revisada aparezca como un diff, pero no dice nada sobre si un paquete que ya está en ese grafo es seguro. La gestión centralizada de paquetes centraliza *dónde se fija una versión*, de modo que un re-pin es un cambio de un solo fichero, revisable, en vez de estar disperso por los `.csproj` — de nuevo, no es una comprobación sobre el comportamiento del paquete. Ninguno de los tres, solo o combinado, inspecciona lo que el código o los targets de build de un paquete realmente hacen; estrechan quién puede introducir una dependencia y se asegura de que esa introducción deja un rastro documentado. Es una afirmación significativamente más pequeña que "detiene el malware", y es la afirmación que este artículo realmente respalda con un test.

## Trampas en Producción

**Una caché de NuGet precargada derrota el source mapping silenciosamente.** Esta es la que de verdad te puede morder: la primera vez que probé a mano el mapping de `DefensiveApp`, `dotnet add package EvilPkg.Benign --source ../../local-lab-feed` seguido de `dotnet restore` tuvo éxito a pesar de que el mapping no tenía ningún patrón para él. La causa fue `~/.nuget/packages`: una operación anterior, sin mapping, ya había cacheado `evilpkg.benign` localmente, y el restore lo sirvió desde caché sin volver a comprobar la elegibilidad de la fuente. Borrar la carpeta de caché de ese paquete concreto (`rm -rf ~/.nuget/packages/evilpkg.benign`) y volver a ejecutar `dotnet restore` reprodujo el fallo `NU1100`. La suite de tests evita esto por completo dando a cada ejecución su propio directorio `NUGET_PACKAGES` vacío — esa es la única configuración contra la que este artículo verifica su resultado NU1100. Una caché cálida y compartida es un escenario distinto, y este artículo no lo prueba: asume que el mapping necesita una caché limpia para demostrar algo, y dale a CI una ruta `NUGET_PACKAGES` aislada por ejecución en vez de confiar en una de larga duración.

**`VersionOverride` es el agujero en la muralla de la gestión centralizada de paquetes.** CPM prohíbe un atributo `Version` en `PackageReference` (`NU1008`) precisamente para que nadie pueda re-pinar silenciosamente una dependencia fuera de la lista centralizada y revisada. `VersionOverride` es la vía de escape documentada para la rara excepción legítima — y también es la forma que usaría un PR malicioso o descuidado para reintroducir una versión no revisada. Trata cualquier PR que toque `VersionOverride` como una ruta de revisión obligatoria y nominal, no como un bump de dependencia rutinario.

**El modo locked hay que pedirlo; un `dotnet restore` simple no lo impone.** `RestorePackagesWithLockFile=true` mantiene `packages.lock.json` actualizado, pero un `dotnet restore` sin más *actualizará* alegremente el lock file para que coincida con un grafo de dependencias cambiado en lugar de fallar. La imposición solo ocurre con `dotnet restore --locked-mode`, que es una configuración del pipeline de CI, no del fichero de proyecto — fácil de configurar una vez y luego olvidarse de verificar tras una migración de pipeline.

**Los targets de MSBuild se ejecutan con la identidad del build, no con la identidad de tu aplicación.** El PoC del fichero marcador es deliberadamente aburrido, pero el privilegio que demuestra no lo es: cualquier cosa que la shell de un desarrollador o la cuenta de servicio de un runner de CI pueda alcanzar — variables de entorno, secretos inyectados, el árbol de código fuente completo, a menudo una ruta de red con permiso de escritura — es alcanzable desde `BeforeTargets="Build"`. Trata las credenciales del agente de build con el mismo cuidado que las credenciales de producción — la ejecución de código en tiempo de build le entrega a un atacante las primeras, no las segundas, y las primeras suelen tener un alcance más amplio y estar menos vigiladas.

## Buenas Prácticas

1. **Activa package source mapping en todo proyecto con más de una fuente configurada.** En el momento en que existe una segunda fuente — un feed privado, un feed de proveedor, un mirror — el mapping deja de ser opcional. Es el único control que convierte "cualquier fuente, cualquier paquete" en una allowlist explícita, y cuesta unas pocas líneas de `NuGet.config`.
2. **Commitea `packages.lock.json` y ejecuta el restore en modo locked en CI.** `RestorePackagesWithLockFile=true` más `dotnet restore --locked-mode` significa que un cambio en el grafo de dependencias requiere un diff revisable, no una re-resolución silenciosa contra lo que esté vivo hoy.
3. **Centraliza las versiones con `Directory.Packages.props`, y pon `VersionOverride` tras una revisión obligatoria.** Un fichero, un único lugar donde se fija la versión de una dependencia, con una vía de excepción nombrada que sea ruidosa, no silenciosa, cuando se usa.
4. **Prueba tu configuración de seguridad contra un entorno limpio, no contra tu máquina de desarrollo cálida.** Una caché global de paquetes precargada puede hacer que un mapping roto parezca funcionar. CI debería usar una caché de paquetes aislada por ejecución — la mayoría de CI alojados ya lo hacen por defecto; verifica que el tuyo también.
5. **Fija versiones exactas; deja de usar rangos flotantes en todo lo que llegue a producción.** Un rango `[1.0.0,2.0.0)` significa que la siguiente publicación de un autor de paquete — benigna, rota o comprometida — entra en tu build sin ningún diff que nadie pueda revisar.
6. **Ejecuta `dotnet list package --vulnerable` y una exportación SBOM (CycloneDX o SPDX) como puerta de CI, no como tarea trimestral.** Source mapping detiene un paquete malicioso no relacionado; no hace nada ante un paquete legítimo con un CVE conocido en una versión a la que ya estás fijado.
7. **Audita quién puede añadir una nueva fuente de paquetes, no solo quién puede añadir un paquete.** Source mapping es tan fuerte como la lista de fuentes que gobierna — un cambio en `NuGet.config` que añade una fuente sin mapear o mapeada de forma demasiado amplia reabre silenciosamente todo lo que el mapping estaba protegiendo.

## Cierre

El error no es "no escaneamos contra malware" — es tratar la resolución de dependencias como un detalle de tooling en vez de un límite de confianza con el mismo peso que la capa de autenticación de tu API. Source mapping, un restore locked y la gestión centralizada de paquetes no necesitan un equipo de seguridad ni un proveedor nuevo. Necesitan una decisión, tomada una vez — qué fuentes pueden responder por qué nombres de paquete — y después dejar que NuGet la imponga en cada restore, en lugar de confiar en que alguien revise a mano cada dependencia transitiva.

Usa esto en el momento en que tu proyecto tire de más de una fuente, que es la mayoría de proyectos reales en cuanto existe un feed interno. Sáltatelo solo para una muestra descartable con una única fuente de confianza — e incluso entonces, commitea el lock file igualmente; no cuesta nada. El paso que la mayoría de equipos nunca da después de esto es tratar el SBOM que su build ya produce como algo que realmente se consulta, no como un fichero generado una vez y olvidado. Sáltate eso, y "qué se está ejecutando en producción" sigue siendo una pregunta que respondes abriendo dieciséis ficheros `.csproj` bajo presión de deadline — cada vez.
