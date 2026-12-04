---
title: "Passkeys in ASP.NET Core 10: Passwortlose Authentifizierung mit Identity"
summary: "ASP.NET Core Identity in .NET 10 bringt native Unterstützung für WebAuthn/FIDO2-Passkeys mit. Hier erfährst du, wie Registrierung und Anmeldung unter der Haube tatsächlich funktionieren, was MakePasskeyCreationOptionsAsync und PasskeySignInAsync für dich erledigen, und wo die Implementierung bewusst vor einer vollwertigen WebAuthn-Bibliothek haltmacht."
date: "2026-07-21"
tags: ["dotnet", "csharp", "aspnetcore", "identity", "security", "passkeys", "webauthn", "authentication"]
heroImage: "Passkeys.png"
---

![Passkeys in ASP.NET Core 10: Passwortlose Authentifizierung mit Identity – von Adrian Bailador Panero](Passkeys.png)

Jeder Passwort-Reset-Flow, den du je gebaut hast, ist ein kleines Eingeständnis der Niederlage. Der Nutzer hat ein Geheimnis vergessen, das er sich von Anfang an nie hätte merken sollen, also schickst du ihm nun per E-Mail einen zeitlich begrenzten Link und hoffst, dass niemand ihn abfängt. Multipliziere das mit einer Datenbank voller gehashter Passwörter, die als dauerhaftes Haftungsrisiko bei jedem Leak dort liegen, und es überrascht nicht, dass "Passwörter einfach abschaffen" seit fast einem Jahrzehnt das erklärte Ziel der Branche ist.

.NET 10 ist die erste Version, in der ASP.NET Core Identity das tatsächlich nativ kann. Kein WebAuthn-Paket von Drittanbietern, keine selbst gebaute FIDO2-Zeremonie — `SignInManager` und `UserManager` haben neue Methoden bekommen, die Passkey-Registrierung und -Authentifizierung direkt übernehmen. Es ist eng abgesteckt, hat scharfe Kanten, und ist ganz sicher keine allgemeine WebAuthn-Bibliothek. Aber für das Szenario, das die meisten Apps tatsächlich haben — "unsere Nutzer sollen sich mit Windows Hello / Face ID / einem Sicherheitsschlüssel anmelden können statt mit einem Passwort" — ist es jetzt eingebaut.

## Attestation und Assertion, einfach erklärt

WebAuthn hat sein eigenes Vokabular, und es lohnt sich, das vor dem Blick auf den Code festzuzurren:

- **Attestation** ist die Registrierung. Der Browser bittet einen Authenticator (ein Plattform-Authenticator wie Windows Hello, oder ein Hardware-Schlüssel), ein neues Schlüsselpaar aus öffentlichem und privatem Schlüssel zu erzeugen. Der private Schlüssel verlässt das Gerät niemals. Der Server erhält den öffentlichen Schlüssel und speichert ihn.
- **Assertion** ist die Anmeldung. Der Server sendet eine frische Challenge, der Authenticator signiert sie mit dem bei der Attestation erzeugten privaten Schlüssel, und der Server prüft diese Signatur gegen den gespeicherten öffentlichen Schlüssel.

Nichts Geheimes überquert jemals das Netzwerk. Es gibt keine Passwortdatenbank, die kompromittiert werden könnte, weil es überhaupt kein gemeinsames Geheimnis gibt — nur öffentliche Schlüssel, die für einen Angreifer ohne den passenden privaten Schlüssel, eingeschlossen im Gerät des Nutzers, nutzlos sind.

## Was ASP.NET Core Identity tatsächlich unterstützt

Die Dokumentation ist beim Umfang eindeutig: *"Die Passkey-Implementierung in ASP.NET Core Identity ist bewusst auf Authentifizierungsszenarien beschränkt. Sie ist nicht als allgemeine WebAuthn-Bibliothek gedacht."* Konkret bedeutet das drei unterstützte Szenarien:

- **Einen Passkey zu einem bestehenden Konto hinzufügen** — ein Nutzer mit einem passwortbasierten Konto registriert einen Passkey als zusätzliche Anmeldemethode.
- **Passwortlose Kontoerstellung** — ein neues Konto, das mit einem Passkey und ganz ohne Passwort erstellt wird.
- **Passwortlose Anmeldung** — Authentifizierung nur mit dem Passkey, ohne jede Passwortabfrage.

Und ein paar Dinge, die bewusst nicht unterstützt werden:

- Keine Validierung der Attestation-Aussage standardmäßig (dazu gleich mehr).
- Keine 2FA-Integration — ein Passkey wird als primärer Faktor behandelt, nicht als zweiter Faktor.
- Nur das Blazor-Web-App-Template liefert die fertig verdrahtete UI mit; MVC-/Razor-Pages-/Minimal-API-Projekte müssen den clientseitigen Flow selbst bauen.

Wenn du volle WebAuthn/FIDO2-Konformität brauchst — Enterprise-Attestation-Policies, Hardware-Allowlists, plattformübergreifende Zeremonien, die über Authentifizierung hinausgehen — schau dir [`fido2-net-lib`](https://github.com/passwordless-lib/fido2-net-lib) an. Was in Identity mitgeliefert wird, ist für den 90-%-Fall gedacht: Passwörter in einer normalen Web-App ersetzen oder ergänzen.

## Passkey-Verhalten konfigurieren

Alles wird über `IdentityPasskeyOptions` gesteuert:

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.ServerDomain = "contoso.com";                 // Relying Party ID
    options.AuthenticatorTimeout = TimeSpan.FromMinutes(3);
    options.ChallengeSize = 64;                            // Bytes, Standard ist 32
    options.UserVerificationRequirement = "required";       // erzwingt Biometrie/PIN
    options.ResidentKeyRequirement = "preferred";           // erkennbares Credential
});
```

`ServerDomain` ist wichtiger, als es aussieht. Lässt du es `null`, leitet Identity die Relying-Party-ID aus dem `Host`-Header der Anfrage ab — das heißt, deine Hosting-Umgebung (Kestrel, IIS, Reverse Proxy) *muss* diesen Header validieren, sonst öffnest du die Tür zu Credential-Scoping-Angriffen. Setze ihn in Produktion explizit, statt der Standard-Ableitung zu vertrauen.

Ein auf `app.contoso.com` registrierter Passkey funktioniert auch auf jeder `*.app.contoso.com`-Subdomain — das erzwingt der Browser, nicht dein Code. Kannst du nicht garantieren, dass jede Subdomain unter deiner `ServerDomain` vertrauenswürdig ist, brauchst du eine benutzerdefinierte Origin-Validierung (siehe unten).

## Registrierungs-Flow

Die Registrierung ist ein Hin und Her: Dein Server übergibt dem Browser einen Satz von Erstellungsoptionen, der Browser gibt diese über `navigator.credentials.create()` an den Authenticator weiter, und das signierte Ergebnis kommt zurück, damit dein Server es verifizieren und speichern kann.

**Server: Erstellungsoptionen generieren**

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

`MakePasskeyCreationOptionsAsync` baut nicht nur einen JSON-Blob — es legt auch temporären Zustand in einem Authentifizierungs-Cookie ab, damit der Server später bestätigen kann, dass die Antwort des Browsers genau zu *dieser* Challenge gehört und nicht zu einer wiederholten.

Dieses Cookie ist der Grund, warum dieser Flow eine serverseitig gerenderte Same-Origin-Beziehung zwischen der Challenge ausstellenden App und der sie abschließenden App voraussetzt. Wenn dein Frontend eine entkoppelte SPA ist (React, Vue usw.), die auf ihrer eigenen Domain läuft und dies als separate API aufruft — `app.contoso.com` spricht mit `api.contoso.com`, oder schlimmer, mit einer völlig anderen Domain — braucht dieses Cookie `SameSite=None; Secure`, um die Cross-Site-Anfrage zu überleben, und deine API braucht eine CORS-Policy, die Credentials explizit erlaubt (`AllowCredentials()`, keine Wildcard-Origin). Ohne beides verwirft der Browser das Cookie stillschweigend, `PerformPasskeyAttestationAsync` findet den passenden Challenge-Zustand nicht, und die Attestation schlägt mit einem Fehler fehl, der nichts mit WebAuthn selbst zu tun hat.

**Client: Optionen an den Authenticator übergeben**

```javascript
async function createPasskey(headers, signal) {
  const response = await fetch('/account/passkey-options', {
    method: 'POST',
    headers,
    signal,
    credentials: 'include', // erforderlich, sobald die API auf einer anderen Origin liegt
  });
  const optionsJson = await response.json();
  const options = PublicKeyCredential.parseCreationOptionsFromJSON(optionsJson);

  try {
    // Zeigt Windows Hello / Touch ID / einen Sicherheitsschlüssel an — komplett vom Browser gehandhabt
    return await navigator.credentials.create({ publicKey: options, signal });
  } catch (err) {
    // NotAllowedError: Nutzer hat den OS-/Biometrie-Prompt abgebrochen, oder Timeout
    // InvalidStateError: ein Authenticator für dieses Konto hat bereits ein registriertes Credential
    // SecurityError: Origin stimmt nicht mit der konfigurierten ServerDomain / RP ID überein
    console.error('Passkey creation failed:', err.name, err.message);
    throw err;
  }
}
```

**Server: verifizieren und speichern**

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

`PerformPasskeyAttestationAsync` prüft den Credential-Typ, validiert die Client-Daten (Origin, Challenge), untersucht die Authenticator-Flags für Nutzerpräsenz/-verifizierung und extrahiert den öffentlichen Schlüssel. `AddOrUpdatePasskeyAsync` ist auch das, was du später aufrufst, wenn du nur ein Credential umbenennen willst — setze `passkey.Name` und gib es über dieselbe Methode zurück.

Unter der Haube landet das in einer neuen Tabelle `AspNetUserPasskeys`: Credential-ID, der zugehörige Nutzer, und ein JSON-Blob mit dem Public-Key-Material, dem Signaturzähler und den Backup-Status-Flags. Eine Migration gegen einen frischen `IdentityDbContext` erfasst das automatisch.

## Anmelde-Flow

Die Anmeldung spiegelt die Registrierung, endet aber in einer authentifizierten Sitzung statt in einem gespeicherten Credential.

```csharp
app.MapPost("/account/passkey-request-options", async (
    UserManager<ApplicationUser> userManager,
    string? username) =>
{
    var user = string.IsNullOrEmpty(username)
        ? null
        : await userManager.FindByNameAsync(username);

    // null übergeben für Anmeldung ohne Benutzernamen / Conditional UI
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
      // 'conditional' zeigt gespeicherte Passkeys als native Autofill-Vorschläge im
      // Benutzername/E-Mail-<input> statt sofort einen Dialog zu öffnen — kombiniere es
      // mit autocomplete="username webauthn" auf diesem Input und rufe dies beim Laden der
      // Seite ohne Benutzernamen auf, bevor der Nutzer irgendetwas eingetippt hat
      mediation: 'conditional',
      signal,
    });
  } catch (err) {
    // NotAllowedError: Nutzer hat den Prompt verworfen, oder die Anfrage ist abgelaufen
    // AbortError: die Anfrage wurde über das AbortSignal abgebrochen (z. B. durch eine neuere Anfrage ersetzt)
    console.error('Passkey sign-in failed:', err.name, err.message);
    throw err;
  }
}
```

`mediation: 'conditional'` ist speziell für den Autofill-Fall gedacht — rufe `signInWithPasskey` mit leerem Benutzernamen auf, sobald die Login-Seite geladen ist. Für einen normalen "Mit Passkey anmelden"-Button, den der Nutzer explizit klickt, lässt du `mediation` weg (oder setzt es auf `'optional'`, den Standardwert), damit der Browser sofort seinen üblichen Auswahldialog zeigt, statt auf Autofill zu warten.

`PasskeySignInAsync` ist die praktische Ein-Aufruf-Methode — sie validiert die Signatur gegen den gespeicherten öffentlichen Schlüssel, prüft, ob die Challenge übereinstimmt, aktualisiert den Replay-Schutzzähler und meldet den Nutzer an. Wenn du das Ergebnis prüfen musst, bevor du dich auf eine Anmeldung festlegst (etwa um vorher zusätzliche Checks durchzuführen), steige direkt auf `PerformPasskeyAssertionAsync` herab — denk dann aber daran, `AddOrUpdatePasskeyAsync` danach selbst aufzurufen, da der aktualisierte Signaturzähler auf dieser niedrigeren Ebene nicht automatisch gespeichert wird.

## Die Lücken, die du kennen musst

**Keine Attestation-Validierung standardmäßig.** Identity akzeptiert jede Attestation-Aussage, die der Authenticator liefert, ohne sie gegen einen Trust Store zu prüfen. Für Consumer-Szenarien in Ordnung; nicht in Ordnung, wenn du in einer Enterprise-Umgebung sagen musst "nur YubiKey-5-Serien erlauben". Du kannst deine eigene Prüfung einhängen:

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.VerifyAttestationStatement = async context =>
    {
        // Kontext untersuchen, AAGUID gegen eine Allowlist vergleichen usw.
        return true;
    };
});
```

