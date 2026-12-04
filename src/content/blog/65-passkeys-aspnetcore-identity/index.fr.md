---
title: "Passkeys dans ASP.NET Core 10 : l'authentification sans mot de passe avec Identity"
summary: "ASP.NET Core Identity dans .NET 10 embarque un support natif des passkeys WebAuthn/FIDO2. Voici comment fonctionnent réellement l'inscription et la connexion sous le capot, ce que font pour vous MakePasskeyCreationOptionsAsync et PasskeySignInAsync, et où l'implémentation s'arrête volontairement avant de devenir une véritable librairie WebAuthn."
date: "2026-07-21"
tags: ["dotnet", "csharp", "aspnetcore", "identity", "security", "passkeys", "webauthn", "authentication"]
heroImage: "Passkeys.png"
---

![Passkeys dans ASP.NET Core 10 : l'authentification sans mot de passe avec Identity – par Adrian Bailador Panero](Passkeys.png)

Chaque flux de réinitialisation de mot de passe que vous avez construit est un petit aveu d'échec. L'utilisateur a oublié un secret qu'il n'aurait jamais dû avoir à mémoriser, et vous voilà à lui envoyer un lien à durée limitée par e-mail en espérant que personne ne l'intercepte. Multipliez cela par une base de données remplie de mots de passe hachés qui représentent un risque de fuite permanent, et il n'est pas surprenant que "se débarrasser des mots de passe" soit l'objectif affiché de l'industrie depuis près d'une décennie.

.NET 10 est la première version où ASP.NET Core Identity peut réellement le faire nativement. Pas de package WebAuthn tiers, pas de cérémonie FIDO2 codée à la main — `SignInManager` et `UserManager` ont gagné de nouvelles méthodes qui gèrent directement l'inscription et l'authentification par passkey. C'est circonscrit, ça a des arêtes vives, et ce n'est absolument pas une librairie WebAuthn généraliste. Mais pour le scénario que la plupart des applications ont réellement — "laisser nos utilisateurs se connecter avec Windows Hello / Face ID / une clé de sécurité plutôt qu'un mot de passe" — c'est désormais intégré nativement.

## Attestation et Assertion, en termes simples

WebAuthn a son propre vocabulaire, et il vaut mieux le clarifier avant de voir du code :

- **L'Attestation**, c'est l'inscription. Le navigateur demande à un authentificateur (un authentificateur de plateforme comme Windows Hello, ou une clé matérielle) de générer une nouvelle paire de clés publique/privée. La clé privée ne quitte jamais l'appareil. Le serveur récupère la clé publique et la stocke.
- **L'Assertion**, c'est la connexion. Le serveur envoie un nouveau challenge, l'authentificateur le signe avec la clé privée générée lors de l'attestation, et le serveur vérifie cette signature par rapport à la clé publique stockée.

Aucun secret ne transite jamais sur le réseau. Il n'y a pas de base de données de mots de passe à compromettre, car il n'existe aucun secret partagé — seulement des clés publiques inutiles pour un attaquant sans la clé privée correspondante, enfermée dans l'appareil de l'utilisateur.

## Ce que supporte réellement ASP.NET Core Identity

La documentation est explicite sur le périmètre : *"L'implémentation des passkeys dans ASP.NET Core Identity est volontairement circonscrite aux scénarios d'authentification. Elle n'a pas vocation à être une librairie WebAuthn généraliste."* Concrètement, cela signifie trois scénarios supportés :

- **Ajouter une passkey à un compte existant** — un utilisateur avec un compte basé sur un mot de passe enregistre une passkey comme méthode de connexion supplémentaire.
- **Création de compte sans mot de passe** — un nouveau compte créé avec une passkey et aucun mot de passe du tout.
- **Connexion sans mot de passe** — s'authentifier uniquement avec la passkey, sans aucune invite de mot de passe.

Et quelques choses qu'elle ne fait volontairement pas :

- Aucune validation de la déclaration d'attestation par défaut (plus de détails ci-dessous).
- Aucune intégration 2FA — une passkey est traitée comme un facteur primaire, pas comme un second facteur.
- Seul le template Blazor Web App est livré avec l'interface déjà câblée ; les projets MVC/Razor Pages/minimal API doivent construire eux-mêmes le flux côté client.

Si vous avez besoin d'une conformité WebAuthn/FIDO2 complète — politiques d'attestation d'entreprise, listes blanches matérielles, cérémonies cross-plateforme allant au-delà de l'authentification — regardez [`fido2-net-lib`](https://github.com/passwordless-lib/fido2-net-lib). Ce qui est livré dans Identity est pensé pour le cas des 90 % : remplacer ou compléter les mots de passe dans une application web classique.

## Configurer le comportement des passkeys

Tout est piloté par `IdentityPasskeyOptions` :

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.ServerDomain = "contoso.com";                 // Relying Party ID
    options.AuthenticatorTimeout = TimeSpan.FromMinutes(3);
    options.ChallengeSize = 64;                            // octets, 32 par défaut
    options.UserVerificationRequirement = "required";       // force biométrie/PIN
    options.ResidentKeyRequirement = "preferred";           // identifiant détectable
});
```

`ServerDomain` compte plus qu'il n'y paraît. Si vous le laissez à `null`, Identity déduit le Relying Party ID à partir de l'en-tête `Host` de la requête — ce qui signifie que votre environnement d'hébergement (Kestrel, IIS, reverse proxy) *doit* valider cet en-tête, sous peine d'ouvrir la porte à des attaques de scoping d'identifiants. Configurez-le explicitement en production plutôt que de faire confiance à l'inférence par défaut.

Une passkey enregistrée sur `app.contoso.com` fonctionne aussi sur n'importe quel sous-domaine `*.app.contoso.com` — c'est le navigateur qui l'impose, pas votre code. Si vous ne pouvez pas garantir que chaque sous-domaine sous votre `ServerDomain` est fiable, vous avez besoin d'une validation d'origine personnalisée (voir plus bas).

## Flux d'inscription

L'inscription est un aller-retour : votre serveur remet au navigateur un ensemble d'options de création, le navigateur les transmet à l'authentificateur via `navigator.credentials.create()`, et le résultat signé revient pour que votre serveur le vérifie et le persiste.

**Serveur : générer les options de création**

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

`MakePasskeyCreationOptionsAsync` ne se contente pas de construire un blob JSON — elle range aussi un état temporaire dans un cookie d'authentification pour que le serveur puisse ensuite confirmer que la réponse du navigateur correspond bien à *ce* challenge précis, et non à un challenge rejoué.

C'est la raison pour laquelle ce flux suppose une relation même-origine, rendue côté serveur, entre l'app qui émet le challenge et l'app qui le complète. Si votre frontend est une SPA découplée (React, Vue, etc.) hébergée sur son propre domaine et appelant ceci comme une API séparée — `app.contoso.com` parlant à `api.contoso.com`, ou pire, un domaine complètement différent — ce cookie a besoin de `SameSite=None; Secure` pour survivre à la requête cross-site, et votre API a besoin d'une politique CORS autorisant explicitement les identifiants (`AllowCredentials()`, pas d'origine joker). Sans les deux, le navigateur abandonne le cookie silencieusement, `PerformPasskeyAttestationAsync` ne trouve pas l'état du challenge correspondant, et l'attestation échoue avec une erreur qui n'a rien à voir avec WebAuthn lui-même.

**Client : transmettre les options à l'authentificateur**

```javascript
async function createPasskey(headers, signal) {
  const response = await fetch('/account/passkey-options', {
    method: 'POST',
    headers,
    signal,
    credentials: 'include', // requis dès que l'API vit sur une origine différente
  });
  const optionsJson = await response.json();
  const options = PublicKeyCredential.parseCreationOptionsFromJSON(optionsJson);

  try {
    // Affiche l'invite Windows Hello / Touch ID / clé de sécurité — entièrement géré par le navigateur
    return await navigator.credentials.create({ publicKey: options, signal });
  } catch (err) {
    // NotAllowedError : l'utilisateur a annulé l'invite OS/biométrique, ou le délai a expiré
    // InvalidStateError : un authentificateur de ce compte a déjà un identifiant enregistré
    // SecurityError : l'origine ne correspond pas au ServerDomain / RP ID configuré
    console.error('Passkey creation failed:', err.name, err.message);
    throw err;
  }
}
```

**Serveur : vérifier et stocker**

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

`PerformPasskeyAttestationAsync` vérifie le type d'identifiant, valide les données client (origine, challenge), inspecte les drapeaux de l'authentificateur concernant la présence/vérification de l'utilisateur, et extrait la clé publique. `AddOrUpdatePasskeyAsync` est aussi ce que vous appelez plus tard si vous voulez simplement renommer un identifiant — renseignez `passkey.Name` et repassez-le par la même méthode.

Sous le capot, cela atterrit dans une nouvelle table `AspNetUserPasskeys` : l'ID de l'identifiant, l'utilisateur propriétaire, et un blob JSON contenant le matériel de clé publique, le compteur de signatures et les drapeaux d'état de sauvegarde. Une migration contre un `IdentityDbContext` neuf récupère cela automatiquement.

## Flux de connexion

La connexion reflète l'inscription, mais se termine par une session authentifiée plutôt que par un identifiant stocké.

```csharp
app.MapPost("/account/passkey-request-options", async (
    UserManager<ApplicationUser> userManager,
    string? username) =>
{
    var user = string.IsNullOrEmpty(username)
        ? null
        : await userManager.FindByNameAsync(username);

    // Passez null pour une connexion sans nom d'utilisateur / UI conditionnelle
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
      // 'conditional' affiche les passkeys enregistrées comme suggestions d'autocomplétion native
      // sur le <input> nom d'utilisateur/e-mail plutôt que d'ouvrir une boîte de dialogue immédiatement —
      // associez-le avec autocomplete="username webauthn" sur cet input et appelez ceci au
      // chargement de la page sans nom d'utilisateur, avant que l'utilisateur ait tapé quoi que ce soit
      mediation: 'conditional',
      signal,
    });
  } catch (err) {
    // NotAllowedError : l'utilisateur a fermé l'invite, ou la requête a expiré
    // AbortError : la requête a été annulée via l'AbortSignal (p. ex. une requête plus récente l'a remplacée)
    console.error('Passkey sign-in failed:', err.name, err.message);
    throw err;
  }
}
```

`mediation: 'conditional'` est spécifiquement destiné au cas de l'autocomplétion — appelez `signInWithPasskey` avec un nom d'utilisateur vide dès le chargement de la page de connexion. Pour un bouton classique "Se connecter avec une passkey" que l'utilisateur clique explicitement, retirez `mediation` (ou mettez `'optional'`, la valeur par défaut) pour que le navigateur affiche immédiatement sa boîte de dialogue de sélection habituelle plutôt que d'attendre l'autocomplétion.

`PasskeySignInAsync` est la méthode pratique en un seul appel — elle valide la signature par rapport à la clé publique stockée, vérifie que le challenge correspond, met à jour le compteur anti-replay, et connecte l'utilisateur. Si vous devez inspecter le résultat avant de valider la connexion (par exemple pour effectuer des vérifications supplémentaires au préalable), descendez directement à `PerformPasskeyAssertionAsync` — en pensant bien à appeler vous-même `AddOrUpdatePasskeyAsync` ensuite, puisque le compteur de signature mis à jour n'est pas persisté automatiquement à ce niveau plus bas.

## Les lacunes à connaître

**Aucune validation d'attestation par défaut.** Identity accepte quelle que soit la déclaration d'attestation fournie par l'authentificateur sans la vérifier par rapport à un magasin de confiance. Très bien pour des scénarios grand public ; pas acceptable si vous devez dire "n'autoriser que les séries YubiKey 5" dans un environnement d'entreprise. Vous pouvez y brancher votre propre vérification :

```csharp
builder.Services.Configure<IdentityPasskeyOptions>(options =>
{
    options.VerifyAttestationStatement = async context =>
    {
        // Inspectez le contexte, comparez l'AAGUID à une liste blanche, etc.
        return true;
    };
});
```

**La récupération de compte est à votre charge.** Si la seule méthode d'authentification d'un utilisateur est une passkey liée à un téléphone qu'il perd, il se retrouve bloqué à moins que vous ne l'ayez anticipé. Le template Blazor Web App évite ce problème en exigeant une méthode de secours (mot de passe ou connexion externe) à la création du compte. Si vous construisez une authentification exclusivement par passkey, budgétez des codes de récupération ou un flux de récupération par e-mail dès le départ — ne le rajoutez pas après le premier ticket de support.

**HTTPS est obligatoire, pas une recommandation.** L'état de la cérémonie passkey est stocké dans des cookies chiffrés et signés, mais ce sont quand même des cookies — en HTTP simple, ils sont interceptables. Il n'y a aucune façon de faire fonctionner cela correctement en production sans TLS.

## Quand se tourner vers autre chose

Si vos besoins se résument à "laisser les utilisateurs se connecter sans mot de passe, via leur authentificateur de plateforme" — c'est désormais la réponse par défaut pour un nouveau projet ASP.NET Core, sans dépendance supplémentaire. Si vos besoins incluent des politiques d'attestation d'entreprise, des listes blanches de modèles matériels, ou des scénarios WebAuthn allant au-delà de l'authentification dans votre propre app (signature de documents, authentification renforcée pour des transactions à forte valeur avec une cérémonie personnalisée), le support natif atteindra vite ses limites, et `fido2-net-lib` ou un fournisseur d'identité dédié constitue le meilleur point de départ.

## Conclusion

Les passkeys dans .NET 10 ne sont pas une librairie rapportée — ce sont des méthodes de `SignInManager` et `UserManager` juste à côté des API de mot de passe que vous connaissez déjà, adossées à une nouvelle table dans le schéma Identity. `MakePasskeyCreationOptionsAsync` / `PerformPasskeyAttestationAsync` gèrent l'inscription, `MakePasskeyRequestOptionsAsync` / `PasskeySignInAsync` gèrent la connexion, et l'API `navigator.credentials` du navigateur effectue la véritable cérémonie cryptographique sans qu'aucun des deux côtés de la liaison ne voie jamais un secret partagé. Le périmètre est volontairement étroit — pas de validation d'attestation, pas de rôle 2FA, pas de support de template hors Blazor — mais pour le scénario de connexion sans mot de passe dont la plupart des applications ont réellement besoin, ce périmètre étroit est exactement celui qu'il fallait.

*Code source complet : [github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet)*

*Des questions ou des suggestions ? Ouvrez une issue sur [GitHub](https://github.com/AdrianBailador/PasskeysAspNetCoreIdentityDotnet/issues).*
