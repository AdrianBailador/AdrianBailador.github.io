---
title: "Passkeys en ASP.NET Core 10: autenticación sin contraseña con Identity"
summary: "ASP.NET Core Identity en .NET 10 incorpora soporte nativo para passkeys WebAuthn/FIDO2. Así es como funcionan realmente el registro y el inicio de sesión por debajo, qué hacen por ti MakePasskeyCreationOptionsAsync y PasskeySignInAsync, y dónde la implementación se detiene deliberadamente antes de convertirse en una librería WebAuthn completa."
date: "2026-07-21"
tags: ["dotnet", "csharp", "aspnetcore", "identity", "security", "passkeys", "webauthn", "authentication"]
heroImage: "Passkeys.png"
---

![Passkeys en ASP.NET Core 10: autenticación sin contraseña con Identity – por Adrian Bailador Panero](Passkeys.png)

Cada flujo de restablecimiento de contraseña que has construido es una pequeña admisión de derrota. El usuario ha olvidado un secreto que, para empezar, nunca debería haber tenido que recordar, así que ahora le envías un enlace de duración limitada por correo y confías en que nadie lo intercepte. Multiplica eso por una base de datos llena de contraseñas hasheadas que suponen una responsabilidad permanente ante cualquier brecha, y no es de extrañar que "eliminar las contraseñas" lleve siendo el objetivo declarado de la industria desde hace casi una década.

.NET 10 es la primera versión en la que ASP.NET Core Identity puede hacerlo de forma realmente nativa. Sin paquetes WebAuthn de terceros, sin implementar la ceremonia FIDO2 a mano: `SignInManager` y `UserManager` han incorporado nuevos métodos que gestionan directamente el registro y la autenticación con passkeys. Tiene un alcance acotado, tiene aristas afiladas, y desde luego no es una librería WebAuthn de propósito general. Pero para el escenario que la mayoría de aplicaciones realmente tiene — "que nuestros usuarios puedan iniciar sesión con Windows Hello / Face ID / una llave de seguridad en lugar de una contraseña" — ahora viene integrado de serie.

## Attestation y Assertion, en términos sencillos

WebAuthn tiene su propio vocabulario, y merece la pena fijarlo antes de ver código:

- **Attestation** es el registro. El navegador pide a un autenticador (un autenticador de plataforma como Windows Hello, o una llave física) que genere un nuevo par de claves pública/privada. La clave privada nunca sale del dispositivo. El servidor recibe la clave pública y la almacena.
- **Assertion** es el inicio de sesión. El servidor envía un desafío nuevo, el autenticador lo firma con la clave privada generada durante la attestation, y el servidor verifica esa firma contra la clave pública almacenada.

Nunca viaja nada secreto por la red. No hay base de datos de contraseñas que pueda sufrir una brecha, porque no existe ningún secreto compartido: solo claves públicas inútiles para un atacante sin la clave privada correspondiente, encerrada en el dispositivo del usuario.

## Lo que ASP.NET Core Identity realmente soporta

La documentación es explícita sobre el alcance: *"La implementación de passkeys en ASP.NET Core Identity está deliberadamente acotada a escenarios de autenticación. No pretende ser una librería WebAuthn de propósito general."* En concreto, eso significa tres escenarios soportados:

- **Añadir una passkey a una cuenta existente** — un usuario con una cuenta basada en contraseña registra una passkey como método adicional de inicio de sesión.
- **Creación de cuenta sin contraseña** — una cuenta nueva creada con una passkey y sin contraseña alguna.
- **Inicio de sesión sin contraseña** — autenticarse únicamente con la passkey, sin ningún prompt de contraseña.

Y unas cuantas cosas que deliberadamente no hace:

- Sin validación de la declaración de attestation por defecto (más sobre esto más abajo).
- Sin integración con 2FA — una passkey se trata como factor primario, no como segundo factor.
- Solo la plantilla Blazor Web App viene con la interfaz ya conectada; los proyectos MVC/Razor Pages/minimal API tienen que construir el flujo del lado del cliente ellos mismos.

