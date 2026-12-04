---
title: "Stocker des données chiffrées dans votre base de données avec .NET : sécurisé et efficace"
summary: "Protéger les données sensibles est une exigence critique dans toute application moderne. Qu'il s'agisse d'informations personnelles, de mots de passe ou de clés API, nous devons garantir que les données stockées ne restent pas en texte clair en cas de violation."
date: "2025-05-25"
tags: [".NET", "security", "encryption", "EF Core", "Best Practices", "SQLite"]

---

![Chiffré](Encrypted.png)

---

Dans cet article, nous allons voir comment **stocker des données chiffrées** dans une base de données avec **.NET**, en mettant fortement l'accent sur la **sécurité** et l'**efficacité**.

---

## Pourquoi chiffrer les données dans la base de données ?

Même si votre base de données est protégée, si quelqu'un obtient un accès direct et que vos données sont stockées en texte clair, l'impact peut être immédiat et grave.

Le chiffrement vous permet de :

* Éviter l'exposition directe d'informations critiques.
* Ajouter une couche de défense supplémentaire contre les accès non autorisés.
* Respecter des réglementations comme le **RGPD** ou **HIPAA**.

---

## Notre approche : le chiffrement au niveau applicatif

Le chiffrement peut être mis en œuvre au niveau de la base de données, du système d'exploitation ou de l'application. Nous utiliserons la **couche applicative** en .NET, car elle offre flexibilité, portabilité et un contrôle total sur les clés et les algorithmes.

---

## Implémentation avec améliorations

Nous utiliserons :

* L'algorithme de chiffrement symétrique `Aes`.
* La clé et le IV chargés depuis `appsettings.json`.
* Un `ValueConverter` d'EF Core pour automatiser le chiffrement/déchiffrement.
* Un projet d'exemple prêt à l'emploi sur GitHub.

---

## 1. Configuration dans `appsettings.json`

```json
{
  "Encryption": {
    "Key": "g+Rdsg8J8ULr3kKkA1X6lqXH4Bb2+3oOHHGWDWkT1nc=", // base64 de 32 octets
    "IV": "8H9KaNm8fjfGm+q3Nef2QA==" // base64 de 16 octets
  }
}
```

---

## 🔐 Gestion sécurisée des clés en production

Dans cet exemple, nous utilisons `appsettings.json` pour stocker la clé de chiffrement et le IV, par souci de simplicité. Cependant, **dans un environnement de production réel, vous ne devez jamais stocker des clés sensibles directement dans des fichiers de configuration ou dans le code source**.

Parmi les options sécurisées recommandées, on trouve :

* **Azure Key Vault** : clés de chiffrement gérées avec rotation automatique et contrôle d'accès.
* **AWS Secrets Manager** : stockage sécurisé des secrets intégré à IAM et à la journalisation d'audit.
* **Variables d'environnement** : faciles à configurer sur les machines locales et les pipelines CI/CD sans exposer de secrets dans le dépôt.
* **User Secrets (développement uniquement)** : garde les secrets hors du code source pendant le développement.

Exemple de chargement des clés depuis des variables d'environnement :

```csharp
_key = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_KEY")!);
_iv = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_IV")!);
```

> Assurez-vous toujours d'exclure les secrets du contrôle de version et que votre environnement de déploiement est correctement configuré pour fournir ces valeurs de manière sécurisée.

---


## 2. Classe utilitaire de chiffrement

```csharp
using System.Security.Cryptography;
using System.Text;

public class EncryptionHelper
{
    private readonly byte[] _key;
    private readonly byte[] _iv;

    public EncryptionHelper(IConfiguration config)
    {
        _key = Convert.FromBase64String(config["Encryption:Key"]!);
        _iv = Convert.FromBase64String(config["Encryption:IV"]!);
    }

    public string Encrypt(string plainText)
    {
        using var aes = Aes.Create();
        aes.Key = _key;
        aes.IV = _iv;

        using var encryptor = aes.CreateEncryptor();
        using var ms = new MemoryStream();
        using (var cs = new CryptoStream(ms, encryptor, CryptoStreamMode.Write))
        using (var writer = new StreamWriter(cs))
        {
            writer.Write(plainText);
        }

        return Convert.ToBase64String(ms.ToArray());
    }

    public string Decrypt(string cipherText)
    {
        var buffer = Convert.FromBase64String(cipherText);

        using var aes = Aes.Create();
        aes.Key = _key;
        aes.IV = _iv;

        using var decryptor = aes.CreateDecryptor();
        using var ms = new MemoryStream(buffer);
        using var cs = new CryptoStream(ms, decryptor, CryptoStreamMode.Read);
        using var reader = new StreamReader(cs);

        return reader.ReadToEnd();
    }
}
```

---

## 3. Entité et ValueConverter

```csharp
public class User
{
    public int Id { get; set; }
    public string Name { get; set; } = default!;
    public string SSN { get; set; } = default!;
}
```

```csharp
public class AppDbContext : DbContext
{
    private readonly EncryptionHelper _encryption;

    public AppDbContext(DbContextOptions<AppDbContext> options, EncryptionHelper encryption) : base(options)
    {
        _encryption = encryption;
    }

    public DbSet<User> Users => Set<User>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var ssnConverter = new ValueConverter<string, string>(
            v => _encryption.Encrypt(v),
            v => _encryption.Decrypt(v)
        );

        modelBuilder.Entity<User>()
            .Property(u => u.SSN)
            .HasConversion(ssnConverter);
    }
}
```

---

## 4. Injection de dépendances

```csharp
builder.Services.AddSingleton<EncryptionHelper>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite("Data Source=encrypted.db"));
```

---

## 5. Utilisation du contrôleur

```csharp
[ApiController]
[Route("api/users")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _context;

    public UsersController(AppDbContext context)
    {
        _context = context;
    }

    [HttpPost]
    public async Task<IActionResult> Post(User user)
    {
        _context.Users.Add(user);
        await _context.SaveChangesAsync();
        return Ok(user);
    }

    [HttpGet]
    public async Task<IEnumerable<User>> Get() => await _context.Users.ToListAsync();
}
```

---

## 6. Résultat

La propriété `SSN` est stockée chiffrée dans la base de données, mais utilisée dans l'application comme s'il s'agissait de texte clair. Grâce au `ValueConverter`, ce processus est entièrement automatique et efficace.

---

## Exemple sur GitHub

Vous pouvez cloner ou forker le projet complet et fonctionnel :

🔗 [https://github.com/AdrianBailador/EncryptedData](https://github.com/AdrianBailador/EncryptedData)

---

## Réflexions finales

Protéger des données sensibles n'a pas à être compliqué. Avec les outils fournis par .NET, vous pouvez mettre en place un chiffrement robuste avec un minimum de code, de façon sécurisée et efficace. Cette approche est évolutive et idéale pour des champs comme les e-mails, les jetons, les adresses, et bien d'autres.

🔐 **Rappel** : pour stocker des mots de passe, utilisez toujours le **hachage** avec `PBKDF2`, `BCrypt` ou `Argon2`, jamais un chiffrement réversible.

---