**Kontowiederherstellung liegt bei dir.** Wenn die einzige Authentifizierungsmethode eines Nutzers ein Passkey ist, der an ein Telefon gebunden ist, das er verliert, ist er ausgesperrt, sofern du das nicht eingeplant hast. Das Blazor-Web-App-Template umgeht das, indem es bei der Kontoerstellung eine Backup-Methode (Passwort oder externer Login) verlangt. Wenn du reine Passkey-Authentifizierung baust, plane von Anfang an Recovery-Codes oder einen E-Mail-basierten Wiederherstellungs-Flow ein — bastle es nicht erst nach dem ersten Support-Ticket dran.

**HTTPS ist Pflicht, keine Empfehlung.** Der Zustand der Passkey-Zeremonie wird in verschlüsselten, signierten Cookies gespeichert, aber es bleiben Cookies — über reines HTTP sind sie abfangbar. Es gibt keine Möglichkeit, das in Produktion ohne TLS korrekt funktionieren zu lassen.

## Wann du zu etwas anderem greifen solltest

Wenn deine Anforderung lautet "Nutzer sollen sich ohne Passwort anmelden können, mit ihrem Plattform-Authenticator" — das ist jetzt die Standardantwort für ein neues ASP.NET-Core-Projekt, ohne zusätzliche Abhängigkeit. Wenn deine Anforderungen Enterprise-Attestation-Policies, Hardware-Modell-Allowlisting oder WebAuthn-Szenarien jenseits der Authentifizierung in deine eigene App umfassen (Dokumente signieren, Step-up-Authentifizierung für hochwertige Transaktionen mit eigener Zeremonie), stößt der eingebaute Support schnell an seine Grenzen, und `fido2-net-lib` oder ein dedizierter Identity-Provider ist der bessere Ausgangspunkt.

## Fazit

Passkeys in .NET 10 sind keine angeflanschte Bibliothek — es sind Methoden von `SignInManager` und `UserManager`, direkt neben den Passwort-APIs, die du schon kennst, abgesichert durch eine neue Tabelle im Identity-Schema. `MakePasskeyCreationOptionsAsync` / `PerformPasskeyAttestationAsync` übernehmen die Registrierung, `MakePasskeyRequestOptionsAsync` / `PasskeySignInAsync` übernehmen die Anmeldung, und die `navigator.credentials`-API des Browsers führt die eigentliche kryptografische Zeremonie durch, ohne dass eine der beiden Seiten der Verbindung je ein gemeinsames Geheimnis sieht. Der Umfang ist bewusst eng — keine Attestation-Validierung, keine 2FA-Rolle, keine Template-Unterstützung außerhalb von Blazor — aber für das passwortlose Login-Szenario, das die meisten Apps tatsächlich brauchen, ist dieser enge Umfang genau richtig.

*Vollständiger Quellcode: [github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet)*

*Fragen oder Anregungen? Eröffne ein Issue auf [GitHub](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet/issues).*
