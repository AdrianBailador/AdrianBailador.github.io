---
title: "Mensajería en .NET: colas, topics y por qué las necesitas"
summary: "Descubre por qué la mensajería asíncrona es clave en las aplicaciones .NET, en qué se diferencian las colas de los topics, y cuándo elegir RabbitMQ, Azure Service Bus o AWS SQS para construir sistemas fiables y desacoplados"
date: "2026-03-07"
tags: ["dotnet", "csharp", "messaging", "architecture", "rabbitmq", "scalability", "best-practices"]
---

![Mensajería en .NET: colas, topics y por qué las necesitas – por Adrian Bailador Panero](Messaging.png)

Una introducción a la mensajería asíncrona en .NET: qué son las colas y los topics, cómo funciona la semántica de entrega, y qué broker elegir para tu próximo proyecto.

---

## Introducción: el problema de las llamadas directas a la API

Imagina que tienes una aplicación de e-commerce. Cuando un cliente realiza un pedido, tu API necesita:

1. Guardar el pedido en la base de datos
2. Enviar un correo de confirmación
3. Notificar al sistema de almacén
4. Actualizar el inventario
5. Disparar el cálculo de puntos de fidelización

El enfoque ingenuo es hacer todo esto de forma síncrona dentro de una única petición HTTP. Tu controlador llama a cinco servicios distintos, espera la respuesta de cada uno, y después devuelve un 200 OK al usuario.

Esto funciona... hasta que deja de funcionar.

¿Qué pasa si el servicio de correo va lento? El usuario espera. ¿Qué pasa si el sistema de almacén está caído? Todo el pedido falla. ¿Qué pasa bajo tráfico elevado? Tu API se convierte en un cuello de botella, manteniendo conexiones abiertas mientras espera respuesta de los servicios downstream.

Este es el problema que resuelve la mensajería. En lugar de llamar directamente a los servicios downstream, publicas un mensaje en un broker. El broker lo almacena. Los servicios downstream lo consumen cuando están listos. Tu API responde de inmediato. El cliente obtiene una respuesta rápida. Todo lo demás ocurre en segundo plano, de forma fiable, incluso si algún servicio está temporalmente caído.

En este artículo repasaré los conceptos fundamentales que necesitas antes de meterte con cualquier broker concreto: colas, topics, semántica de entrega, y los patrones clave que hacen que la mensajería distribuida sea fiable.

---

## Comunicación síncrona vs asíncrona

Antes de hablar de colas y topics, merece la pena ser precisos sobre qué entendemos por síncrono y asíncrono.

**La comunicación síncrona** implica que quien llama espera una respuesta. Las llamadas HTTP REST son síncronas. Tu API llama al servicio de inventario y se bloquea hasta recibir una respuesta. El emisor y el receptor están acoplados temporalmente: ambos deben estar disponibles en el mismo instante.

**La comunicación asíncrona** implica que quien llama envía un mensaje y continúa. El receptor lo procesa de forma independiente, a su propio ritmo, potencialmente mucho más tarde. El emisor y el receptor están desacoplados en el tiempo: el receptor ni siquiera necesita estar en ejecución cuando se envía el mensaje.

```
// Síncrono — acoplamiento fuerte
var result = await _inventoryService.UpdateStockAsync(productId, quantity);
// Si el servicio de inventario está caído, esto lanza una excepción. El pedido falla.

// Asíncrono — acoplamiento débil
await _messageBus.PublishAsync(new StockUpdateRequested(productId, quantity));
// El mensaje se almacena. Aunque el servicio de inventario esté caído, se procesará cuando se recupere.
```

La mensajería asíncrona no sustituye a la comunicación síncrona, la complementa. Usa HTTP cuando necesites una respuesta inmediata. Usa mensajería cuando necesites fiabilidad, escalabilidad o desacoplamiento.

---

## Colas vs topics: ¿cuál es la diferencia?

Estos dos conceptos son la base de todo sistema de mensajería, y se confunden con frecuencia.

### Colas — un productor, un consumidor

Una cola es una estructura de datos FIFO (first-in, first-out). Un productor envía un mensaje a la cola. Un consumidor lo recoge y lo procesa. Una vez procesado, el mensaje desaparece.

```
Productor → [Cola] → Consumidor A
```

Este es un patrón **punto a punto**. Si tienes varios consumidores leyendo de la misma cola, cada mensaje va exactamente a uno de ellos (competing consumers). Es ideal para distribuir trabajo: varios workers procesando tareas en paralelo sin duplicar el trabajo.

