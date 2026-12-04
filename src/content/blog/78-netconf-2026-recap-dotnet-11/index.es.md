---
title: "Resumen de .NET Conf 2026: .NET 11 llega a GA con Runtime Async, Union Types y un SDK pensado para IA"
summary: ".NET Conf 2026 lanzó .NET 11 como versión Standard Term Support el 10 de noviembre. Este es el resumen con ojo de arquitecto de lo que realmente cambió desde las previews — Runtime Async sale de preview, los union types de C# 15 llegan a GA, y por qué la fecha de fin de soporte de .NET 8/9 importa más que cualquier función nueva."
date: "2026-11-18"
tags: ["dotnet", "dotnet-11", "csharp-15", "netconf", "aspnet-core"]
heroImage: "hero.png"
---

![Resumen de .NET Conf 2026: .NET 11 llega a GA con Runtime Async, Union Types y un SDK pensado para IA – por Adrian Bailador Panero](hero.png)

.NET Conf 2026 se celebró del 10 al 12 de noviembre, y el keynote — Scott Hanselman y Damian Edwards — hizo lo de siempre: treinta minutos de "esto es lo que ha salido" envueltos en noventa minutos de "así encajan Copilot y los agentes en tu flujo de trabajo ahora". Si prefieres ver una versión condensada en lugar de los tres días completos, [este resumen de 26 minutos](https://youtu.be/QJC5CXtVIZ0) cubre .NET 11, C# 15 y el tooling del lado de Aspire sin el relleno habitual del keynote.

Vi las sesiones que de verdad importan para trabajo en producción — no las orientadas a demos — y contrasté cada afirmación de este artículo con la [página oficial "What's new in .NET 11" de Microsoft](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) y el [anuncio de GA](https://devblogs.microsoft.com/dotnet/?p=61205), porque el enfoque de una charla de conferencia y la realidad de lo que realmente se ha enviado no siempre coinciden. Esto no es una lista de funciones. Es lo que cambió desde las previews, lo que todavía está a medio cocinar, y lo que debería mover de verdad tu calendario de actualización.

## El dato que importa más que cualquier función

.NET 8 y .NET 9 llegaron a su fin de soporte el 10 de noviembre de 2026 — el mismo día en que se lanzó .NET 11. Si tienes alguno de los dos en producción, esta conferencia no era opcional; era una fecha límite. .NET 11 es una versión **Standard Term Support (STS)**: dos años de soporte, la misma calidad de servicio que una LTS, pero con menos recorrido. .NET 10 sigue siendo la opción LTS si quieres tres años y prefieres saltarte una versión.

Esa es la decisión real: actualizar de nuevo en dos años siguiendo el camino STS, o quedarte en .NET 10 LTS y saltarte .NET 11 directamente. Todo lo que viene a continuación es lo que determina cuál tiene sentido para ti.

## C# 15 es definitivo — y la diferencia entre preview y GA importa

[Ya cubrí los union types y las jerarquías cerradas de C# 15 en detalle en julio](/blog/64-csharp-15-union-types-closed-hierarchies), cuando todavía estaban en preview y el diseño se discutía en GitHub en tiempo real. Pues han salido. C# 15 es ahora la versión de lenguaje por defecto para cualquier proyecto que apunte a `net11.0`, y las dos funciones estrella — union types con comprobación de exhaustividad, y jerarquías cerradas restringidas al ensamblado que las declara — han llegado exactamente como estaban diseñadas, junto con argumentos en expresiones de colección, indexadores de extensión y `break`/`continue` con etiqueta.

Hay algo que cambió entre preview y GA y que es fácil pasar por alto: **la seguridad de memoria se quedó en preview**. Si en algún resumen lees "C# 15 incluye seguridad de memoria", eso es aspiracional, no real — la propia página de GA de Microsoft la sigue listando como trabajo en preview. No escribas documentación de migración contando con ella todavía.

Lo otro que merece la pena señalar para los equipos que ya adoptaron la preview: `System.Text.Json` ahora serializa de forma nativa los unions de C# y F#, y el model binding de ASP.NET Core entiende los union types en los cuerpos de petición/respuesta. Si durante la preview te montaste un `JsonConverter` a mano para tus union types, eso ya es código muerto — quítalo antes de que alguien "arregle" un bug en él dentro de seis meses.

## Runtime Async deja de ser un feature flag

Este es el cambio que pondría en lo más alto de cualquier informe interno de "deberíamos actualizar", y es el que el keynote dejó en segundo plano.

Durante las previews de .NET 11, Runtime Async — sacar la suspensión y reanudación de async de las máquinas de estados generadas por Roslyn y meterlas en el propio runtime — requería `<EnablePreviewFeatures>true</EnablePreviewFeatures>`. En GA, ese requisito desaparece para cualquier cosa que apunte a `net11.0`. La propia BCL está compilada con `runtime-async=on`. Esto ya no es algo opt-in; es el terreno sobre el que se apoya tu código `async`/`await` por defecto.

En la práctica, eso significa:

- **Trazas de pila más limpias.** Se acabó el ruido de `MoveNext()` a través de seis frames de máquina de estados generada por el compilador cuando una excepción se propaga por `await` anidados.
- **Menos sobrecarga de asignación en el camino caliente.** La charla sobre el runtime (Richard Lander y Andy Gocke, día 1) mostró versiones JIT de métodos síncronos que devuelven task compiladas con runtime-async, captura de `ExecutionContext` que se salta cuando no hay estado ambiental, y puntos de suspensión fusionados que reducen el tamaño del código generado.
- **Una pregunta de migración real para las librerías.** Si distribuyes un paquete NuGet con rutas async basadas en `ValueTask` ajustadas a mano para esquivar la asignación de la máquina de estados, vuelve a medir el rendimiento en .NET 11 antes de asumir que tu solución sigue mereciendo la pena. Parte de ese trabajo ahora lo hace el runtime.

Es el tipo de cambio que no parece gran cosa en una línea de changelog, pero supone un giro mayor en cómo se ejecuta el código async que cualquier cosa que haya traído C# 15 a nivel de lenguaje.

## Numéricos en .NET 11: decimales en coma flotante y números complejos genéricos

La sesión de numéricos de Tanner Gooding cubrió tres novedades que conviene conocer aunque no las vayas a tocar este trimestre:

```csharp
// Decimal flotante IEEE 754 — nuevo en .NET 11
Decimal32 price = Decimal32.Parse("19.99");
Decimal64 total = Decimal64.Parse("1999999.995");

// Números complejos genéricos — ya no atados a double
Complex<float> signal = new(3.0f, 4.0f);
```

`Decimal32`, `Decimal64` y `Decimal128` ofrecen coma flotante decimal conforme a IEEE, distinta del `System.Decimal` existente — relevante si trabajas con sistemas (financieros, científicos) que exigen semántica decimal IEEE en lugar del tipo de punto fijo en base 10 de .NET. `Complex<T>` por fin hace genérica la aritmética con números complejos en lugar de dejarla fija a `double`. Ninguna de las dos es algo que la mayoría de equipos de aplicaciones de negocio vaya a usar, pero si llevas tiempo simulando el comportamiento decimal IEEE con redondeos manuales, merece la pena comprobar si esto lo sustituye.

## ASP.NET Core y Blazor: la validación asíncrona por fin llega

La sesión web de Daniel Roth es la que de verdad merece la pena leer si tienes ASP.NET Core en producción:

- **Validación asíncrona** con `AsyncValidationAttribute`, `IAsyncValidatableObject` y `Validator.ValidateObjectAsync` — eso que todos los equipos han montado a mano al menos una vez para comprobar "¿este email ya existe?" sin bloquear un hilo.
- **OpenAPI 3.2 por defecto** para los documentos de API generados. Si tienes tooling fijado al formato de salida 3.0/3.1, revísalo antes de actualizar — es un cambio por defecto, no opt-in.
- **Las Minimal APIs entienden los unions de C#** directamente en los cuerpos de petición y respuesta, lo que cierra el círculo con el soporte de unions en `System.Text.Json` mencionado antes.
- **Blazor Server** añade estado persistente de componentes y pausa/reanudación de circuito — relevante si llevas tiempo lidiando con la experiencia de reconexión de circuitos en conexiones inestables.
- **Trabajo experimental de UI agéntica** — soporte del protocolo AG-UI y componentes de Blazor AI en prerelease, construidos sobre el Microsoft Agent Framework. Esto es genuinamente experimental; no planifiques un roadmap de Q1 alrededor de ello.

EF Core 11 se lanzó junto a todo esto, con menos joins innecesarios, mejor traducción de `GroupBy` a SQL, y una búsqueda vectorial experimental en SQL Server — esta última pensada directamente para equipos que construyen pipelines de RAG y prefieren no montar un almacén de vectores aparte.

## El enfoque de IA no era solo relleno de keynote

Todos los keynotes de .NET Conf desde 2024 han tenido su bloque de IA, y da pereza prestarle atención. El de este año merece unos minutos, en concreto porque lo que cambió fue el SDK, no solo las demos: el SDK de .NET 11 incluye de serie una plantilla de servidor MCP, y se lanzó junto a él la v2.0 del SDK oficial de MCP para C# — con manejo de protocolo sin estado por defecto. Combinado con `Microsoft.Extensions.AI` y el Microsoft Agent Framework, esto es Microsoft consolidando "cómo expongo mi servicio .NET a un agente" en una respuesta propia y con scaffolding, en lugar de un montón de paquetes de la comunidad. Si has estado construyendo servidores MCP contra el SDK 1.x, lee el cambio a sin-estado-por-defecto antes de actualizar — cambia lo que puedes asumir sobre el tiempo de vida de una petición.

## Lo que el keynote no explicó con detalle

- **Los casos límite de Runtime Async no son gratis.** Los puntos de suspensión fusionados y la captura de `ExecutionContext` que se salta son ganancias de rendimiento precisamente porque cambian el comportamiento en los márgenes. Si tienes código que depende de que el estado ambiental de `ExecutionContext` fluya por cada `await` — por ejemplo, trazado personalizado con `AsyncLocal` — pruébalo de forma explícita. La optimización solo se salta la captura "cuando no hay estado ambiental en uso", lo que significa que es *tu* código el que determina si consigues el camino rápido.
- **El CLI de Native AOT cambia tu arranque de herramientas, no el de tu app.** El nuevo punto de entrada NativeAOT CLI del SDK acelera la propia invocación del comando `dotnet` (útil en CI, útil en bucles de `dotnet watch`). No tiene nada que ver con si tu aplicación se publica como Native AOT — no confundas las dos cosas cuando se lo expliques a un equipo que pregunta "¿ahora vamos más rápido?".
- **La seguridad de memoria sigue en preview.** Ya lo he dicho arriba, pero merece la pena repetirlo dado lo a menudo que circula "C# 15 incluye seguridad de memoria" como una afirmación tajante.

## ¿Deberías actualizar ya?

1. **Si estás en .NET 8 o .NET 9 hoy:** ya no tienes soporte desde el 10 de noviembre. Esto no es un "debería"; pasa a .NET 10 (LTS) o .NET 11 (STS) en tu ciclo de parches habitual, ahora.
2. **Si estás en .NET 10 y estable:** .NET 10 es LTS hasta 2028. Nada en esta versión — ni los union types, ni que Runtime Async salga de preview — es motivo suficiente para saltar a una versión STS un año antes de lo necesario. Quédate, a menos que necesites específicamente algo de la lista anterior (validación asíncrona, los tipos numéricos, el SDK de MCP v2).
3. **Si construyes una librería o paquete compartido:** apunta a `net11.0` en una rama paralela ahora y vuelve a medir el rendimiento de tus rutas async más exigentes contra Runtime Async. Esta es la versión en la que los workarounds hechos a mano contra la sobrecarga de la máquina de estados empiezan a quedarse obsoletos, y conviene saberlo antes de que un consumidor de tu paquete pregunte por qué sigues enviando el workaround antiguo.
4. **Si envías algo con MCP:** lee el cambio a sin-estado-por-defecto del SDK v2.0 antes de tocar la actualización. Es un cambio de comportamiento, no solo un número de versión.

El mismo patrón de siempre desde .NET 6: el keynote vende IA, las sesiones técnicas entregan la infraestructura real. Que Runtime Async pierda su flag de preview sin hacer ruido es la noticia más grande aquí, no nada de lo que se hizo en directo. Basa la decisión de actualizar en la tabla de soporte de arriba, no en cómo lo vendió el keynote.

**Fuentes:** [What's new in .NET 11 (Microsoft Learn)](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview) · [Anuncio de GA de .NET 11](https://devblogs.microsoft.com/dotnet/?p=61205) · [Agenda de .NET Conf 2026](https://dotnet.microsoft.com/en-us/conf/2026/agenda) · [NetConf 2026 en 26 minutos (YouTube)](https://youtu.be/QJC5CXtVIZ0)
