---
title: "Votre Colonne de Base de Données Est Chiffrée. Votre Réponse JSON Ne l'Est Pas."
summary: "Un value converter EF Core peut chiffrer une colonne de base de données avant qu'elle n'atteigne le stockage, mais l'entité revient sous forme de simples strings C# dès que l'application la lit — et System.Text.Json sérialise ces valeurs exactement comme tout le reste. Voici comment un modifier de JsonTypeInfo chiffre des properties spécifiques à la frontière de la sérialisation avec AES-GCM, sans toucher au modèle de domaine ni au mapping de base de données, où ce contrôle aide, où il n'aide pas, et pourquoi il doit fonctionner aux côtés de la minimisation des données et de la rédaction des logs, pas les remplacer."
date: "2026-10-18"
tags: ["dotnet", "csharp", "security", "systemtextjson", "encryption"]
heroImage: "hero.png"
---

![Votre Colonne de Base de Données Est Chiffrée. Votre Réponse JSON Ne l'Est Pas. – par Adrian Bailador Panero](hero.png)

## Code

Démo complète et exécutable, avec tests : [stj-property-encryption-dotnet](https://github.com/AdrianBailador/stj-property-encryption-dotnet).

## La Fuite que Personne n'a Signalée dans la Revue de Sécurité

Un audit SOC 2 il y a deux ans a signalé des PII client assises en texte clair dans la base de données. Le correctif était le standard : un `ValueConverter` EF Core enveloppant `Email` et `Ssn` en AES avant `SaveChangesAsync`, les déchiffrant au passage dans le `DbContext`. L'audit s'est clôturé. Tout le monde est passé à autre chose.

Le mois dernier, un ingénieur support en train de déboguer un problème de facturation a collé la réponse brute de `GET /api/users/42` dans un canal Slack partagé pour montrer à un collègue ce que renvoyait l'API. La réponse contenait l'email et le numéro de sécurité sociale d'un client, là, en JSON, en texte clair, pour que n'importe qui dans ce canal puisse le lire — et pour que les serveurs de Slack eux-mêmes le stockent indéfiniment.

La base de données n'a jamais été le problème. `EncryptionHelper` et le `ValueConverter` ont fait exactement ce pour quoi ils ont été construits : rien n'atteint le disque non chiffré. Mais EF Core déchiffre ces colonnes en simples strings C# dès qu'il hydrate l'entité, parce que l'application a besoin des vraies valeurs pour en faire quoi que ce soit d'utile. À partir de là, `Email` et `Ssn` ne sont plus que des properties `string` sur un POCO — et chaque sérialiseur du processus, `System.Text.Json` inclus, les traite exactement comme `Name` ou `City`. La colonne était chiffrée. L'objet en mémoire ne l'était pas. La réponse non plus.

*(Un composite de deux scénarios qui se déroulent de la même façon dans suffisamment de codebases pour que nommer un cas précis n'ajoute rien — le schéma audit-puis-fuite-déchiffrée est le sujet, pas le canal Slack particulier où c'est arrivé.)*

## Où Cela Vit Réellement : la Frontière de Sérialisation, Pas la Couche de Persistance

Chiffrer une colonne protège les données **au repos** — sur disque, dans une sauvegarde, dans un fichier de base de données volé. Cela ne dit rien des données **en transit à l'intérieur de votre propre processus** : réponses d'API, logs structurés, payloads de webhook sortants, tout ce qui appelle `JsonSerializer.Serialize` sur un objet contenant cette valeur. Ce sont deux attributs de qualité différents résolvant deux menaces différentes, et traiter l'un comme substitut de l'autre, c'est comment une case « nous chiffrons les données sensibles » survit à un audit tandis qu'une réponse brute continue de faire fuiter un numéro de sécurité sociale dans un outil de chat.

Le correctif évident est un `JsonConverter<T>` personnalisé — mais un converter est attaché à un *type*. En écrire un pour `User` signifie recoder à la main toute la logique de lecture/écriture de l'objet juste pour intercepter deux champs parmi plusieurs, et le refaire à la main chaque fois que `User` gagne une nouvelle property. L'alternative consiste à envelopper chaque champ sensible dans son propre type (`EncryptedString` au lieu de `string`) pour qu'un converter par type ait quelque chose de plus étroit à cibler — et ce wrapper s'infiltre dans votre modèle de domaine, vos mappings EF Core, et partout où l'on lit `user.Email`. Aucune des deux approches ne s'adapte à « n'importe quelle property sur n'importe quel type qui s'avère en avoir besoin », ce qui est exactement la forme du vrai problème.

L'API de personnalisation de contrat de `System.Text.Json` résout le vrai problème : un **modifier** de `JsonTypeInfo` s'exécute une fois par type, quand son contrat de sérialisation est construit, et peut réécrire comment n'importe quelle property individuelle est lue ou écrite — sans changer son type déclaré. Vous marquez la property, pas le type :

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

`User` et `Address` sont des POCO ordinaires. Rien ici ne dit « chiffré » au-delà d'un attribut qui ne veut rien dire pour EF Core, pour un unit test, pour tout ce qui ne le cherche pas spécifiquement. C'est le but — le sérialiseur est la seule chose qui a besoin de s'en préoccuper.

## Le Modifier : Réécrire `Get` et `Set` pour un Attribut

Un `JsonTypeInfo` expose ses properties comme une collection mutable pendant la résolution du contrat. Chaque `JsonPropertyInfo` porte un `AttributeProvider` — les métadonnées de réflexion du membre sous-jacent — et deux delegates : `Get`, appelé lors de la sérialisation, et `Set`, appelé lors de la désérialisation. Un modifier est simplement une fonction qui parcourt cette collection et remplace ces delegates pour les properties qui l'intéressent :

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

Trois détails méritent leur place ici. D'abord, le garde `typeInfo.Kind` au début — réécrire `Get`/`Set` n'a de sens que pour des contrats `Object` ; un contrat `List<T>` ou `Dictionary<TKey,TValue>` n'expose pas les properties de la même façon, et la documentation Microsoft pour `JsonTypeInfo.Properties` est explicite sur le fait que ce chemin de mutation s'applique aux contrats d'objet. Sortir tôt est peu coûteux et garde le modifier correct s'il s'exécute un jour contre un type de contrat pour lequel il n'a pas été écrit. Ensuite, la vérification de type n'est pas optionnelle — `[Encrypted]` sur un `int` ou un `DateTime` échoue au moment où le contrat est construit, avec un message nommant le type et la property exacts, au lieu d'un `InvalidCastException` trois frames d'appel plus bas dans `System.Text.Json` la première fois que quelque chose tente de le sérialiser. Enfin, `Set` n'attrape que `FormatException` et `CryptographicException` — les deux exceptions qu'un véritable échec de déchiffrement peut réellement lever — et relance en `JsonException` ; tout le reste se propage inchangé, car un bug dans `IPropertyEncryptor` lui-même ne devrait pas être réétiqueté comme « mauvaise entrée ».

Le brancher ne prend qu'une ligne sur `JsonSerializerOptions` :

```csharp
var encryptedOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web)
{
    TypeInfoResolver = new DefaultJsonTypeInfoResolver()
        .WithAddedModifier(EncryptionTypeInfoModifier.Create(encryptor))
};
```

## Un Resolver, Deux Directions

`Get` s'exécute à la sortie, `Set` s'exécute à l'entrée — les mêmes `JsonSerializerOptions` gèrent les deux, ce qui est pratique jusqu'au moment où ça ne l'est plus. Si un endpoint accepte un corps de requête et que vous le bindez avec `encryptedOptions`, chaque property `[Encrypted]` de ce payload est supposée être déjà du ciphertext produit par cet encryptor. Un client envoyant un `"jane.doe@example.com"` en clair pour `Email` sur une requête d'inscription n'envoie pas du JSON malformé — il envoie exactement ce que le nom du champ indique. Sans le `try`/`catch` dans `Set`, cet appel tombe directement dans `Convert.FromBase64String` ou `AesGcm.Decrypt` et fait remonter n'importe quelle exception qu'ils lèvent, plusieurs couches loin de tout ce qui explique ce qui s'est réellement mal passé.

Le correctif n'est pas un code plus malin, c'est une frontière plus claire : décidez par endpoint si le corps que vous lisez est une entrée en texte clair d'un client ou du ciphertext revenu de l'une de vos propres réponses précédentes, et n'utilisez pas `encryptedOptions` pour le premier cas. Les deux endpoints de cette démo sont tous deux des lectures, donc la question ne se pose jamais — mais dès que vous ajoutez un `PUT` acceptant une nouvelle adresse email, ce handler a besoin de `plainOptions` pour le binding, en chiffrant la valeur explicitement avant qu'elle ne soit persistée, pas du resolver qui suppose que chaque valeur entrante est déjà chiffrée. Le `JsonException` dans `Set` existe pour le cas où cela passe quand même à travers : il nomme la property exacte et dit clairement que la valeur n'était pas du ciphertext valide, au lieu de vous laisser décoder un `FormatException` ou une `AuthenticationTagMismatchException` levée de l'intérieur d'un sérialiseur tiers.

Cela signifie aussi que `/secure/users/{id}` n'est une réponse utile que pour un appelant capable de la déchiffrer. Dans cette démo, c'est laissé délibérément ouvert — le but est de montrer le mécanisme — mais dans un système réel, quiconque appelle cet endpoint a besoin de la clé, ou l'endpoint doit exister pour un consommateur différent de celui qui appelle `/users/{id}` : un autre service backend, un batch job, quelque chose censé voir la vraie valeur et détenant la clé pour le prouver. Chiffrer la réponse ne change pas qui peut finalement lire les données, seulement qui peut les lire en traversant cette frontière précise. Un appelant détenant la clé peut déchiffrer, loguer ou transmettre le texte clair exactement aussi librement que s'il n'avait jamais été chiffré.

## L'Encryptor Derrière `IPropertyEncryptor`

Le modifier ne sait pas, et ne se soucie pas, de comment le chiffrement se produit — il dépend d'une interface :

```csharp
public interface IPropertyEncryptor
{
    string Encrypt(string plaintext);
    string Decrypt(string payload);
}
```

L'implémentation utilise AES-GCM, qui est un chiffrement authentifié — il détecte la falsification, pas seulement le fait de cacher le contenu — avec un nonce aléatoire frais à chaque appel, de sorte que chiffrer deux fois la même valeur ne produit jamais deux fois le même ciphertext :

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

Le nonce et le tag d'authentification voyagent avec le ciphertext dans la même chaîne base64, donc `Decrypt` n'a nulle part ailleurs où les chercher. C'est aussi pourquoi la propriété « même texte clair en entrée, ciphertext différent en sortie » compte pour une démo qui prétend avoir une forme de production : un champ qui chiffre toujours vers la même valeur est une empreinte digitale, pas un secret — quiconque peut voir deux réponses peut dire si deux utilisateurs partagent un email sans jamais déchiffrer l'un ou l'autre.

`Decrypt` vérifie que le payload fait au moins `NonceSize + TagSize` octets avant de tenter d'en extraire un nonce et un tag — une chaîne courte qui se trouve être du base64 valide (une entrée utilisateur atterrissant au mauvais endroit, par exemple) échouerait sinon un découpage de tableau d'octets avec une exception d'apparence sans rapport plutôt qu'un message disant ce qui ne va réellement pas.

## Avant / Après

### Avant ❌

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

`plainOptions` est des `JsonSerializerOptions` par défaut. La colonne de base de données était chiffrée. Cette réponse ne l'est pas — et c'est la réponse, pas la colonne, qui finit dans un onglet dev tools de navigateur, une pièce jointe de ticket support, ou un message Slack.

### Après ✅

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

Même `User`, même `Address`, même handler — `encryptedOptions` est l'unique différence. `Name`, `Street` et `City` restent lisibles car rien ne les a marqués `[Encrypted]` ; `Email`, `Ssn` et le `Address.PostalCode` imbriqué ne le sont pas, y compris à l'intérieur de l'objet imbriqué, sans converter séparé pour `Address`.

**Impact :** la valeur de chaque property marquée est chiffrée quand elle est sérialisée via ces `JsonSerializerOptions` spécifiques — la réponse HTTP ici, ou partout ailleurs qui réutilise explicitement les mêmes options. Cela ne dit rien d'un accès direct en mémoire à `user.Email`, d'un sérialiseur différent dans le même processus, ou d'un logger structuré avec son propre formateur JSON — ce sont des chemins séparés qui nécessitent leur propre contrôle, pas une supposition que celui-ci les couvre déjà. Le modèle de domaine, le mapping EF Core et le schéma de base de données ne changent pas du tout.

## Le Chiffrement N'est Pas la Rédaction

Avant de recourir à ce pattern, vérifiez d'abord une question plus simple : l'appelant a-t-il seulement besoin de ce champ ? Un endpoint qui liste les utilisateurs pour un dashboard admin interne n'a peut-être aucune raison de renvoyer `Ssn` sous quelque forme que ce soit, chiffrée ou non. Le bon correctif là est un DTO qui omet entièrement le champ — une property qui renvoie fidèlement son ciphertext répond toujours à une question que personne n'aurait dû poser. Chiffrer une valeur que vous ne devriez pas envoyer l'envoie quand même ; les données ont quitté le processus dans les deux cas, simplement illisibles pour qui ne devrait pas les avoir et pour quiconque les intercepte en chemin. Si la réponse honnête est « cette réponse ne devrait pas porter ce champ », le correctif est la projection, pas la cryptographie.

C'est la forme générale de la décision : chacune de ces menaces a un contrôle conçu pour elle, et ils ne sont pas interchangeables.

| Besoin | Recourir à |
|---|---|
| Protéger les données stockées | Chiffrement at-rest / au niveau colonne |
| Protéger les données en transit entre client et serveur | TLS |
| Ne pas renvoyer des champs dont un appelant n'a pas besoin | Un DTO dédié, pas l'entité complète |
| Garder les valeurs sensibles hors des logs | Rédaction ou filtrage de properties dans le pipeline de logging |
| Chiffrer délibérément des champs spécifiques d'un payload JSON | Un modifier de `JsonTypeInfo` |
| Empêcher un appelant de lire les données d'un autre appelant | Autorisation, pas chiffrement |

Un modifier de `JsonTypeInfo` répond exactement à la cinquième ligne. Ce n'est pas un substitut aux cinq autres, et l'utiliser comme tel ne fait que déplacer où vit un problème sans le résoudre.

## Pièges en Production

- **Le même resolver qui chiffre une réponse essaiera de déchiffrer une requête.** Si un endpoint bind un corps de requête avec `encryptedOptions` et que le client envoie une valeur en clair pour une property `[Encrypted]`, ce n'est pas une entrée malformée du point de vue du resolver — c'est une valeur qui échoue au déchiffrement. Décidez par endpoint si vous relisez votre propre ciphertext ou l'entrée en texte clair d'un client, et ne faites pas du resolver qui chiffre le défaut pour ce dernier cas.
- **Cela protège le sérialiseur dans lequel vous le branchez — et le réutiliser pour les logs n'est pas non plus le correctif.** Un appel de logging comme `logger.LogInformation("{@User}", user)` via un logger structuré sérialise généralement avec son propre formateur, un qui n'a jamais entendu parler d'`EncryptionTypeInfoModifier`, et écrit l'objet en clair directement dans votre sink de logs. Mais même brancher les mêmes `encryptedOptions` dans ce logger ne rend pas le résultat correct — une ligne de log pleine de ciphertext capture quand même une valeur qu'elle n'avait aucune raison de détenir. Rédigez ou supprimez les champs sensibles directement dans le pipeline de logging ; réservez ce resolver aux chemins de sérialisation où le résultat chiffré est réellement le résultat souhaité, comme la réponse HTTP elle-même.
- **Construisez `JsonSerializerOptions` une fois et réutilisez-les.** Un modifier s'exécute quand le `JsonTypeInfo` d'un type est résolu pour la première fois, et `System.Text.Json` cache cela par instance de `JsonSerializerOptions`. Construire de nouvelles `JsonSerializerOptions` avec la chaîne de resolvers à chaque requête jette ce cache et reconstruit tout le contrat, property par property, à chaque appel individuel.
- **Une property sans delegate `Set` ne fait pas que sauter le déchiffrement — elle peut vous renvoyer carrément la mauvaise valeur.** Le modifier se protège avec `if (originalSet is not null)` pour une raison : une property en lecture seule adossée à un paramètre de constructeur (pas de constructeur sans paramètre, pas de backing field avec setter) n'obtient jamais de setter par réflexion, donc `System.Text.Json` la remplit directement depuis l'argument brut du constructeur, contournant `Set` entièrement. La sérialisation la chiffre toujours correctement à la sortie. La désérialisation, sans setter à intercepter, laisse le ciphertext aller droit dans le constructeur — la property de l'objet résultant contient du ciphertext, pas la valeur originale, sans aucune exception pour le signaler. Traitez chaque type que vous marquez comme ayant besoin de son propre chemin de désérialisation testé, y compris les types construits via un constructeur paramétré, pas seulement une assertion générique « est-ce que ça ressemble à du chiffré ».
- **La réutilisation de nonce est la seule erreur qui brise complètement la garantie de sécurité d'AES-GCM — et il n'existe pas de nombre unique d'opérations sûres à citer.** Cette démo génère un nonce aléatoire frais de 96 bits par appel via `RandomNumberGenerator`, ce qui est le bon défaut pour un encryptor au niveau property. Le volume que cela tolère sous une même clé dépend de la taille des messages, du nombre de messages partageant cette clé, et de la marge de sécurité que votre modèle de menace exige réellement — pas d'un nombre fixe d'opérations. Un système à haut débit a besoin d'une réponse explicite pour le suivi des nonces, et d'une autre séparée pour la rotation des clés : quand vous retirez une clé, quelque chose doit encore pouvoir déchiffrer les payloads chiffrés sous l'ancienne, ce qui signifie versionner quelle clé a chiffré quelle valeur.
- **C'est un contrôle de confidentialité, pas une stratégie de stockage.** Le ciphertext n'est ni interrogeable, ni triable, ni indexable par la base de données qui finira par le stocker. Si le champ est à la fois persisté et sérialisé, vous avez aussi besoin de la réponse de la couche de persistance — un `ValueConverter`, un chiffrement au niveau colonne, ou ce qu'utilise votre couche de données — et les deux n'ont pas besoin d'utiliser la même clé ni même le même algorithme.
- **Un attribut à la compilation n'est pas une garantie à la compilation ici.** `[Encrypted]` sur le mauvais type de property échoue au démarrage, la première fois que le contrat de ce type est construit — pas à la compilation, car c'est un resolver basé sur la réflexion qui lit les attributs à l'exécution. Si vous avez besoin de la garantie plus forte, la vérification équivalente dans un source generator Roslyn l'attraperait avant même que le build ne se termine.

## Bonnes Pratiques

1. **Adaptez le contrôle à la menace réelle plutôt que de recourir au plus impressionnant.** Si le vrai correctif est « arrêter de renvoyer ce champ », un DTO le résout en une ligne et ne laisse rien à déchiffrer. Réservez le chiffrement au cas où l'appelant a réellement besoin de la valeur et où la seule question est comment elle voyage.
2. **Traitez le chiffrement à la frontière de sérialisation et le chiffrement at-rest comme deux contrôles séparés.** Chacun protège une menace différente (une réponse d'API qui a fuité contre un fichier de base de données volé). Ne laissez pas l'un satisfaire une exigence d'audit destinée à l'autre.
3. **Échouez bruyamment en cas de mauvaise configuration, dans les deux sens.** `InvalidOperationException` pour le mauvais type de property et `JsonException` pour une entrée non-ciphertext transforment tous les deux un bug silencieux de traitement de données en quelque chose qui échoue au premier smoke test plutôt que de surgir dans un post-mortem des mois plus tard.
   ```csharp
   if (property.PropertyType != typeof(string))
   {
       throw new InvalidOperationException(
           $"[Encrypted] on '{typeInfo.Type.Name}.{property.Name}' requires a string property...");
   }
   ```
4. **Utilisez un chiffrement authentifié avec un nonce aléatoire par valeur, jamais un nonce fixe.** AES-GCM avec `RandomNumberGenerator.GetBytes` à chaque appel signifie que des textes clairs identiques ne produisent jamais des ciphertexts identiques — un schéma déterministe fait fuiter l'égalité même sans jamais rien déchiffrer.
5. **Gardez la clé hors du dépôt depuis lequel vous lisez ceci — et planifiez son cycle de vie, pas seulement son stockage.** Cette démo charge une clé base64 depuis `appsettings.json` pour la clarté ; un déploiement réel la tire d'un key vault ou d'un gestionnaire de secrets, pas d'un fichier de config commité dans le contrôle de version. La stocker en sécurité ne répond pas à elle seule à ce qui se passe quand la clé tourne : quelque chose doit encore savoir quelle clé a chiffré quelle valeur, donc un déploiement réel versionne ses clés et décide de cela à l'avance, pas quand la première rotation casse le déchiffrement des anciennes données.
6. **Testez les deux directions explicitement, y compris les modes d'échec.** Un modifier qui n'est exercé que par une assertion « la réponse a l'air chiffrée » peut quand même être silencieusement cassé sur le chemin de désérialisation. Faites un round-trip de chaque type annoté, y compris les properties imbriquées et de collection, et vérifiez que l'entrée en clair comme le ciphertext avec la mauvaise clé échouent clairement au lieu de corrompre des données ou de lever quelque chose d'illisible.
7. **Appliquez une rédaction explicite dans le pipeline de logging — ne supposez pas que ce resolver l'atteint.** Un modifier scopé à une instance de `JsonSerializerOptions` protège exactement les sites d'appel de cette instance, et un logger structuré ne la partage presque jamais. Réutilisez les options de chiffrement pour d'autres chemins de *sérialisation* qui ont délibérément besoin du même ciphertext qu'un client verrait — un background job, un webhook sortant construit à partir du même modèle — mais traitez les logs comme leur propre contrôle.
8. **Préférez un modifier à un converter par type.** Un converter change tout le comportement de sérialisation d'un type ; un modifier change des properties spécifiques sur tous les types qui les possèdent, y compris ceux que vous n'avez pas encore écrits. Pour une préoccupation transverse comme « quels champs sont sensibles », c'est le meilleur défaut.

## Conclusion

Chiffrer une colonne de base de données répond à « que se passe-t-il si quelqu'un vole le disque ». Cela ne dit rien de « que se passe-t-il la première fois que cette valeur est sérialisée hors du processus qui vient juste de la déchiffrer » — et la plupart des données sensibles passent bien plus de leur vie en mémoire, dans un corps de réponse, ou dans une ligne de log, qu'elles n'en passent assises dans une sauvegarde. Un modifier de `JsonTypeInfo` referme cet écart précis : c'est un contrôle au moment de la sérialisation, scopé aux properties qui en ont réellement besoin, qui ne touche jamais le modèle de domaine, le mapping EF Core, ni rien qui ne soit `System.Text.Json` lui-même.

Recourez à ceci quand ce que vous protégez, c'est « ce qui traverse la frontière de ce sérialiseur spécifique », et que l'appelant a réellement besoin de la valeur — pas quand le correctif le plus simple est un DTO qui ne renvoie pas le champ du tout, pas comme substitut au chiffrement at-rest, au TLS ou à l'autorisation, et pas comme remplacement de la rédaction de ce que capture votre logger, chacun répondant à une question différente. Et une fois à l'aise avec la réécriture de `Get`/`Set` pour un attribut, cette même chaîne `WithAddedModifier` est la façon dont vous implémenteriez la rédaction au niveau champ pour un niveau de confiance inférieur, un logging d'audit à la lecture, ou un masquage dans des environnements hors production — le chiffrement est une instance d'une technique beaucoup plus générale : changer ce qu'une property signifie à la frontière de sérialisation sans changer ce qu'elle signifie ailleurs.