**Usa colas cuando:**
- Necesitas distribuir trabajo entre varios workers
- Cada mensaje debe procesarse exactamente una vez
- Estás construyendo colas de tareas, ejecutores de jobs o manejadores de comandos

### Topics — un productor, muchos consumidores

Un topic (a veces llamado exchange o canal pub/sub) permite que un productor envíe un mensaje que se entrega a varios consumidores independientes de forma simultánea. Cada consumidor recibe su propia copia.

```
Productor → [Topic] → Consumidor A (envía el correo)
                    → Consumidor B (actualiza el almacén)
                    → Consumidor C (calcula los puntos)
```

Este es el patrón **publish/subscribe** (pub/sub). Cuando se publica un evento `OrderPlaced`, todos los servicios interesados en los pedidos lo reciben de forma independiente. El servicio de pedidos no sabe ni le importa quién está escuchando.

**Usa topics cuando:**
- Varios servicios independientes necesitan reaccionar al mismo evento
- Quieres añadir nuevos suscriptores sin modificar el productor
- Estás construyendo una arquitectura orientada a eventos

### La diferencia práctica en código

```csharp
// Cola: enviar un comando que se procesará una vez
await bus.Send(new ProcessPaymentCommand
{
    OrderId = orderId,
    Amount = total
});

// Topic: publicar un evento al que pueden reaccionar varios servicios
await bus.Publish(new OrderPlacedEvent
{
    OrderId = orderId,
    CustomerId = customerId,
    TotalAmount = total,
    PlacedAt = DateTime.UtcNow
});
```

La convención de nombres revela la intención: los comandos se envían (a una cola concreta), los eventos se publican (para quien esté interesado).

---

## Semántica de entrega: como máximo una vez, al menos una vez, exactamente una vez

Aquí es donde la cosa se pone interesante, y donde muchos desarrolladores cometen errores que acaban en corrupción de datos o en pérdidas silenciosas.

### Como máximo una vez (at most once)

El broker entrega el mensaje una vez y no reintenta si algo falla. El mensaje puede perderse si el consumidor se cae a mitad del procesamiento. Sin duplicados, pero con posible pérdida de datos.

```
Broker → Consumidor (se cae a mitad del proceso)
El mensaje se pierde. Sin reintento.
```

**Cuándo usarlo:** métricas, analítica, eventos de log... datos donde una pérdida ocasional es aceptable.

### Al menos una vez (at least once)

El broker conserva el mensaje hasta que el consumidor lo confirma explícitamente (ack). Si el consumidor se cae antes de confirmar, el broker lo reentrega. Esto garantiza que no haya pérdida de datos, pero el mismo mensaje puede llegar más de una vez.

```
Broker → Consumidor (procesa pero se cae antes del ack)
Broker → Consumidor (reentrega — el mensaje se procesa dos veces)
```

**Es el valor por defecto en la mayoría de sistemas en producción.** RabbitMQ, Azure Service Bus y AWS SQS usan por defecto la entrega al menos una vez.

**La consecuencia:** tus consumidores deben ser idempotentes; procesar el mismo mensaje dos veces debe producir el mismo resultado que procesarlo una sola vez.

```csharp
public async Task HandleAsync(OrderPlacedEvent message)
{
    // ✅ Idempotente — esta comprobación evita el procesamiento duplicado
    if (await _db.Orders.AnyAsync(o => o.Id == message.OrderId))
        return;

    await _db.Orders.AddAsync(new Order(message));
    await _db.SaveChangesAsync();
}
```

### Exactamente una vez (exactly once)

El broker garantiza que cada mensaje se procesa exactamente una vez. En teoría es lo ideal. En la práctica, conseguir una entrega exactamente-una-vez real en sistemas distribuidos es extremadamente difícil y conlleva un coste de rendimiento considerable.

**La mayoría de equipos no necesitan entrega exactamente-una-vez a nivel de broker.** La entrega al menos una vez combinada con consumidores idempotentes logra el mismo resultado en la práctica.

---

## Conceptos clave que todo desarrollador .NET debería conocer

### Colas de mensajes muertos (Dead Letter Queue, DLQ)

Cuando un mensaje no puede procesarse —por una excepción, un desajuste de esquema, o demasiados reintentos fallidos—, se mueve a una dead letter queue en lugar de perderse.

```
[Cola principal] → Consumidor (falla 3 veces)
                    ↓
          [Dead Letter Queue] ← inspeccionar, corregir, reenviar
```

Las dead letter queues son esenciales para la observabilidad. Sin ellas, los mensajes fallidos desaparecen en silencio. Con ellas, puedes inspeccionar qué salió mal, corregir el error y reenviar los mensajes.

### Claves de idempotencia