Si necesitas cumplimiento WebAuthn/FIDO2 completo — políticas de attestation empresariales, listas blancas de hardware, ceremonias multiplataforma que vayan más allá de la autenticación — mira [`fido2-net-lib`](https://github.com/passwordless-lib/fido2-net-lib). Lo que viene en Identity está pensado para el caso del 90%: sustituir o complementar las contraseñas en una aplicación web normal.

## Configurando el comportamiento de las passkeys

Todo se controla mediante `IdentityPasskeyOptions`:

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.ServerDomain = "contoso.com";                 // Relying Party ID
    options.AuthenticatorTimeout = TimeSpan.FromMinutes(3);
    options.ChallengeSize = 64;                            // bytes, el valor por defecto es 32
    options.UserVerificationRequirement = "required";       // fuerza biometría/PIN
    options.ResidentKeyRequirement = "preferred";           // credencial detectable
});
```

`ServerDomain` importa más de lo que parece. Si lo dejas en `null`, Identity infiere el Relying Party ID a partir de la cabecera `Host` de la petición — lo que significa que tu entorno de hosting (Kestrel, IIS, proxy inverso) *tiene que* validar esa cabecera, o le estás abriendo la puerta a ataques de scoping de credenciales. Configúralo explícitamente en producción en lugar de confiar en la inferencia por defecto.

Una passkey registrada en `app.contoso.com` también funciona en cualquier subdominio `*.app.contoso.com` — eso lo impone el navegador, no tu código. Si no puedes garantizar que todos los subdominios bajo tu `ServerDomain` son de confianza, necesitas validación de origen personalizada (ver más abajo).

## Flujo de registro

El registro es un ida y vuelta: tu servidor entrega al navegador un conjunto de opciones de creación, el navegador se las pasa al autenticador vía `navigator.credentials.create()`, y el resultado firmado vuelve para que tu servidor lo verifique y lo persista.

**Servidor: generar las opciones de creación**

```csharp
app.MapPost("/account/passkey-options", async (
    HttpContext context,
    UserManager<ApplicationUser> userManager) =>
{
    var user = await userManager.GetUserAsync(context.User);
    if (user is null)
        return Results.NotFound();

    var userId = await userManager.GetUserIdAsync(user);
    var userName = await userManager.GetUserNameAsync(user) ?? "User";

    var optionsJson = await signInManager.MakePasskeyCreationOptionsAsync(new()
    {
        Id = userId,
        Name = userName,
        DisplayName = userName
    });

    return TypedResults.Content(optionsJson, contentType: "application/json");
});
```

`MakePasskeyCreationOptionsAsync` no solo construye un blob JSON — también guarda estado temporal en una cookie de autenticación para que el servidor pueda confirmar después que la respuesta del navegador corresponde a *este* desafío concreto, y no a uno repetido.

Esa cookie es la razón por la que este flujo asume una relación de mismo origen, renderizada en servidor, entre la app que emite el desafío y la app que lo completa. Si tu frontend es una SPA desacoplada (React, Vue, etc.) alojada en su propio dominio y llamando a esto como una API independiente — `app.contoso.com` hablando con `api.contoso.com`, o peor aún, un dominio completamente distinto — esa cookie necesita `SameSite=None; Secure` para sobrevivir a la petición entre sitios, y tu API necesita una política CORS que permita credenciales explícitamente (`AllowCredentials()`, sin origen comodín). Sin ambas cosas, el navegador descarta la cookie en silencio, `PerformPasskeyAttestationAsync` no encuentra el estado del desafío correspondiente, y la attestation falla con un error que no tiene nada que ver con WebAuthn en sí.

**Cliente: entregar las opciones al autenticador**

```javascript
async function createPasskey(headers, signal) {
  const response = await fetch('/account/passkey-options', {
    method: 'POST',
    headers,
    signal,
    credentials: 'include', // obligatorio cuando la API vive en otro origen
  });
  const optionsJson = await response.json();
  const options = PublicKeyCredential.parseCreationOptionsFromJSON(optionsJson);

  try {
    // Muestra el prompt de Windows Hello / Touch ID / una llave de seguridad — lo gestiona el navegador por completo
    return await navigator.credentials.create({ publicKey: options, signal });
  } catch (err) {
    // NotAllowedError: el usuario canceló el prompt de OS/biometría, o se agotó el tiempo
    // InvalidStateError: un autenticador de esta cuenta ya tiene una credencial registrada
    // SecurityError: el origen no coincide con el ServerDomain / RP ID configurado
    console.error('Passkey creation failed:', err.name, err.message);
    throw err;
  }
}
```

**Servidor: verificar y almacenar**

```csharp
app.MapPost("/account/passkey-register", async (
    HttpContext context,
    UserManager<ApplicationUser> userManager,
    [FromBody] string credentialJson) =>
{
    var user = await userManager.GetUserAsync(context.User);

    var attestationResult = await signInManager.PerformPasskeyAttestationAsync(credentialJson);
    if (!attestationResult.Succeeded)
        return Results.BadRequest(attestationResult.Failure.Message);

    var addResult = await userManager.AddOrUpdatePasskeyAsync(user!, attestationResult.Passkey);
    return addResult.Succeeded ? Results.Ok() : Results.BadRequest("Failed to store passkey");
});
```

`PerformPasskeyAttestationAsync` comprueba el tipo de credencial, valida los datos del cliente (origen, desafío), inspecciona los flags del autenticador de presencia/verificación del usuario, y extrae la clave pública. `AddOrUpdatePasskeyAsync` es también lo que llamas después si solo quieres renombrar una credencial — asigna `passkey.Name` y pásala de nuevo por el mismo método.

Por debajo, esto termina en una nueva tabla `AspNetUserPasskeys`: el ID de credencial, el usuario propietario, y un blob JSON con el material de la clave pública, el contador de firmas y los flags de estado de backup. Una migración contra un `IdentityDbContext` nuevo lo recoge automáticamente.

## Flujo de inicio de sesión

El inicio de sesión refleja el registro, pero termina en una sesión autenticada en lugar de una credencial almacenada.

```csharp
app.MapPost("/account/passkey-request-options", async (
    UserManager<ApplicationUser> userManager,
    string? username) =>
{
    var user = string.IsNullOrEmpty(username)
        ? null
        : await userManager.FindByNameAsync(username);

    // Pasa null para inicio de sesión sin nombre de usuario / UI condicional
    var optionsJson = await signInManager.MakePasskeyRequestOptionsAsync(user);
    return TypedResults.Content(optionsJson, contentType: "application/json");
});

