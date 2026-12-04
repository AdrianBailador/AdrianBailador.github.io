---
title: "Deine Datenbankspalte Ist Verschlüsselt. Deine JSON-Antwort Nicht."
summary: "Ein EF-Core-Value-Converter kann eine Datenbankspalte verschlüsseln, bevor sie den Speicher erreicht, aber die Entität kommt als gewöhnliche C#-Strings zurück, sobald die Anwendung sie liest — und System.Text.Json serialisiert diese Werte exakt wie alles andere. So verschlüsselt ein JsonTypeInfo-Modifier bestimmte Properties an der Serialisierungsgrenze mit AES-GCM, ohne das Domänenmodell oder das Datenbank-Mapping zu berühren — und wo diese Kontrolle hilft, wo nicht, und warum sie neben Datenminimierung und Log-Redaktion funktionieren muss, nicht als Ersatz dafür."
date: "2026-10-18"
tags: ["dotnet", "csharp", "security", "systemtextjson", "encryption"]
heroImage: "hero.png"
---

![Deine Datenbankspalte Ist Verschlüsselt. Deine JSON-Antwort Nicht. – von Adrian Bailador Panero](hero.png)

## Code

Vollständige, lauffähige Demo mit Tests: [stj-property-encryption-dotnet](https://github.com/AdrianBailador/stj-property-encryption-dotnet).

## Das Leck, das niemand im Security-Review markiert hat

Ein SOC-2-Audit vor zwei Jahren markierte Kunden-PII, die im Klartext in der Datenbank lagen. Der Fix war der Standard: ein EF-Core-`ValueConverter`, der `Email` und `Ssn` vor `SaveChangesAsync` in AES einwickelt und sie beim Durchlaufen des `DbContext` wieder entschlüsselt. Der Audit wurde geschlossen. Alle machten weiter.

Letzten Monat fügte ein Support-Ingenieur, der ein Abrechnungsproblem debuggte, die rohe Antwort von `GET /api/users/42` in einen geteilten Slack-Kanal ein, um einem Kollegen zu zeigen, was die API zurückgab. Die Antwort enthielt E-Mail und Sozialversicherungsnummer eines Kunden, genau dort, im JSON, im Klartext, lesbar für jeden in diesem Kanal — und für die Server von Slack selbst, die es unbegrenzt speichern.

Die Datenbank war nie das Problem. `EncryptionHelper` und der `ValueConverter` taten genau das, wofür sie gebaut wurden: Nichts erreicht die Festplatte unverschlüsselt. Aber EF Core entschlüsselt diese Spalten in dem Moment zurück in reine C#-Strings, in dem es die Entität hydratisiert, weil die Anwendung die echten Werte braucht, um etwas Nützliches mit ihnen anzufangen. Von diesem Punkt an sind `Email` und `Ssn` nur noch `string`-Properties auf einem POCO — und jeder Serializer im Prozess, `System.Text.Json` eingeschlossen, behandelt sie genau wie `Name` oder `City`. Die Spalte war verschlüsselt. Das Objekt im Speicher war es nicht. Die Antwort auch nicht.

*(Eine Zusammensetzung aus zwei Szenarien, die sich in genügend Codebasen auf dieselbe Weise abspielen, dass das Benennen eines konkreten Falls nichts hinzufügen würde — das Muster Audit-dann-entschlüsseltes-Leck ist der Punkt, nicht der konkrete Slack-Kanal, in dem es geschah.)*

## Wo das wirklich lebt: die Serialisierungsgrenze, nicht die Persistenzschicht

Eine Spalte zu verschlüsseln schützt Daten **im Ruhezustand** — auf der Festplatte, in einem Backup, in einer gestohlenen Datenbankdatei. Es sagt nichts über Daten **im Transit innerhalb des eigenen Prozesses** aus: API-Antworten, strukturierte Logs, ausgehende Webhook-Payloads, alles, was `JsonSerializer.Serialize` auf einem Objekt mit diesem Wert aufruft. Das sind zwei verschiedene Qualitätsmerkmale, die zwei verschiedene Bedrohungen lösen, und eines als Ersatz für das andere zu behandeln, ist genau, wie ein „wir verschlüsseln sensible Daten"-Häkchen einen Audit überlebt, während eine rohe Antwort weiterhin eine Sozialversicherungsnummer in ein Chat-Tool leckt.

Der naheliegende Fix ist ein eigener `JsonConverter<T>` — aber ein Converter ist an einen *Typ* gebunden. Einen für `User` zu schreiben bedeutet, die gesamte Lese-/Schreiblogik des Objekts von Hand neu zu implementieren, nur um zwei von mehreren Feldern abzufangen — und das jedes Mal von Hand zu wiederholen, wenn `User` eine neue Property bekommt. Die Alternative besteht darin, jedes sensible Feld in seinen eigenen Typ zu verpacken (`EncryptedString` statt `string`), damit ein Converter pro Typ etwas Engeres zum Ansteuern hat — und dieser Wrapper sickert in dein Domänenmodell, deine EF-Core-Mappings und jede Stelle, die `user.Email` liest. Keiner der beiden Ansätze skaliert auf „jede Property auf jedem Typ, die das zufällig braucht", was genau die Form des eigentlichen Problems ist.

Die Contract-Customization-API von `System.Text.Json` löst das eigentliche Problem: Ein `JsonTypeInfo`-**Modifier** läuft einmal pro Typ, wenn dessen Serialisierungsvertrag aufgebaut wird, und kann umschreiben, wie eine einzelne Property gelesen oder geschrieben wird — ohne ihren deklarierten Typ zu ändern. Man markiert die Property, nicht den Typ:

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

`User` und `Address` sind gewöhnliche POCOs. Nichts hier sagt „verschlüsselt", abgesehen von einem Attribut, das für EF Core, für einen Unit-Test, für alles, was nicht gezielt danach sucht, bedeutungslos ist. Das ist der Punkt — der Serializer ist das Einzige, das sich darum kümmern muss.

## Der Modifier: `Get` und `Set` für ein Attribut umschreiben

Ein `JsonTypeInfo` legt seine Properties während der Contract-Auflösung als veränderliche Collection offen. Jede `JsonPropertyInfo` trägt einen `AttributeProvider` — die Reflection-Metadaten des zugrunde liegenden Members — und zwei Delegates: `Get`, aufgerufen bei der Serialisierung, und `Set`, aufgerufen bei der Deserialisierung. Ein Modifier ist einfach eine Funktion, die diese Collection durchläuft und diese Delegates für die Properties ersetzt, die ihn interessieren:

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

Drei Details verdienen hier ihren Platz. Erstens die `typeInfo.Kind`-Schutzklausel am Anfang — das Umschreiben von `Get`/`Set` ist nur für `Object`-Contracts sinnvoll; ein `List<T>`- oder `Dictionary<TKey,TValue>`-Contract legt Properties nicht auf dieselbe Weise offen, und die Microsoft-Dokumentation zu `JsonTypeInfo.Properties` ist explizit, dass dieser Mutationspfad für Objekt-Contracts gilt. Früh herauszuspringen ist billig und hält den Modifier korrekt, falls er jemals gegen eine Contract-Art läuft, für die er nicht geschrieben wurde. Zweitens ist die Typprüfung nicht optional — `[Encrypted]` auf einem `int` oder einem `DateTime` scheitert in dem Moment, in dem der Contract aufgebaut wird, mit einer Meldung, die genau Typ und Property benennt, statt einer `InvalidCastException` drei Aufruf-Frames tiefer innerhalb von `System.Text.Json`, beim ersten Versuch, es zu serialisieren. Drittens fängt `Set` nur `FormatException` und `CryptographicException` ab — die beiden Exceptions, die ein echter Entschlüsselungsfehler tatsächlich auslösen kann — und wirft als `JsonException` neu; alles andere propagiert unverändert, weil ein Bug in `IPropertyEncryptor` selbst nicht als „fehlerhafte Eingabe" umetikettiert werden sollte.

Es einzubinden ist eine Zeile auf `JsonSerializerOptions`:

```csharp
var encryptedOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web)
{
    TypeInfoResolver = new DefaultJsonTypeInfoResolver()
        .WithAddedModifier(EncryptionTypeInfoModifier.Create(encryptor))
};
```

## Ein Resolver, Zwei Richtungen

`Get` läuft auf dem Weg hinaus, `Set` läuft auf dem Weg hinein — dieselben `JsonSerializerOptions` übernehmen beides, was praktisch ist, bis es das nicht mehr ist. Wenn ein Endpunkt einen Request-Body akzeptiert und du ihn mit `encryptedOptions` bindest, wird angenommen, dass jede `[Encrypted]`-Property dieses Payloads bereits Ciphertext ist, den dieser Encryptor produziert hat. Ein Client, der ein schlichtes `"jane.doe@example.com"` für `Email` in einer Signup-Anfrage sendet, sendet kein fehlerhaftes JSON — er sendet genau das, was der Feldname besagt. Ohne das `try`/`catch` in `Set` fällt dieser Aufruf direkt in `Convert.FromBase64String` oder `AesGcm.Decrypt` und wirft, was diese zufällig auslösen, mehrere Schichten entfernt von irgendetwas, das erklärt, was tatsächlich schiefging.

Der Fix ist kein cleverer Code, sondern eine klarere Grenze: Entscheide pro Endpunkt, ob der Body, den du liest, Klartext-Eingabe von einem Client oder hin- und hergeschickter Ciphertext aus einer deiner eigenen früheren Antworten ist, und verwende `encryptedOptions` nicht für Ersteres. Die beiden Endpunkte dieser Demo sind beide Reads, also stellt sich die Frage nie — aber sobald du ein `PUT` hinzufügst, das eine neue E-Mail-Adresse akzeptiert, braucht dieser Handler `plainOptions` zum Binden und verschlüsselt den Wert explizit, bevor er persistiert wird, nicht den Resolver, der annimmt, dass jeder eingehende Wert bereits verschlüsselt ist. Die `JsonException` in `Set` existiert für den Fall, dass das trotzdem durchschlüpft: Sie benennt die exakte Property und sagt klar, dass der Wert kein gültiger Ciphertext war, statt dich eine `FormatException` oder eine `AuthenticationTagMismatchException` entschlüsseln zu lassen, die aus dem Inneren eines Drittanbieter-Serializers geworfen wurde.

Das bedeutet auch, dass `/secure/users/{id}` nur für einen Aufrufer eine nützliche Antwort ist, der sie entschlüsseln kann. In dieser Demo ist das bewusst offen gelassen — der Punkt ist, den Mechanismus zu zeigen — aber in einem echten System braucht, wer diesen Endpunkt aufruft, den Key, oder der Endpunkt muss für einen anderen Konsumenten existieren als den, der `/users/{id}` aufruft: einen anderen Backend-Service, einen Batch-Job, etwas, das den echten Wert sehen soll und den Key besitzt, um das zu belegen. Die Antwort zu verschlüsseln ändert nicht, wer die Daten letztlich lesen kann, sondern nur, wer sie beim Überschreiten dieser einen Grenze lesen kann. Ein Aufrufer mit dem Key kann den Klartext genauso frei entschlüsseln, loggen oder weiterleiten, als wäre er nie verschlüsselt worden.

## Der Encryptor Hinter `IPropertyEncryptor`

Der Modifier weiß nicht und kümmert sich nicht darum, wie die Verschlüsselung passiert — er hängt von einem Interface ab:

```csharp
public interface IPropertyEncryptor
{
    string Encrypt(string plaintext);
    string Decrypt(string payload);
}
```

Die Implementierung nutzt AES-GCM, authentifizierte Verschlüsselung — sie erkennt Manipulation, nicht nur das Verbergen von Inhalt — mit einer frischen Zufalls-Nonce pro Aufruf, sodass das Verschlüsseln desselben Wertes zweimal niemals zweimal denselben Ciphertext erzeugt:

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

Die Nonce und der Authentifizierungs-Tag reisen zusammen mit dem Ciphertext im selben Base64-String, sodass `Decrypt` sie nirgendwo anders suchen muss. Das ist auch, warum die Eigenschaft „gleicher Klartext hinein, unterschiedlicher Ciphertext heraus" für eine Demo wichtig ist, die behauptet, produktionsreif zu sein: Ein Feld, das immer zum selben Wert verschlüsselt, ist ein Fingerabdruck, kein Geheimnis — wer zwei Antworten sehen kann, erkennt, ob zwei Nutzer eine E-Mail teilen, ohne jemals eine von beiden zu entschlüsseln.

`Decrypt` prüft, dass der Payload mindestens `NonceSize + TagSize` Bytes umfasst, bevor es versucht, eine Nonce und einen Tag daraus herauszuschneiden — ein kurzer String, der zufällig gültiges Base64 ist (etwa Nutzereingabe, die am falschen Ort landet), würde sonst einen Byte-Array-Slice mit einer unzusammenhängend aussehenden Exception scheitern lassen, statt mit einer Meldung, die sagt, was tatsächlich falsch ist.

## Vorher / Nachher

### Vorher ❌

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

`plainOptions` ist ein Standard-`JsonSerializerOptions`. Die Datenbankspalte war verschlüsselt. Diese Antwort ist es nicht — und es ist die Antwort, nicht die Spalte, die in einem Browser-Dev-Tools-Tab, einem Support-Ticket-Anhang oder einer Slack-Nachricht landet.

### Nachher ✅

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

Derselbe `User`, dieselbe `Address`, derselbe Handler — `encryptedOptions` ist der einzige Unterschied. `Name`, `Street` und `City` bleiben lesbar, weil nichts sie `[Encrypted]` markiert hat; `Email`, `Ssn` und das verschachtelte `Address.PostalCode` sind es nicht mehr, auch innerhalb des verschachtelten Objekts, ohne einen separaten Converter für `Address`.

**Auswirkung:** Der Wert jeder markierten Property wird verschlüsselt, wenn er über diese bestimmten `JsonSerializerOptions` serialisiert wird — die HTTP-Antwort hier, oder überall sonst, wo explizit dieselben Options wiederverwendet werden. Es sagt nichts über direkten Speicherzugriff auf `user.Email`, einen anderen Serializer im selben Prozess, oder einen strukturierten Logger mit eigenem JSON-Formatter aus — das sind separate Pfade, die ihre eigene Kontrolle brauchen, nicht die Annahme, dass diese hier sie schon abdeckt. Das Domänenmodell, das EF-Core-Mapping und das Datenbankschema ändern sich überhaupt nicht.

## Verschlüsselung Ist Keine Redaktion

Bevor man zu diesem Pattern greift, sollte man erst eine einfachere Frage prüfen: Braucht der Aufrufer dieses Feld überhaupt? Ein Endpunkt, der Nutzer für ein internes Admin-Dashboard auflistet, hat vielleicht keinen Grund, `Ssn` in irgendeiner Form zurückzugeben, verschlüsselt oder nicht. Der richtige Fix dort ist ein DTO, das das Feld komplett auslässt — eine Property, die getreu ihren Ciphertext zurückgibt, beantwortet trotzdem eine Frage, die niemand hätte stellen sollen. Einen Wert zu verschlüsseln, den man nicht senden sollte, sendet ihn trotzdem; die Daten haben den Prozess in beiden Fällen verlassen, nur unlesbar für den, der sie nicht haben sollte, und für jeden anderen, der sie auf dem Weg abfängt. Wenn die ehrliche Antwort „diese Antwort sollte dieses Feld nicht tragen" lautet, ist der Fix Projektion, nicht Kryptografie.

Das ist die generelle Form der Entscheidung: Jede dieser Bedrohungen hat eine für sie passende Kontrolle, und sie sind nicht austauschbar.

| Bedarf | Greife zu |
|---|---|
| Gespeicherte Daten schützen | At-Rest- / Spalten-Verschlüsselung |
| Daten auf dem Weg zwischen Client und Server schützen | TLS |
| Keine Felder zurückgeben, die ein Aufrufer nicht braucht | Ein zweckgebundenes DTO, nicht die volle Entität |
| Sensible Werte aus Logs heraushalten | Redaktion oder Property-Filterung in der Logging-Pipeline |
| Bewusst bestimmte Felder eines JSON-Payloads verschlüsseln | Ein `JsonTypeInfo`-Modifier |
| Verhindern, dass ein Aufrufer die Daten eines anderen liest | Autorisierung, nicht Verschlüsselung |

Ein `JsonTypeInfo`-Modifier beantwortet genau die fünfte Zeile. Er ist kein Ersatz für die anderen fünf, und ihn so zu nutzen, verschiebt nur, wo ein Problem lebt, ohne es zu schließen.

## Fallstricke in Produktion

- **Derselbe Resolver, der eine Antwort verschlüsselt, wird versuchen, eine Anfrage zu entschlüsseln.** Wenn ein Endpunkt einen Request-Body mit `encryptedOptions` bindet und der Client einen Klartextwert für eine `[Encrypted]`-Property sendet, ist das aus Sicht des Resolvers keine fehlerhafte Eingabe — es ist ein Wert, der beim Entschlüsseln scheitert. Entscheide pro Endpunkt, ob du deinen eigenen Ciphertext zurückliest oder die Klartext-Eingabe eines Clients, und greife für Letzteres nicht standardmäßig auf den verschlüsselnden Resolver zurück.
- **Das schützt den Serializer, in den du es einbindest — und es für Logs wiederzuverwenden, ist auch nicht der Fix.** Ein Logging-Aufruf wie `logger.LogInformation("{@User}", user)` über einen strukturierten Logger serialisiert in der Regel mit seinem eigenen Formatter, einem, der noch nie von `EncryptionTypeInfoModifier` gehört hat, und schreibt das Klartextobjekt direkt in deinen Log-Sink. Aber selbst dieselben `encryptedOptions` in diesen Logger einzubinden, macht das Ergebnis nicht richtig — eine Logzeile voller Ciphertext erfasst immer noch einen Wert, den sie nicht hätte halten sollen. Redigiere oder entferne sensible Felder direkt in der Logging-Pipeline; reserviere diesen Resolver für Serialisierungspfade, bei denen verschlüsselte Ausgabe tatsächlich das gewünschte Ergebnis ist, wie die HTTP-Antwort selbst.
- **Baue `JsonSerializerOptions` einmal und verwende sie wieder.** Ein Modifier läuft, wenn der `JsonTypeInfo` eines Typs zum ersten Mal aufgelöst wird, und `System.Text.Json` cacht das pro `JsonSerializerOptions`-Instanz. Bei jedem Request neue `JsonSerializerOptions` mit der Resolver-Kette zu konstruieren, wirft diesen Cache weg und baut den gesamten Contract, Property für Property, bei jedem einzelnen Aufruf neu.
- **Eine Property ohne `Set`-Delegate überspringt nicht nur die Entschlüsselung — sie kann dir den völlig falschen Wert zurückgeben.** Der Modifier sichert sich aus gutem Grund mit `if (originalSet is not null)` ab: Eine nur lesbare Property, die auf einem Konstruktorparameter beruht (kein parameterloser Konstruktor, kein beschreibbares Backing-Field), bekommt nie einen Reflection-Setter, also befüllt `System.Text.Json` sie direkt aus dem rohen Konstruktorargument und umgeht `Set` komplett. Die Serialisierung verschlüsselt sie beim Herausgehen weiterhin korrekt. Die Deserialisierung, ohne Setter zum Abfangen, lässt den Ciphertext direkt in den Konstruktor gehen — die Property des resultierenden Objekts enthält Ciphertext, nicht den Originalwert, ohne jede Exception, die darauf hinweist. Behandle jeden markierten Typ als einen, der seinen eigenen getesteten Deserialisierungspfad braucht, auch Typen, die über einen parametrisierten Konstruktor gebaut werden, nicht nur eine allgemeine „sieht es verschlüsselt aus"-Prüfung.
- **Nonce-Wiederverwendung ist der eine Fehler, der die Sicherheitsgarantie von AES-GCM vollständig bricht — und es gibt keine einzige sichere Zahl von Operationen, die man nennen könnte.** Diese Demo erzeugt pro Aufruf eine frische zufällige 96-Bit-Nonce via `RandomNumberGenerator`, was der richtige Standard für einen Property-Level-Encryptor ist. Wie viel Volumen das unter einem Key verträgt, hängt von der Nachrichtengröße ab, davon, wie viele Nachrichten sich diesen Key teilen, und von der Sicherheitsmarge, die dein Bedrohungsmodell tatsächlich braucht — nicht von einer festen Operationszahl. Ein durchsatzstarkes System braucht eine explizite Antwort für Nonce-Tracking und eine separate für Key-Rotation: Wenn du einen Key ausmusterst, muss trotzdem noch etwas die unter dem alten Key verschlüsselten Payloads entschlüsseln können, was bedeutet, dass man versionieren muss, welcher Key welchen Wert verschlüsselt hat.
- **Das ist eine Vertraulichkeitskontrolle, keine Speicherstrategie.** Ciphertext ist für die Datenbank, die ihn schließlich speichert, nicht abfragbar, sortierbar oder indexierbar. Wenn das Feld sowohl persistiert als auch serialisiert wird, brauchst du auch die Antwort der Persistenzschicht — einen `ValueConverter`, Spalten-Verschlüsselung, oder was deine Datenschicht sonst nutzt — und die beiden müssen nicht denselben Key oder auch nur denselben Algorithmus verwenden.
- **Ein Compile-Time-Attribut ist hier keine Compile-Time-Garantie.** `[Encrypted]` auf dem falschen Property-Typ scheitert beim Start, beim ersten Mal, wenn der Contract dieses Typs aufgebaut wird — nicht zur Compile-Zeit, weil dies ein reflexionsbasierter Resolver ist, der Attribute zur Laufzeit liest. Wenn du die stärkere Garantie brauchst, würde die äquivalente Prüfung in einem Roslyn-Source-Generator das abfangen, bevor der Build überhaupt endet.

## Best Practices

1. **Passe die Kontrolle an die tatsächliche Bedrohung an, statt zur eindrucksvollsten zu greifen.** Wenn der echte Fix „dieses Feld nicht mehr zurückgeben" ist, löst ein DTO das in einer Zeile und lässt nichts zum Entschlüsseln übrig. Hebe Verschlüsselung für den Fall auf, in dem der Aufrufer den Wert wirklich braucht und die einzige Frage ist, wie er reist.
2. **Behandle Verschlüsselung an der Serialisierungsgrenze und At-Rest-Verschlüsselung als zwei getrennte Kontrollen.** Jede schützt eine andere Bedrohung (eine geleakte API-Antwort gegen eine gestohlene Datenbankdatei). Lass nicht die eine eine Audit-Anforderung erfüllen, die für die andere gedacht war.
3. **Scheitere laut bei Fehlkonfiguration, in beide Richtungen.** `InvalidOperationException` für den falschen Property-Typ und `JsonException` für Nicht-Ciphertext-Eingabe verwandeln beide einen stillen Datenverarbeitungsfehler in etwas, das beim ersten Smoke-Test scheitert, statt Monate später in einem Postmortem aufzutauchen.
   ```csharp
   if (property.PropertyType != typeof(string))
   {
       throw new InvalidOperationException(
           $"[Encrypted] on '{typeInfo.Type.Name}.{property.Name}' requires a string property...");
   }
   ```
4. **Verwende authentifizierte Verschlüsselung mit einer zufälligen Nonce pro Wert, niemals eine feste.** AES-GCM mit `RandomNumberGenerator.GetBytes` pro Aufruf bedeutet, dass identische Klartexte niemals identische Ciphertexte erzeugen — ein deterministisches Schema leckt Gleichheit, selbst ohne jemals irgendetwas zu entschlüsseln.
5. **Halte den Key aus dem Repository heraus, aus dem du das hier liest — und plane seinen Lebenszyklus, nicht nur seine Speicherung.** Diese Demo lädt zur Klarheit einen Base64-Key aus `appsettings.json`; ein echtes Deployment holt ihn aus einem Key Vault oder Secret Manager, nicht aus einer in die Versionskontrolle committeten Config-Datei. Ihn sicher zu speichern beantwortet für sich allein nicht, was bei einer Key-Rotation passiert: Etwas muss weiterhin wissen, welcher Key welchen Wert verschlüsselt hat, also versioniert ein echtes Deployment seine Keys und entscheidet das im Voraus, nicht erst, wenn die erste Rotation die Entschlüsselung alter Daten bricht.
6. **Teste beide Richtungen explizit, einschließlich der Fehlermodi.** Ein Modifier, der nur durch eine „die Antwort sieht verschlüsselt aus"-Prüfung getestet wird, kann auf dem Deserialisierungspfad trotzdem still kaputt sein. Führe jeden annotierten Typ im Round-Trip durch, einschließlich verschachtelter und Collection-Properties, und prüfe, dass sowohl Klartext-Eingabe als auch Ciphertext mit falschem Key klar scheitern, statt Daten zu korrumpieren oder etwas Unlesbares zu werfen.
7. **Wende explizite Redaktion in der Logging-Pipeline an — gehe nicht davon aus, dass dieser Resolver sie erreicht.** Ein auf eine `JsonSerializerOptions`-Instanz beschränkter Modifier schützt genau die Call-Sites dieser Instanz, und ein strukturierter Logger teilt sie fast nie. Verwende die verschlüsselnden Options für andere *Serialisierungs*-Pfade wieder, die bewusst denselben Ciphertext brauchen, den ein Client sehen würde — einen Background-Job, einen aus demselben Modell gebauten ausgehenden Webhook — aber behandle Logs als eigene Kontrolle.
8. **Greife zu einem Modifier, bevor du zu einem Converter pro Typ greifst.** Ein Converter ändert das gesamte Serialisierungsverhalten eines Typs; ein Modifier ändert bestimmte Properties über alle Typen hinweg, die sie haben, einschließlich solcher, die du noch nicht geschrieben hast. Für ein Querschnittsthema wie „welche Felder sind sensibel" ist das der bessere Standard.

## Fazit

Eine Datenbankspalte zu verschlüsseln beantwortet „was passiert, wenn jemand die Festplatte stiehlt". Es sagt nichts über „was passiert, wenn dieser Wert zum ersten Mal wieder aus dem Prozess serialisiert wird, der ihn gerade entschlüsselt hat" — und die meisten sensiblen Daten verbringen weit mehr ihrer Lebenszeit im Speicher, in einem Antwortkörper oder in einer Logzeile, als sie je in einem Backup verbringen. Ein `JsonTypeInfo`-Modifier schließt genau diese Lücke: Es ist eine Kontrolle zur Serialisierungszeit, beschränkt auf die Properties, die sie wirklich brauchen, die niemals das Domänenmodell, das EF-Core-Mapping oder irgendetwas außer `System.Text.Json` selbst berührt.

Greife dazu, wenn das, was du schützt, „was diese spezielle Serializer-Grenze überschreitet" ist und der Aufrufer den Wert wirklich braucht — nicht, wenn der einfachere Fix ein DTO ist, das das Feld gar nicht zurückgibt, nicht als Ersatz für At-Rest-Verschlüsselung, TLS oder Autorisierung, und nicht als Ersatz für die Redaktion dessen, was dein Logger erfasst — jede dieser Fragen ist eine andere. Und sobald man sich wohl damit fühlt, `Get`/`Set` für ein Attribut umzuschreiben, ist dieselbe `WithAddedModifier`-Kette, wie man feldweise Redaktion für eine niedrigere Vertrauensstufe, Audit-Logging beim Lesen oder Maskierung in Nicht-Produktionsumgebungen implementieren würde — Verschlüsselung ist eine Instanz einer viel allgemeineren Technik: zu ändern, was eine Property an der Serialisierungsgrenze bedeutet, ohne zu ändern, was sie sonst überall bedeutet.