Dado que la entrega al menos una vez implica que puede haber duplicados, los consumidores necesitan una forma de detectarlos. Una clave de idempotencia es un identificador único por mensaje que el consumidor comprueba antes de procesar.

```csharp
public class ProcessPaymentHandler
{
    private readonly IIdempotencyStore _store;

    public async Task HandleAsync(ProcessPaymentCommand command)
    {
        // Comprobar si ya se procesó
        if (await _store.ExistsAsync(command.MessageId))
            return;

        await ProcessPaymentAsync(command);

        // Marcar como procesado
        await _store.MarkAsync(command.MessageId);
    }
}
```

### Ventanas de deduplicación

Algunos brokers (Azure Service Bus, AWS SQS FIFO) soportan deduplicación en el lado del servidor. Dentro de una ventana de tiempo, los mensajes con el mismo ID de deduplicación se descartan automáticamente.

```csharp
// Azure Service Bus — establecer el ID del mensaje para deduplicación
var message = new ServiceBusMessage(payload)
{
    MessageId = $"order-{orderId}-placed"  // El broker deduplica usando este valor
};
```

### Políticas de reintento y backoff

La mayoría de los brokers soportan reintentos automáticos en caso de fallo. La clave es usar backoff exponencial: ir aumentando el retraso entre reintentos para no saturar un servicio downstream que ya está teniendo problemas.

```csharp
// Política de reintentos de MassTransit
cfg.UseMessageRetry(r =>
    r.Exponential(
        retryLimit: 5,
        minInterval: TimeSpan.FromSeconds(1),
        maxInterval: TimeSpan.FromMinutes(5),
        intervalDelta: TimeSpan.FromSeconds(5)
    ));
```

---

## Qué broker elegir

Las tres opciones más habituales en el ecosistema .NET tienen cada una sus propias fortalezas.

### RabbitMQ

Open source, autoalojado, extremadamente flexible. Soporta reglas de enrutamiento complejas, varios tipos de exchange, y un control muy fino sobre el flujo de mensajes. El protocolo AMQP ofrece funcionalidades que los servicios gestionados en la nube no suelen ofrecer.

**Elige RabbitMQ cuando:** necesites control total, quieras autoalojarlo, o necesites enrutamiento avanzado. Ideal para despliegues on-premises o en contenedores.

```bash
docker run -d --hostname rabbit --name rabbitmq \
  -p 5672:5672 -p 15672:15672 \
  rabbitmq:3-management
```

### Azure Service Bus

Mensajería totalmente gestionada y de nivel empresarial en Azure. Soporta colas, topics, suscripciones, sesiones (para procesamiento ordenado), y tiene integración nativa con el ecosistema Azure.

**Elige Azure Service Bus cuando:** ya estés en Azure y quieras cero gestión de infraestructura. Excelente SLA, redundancia geográfica incorporada, y una integración profunda con Azure Functions y Logic Apps.

### AWS SQS + SNS

SQS es un servicio de colas gestionado. SNS es un servicio pub/sub gestionado. Están pensados para usarse juntos: SNS distribuye (fan-out) hacia varias colas SQS. Extremadamente escalable, de pago por uso, y profundamente integrado con el ecosistema AWS.

**Elige SQS + SNS cuando:** estés en AWS y quieras mensajería totalmente gestionada y altamente escalable sin sobrecarga operativa.

### Comparación rápida

| | RabbitMQ | Azure Service Bus | AWS SQS + SNS |
|---|---|---|---|
| **Hosting** | Autogestionado | Totalmente gestionado | Totalmente gestionado |
| **Protocolo** | AMQP | AMQP / HTTPS | HTTPS |
| **Flexibilidad de enrutamiento** | Muy alta | Media | Media |
| **Coste** | Solo infraestructura | Por operación | Por operación |
| **Ideal para** | On-prem / contenedores | Cargas en Azure | Cargas en AWS |

---

## Cuándo usar mensajería (y cuándo NO)

La mensajería añade complejidad. Introduce consistencia eventual, exige consumidores idempotentes, y añade sobrecarga operativa. No siempre es la herramienta adecuada.

**Usa mensajería cuando:**
- Las operaciones son lentas y no necesitan un resultado inmediato (envío de correos, generación de PDFs, procesamiento de informes)
- Varios servicios necesitan reaccionar al mismo evento de forma independiente
- Necesitas absorber picos de tráfico y proteger servicios downstream
- La fiabilidad importa más que la inmediatez: el trabajo debe ocurrir tarde o temprano, aunque un servicio esté temporalmente caído