app.MapPost("/account/passkey-signin", async ([FromBody] string credentialJson) =>
{
    var result = await signInManager.PasskeySignInAsync(credentialJson);
    return result.Succeeded ? Results.Ok() : Results.Unauthorized();
});
```

```javascript
async function signInWithPasskey(username, headers, signal) {
  const response = await fetch(`/account/passkey-request-options?username=${username}`, {
    method: 'POST', headers, signal, credentials: 'include'
  });
  const optionsJson = await response.json();
  const options = PublicKeyCredential.parseRequestOptionsFromJSON(optionsJson);

  try {
    return await navigator.credentials.get({
      publicKey: options,
      // 'conditional' muestra las passkeys guardadas como sugerencias de autocompletado nativo
      // en el <input> de usuario/email en lugar de abrir un diálogo inmediatamente — combínalo
      // con autocomplete="username webauthn" en ese input y llama a esto al cargar la página
      // sin nombre de usuario, antes de que el usuario haya escrito nada
      mediation: 'conditional',
      signal,
    });
  } catch (err) {
    // NotAllowedError: el usuario descartó el prompt, o la petición expiró
    // AbortError: la petición se canceló vía el AbortSignal (p. ej. una petición más nueva la sustituyó)
    console.error('Passkey sign-in failed:', err.name, err.message);
    throw err;
  }
}
```

`mediation: 'conditional'` es específicamente para el caso de autocompletado — llama a `signInWithPasskey` con un nombre de usuario vacío en cuanto cargue la página de login. Para un botón normal de "Iniciar sesión con una passkey" que el usuario pulsa explícitamente, elimina `mediation` (o pon `'optional'`, el valor por defecto) para que el navegador muestre su diálogo selector habitual de inmediato en lugar de esperar al autocompletado.

`PasskeySignInAsync` es el método de conveniencia de una sola llamada — valida la firma contra la clave pública almacenada, comprueba que el desafío coincide, actualiza el contador de protección contra repetición, y autentica al usuario. Si necesitas inspeccionar el resultado antes de confirmar el inicio de sesión (por ejemplo, para ejecutar comprobaciones adicionales primero), baja un nivel hasta `PerformPasskeyAssertionAsync` directamente — eso sí, recuerda llamar tú mismo a `AddOrUpdatePasskeyAsync` después, ya que el contador de firma actualizado no se persiste automáticamente a ese nivel más bajo.

## Las carencias que debes conocer

**Sin validación de attestation por defecto.** Identity acepta cualquier declaración de attestation que proporcione el autenticador sin verificarla contra un almacén de confianza. Está bien para escenarios de consumidor; no está bien si necesitas decir "solo permitir series YubiKey 5" en un entorno empresarial. Puedes enganchar tu propia comprobación:

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.VerifyAttestationStatement = async context =>
    {
        // Inspecciona el contexto, compara el AAGUID contra una lista blanca, etc.
        return true;
    };
});
```

