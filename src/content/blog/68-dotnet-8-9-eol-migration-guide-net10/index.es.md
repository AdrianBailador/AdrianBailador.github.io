---
title: "Actualizar a .NET 10: los breaking changes que no aparecen en tiempo de compilación"
summary: ".NET 8 y .NET 9 dejan de recibir parches de seguridad el 10 de noviembre de 2026 — la misma fecha, a pesar de que uno es LTS y el otro STS. Subir el TargetFramework lleva cinco segundos. Averiguar qué ha cambiado por debajo lleva más: la traducción de consultas de EF Core, si un BackgroundService que falla bloquea el arranque de todos los demás, y cómo SQLite reinterpreta un DateTimeOffset que nunca ha visto antes. Ejecuté yo mismo cada punto de esta lista, en ambos SDKs en paralelo, antes de escribir una sola línea de esto."
date: "2026-08-14"
tags: ["dotnet", "dotnet10", "aspnetcore", "efcore", "migration", "csharp", "breaking-changes"]
heroImage: "dotnet10-migration.png"
---

![Actualizar a .NET 10: los breaking changes que no aparecen en tiempo de compilación – por Adrian Bailador Panero](dotnet10-migration.png)

Tanto .NET 8 como .NET 9 llegan a su fin de soporte el **10 de noviembre de 2026**, lo que es una coincidencia algo curiosa dado que .NET 8 es LTS (36 meses desde su lanzamiento en noviembre de 2023) y .NET 9 es solo STS, incluso con esa ventana ampliada a 24 meses en lugar de los 18 habituales. Después de esa fecha, Microsoft deja de publicar parches de seguridad para cualquiera de los dos: las aplicaciones no dejan de funcionar, simplemente dejan de ser silenciosamente el problema de nadie que haya que arreglar.

Así que si todavía estás en 8 o en 9, eso son menos de tres meses. La parte de actualizar no es nada: subir `TargetFramework` a `net10.0`, `dotnet restore`, listo en treinta segundos. Lo que realmente requiere trabajo es todo lo que cambia por debajo sin que se mueva una sola línea de tu propio código: cómo traduce EF Core una consulta `.Contains()`, si un `BackgroundService` que falla al arrancar se lleva por delante a todos los demás servicios hospedados, cómo analiza `Microsoft.Data.Sqlite` un `DateTimeOffset` que nunca ha visto antes. Revisé la documentación de breaking changes de Microsoft para .NET 10, ASP.NET Core 10 y EF Core 10 y, en lugar de fiarme simplemente del changelog, ejecuté cada punto yo mismo en ambos SDKs.

Cada statement SQL, valor `DateTimeOffset` y línea de log de arranque que aparece a continuación salió de ahí: el mismo proyecto de ASP.NET Core + EF Core, ejecutado una vez en el SDK de .NET 9 y otra en .NET 10. El proyecto en sí, con sus migraciones y todo, es un repositorio complementario si quieres trastear con él: [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).

La mayor parte de la lista más amplia de breaking changes de .NET 10 te la puedes saltar. O bien es genuinamente oscura (cargas no fallables de Arm64 SVE, el parseo de `DirectoryControl` de LDAP) o es una obsolescencia incompatible con el origen que el compilador señala directamente: `WebHostBuilder`, `IWebHost` y `WebHost` ya están obsoletos, no que nadie haya escrito `Program.cs` así desde que salió el minimal hosting, y `IActionContextAccessor` también. Si tu proyecto ya compila sin warnings en .NET 9, la mayor parte de esto simplemente no te va a afectar. Lo que sigue es lo que no se anuncia en tiempo de compilación.

## EF Core 10

Empecemos con `Contains()`. Una consulta como `context.Blogs.Where(b => ids.Contains(b.Id))` se traducía, en EF 9, a un único parámetro de array JSON pasado a través de `OPENJSON`. En EF 10 se convierte en varios parámetros escalares por defecto:

```csharp
// EF 9: un único parámetro JSON
// WHERE [b].[Id] IN (SELECT [value] FROM OPENJSON(@__ids_0))

// EF 10: varios parámetros escalares, misma consulta, sin cambio de código
// WHERE [b].[Id] IN (@ids1, @ids2, @ids3)
```

Funcionalmente idéntico, pero el texto SQL no lo es, y la caché de planes de SQL Server se indexa por el texto exacto. Eso significa que cualquier plan cacheado para esta consulta se queda obsoleto en el momento del despliegue y se recompila en el siguiente uso; para la mayoría de cargas de trabajo eso es un coste puntual, invisible más allá de la primera petición. Si la consulta se ejecuta constantemente bajo carga, o los tamaños de la colección varían lo suficiente como para que estuvieras contando con las características de reutilización de plan de la traducción anterior, merece la pena vigilarlo en lugar de asumir que no pasa nada. Vuelve a probar si dependías de la antigua traducción `OPENJSON` por alguna razón. En SQLite el mismo cambio aparece como `json_each(@__ids_0)` convirtiéndose en `IN (@ids1, @ids2)`. Ejecuté la misma consulta LINQ contra la misma base de datos SQLite en ambas versiones de EF Core en el repositorio complementario, y [EFCORE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/EFCORE.md#contains) tiene ambas salidas pegadas directamente desde la terminal. Si una consulta concreta empeora, puedes fijar el comportamiento antiguo:

```csharp
optionsBuilder.UseSqlServer(connectionString,
    o => o.UseParameterizedCollectionMode(ParameterTranslationMode.Parameter));
```

Los nombres de parámetros cambiaron de forma por la misma razón subyacente. `@__city_0` es ahora simplemente `@city`. Inofensivo para la base de datos en sí, pero romperá cualquier cosa que haga snapshot-testing del SQL generado, o un interceptor que analice `DbCommand.CommandText` buscando un nombre concreto.

`ExecuteUpdateAsync` tampoco acepta ya un árbol de expresión. Si tu código construía el argumento de column-setters con `Expression.Lambda<Func<...>>` para hacer condicionales las llamadas a `SetProperty`, eso deja de compilar ahora; el parámetro es un `Func<...>` plano, lo cual honestamente es más fácil de escribir de todos modos. Ni siquiera necesitas el caso de expresión dinámica para ver la diferencia. Mete un `if` suelto dentro de una lambda de `ExecuteUpdateAsync` en EF Core 9 y falla directamente:

```
error CS1643: Not all code paths return a value in lambda expression of type
'Func<SetPropertyCalls<Blog>, SetPropertyCalls<Blog>>'
```

El tipo del parámetro es un árbol de expresión de verdad, y los árboles de expresión de C# no pueden contener un `if`, punto. El mismo código compila limpio en EF Core 10, donde el parámetro es un delegado real:

```csharp
// EF 10 — setters condicionales, sin acrobacias de árbol de expresión
await context.Blogs.ExecuteUpdateAsync(s =>
{
    s.SetProperty(b => b.Views, 8);
    if (nameChanged)
        s.SetProperty(b => b.Name, "foo");
});
```

Los nombres de columna de los tipos complejos también se volvieron más seguros, otra forma de decir que tu próxima migración puede no estar vacía. EF 10 hace únicos los nombres de columna de tipos complejos que antes colisionaban, y las propiedades de tipos complejos anidados ahora usan la ruta completa en el nombre de columna (`Complex_NestedComplex_Property` en lugar de simplemente `NestedComplex_Property`). Si usas tipos owned o complex, ejecuta `dotnet ef migrations add` tras actualizar y lee realmente el diff antes de aplicarlo. Puede renombrar columnas que nadie pidió.

Uno más que es fácil pasar por alto porque solo aparece en la terminal, no en el código: `dotnet-ef` ahora requiere `--framework` en cualquier proyecto que multi-targetee (`<TargetFrameworks>`, en plural, en lugar de `<TargetFramework>`). Si estás a caballo entre `net9.0` y `net10.0` durante la propia migración, que es justo cuando querrías seguir ejecutando migraciones, cada comando `dotnet ef` necesita `--framework net10.0` añadido, o simplemente se niega con "the project targets multiple frameworks".

El primero que yo comprobaría es `Microsoft.Data.Sqlite`. Microsoft lo marca como impacto Alto, no Bajo, y con razón: `GetDateTimeOffset` sobre un timestamp sin offset ahora asume UTC en lugar de la zona horaria local de la máquina, escribir un `DateTimeOffset` en una columna `REAL` ahora convierte a UTC antes de escribir, y `GetDateTime` sobre un timestamp que *sí* lleva offset ahora vuelve como `DateTimeKind.Utc` en lugar de `DateTimeKind.Local`. Que esto te afecte de verdad depende de cómo se escribieron esos valores y dónde se vuelven a leer. Una app de un solo servidor que siempre ha escrito y leído timestamps sin offset bajo la zona horaria de la misma máquina se mantiene internamente consistente en ambos casos; no hay nada que reinterpretar si el escritor y el lector siempre estuvieron de acuerdo. El riesgo real son filas escritas bajo una suposición y leídas bajo la otra: datos históricos de antes de la actualización, o una flota de máquinas en distintas zonas horarias que antes resolvían "local" cada una de forma distinta. Ese es el caso que merece la pena ir a buscar, no asumir.

No quise dar esto por hecho, así que lo comprobé directamente. Escribí la misma cadena de timestamp sin offset en el mismo archivo de base de datos SQLite, la leí una vez en .NET 9 y otra en .NET 10; misma fila, mismo archivo, solo cambió el SDK. En .NET 9 volvió como `+01:00`, el offset local de mi máquina en ese momento exacto. En .NET 10, `+00:00`. [SQLITE.md](https://github.com/AdrianBailador/DotNet10MigrationChecklist/blob/main/SQLITE.md) tiene el recorrido completo si quieres reproducirlo tú mismo. Mientras auditas qué hay realmente en tu base de datos, hay una vía de escape temporal:

```csharp
AppContext.SetSwitch("Microsoft.Data.Sqlite.Pre10TimeZoneHandling", isEnabled: true);
```

## ASP.NET Core 10

El mismo patrón que en EF Core: la mayoría es una obsolescencia limpia que el compilador te señalará (`WithOpenApi`, la compilación en runtime de Razor, el paquete `Microsoft.Extensions.ApiDescription.Client`), excepto una cosa que cambia el comportamiento en tiempo de ejecución sin ninguna señal en tiempo de compilación. Las redirecciones de login de cookies ahora están deshabilitadas para endpoints de API conocidos. Mezcla autenticación de cookies con endpoints de minimal API en la misma app y ASP.NET Core 9 redirigía una llamada no autenticada a una página de login, que casi nunca es lo que realmente quieres de algo que devuelve JSON. .NET 10 devuelve 401 en su lugar. Un comportamiento correcto, genuinamente, pero si algo downstream (un frontend, un test) dependía silenciosamente de esa redirección, simplemente aparece como un código de estado distinto sin nada que lance una excepción para avisarte.

## BackgroundService y configuración

Dos más que caen en el mismo saco: nada que compile mal, nada que falle en el build, solo comportamiento distinto en tiempo de ejecución una vez que la app ya está viva. `BackgroundService` ahora ejecuta todo `ExecuteAsync` en un hilo de fondo, cosa que antes no hacía. La porción síncrona (todo antes del primer `await`) se ejecutaba en el hilo principal como parte del arranque del host y bloqueaba el arranque de todos los demás `IHostedService` hasta que retornaba. Nadie se dio cuenta la mayoría de las veces porque esa porción suele ser dos asignaciones de campos. Pero si un servicio hace algo lento, o lanza una excepción, antes de su primer `await`, cualquier cosa registrada después simplemente se queda esperando. O nunca llega a arrancar.

Comprobé esto correctamente: registré dos hosted services, hice que el primero lanzara una excepción síncrona antes de cualquier `await`. En .NET 9, el `ExecuteAsync` del segundo servicio nunca se ejecuta; el host falla antes de que le toque el turno. El mismo código en .NET 10, y el segundo servicio arranca y registra logs como si nada hubiera pasado, porque ahora todo el cuerpo del método se ejecuta en un hilo de fondo desde el principio y el throw síncrono del primero ya no lo bloquea. El host sigue deteniéndose poco después en ambos casos (`BackgroundServiceExceptionBehavior.StopHost` sigue siendo el valor por defecto), pero ahora los demás servicios tienen una oportunidad justa de arrancar primero, en lugar de nunca tenerla.

Vale la pena un grep aparte: los valores null ahora se preservan en la configuración. El código que comprueba `IConfiguration["Key"] is null` para distinguir "no presente" de "explícitamente establecido a null" en un archivo JSON obtiene ahora una distinción real en lugar de que ambos casos colapsen en lo mismo. Revisa cualquier cosa que lea `appsettings.json` si alguna clave de configuración es legítimamente anulable.

## SDK y CI

Un `PackageReference` sin versión ahora lanza `NU1015` en lugar de resolverse silenciosamente a lo que sea que flote, así que un `<PackageReference Include="SomePackage" />` desnudo que dependía silenciosamente de una central package management que en realidad nunca cableaste fallará el restore directamente ahora, en lugar de elegir una versión y esperar lo mejor. Las fuentes de auditoría de NuGet también dejan de permitir HTTP inseguro por defecto, así que si tu CI descarga de un feed interno por HTTP plano, `dotnet restore` falla específicamente ahí, y durante un rato parece un problema de red intermitente antes de que te des cuenta de que es la URL del feed.

## Orden de migración

1. Sube `TargetFramework` a `net10.0` en una rama, restaura, y lee cada warning. La mayor parte de la lista de "simplemente funciona" se convierte en un warning del compilador que señala exactamente la solución.
2. Ejecuta `dotnet ef migrations add CheckNet10` en cualquier cosa que use tipos complex u owned, y lee el diff antes de aplicarlo; si el proyecto todavía multi-targetea `net9.0` y `net10.0` mientras estás a mitad de migración, añade `--framework net10.0` o el comando simplemente se niega a ejecutarse.
3. Haz grep de `Microsoft.Data.Sqlite` junto a `DateTimeOffset` o `DateTime` si tocas SQLite en algún sitio. Es el único punto de esta lista que puede mover datos por debajo de ti en silencio.
4. Despliega a staging y observa cómo se comportan tus consultas basadas en `Contains()` más concurridas bajo carga; ahí es donde aparecería la recompilación de la caché de planes, y para la mayoría de cargas de trabajo es un coste puntual, no una regresión sostenida, pero "la mayoría de cargas de trabajo" no es "la tuya" hasta que lo hayas comprobado realmente.
5. Si mezclas autenticación de cookies y endpoints de API en la misma app, haz a mano una petición no autenticada a una ruta de API y confirma que obtienes un 401, no una redirección.

Nada de esto es exótico. Es simplemente la brecha entre "la app compila" y "la app se comporta como lo hacía en .NET 9", y tres meses son de sobra para cerrar esa brecha correctamente, siempre que la busques ya en lugar de la semana antes del 10 de noviembre.

## Código

Proyecto completo y ejecutable, migraciones incluidas, con cada statement SQL y línea de log de este artículo capturados directamente de un `dotnet run` real en ambos SDKs: [DotNet10MigrationChecklist](https://github.com/AdrianBailador/DotNet10MigrationChecklist).
