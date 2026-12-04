---
title: "Tu Columna de Base de Datos Está Cifrada. Tu Respuesta JSON No."
summary: "Un value converter de EF Core puede cifrar una columna de base de datos antes de que llegue al almacenamiento, pero la entidad vuelve como strings de C# normales en el momento en que la aplicación la lee — y System.Text.Json serializa esos valores exactamente igual que a todos los demás. Aquí tienes cómo un modifier de JsonTypeInfo cifra properties específicas en el límite de la serialización con AES-GCM, sin tocar el modelo de dominio ni el mapeo de base de datos, y dónde ayuda este control, dónde no, y por qué tiene que funcionar junto a la minimización de datos y la redacción de logs, no sustituirlas."
date: "2026-10-18"
tags: ["dotnet", "csharp", "security", "systemtextjson", "encryption"]
heroImage: "hero.png"
---

![Tu Columna de Base de Datos Está Cifrada. Tu Respuesta JSON No. – por Adrian Bailador Panero](hero.png)

## Código

Demo completa y ejecutable, con tests: [stj-property-encryption-dotnet](https://github.com/AdrianBailador/stj-property-encryption-dotnet).

## La Filtración que Nadie Marcó en la Revisión de Seguridad

Una auditoría SOC 2 de hace dos años marcó PII de clientes sentada en texto plano en la base de datos. El arreglo fue el estándar: un `ValueConverter` de EF Core envolviendo `Email` y `Ssn` en AES antes de `SaveChangesAsync`, descifrándolos de vuelta al pasar por el `DbContext`. La auditoría se cerró. Todo el mundo siguió adelante.

El mes pasado, un ingeniero de soporte depurando un problema de facturación pegó la respuesta cruda de `GET /api/users/42` en un canal de Slack compartido para mostrarle a un compañero qué devolvía la API. La respuesta tenía el email y el SSN de un cliente justo ahí, en el JSON, en texto plano, para que cualquiera en ese canal lo leyera — y para que los propios servidores de Slack lo almacenaran indefinidamente.

La base de datos nunca fue el problema. `EncryptionHelper` y el `ValueConverter` hicieron exactamente lo que se construyeron para hacer: nada llega al disco sin cifrar. Pero EF Core descifra esas columnas de vuelta a strings de C# planos en el momento en que hidrata la entidad, porque la aplicación necesita los valores reales para hacer algo útil con ellos. Desde ese punto, `Email` y `Ssn` son solo properties `string` en un POCO — y cada serializador del proceso, `System.Text.Json` incluido, los trata exactamente igual que `Name` o `City`. La columna estaba cifrada. El objeto en memoria no. Tampoco la respuesta.

*(Un compuesto de dos escenarios que se desarrollan de la misma forma en suficientes codebases como para que nombrar uno concreto no añadiera nada — el patrón auditoría-y-luego-filtración-descifrada es el punto, no el canal de Slack particular en el que ocurrió.)*

## Dónde Vive Esto Realmente: el Límite de Serialización, No la Capa de Persistencia

Cifrar una columna protege datos **en reposo** — en disco, en un backup, en un fichero de base de datos robado. No dice nada sobre datos **en tránsito dentro de tu propio proceso**: respuestas de API, logs estructurados, payloads de webhook salientes, cualquier cosa que llame a `JsonSerializer.Serialize` sobre un objeto que contenga ese valor. Son dos atributos de calidad distintos que resuelven dos amenazas distintas, y tratar uno como sustituto del otro es cómo un checkbox de "ciframos datos sensibles" sobrevive una auditoría mientras una respuesta en crudo sigue filtrando un número de seguridad social en una herramienta de chat.

El arreglo obvio es un `JsonConverter<T>` personalizado — pero un converter está asociado a un *tipo*. Escribir uno para `User` significa reimplementar a mano toda la lógica de lectura/escritura del objeto solo para interceptar dos campos entre varios, y volver a hacerlo a mano cada vez que `User` gana una property nueva. La alternativa es envolver cada campo sensible en su propio tipo (`EncryptedString` en lugar de `string`) para que un converter por tipo tenga algo más estrecho a lo que apuntar — y ese wrapper se filtra a tu modelo de dominio, tus mapeos de EF Core, y cada lugar que lee `user.Email`. Ninguno de los dos enfoques escala a "cualquier property en cualquier tipo que resulte necesitar esto", que es exactamente la forma del problema real.

La API de personalización de contrato de `System.Text.Json` resuelve el problema real: un **modifier** de `JsonTypeInfo` se ejecuta una vez por tipo, cuando se construye su contrato de serialización, y puede reescribir cómo se lee o escribe cualquier property individual — sin cambiar su tipo declarado. Marcas la property, no el tipo:

```csharp
public sealed class User
{
    public required int Id { get; set; }
    public required string Name { get; set; }

    [Encrypted]
    public required string Email { get; set; }

    [Encrypted]
    public required string Ssn { get; set; }

    public required Address Address { get; set; }
}

public sealed class Address
{
    public required string Street { get; set; }
    public required string City { get; set; }

    [Encrypted]
    public required string PostalCode { get; set; }
}
```

`User` y `Address` son POCOs planos. Nada aquí dice "cifrado" más allá de un atributo que no significa nada para EF Core, para un unit test, para nada que no esté mirando específicamente por él. Ese es el punto — el serializador es lo único que necesita preocuparse.

## El Modifier: Reescribiendo `Get` y `Set` para Un Atributo

Un `JsonTypeInfo` expone sus properties como una colección mutable durante la resolución del contrato. Cada `JsonPropertyInfo` lleva un `AttributeProvider` — los metadatos de reflexión del miembro subyacente — y dos delegates: `Get`, llamado al serializar, y `Set`, llamado al deserializar. Un modifier es solo una función que recorre esa colección y sustituye esos delegates para las properties que le importan:

```csharp
public static class EncryptionTypeInfoModifier
{
    public static Action<JsonTypeInfo> Create(IPropertyEncryptor encryptor)
    {
        return typeInfo =>
        {
            if (typeInfo.Kind != JsonTypeInfoKind.Object)
            {
                return;
            }

            foreach (var property in typeInfo.Properties)
            {
                var isEncrypted = property.AttributeProvider
                    ?.GetCustomAttributes(typeof(EncryptedAttribute), inherit: false)
                    .Length > 0;

                if (!isEncrypted)
                {
                    continue;
                }

                if (property.PropertyType != typeof(string))
                {
                    throw new InvalidOperationException(
                        $"[Encrypted] on '{typeInfo.Type.Name}.{property.Name}' requires a string property, " +
                        $"but '{property.Name}' is '{property.PropertyType.Name}'.");
                }

                var originalGet = property.Get;
                var originalSet = property.Set;

                if (originalGet is not null)
                {
                    property.Get = instance =>
                    {
                        var plaintext = (string?)originalGet(instance);
                        return plaintext is null ? null : encryptor.Encrypt(plaintext);
                    };
                }

                if (originalSet is not null)
                {
                    var propertyName = property.Name;
                    var declaringTypeName = typeInfo.Type.Name;

                    property.Set = (instance, value) =>
                    {
                        var ciphertext = (string?)value;
                        if (ciphertext is null)
                        {
                            originalSet(instance, null);
                            return;
                        }

                        string plaintext;
                        try
                        {
                            plaintext = encryptor.Decrypt(ciphertext);
                        }
                        catch (Exception ex) when (ex is FormatException or CryptographicException)
                        {
                            throw new JsonException(
                                $"'{declaringTypeName}.{propertyName}' is marked [Encrypted], but the incoming " +
                                "value isn't valid ciphertext for the configured key.", ex);
                        }

                        originalSet(instance, plaintext);
                    };
                }
            }
        };
    }
}
```

Tres detalles se ganan su lugar aquí. Primero, la guarda `typeInfo.Kind` al principio — reescribir `Get`/`Set` solo tiene sentido para contratos `Object`; un contrato `List<T>` o `Dictionary<TKey,TValue>` no expone properties de la misma forma, y la documentación de Microsoft para `JsonTypeInfo.Properties` es explícita en que esta ruta de mutación aplica a contratos de objeto. Salir pronto es barato y mantiene el modifier correcto si alguna vez se ejecuta contra un tipo de contrato para el que no fue escrito. Segundo, la comprobación de tipo no es opcional — `[Encrypted]` en un `int` o un `DateTime` falla en el momento en que se construye el contrato, con un mensaje que nombra el tipo y la property exactos, en lugar de un `InvalidCastException` tres frames de llamada más abajo dentro de `System.Text.Json` la primera vez que algo intenta serializarlo. Tercero, `Set` captura solo `FormatException` y `CryptographicException` — las dos excepciones que un fallo real de descifrado puede realmente lanzar — y relanza como `JsonException`; cualquier otra cosa se propaga sin cambios, porque un bug en el propio `IPropertyEncryptor` no debería reetiquetarse como "entrada incorrecta".

Conectarlo es una línea en `JsonSerializerOptions`:

```csharp
var encryptedOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web)
{
    TypeInfoResolver = new DefaultJsonTypeInfoResolver()
        .WithAddedModifier(EncryptionTypeInfoModifier.Create(encryptor))
};
```

## Un Resolver, Dos Direcciones

`Get` se ejecuta de salida, `Set` se ejecuta de entrada — las mismas `JsonSerializerOptions` manejan ambas, lo cual es conveniente justo hasta que deja de serlo. Si un endpoint acepta un request body y lo bindeas con `encryptedOptions`, cada property `[Encrypted]` en ese payload se asume que ya es ciphertext que este encryptor produjo. Un cliente enviando un `"jane.doe@example.com"` plano para `Email` en un request de signup no está enviando JSON malformado — está enviando exactamente lo que el nombre del campo dice. Sin el `try`/`catch` en `Set`, esa llamada cae directamente en `Convert.FromBase64String` o `AesGcm.Decrypt` y expone cualquier excepción que estos decidan lanzar, varias capas lejos de cualquier cosa que explique qué salió realmente mal.

El arreglo no es código más ingenioso, es un límite más claro: decide por endpoint si el body que estás leyendo es input en texto plano de un cliente o ciphertext que ha hecho el viaje de vuelta desde una de tus propias respuestas anteriores, y no uses `encryptedOptions` para lo primero. Los dos endpoints de esta demo son ambos de lectura, así que la pregunta nunca surge — pero en el momento en que añades un `PUT` que acepta un nuevo email, ese handler necesita `plainOptions` para el binding, cifrando el valor explícitamente antes de persistirlo, no el resolver que asume que cada valor entrante ya está cifrado. El `JsonException` en `Set` existe para el caso en que esto se escapa de todas formas: nombra la property exacta y dice claramente que el valor no era ciphertext válido, en lugar de dejarte decodificar un `FormatException` o un `AuthenticationTagMismatchException` lanzado desde dentro de un serializador de terceros.

Esto también significa que `/secure/users/{id}` es solo una respuesta útil para un llamador que puede descifrarla. En esta demo eso se deja deliberadamente abierto — el punto es mostrar el mecanismo — pero en un sistema real, quien llame a ese endpoint necesita la clave, o el endpoint necesita existir para un consumidor distinto al que llama a `/users/{id}`: otro servicio backend, un batch job, algo que se supone que vea el valor real y tenga la clave para demostrarlo. Cifrar la respuesta no cambia quién puede leer finalmente los datos, solo quién puede leerlos al cruzar este límite concreto. Un llamador que tenga la clave puede descifrar, loguear o reenviar el texto plano exactamente con la misma libertad que si nunca hubiera estado cifrado.

## El Encryptor Detrás de `IPropertyEncryptor`

El modifier no sabe ni le importa cómo ocurre el cifrado — depende de una interfaz:

```csharp
public interface IPropertyEncryptor
{
    string Encrypt(string plaintext);
    string Decrypt(string payload);
}
```

La implementación usa AES-GCM, que es cifrado autenticado — detecta manipulación, no solo oculta contenido — con un nonce aleatorio fresco por llamada, de modo que cifrar el mismo valor dos veces nunca produce el mismo ciphertext dos veces:

```csharp
public string Encrypt(string plaintext)
{
    var plaintextBytes = Encoding.UTF8.GetBytes(plaintext);
    var nonce = RandomNumberGenerator.GetBytes(NonceSize);
    var ciphertext = new byte[plaintextBytes.Length];
    var tag = new byte[TagSize];

    using (var aesGcm = new AesGcm(_key, TagSize))
    {
        aesGcm.Encrypt(nonce, plaintextBytes, ciphertext, tag);
    }

    var payload = new byte[NonceSize + TagSize + ciphertext.Length];
    Buffer.BlockCopy(nonce, 0, payload, 0, NonceSize);
    Buffer.BlockCopy(tag, 0, payload, NonceSize, TagSize);
    Buffer.BlockCopy(ciphertext, 0, payload, NonceSize + TagSize, ciphertext.Length);

    return Convert.ToBase64String(payload);
}
```

El nonce y el tag de autenticación viajan junto al ciphertext en el mismo string base64, así que `Decrypt` no necesita buscarlos en ningún otro lugar. Esto también es por qué la propiedad "mismo texto plano entra, ciphertext distinto sale" importa para una demo que afirma tener forma de producción: un campo que siempre cifra al mismo valor es una huella digital, no un secreto — cualquiera que pueda ver dos respuestas puede saber si dos usuarios comparten un email sin descifrar ninguno de los dos jamás.

`Decrypt` comprueba que el payload tenga al menos `NonceSize + TagSize` bytes antes de intentar cortar un nonce y un tag de él — un string corto que resulta ser base64 válido (input de usuario aterrizando en el lugar equivocado, por ejemplo) de otro modo fallaría un slice de array de bytes con una excepción de apariencia no relacionada en lugar de un mensaje que dice qué está realmente mal.

## Antes / Después

### Antes ❌

```csharp
app.MapGet("/users/{id:int}", (int id) =>
    users.TryGetValue(id, out var user)
        ? Results.Text(JsonSerializer.Serialize(user, plainOptions), "application/json")
        : Results.NotFound());
```

```json
{
  "id": 42,
  "name": "Jane Doe",
  "email": "jane.doe@example.com",
  "ssn": "078-05-1120",
  "address": { "street": "1 Market St", "city": "Dublin", "postalCode": "D02 AF30" }
}
```

`plainOptions` es unas `JsonSerializerOptions` por defecto. La columna de base de datos estaba cifrada. Esta respuesta no lo está — y es la respuesta, no la columna, la que termina en una pestaña de dev tools del navegador, un adjunto de ticket de soporte, o un mensaje de Slack.

### Después ✅

```csharp
app.MapGet("/secure/users/{id:int}", (int id) =>
    users.TryGetValue(id, out var user)
        ? Results.Text(JsonSerializer.Serialize(user, encryptedOptions), "application/json")
        : Results.NotFound());
```

```json
{
  "id": 42,
  "name": "Jane Doe",
  "email": "RiWPxVsYwFpr9y7O/ObDdAGoW31inngQR3LslYlfm12AKw/PdyGj2C2lAJXTXlUh",
  "ssn": "nKvWH5Ylan1hNIPt10yvsiuHI4ONS8u0Z0mZsYiS2dUaJwFkKTEB",
  "address": {
    "street": "1 Market St",
    "city": "Dublin",
    "postalCode": "se4eSO+KdhIvlWCdMwdSqlbj4Ws3IyOdU7rEZB7yTMBi3+jU"
  }
}
```

Mismo `User`, mismo `Address`, mismo handler — `encryptedOptions` es la única diferencia. `Name`, `Street` y `City` siguen siendo legibles porque nada los marcó `[Encrypted]`; `Email`, `Ssn` y el `Address.PostalCode` anidado no lo son, incluso dentro del objeto anidado, sin un converter separado para `Address`.

**Impacto:** el valor de cada property marcada se cifra al serializarse a través de estas `JsonSerializerOptions` específicas — la respuesta HTTP aquí, o cualquier otro lugar que reutilice explícitamente las mismas options. No dice nada sobre acceso directo en memoria a `user.Email`, un serializador distinto en el mismo proceso, o un logger estructurado con su propio formateador JSON — esos son caminos separados que necesitan su propio control, no una suposición de que este ya los cubre. El modelo de dominio, el mapeo de EF Core y el esquema de base de datos no cambian en absoluto.

## Cifrado No Es Redacción

Antes de recurrir a este patrón, comprueba primero una pregunta más simple: ¿necesita el llamador este campo en absoluto? Un endpoint que lista usuarios para un dashboard de administración interno quizá no tenga ningún motivo para devolver `Ssn` en ninguna forma, cifrada o no. El arreglo correcto ahí es un DTO que omite el campo por completo — una property que devuelve fielmente su ciphertext sigue respondiendo una pregunta que nadie debería haber hecho. Cifrar un valor que no deberías estar enviando igual lo envía; los datos han salido del proceso de cualquier forma, simplemente ilegibles para quien no debería tenerlos y para cualquiera que lo intercepte en el camino. Si la respuesta honesta es "esta respuesta no debería llevar ese campo", el arreglo es proyección, no criptografía.

Esa es la forma general de la decisión: cada una de estas amenazas tiene un control pensado para ella, y no son intercambiables.

| Necesidad | Recurre a |
|---|---|
| Proteger datos almacenados | Cifrado at-rest / a nivel de columna |
| Proteger datos en tránsito entre cliente y servidor | TLS |
| No devolver campos que un llamador no necesita | Un DTO específico, no la entidad completa |
| Mantener valores sensibles fuera de los logs | Redacción o filtrado de properties en el pipeline de logging |
| Cifrar deliberadamente campos específicos de un payload JSON | Un modifier de `JsonTypeInfo` |
| Impedir que un llamador lea los datos de otro llamador | Autorización, no cifrado |

Un modifier de `JsonTypeInfo` responde exactamente a la quinta fila. No es un sustituto de las otras cinco, y usarlo como tal solo mueve dónde vive un problema sin cerrarlo.

## Trampas en Producción

- **El mismo resolver que cifra una respuesta intentará descifrar un request.** Si un endpoint bindea un request body con `encryptedOptions` y el cliente envía un valor plano para una property `[Encrypted]`, eso no es input malformado desde el punto de vista del resolver — es un valor que falla al descifrar. Decide por endpoint si estás leyendo tu propio ciphertext de vuelta o el input en texto plano de un cliente, y no recurras por defecto al resolver que cifra para lo segundo.
- **Esto protege el serializador en el que lo conectas — y reutilizarlo para logs tampoco es el arreglo.** Una llamada de logging como `logger.LogInformation("{@User}", user)` a través de un logger estructurado generalmente serializa con su propio formateador, uno que nunca ha oído hablar de `EncryptionTypeInfoModifier`, y escribe el objeto en texto plano directamente en tu sink de logs. Pero incluso conectar las mismas `encryptedOptions` a ese logger no hace que el resultado esté bien — una línea de log llena de ciphertext sigue capturando un valor que no tenía motivo para tener. Redacta o elimina los campos sensibles directamente en el pipeline de logging; reserva este resolver para rutas de serialización donde el output cifrado es realmente el output deseado, como la propia respuesta HTTP.
- **Construye `JsonSerializerOptions` una vez y reutilízalas.** Un modifier se ejecuta cuando el `JsonTypeInfo` de un tipo se resuelve por primera vez, y `System.Text.Json` cachea eso por instancia de `JsonSerializerOptions`. Construir unas `JsonSerializerOptions` nuevas con la cadena de resolvers en cada request tira esa caché y reconstruye todo el contrato, property por property, en cada llamada individual.
- **Una property sin delegate `Set` no solo se salta el descifrado — puede devolverte el valor completamente equivocado.** El modifier se protege con `if (originalSet is not null)` por una razón: una property de solo lectura respaldada por un parámetro de constructor (sin constructor sin parámetros, sin backing field con setter) nunca obtiene un setter de reflexión, así que `System.Text.Json` la rellena directamente desde el argumento crudo del constructor, saltándose `Set` por completo. La serialización sigue cifrándola correctamente al salir. La deserialización, sin setter que interceptar, deja que el ciphertext vaya directo al constructor — la property del objeto resultante contiene ciphertext, no el valor original, sin ninguna excepción que lo señale. Trata cada tipo que marques como necesitando su propia ruta de deserialización testeada, incluyendo tipos construidos a través de un constructor parametrizado, no solo una afirmación genérica de "¿parece cifrado?".
- **La reutilización de nonce es el único error que rompe por completo la garantía de seguridad de AES-GCM — y no hay un número seguro único de operaciones que citar.** Esta demo genera un nonce aleatorio fresco de 96 bits por llamada vía `RandomNumberGenerator`, que es el default correcto para un encryptor a nivel de property. Cuánto volumen tolera eso bajo una clave depende del tamaño del mensaje, de cuántos mensajes comparten esa clave, y del margen de seguridad que tu modelo de amenazas realmente necesita — no un número fijo de operaciones. Un sistema de alto throughput necesita una respuesta explícita para el seguimiento de nonces, y otra separada para la rotación de claves: cuando retiras una clave, algo todavía tiene que descifrar los payloads cifrados bajo la antigua, lo cual significa versionar qué clave cifró qué valor.
- **Esto es un control de confidencialidad, no una estrategia de almacenamiento.** El ciphertext no es consultable, ordenable, ni indexable por la base de datos que eventualmente lo almacena. Si el campo está tanto persistido como serializado, necesitas también la respuesta de la capa de persistencia — un `ValueConverter`, cifrado a nivel de columna, o lo que use tu capa de datos — y los dos no tienen que usar la misma clave ni siquiera el mismo algoritmo.
- **Un atributo en tiempo de compilación no es una garantía en tiempo de compilación aquí.** `[Encrypted]` en el tipo de property equivocado falla en el arranque, la primera vez que se construye el contrato de ese tipo — no en tiempo de compilación, porque este es un resolver basado en reflexión que lee atributos en tiempo de ejecución. Si necesitas la garantía más fuerte, la comprobación equivalente en un source generator de Roslyn la detectaría antes de que el build siquiera termine.

## Buenas Prácticas

1. **Ajusta el control a la amenaza real en lugar de recurrir al más impresionante.** Si el arreglo real es "deja de devolver este campo", un DTO lo resuelve en una línea y no deja nada que descifrar. Reserva el cifrado para el caso donde el llamador genuinamente necesita el valor y la única pregunta es cómo viaja.
2. **Trata el cifrado en el límite de serialización y el cifrado at-rest como dos controles separados.** Cada uno protege una amenaza distinta (una respuesta de API filtrada frente a un fichero de base de datos robado). No dejes que uno satisfaga un requisito de auditoría pensado para el otro.
3. **Falla ruidosamente ante una mala configuración, en ambas direcciones.** `InvalidOperationException` para el tipo de property equivocado y `JsonException` para input que no es ciphertext convierten ambos un bug silencioso de manejo de datos en algo que falla en el primer smoke test en lugar de aparecer en un postmortem meses después.
   ```csharp
   if (property.PropertyType != typeof(string))
   {
       throw new InvalidOperationException(
           $"[Encrypted] on '{typeInfo.Type.Name}.{property.Name}' requires a string property...");
   }
   ```
4. **Usa cifrado autenticado con un nonce aleatorio por valor, nunca uno fijo.** AES-GCM con `RandomNumberGenerator.GetBytes` por llamada significa que textos planos idénticos nunca producen ciphertexts idénticos — un esquema determinista filtra igualdad incluso sin descifrar nada nunca.
5. **Mantén la clave fuera del repositorio desde el que estás leyendo esto — y planifica su ciclo de vida, no solo su almacenamiento.** Esta demo carga una clave base64 desde `appsettings.json` por claridad; un despliegue real la extrae de un key vault o gestor de secretos, no de un fichero de configuración commiteado en el control de versiones. Almacenarla de forma segura no responde por sí mismo qué pasa cuando la clave rota: algo todavía necesita saber qué clave cifró qué valor, así que un despliegue real versiona sus claves y lo decide de antemano, no cuando la primera rotación rompe el descifrado de datos antiguos.
6. **Testea ambas direcciones explícitamente, incluyendo los modos de fallo.** Un modifier que solo se ejercita con una afirmación de "la respuesta parece cifrada" puede seguir estando silenciosamente roto en la ruta de deserialización. Haz round-trip de cada tipo anotado, incluyendo properties anidadas y de colección, y afirma que tanto el input en texto plano como el ciphertext con clave equivocada fallan claramente en lugar de corromper datos o lanzar algo ilegible.
7. **Aplica redacción explícita en el pipeline de logging — no asumas que este resolver lo alcanza.** Un modifier acotado a una instancia de `JsonSerializerOptions` protege exactamente los call sites de esa instancia, y un logger estructurado casi nunca la comparte. Reutiliza las options de cifrado para otras rutas de *serialización* que deliberadamente necesiten el mismo ciphertext que vería un cliente — un background job, un webhook saliente construido desde el mismo modelo — pero trata los logs como su propio control.
8. **Recurre a un modifier antes que a un converter por tipo.** Un converter cambia todo el comportamiento de serialización de un tipo; un modifier cambia properties específicas en todos los tipos que las tengan, incluyendo los que aún no has escrito. Para una preocupación transversal como "qué campos son sensibles", ese es el mejor default.

## Conclusión

Cifrar una columna de base de datos responde a "qué pasa si alguien roba el disco". No dice nada sobre "qué pasa la primera vez que ese valor se serializa de vuelta fuera del proceso que acaba de descifrarlo" — y la mayoría de los datos sensibles pasan mucho más de su vida en memoria, en el cuerpo de una respuesta, o en una línea de log que lo que pasan sentados en un backup. Un modifier de `JsonTypeInfo` cierra ese hueco específico: es un control en tiempo de serialización, acotado a las properties que realmente lo necesitan, que nunca toca el modelo de dominio, el mapeo de EF Core, ni nada que no sea `System.Text.Json` en sí mismo.

Recurre a esto cuando lo que estás protegiendo es "qué cruza el límite de este serializador específico", y el llamador genuinamente necesita el valor — no cuando el arreglo más simple es un DTO que no devuelve el campo en absoluto, no como sustituto del cifrado at-rest, TLS o autorización, y no como reemplazo de redactar lo que captura tu logger, cada uno de los cuales responde una pregunta distinta. Y una vez que te sientas cómodo reescribiendo `Get`/`Set` para un atributo, esa misma cadena de `WithAddedModifier` es cómo implementarías redacción a nivel de campo para un nivel de confianza menor, logging de auditoría en lectura, o enmascaramiento en entornos de no-producción — el cifrado es una instancia de una técnica mucho más general: cambiar qué significa una property en el límite de serialización sin cambiar qué significa en ningún otro lugar.