**La recuperación de cuenta depende de ti.** Si el único método de autenticación de un usuario es una passkey ligada a un teléfono que pierde, queda bloqueado a menos que lo hayas planificado. La plantilla Blazor Web App evita esto exigiendo un método de respaldo (contraseña o login externo) en la creación de la cuenta. Si estás construyendo autenticación exclusivamente con passkeys, reserva presupuesto para códigos de recuperación o un flujo de recuperación por correo desde el principio — no lo añadas después del primer ticket de soporte.

**HTTPS es obligatorio, no una recomendación.** El estado de la ceremonia de passkeys se almacena en cookies cifradas y firmadas, pero siguen siendo cookies — por HTTP plano son interceptables. No hay forma de que esto funcione correctamente en producción sin TLS.

## Cuándo recurrir a otra cosa

Si tus requisitos son "que los usuarios puedan iniciar sesión sin contraseña, usando su autenticador de plataforma" — esta es ahora la respuesta por defecto para un proyecto ASP.NET Core nuevo, sin dependencias adicionales. Si tus requisitos incluyen políticas de attestation empresariales, listas blancas de modelos de hardware, o escenarios WebAuthn que vayan más allá de autenticarte en tu propia app (firmar documentos, autenticación reforzada para transacciones de alto valor con ceremonia personalizada), el soporte integrado se te quedará corto rápidamente, y `fido2-net-lib` o un proveedor de identidad dedicado es el mejor punto de partida.

## Conclusión

Las passkeys en .NET 10 no son una librería añadida — son métodos de `SignInManager` y `UserManager` justo al lado de las APIs de contraseña que ya conoces, respaldados por una nueva tabla en el esquema de Identity. `MakePasskeyCreationOptionsAsync` / `PerformPasskeyAttestationAsync` gestionan el registro, `MakePasskeyRequestOptionsAsync` / `PasskeySignInAsync` gestionan el inicio de sesión, y la API `navigator.credentials` del navegador realiza la ceremonia criptográfica real sin que ninguno de los dos extremos de la conexión vea jamás un secreto compartido. El alcance es deliberadamente estrecho — sin validación de attestation, sin rol en 2FA, sin soporte de plantilla fuera de Blazor — pero para el escenario de login sin contraseña que la mayoría de apps realmente necesita, ese alcance estrecho es exactamente el correcto.

*Código fuente completo: [github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet)*

*¿Preguntas o sugerencias? Abre un issue en [GitHub](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet/issues).*
