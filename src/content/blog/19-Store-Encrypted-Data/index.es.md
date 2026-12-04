---
title: "Almacenar datos cifrados en tu base de datos con .NET: seguro y eficiente"
summary: "Proteger los datos sensibles es un requisito crítico en cualquier aplicación moderna. Ya sea información personal, contraseñas o claves de API, debemos garantizar que los datos almacenados no queden en texto plano en caso de una brecha de seguridad."
date: "2025-05-25"
tags: [".NET", "security", "encryption", "EF Core", "Best Practices", "SQLite"]

---

![Cifrado](Encrypted.png)

---

En este artículo exploraremos cómo **almacenar datos cifrados** en una base de datos usando **.NET**, con un fuerte enfoque en la **seguridad** y la **eficiencia**.

---

## ¿Por qué cifrar los datos en la base de datos?

Incluso si tu base de datos está protegida, si alguien obtiene acceso directo y tus datos están almacenados en texto plano, el impacto puede ser inmediato y grave.

El cifrado te ayuda a:

* Evitar la exposición directa de información crítica.
* Añadir una capa extra de defensa frente a accesos no autorizados.
* Cumplir con normativas como el **RGPD** o **HIPAA**.

---

## Nuestro enfoque: cifrado a nivel de aplicación

El cifrado se puede implementar a nivel de base de datos, de sistema operativo o de aplicación. Nosotros usaremos la **capa de aplicación** en .NET, ya que ofrece flexibilidad, portabilidad y control total sobre las claves y los algoritmos.

---

## Implementación con mejoras

Usaremos:

* El algoritmo de cifrado simétrico `Aes`.
* La clave y el IV cargados desde `appsettings.json`.
* Un `ValueConverter` de EF Core para automatizar el cifrado/descifrado.
* Un proyecto de ejemplo listo para ejecutar en GitHub.

---

## 1. Configuración en `appsettings.json`

```json
{
  "Encryption": {
    "Key": "g+Rdsg8J8ULr3kKkA1X6lqXH4Bb2+3oOHHGWDWkT1nc=", // base64 de 32 bytes
    "IV": "8H9KaNm8fjfGm+q3Nef2QA==" // base64 de 16 bytes
  }
}
```

---

## 🔐 Gestión segura de claves en producción

En este ejemplo usamos `appsettings.json` para almacenar la clave de cifrado y el IV por simplicidad. Sin embargo, **en entornos de producción reales nunca deberías almacenar claves sensibles directamente en archivos de configuración o en el código fuente**.

Entre las opciones seguras recomendadas se incluyen:

* **Azure Key Vault**: claves de cifrado administradas con rotación automática y control de acceso.
* **AWS Secrets Manager**: almacenamiento seguro de secretos integrado con IAM y registro de auditoría.
* **Variables de entorno**: fáciles de configurar en máquinas locales y pipelines de CI/CD sin exponer secretos en el repositorio.
* **User Secrets (solo para desarrollo)**: mantiene los secretos fuera del código fuente durante el desarrollo.

Ejemplo de carga de claves desde variables de entorno:

```csharp
_key = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_KEY")!);
_iv = Convert.FromBase64String(Environment.GetEnvironmentVariable("ENCRYPTION_IV")!);
```

> Asegúrate siempre de excluir los secretos del control de versiones y de que tu entorno de despliegue esté correctamente configurado para proporcionar estos valores de forma segura.

---


## 2. Clase auxiliar de cifrado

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

## 3. Entidad y ValueConverter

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

## 4. Inyección de dependencias

```csharp
builder.Services.AddSingleton<EncryptionHelper>();
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlite("Data Source=encrypted.db"));
```

---

## 5. Uso del controlador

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

## 6. Resultado

La propiedad `SSN` se almacena cifrada en la base de datos, pero se usa dentro de la aplicación como si fuera texto plano. Gracias al `ValueConverter`, este proceso es completamente automático y eficiente.

---

## Ejemplo en GitHub

Puedes clonar o hacer fork del proyecto completo y funcional:

🔗 [https://github.com/AdrianBailador/EncryptedData](https://github.com/AdrianBailador/EncryptedData)

---

## Reflexiones finales

Proteger datos sensibles no tiene por qué ser difícil. Con las herramientas que ofrece .NET, puedes implementar un cifrado robusto con muy poco código, de forma segura y eficiente. Este enfoque es escalable e ideal para campos como correos electrónicos, tokens, direcciones y mucho más.

🔐 **Recuerda**: al almacenar contraseñas, utiliza siempre **hashing** con `PBKDF2`, `BCrypt` o `Argon2`, nunca cifrado reversible.

---


