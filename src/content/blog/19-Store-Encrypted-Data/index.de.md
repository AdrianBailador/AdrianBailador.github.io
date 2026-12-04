---
title: "Verschlüsselte Daten in deiner Datenbank speichern mit .NET – sicher und effizient"
summary: "Der Schutz sensibler Daten ist eine kritische Anforderung in jeder modernen Anwendung. Ob personenbezogene Daten, Passwörter oder API-Schlüssel – wir müssen sicherstellen, dass gespeicherte Daten im Fall eines Sicherheitsvorfalls nicht im Klartext vorliegen."
date: "2025-05-25"
tags: [".NET", "security", "encryption", "EF Core", "Best Practices", "SQLite"]

---

![Verschlüsselt](Encrypted.png)

---

In diesem Artikel untersuchen wir, wie man mit **.NET** **verschlüsselte Daten** in einer Datenbank speichert – mit starkem Fokus auf **Sicherheit** und **Effizienz**.

---

## Warum Daten in der Datenbank verschlüsseln?

Selbst wenn deine Datenbank geschützt ist: Wenn jemand direkten Zugriff erhält und deine Daten im Klartext gespeichert sind, kann die Auswirkung sofort und gravierend sein.

Verschlüsselung hilft dir dabei:

* Die direkte Offenlegung kritischer Informationen zu vermeiden.
* Eine zusätzliche Verteidigungsebene gegen unbefugten Zugriff zu schaffen.
* Vorgaben wie die **DSGVO** oder **HIPAA** einzuhalten.

---

## Unser Ansatz: Verschlüsselung auf Anwendungsebene

Verschlüsselung lässt sich auf Datenbank-, Betriebssystem- oder Anwendungsebene umsetzen. Wir verwenden die **Anwendungsebene** in .NET, da sie Flexibilität, Portabilität und volle Kontrolle über Schlüssel und Algorithmen bietet.

---

## Implementierung mit Verbesserungen

Wir verwenden:

* Den symmetrischen Verschlüsselungsalgorithmus `Aes`.
* Schlüssel und IV, geladen aus `appsettings.json`.
* Einen EF Core `ValueConverter` zur Automatisierung von Verschlüsselung/Entschlüsselung.
* Ein lauffertiges Beispielprojekt auf GitHub.

---

## 1. Konfiguration in `appsettings.json`

```json
{
  "Encryption": {
    "Key": "g+Rdsg8J8ULr3kKkA1X6lqXH4Bb2+3oOHHGWDWkT1nc=", // Base64 für 32 Bytes
    "IV": "8H9KaNm8fjfGm+q3Nef2QA==" // Base64 für 16 Bytes
  }
}
```

---

## 🔐 Sichere Schlüsselverwaltung in der Produktion

In diesem Beispiel speichern wir den Verschlüsselungsschlüssel und den IV aus Gründen der Einfachheit in `appsettings.json`. In echten Produktionsumgebungen solltest du jedoch **niemals sensible Schlüssel direkt in Konfigurationsdateien oder im Quellcode speichern**.

Empfohlene sichere Optionen sind unter anderem:

* **Azure Key Vault**: verwaltete Verschlüsselungsschlüssel mit automatischer Rotation und Zugriffskontrolle.
* **AWS Secrets Manager**: sichere Speicherung von Secrets, integriert mit IAM und Audit-Logging.
* **Umgebungsvariablen**: einfach auf lokalen Rechnern und in CI/CD-Pipelines zu konfigurieren, ohne Secrets im Repository offenzulegen.
* **User Secrets (nur für die Entwicklung)**: hält Secrets während der Entwicklung aus dem Quellcode heraus.

Beispiel für das Laden von Schlüsseln aus Umgebungsvariablen:

```csharp
_key = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_KEY")!);
_iv = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_IV")!);
```

> Stelle immer sicher, dass Secrets aus der Versionskontrolle ausgeschlossen sind und deine Deployment-Umgebung so konfiguriert ist, dass diese Werte sicher bereitgestellt werden.

---


## 2. Encryption-Helper-Klasse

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

## 3. Entity und ValueConverter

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

## 4. Dependency Injection

```csharp
builder.Services.AddSingleton<EncryptionHelper>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite("Data Source=encrypted.db"));
```

---

## 5. Verwendung des Controllers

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

## 6. Ergebnis

Die Eigenschaft `SSN` wird verschlüsselt in der Datenbank gespeichert, innerhalb der Anwendung jedoch wie Klartext verwendet. Dank des `ValueConverter` läuft dieser Prozess vollständig automatisch und effizient ab.

---

## GitHub-Beispiel

Du kannst das vollständige, funktionierende Projekt klonen oder forken:

🔗 [https://github.com/AdrianBailador/EncryptedData](https://github.com/AdrianBailador/EncryptedData)

---

## Abschließende Gedanken

Der Schutz sensibler Daten muss nicht kompliziert sein. Mit den Werkzeugen, die .NET bietet, kannst du mit minimalem Code eine robuste Verschlüsselung umsetzen – sicher und effizient. Dieser Ansatz ist skalierbar und eignet sich ideal für Felder wie E-Mails, Tokens, Adressen und mehr.

🔐 **Hinweis**: Verwende beim Speichern von Passwörtern immer **Hashing** mit `PBKDF2`, `BCrypt` oder `Argon2`, niemals reversible Verschlüsselung.

---