**No uses mensajería cuando:**
- Necesitas una respuesta inmediata — usa HTTP
- La operación es sencilla y ocurre dentro de un único contexto delimitado
- Estás añadiendo complejidad innecesaria a un problema que resuelve una simple llamada a servicio
- Tu equipo no está preparado para la complejidad operativa de un broker de mensajes

Un error habitual es recurrir a la mensajería demasiado pronto. Empieza con llamadas síncronas, identifica dónde el acoplamiento, la latencia o la fiabilidad se convierten en un problema, e introduce mensajería exactamente en esos puntos.

---

## Errores habituales y cómo evitarlos

**Procesar mensajes sin comprobaciones de idempotencia**
La entrega al menos una vez implica que habrá duplicados. Sin idempotencia, cobrarás dos veces a los clientes, enviarás correos duplicados, o crearás registros duplicados. Comprueba siempre si un mensaje ya se ha procesado antes de actuar sobre él.

---

**No configurar una dead letter queue**
Sin una DLQ, los mensajes fallidos se descartan en silencio o provocan bucles infinitos de reintento. Configura siempre una DLQ y define alertas cuando lleguen mensajes a ella.

```csharp
// RabbitMQ — declarar un dead letter exchange
channel.QueueDeclare("orders", arguments: new Dictionary<string, object>
{
    { "x-dead-letter-exchange", "orders.dlx" },
    { "x-max-retries", 3 }
});
```

---

**Meter demasiados datos en el payload del mensaje**
Los mensajes deben llevar la información justa para identificar el evento y disparar el procesamiento, no grafos de objetos completos. Los payloads grandes aumentan la latencia y dificultan la evolución del esquema. Usa el patrón Claim Check para datos voluminosos: almacena el payload en otro lugar y pon solo una referencia en el mensaje.

```csharp
// ❌ Demasiados datos en el mensaje
new OrderPlacedEvent { Order = entireOrderObjectWithAllRelations };

// ✅ Solo los identificadores — los consumidores obtienen lo que necesitan
new OrderPlacedEvent { OrderId = orderId, CustomerId = customerId };
```

---

**Ignorar el orden de los mensajes**
La mayoría de brokers no garantizan el orden de los mensajes por defecto. Si tu consumidor asume que `OrderUpdated` siempre llega después de `OrderCreated`, tendrás bugs sutiles. O diseñas los consumidores para manejar mensajes fuera de orden, o usas garantías de orden (SQS FIFO, sesiones de Service Bus) donde el orden realmente importe.

---

**Olvidar la evolución del esquema**
Una vez publicas mensajes, los consumidores dependen de su forma. Cambiar el nombre de un campo o eliminar una propiedad rompe a los consumidores. Usa solo cambios aditivos: añade nuevos campos opcionales, nunca elimines ni renombres los existentes. Considera un registro de esquemas (schema registry) para equipos grandes.

---

## Buenas prácticas

- **Empieza con una cola, pasa a topics cuando tengas varios consumidores.** No sobre-diseñes desde el primer día.
- **Haz que cada consumidor sea idempotente.** Asume que cada mensaje se entregará más de una vez.
- **Configura siempre dead letter queues.** Los mensajes fallidos deben ser observables, no perderse en silencio.
- **Usa backoff exponencial para los reintentos.** Saturar un servicio que ya está fallando empeora las cosas.
- **Mantén los payloads de los mensajes pequeños.** Incluye identificadores, no objetos completos.
- **Nombra los mensajes como eventos en pasado.** `OrderPlaced`, no `PlaceOrder`. Los eventos describen lo que ocurrió; los comandos describen lo que hay que hacer.
- **Versiona tus contratos de mensajes.** Planifica la evolución del esquema antes de publicar.
- **Monitoriza el lag de los consumidores.** Si los mensajes se acumulan en una cola más rápido de lo que se consumen, algo va mal.

---

## Conclusión

La mensajería es una de las herramientas más potentes para construir aplicaciones .NET resilientes y escalables, y también una de las más incomprendidas. Las ideas fundamentales son más sencillas de lo que parecen: colas para distribuir trabajo punto a punto, topics para difundir eventos a varios consumidores, y entrega al menos una vez con consumidores idempotentes como enfoque por defecto.

Entender estos fundamentos antes de elegir un broker te ahorrará los errores más comunes: mensajes que desaparecen en silencio, consumidores que procesan el mismo evento varias veces, y sistemas que fallan de forma poco evidente bajo carga.

En el próximo artículo de esta serie pondremos estos conceptos en práctica con RabbitMQ: configurándolo con Docker, enviando y consumiendo mensajes en .NET, implementando dead letter queues, y construyendo desde cero un ejemplo real de procesamiento de pedidos.

---
