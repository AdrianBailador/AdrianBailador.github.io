---

title: Comment ajouter plusieurs langues à votre application ASP.NET Core (guide pas à pas de localisation)  
summary: "Apprenez à ajouter la prise en charge de la localisation à votre application ASP.NET Core, pour gérer plusieurs langues et des fonctionnalités spécifiques à chaque culture."  
date: "2025-05-07"  
tags: ["ASP.NET Core", "Localization", "Multi-language", "Globalization", ".NET"]

---

![Localization](language.png)

---

# 🌐 Comment ajouter plusieurs langues à votre application ASP.NET Core (guide pas à pas de localisation)

Vous souhaitez que votre application ASP.NET Core fonctionne en plusieurs langues ? Dans ce guide, vous allez apprendre à le faire de zéro en utilisant les fonctionnalités de **globalisation et de localisation** intégrées à .NET.

Vous verrez comment traduire les textes, les messages de validation, et permettre aux utilisateurs de changer de langue depuis l'interface.

---

## 🧠 Qu'est-ce que la localisation en .NET ?

La **localisation** consiste à adapter votre application à différentes langues et cultures. Cela implique de traduire :

* Les textes de l'interface (par exemple, « Hello world » ou « Submit »)
* Les messages d'erreur et de validation
* Les dates, nombres, devises, etc.

.NET vous permet d'organiser ces traductions à l'aide de fichiers spéciaux appelés **.resx**, et de les appliquer automatiquement.

---

## ✅ Prérequis

* Installer [.NET 6 ou une version ultérieure](https://dotnet.microsoft.com/en-us/download).
* Des connaissances de base en ASP.NET Core MVC.
* Visual Studio ou VS Code (avec l'extension C#).

---

## 🏗 Étape 1 – Créer le projet

Ouvrez votre terminal ou Visual Studio et créez un nouveau projet :

```bash
dotnet new mvc -n LocalisationDemo
cd LocalisationDemo
````

Ce projet sera une application web simple avec prise en charge multilingue.

---

## 📦 Étape 2 – Configurer les services de localisation

Ouvrez `Program.cs` et ajoutez ces lignes :

```csharp
builder.Services.AddLocalization(options => options.ResourcesPath = "Resources");

builder.Services.AddControllersWithViews()
    .AddViewLocalization()
    .AddDataAnnotationsLocalization();
```

Cela indique à .NET d'utiliser des fichiers de ressources (`.resx`) dans un dossier appelé `Resources` pour gérer les traductions.

---

## 🌍 Étape 3 – Prise en charge de plusieurs langues

Dans `Program.cs`, ajoutez cette configuration :

```csharp
builder.Services.Configure<RequestLocalizationOptions>(options =>
{
    var supportedCultures = new[]
    {
        new CultureInfo("en"),
        new CultureInfo("es"),
        new CultureInfo("fr")
    };

    options.DefaultRequestCulture = new RequestCulture("en");
    options.SupportedCultures = supportedCultures;
    options.SupportedUICultures = supportedCultures;

    // Utilise des cookies pour mémoriser la langue choisie par l'utilisateur
    options.RequestCultureProviders.Insert(0, new CookieRequestCultureProvider());
});
```

Ensuite, activez cette configuration avant le middleware de routage :

```csharp
var locOptions = app.Services.GetRequiredService<IOptions<RequestLocalizationOptions>>();
app.UseRequestLocalization(locOptions.Value);
```

---

## 🗂 Étape 4 – Créer les fichiers de traduction (.resx)

Créez un dossier appelé `Resources`.

À l'intérieur, créez ces fichiers :

* `SharedResources.resx` → par défaut (anglais)
* `SharedResources.es.resx` → espagnol
* `SharedResources.fr.resx` → français

Chaque fichier contiendra les mêmes clés mais avec des textes différents. Par exemple :

### `SharedResources.resx`

```xml
<data name="Greeting">
  <value>Hello World!</value>
</data>
```

### `SharedResources.es.resx`

```xml
<data name="Greeting">
  <value>¡Hola Mundo!</value>
</data>
```

### `SharedResources.fr.resx`

```xml
<data name="Greeting">
  <value>Bonjour le monde!</value>
</data>
```

Vous pouvez aussi traduire les messages de validation :

```xml
<data name="RequiredField">
  <value>This field is required.</value>
</data>
```

---

## 📄 Étape 5 – Créer la classe SharedResources

Cette classe sert de référence pour la localisation :

```csharp
namespace LocalisationDemo
{
    public class SharedResources
    {
    }
}
```

---

## 👨‍🏫 Étape 6 – Utiliser les textes traduits dans le contrôleur

Dans `HomeController.cs` :

```csharp
private readonly IStringLocalizer<SharedResources> _localizer;

public HomeController(IStringLocalizer<SharedResources> localizer)
{
    _localizer = localizer;
}

public IActionResult Index()
{
    ViewBag.Message = _localizer["Greeting"];
    return View();
}
```

---

## 🌐 Étape 7 – Créer un sélecteur de langue

Dans la vue `Index.cshtml` :

```cshtml
@using System.Globalization
@{
    var currentCulture = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
}

<h1>@ViewBag.Message</h1>

<form method="post" asp-controller="Home" asp-action="SetLanguage">
    <label>Choose language:</label>
    <select name="culture" onchange="this.form.submit()">
        <option value="en" selected="@(currentCulture == "en" ? "selected" : null)">English</option>
        <option value="es" selected="@(currentCulture == "es" ? "selected" : null)">Español</option>
        <option value="fr" selected="@(currentCulture == "fr" ? "selected" : null)">Français</option>
    </select>
</form>
```

Et dans le contrôleur :

```csharp
[HttpPost]
public IActionResult SetLanguage(string culture)
{
    Response.Cookies.Append(
        CookieRequestCultureProvider.DefaultCookieName,
        CookieRequestCultureProvider.MakeCookieValue(new RequestCulture(culture)),
        new CookieOptions { Expires = DateTimeOffset.UtcNow.AddYears(1) }
    );

    return RedirectToAction("Index");
}
```

Cela enregistre la langue sélectionnée dans un **cookie** et maintient la liste déroulante synchronisée avec la culture actuelle.

---

## 🧪 Étape 8 – Traduire les messages de validation

Créez un modèle avec un message de validation :

```csharp
public class DummyModel
{
    [Required(ErrorMessage = "RequiredField")]
    public string Name { get; set; }
}
```

.NET recherchera la traduction de `"RequiredField"` dans les fichiers `.resx`.

---

## 🎉 Résultat final

Vous disposez désormais d'une application qui :

✅ Affiche des textes traduits
✅ Change de langue depuis l'interface
✅ Mémorise la langue sélectionnée entre les sessions
✅ Traduit les messages de validation
✅ Garde l'option correcte surlignée dans la liste déroulante

---

## 📎 Ressources utiles

* [Documentation officielle sur la localisation dans ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization)
* [GitHub](https://github.com/AdrianBailador/LocalisationDemoApp)

---
