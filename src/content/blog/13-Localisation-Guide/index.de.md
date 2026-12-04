---

title: Wie du deiner ASP.NET Core-Anwendung mehrere Sprachen hinzufügst (Schritt-für-Schritt-Leitfaden zur Lokalisierung)  
summary: "Erfahre, wie du Lokalisierungsunterstützung zu deiner ASP.NET Core-Anwendung hinzufügst und so mehrere Sprachen sowie kulturspezifische Funktionen ermöglichst."  
date: "2025-05-07"  
tags: ["ASP.NET Core", "Localization", "Multi-language", "Globalization", ".NET"]

---

![Localization](language.png)

---

# 🌐 Wie du deiner ASP.NET Core-Anwendung mehrere Sprachen hinzufügst (Schritt-für-Schritt-Leitfaden zur Lokalisierung)

Möchtest du, dass deine ASP.NET Core-Anwendung in mehreren Sprachen funktioniert? In diesem Leitfaden lernst du, wie du das von Grund auf mit den in .NET integrierten Funktionen für **Globalisierung und Lokalisierung** umsetzt.

Du erfährst, wie man Texte und Validierungsmeldungen übersetzt und Nutzern erlaubt, die Sprache direkt über die Oberfläche zu ändern.

---

## 🧠 Was ist Lokalisierung in .NET?

**Lokalisierung** bedeutet, deine Anwendung an verschiedene Sprachen und Kulturen anzupassen. Dazu gehört die Übersetzung von:

* Oberflächentexten (z. B. „Hello world" oder „Submit")
* Fehler- und Validierungsmeldungen
* Daten, Zahlen, Währungen usw.

.NET erlaubt es dir, diese Übersetzungen in speziellen Dateien namens **.resx** zu organisieren und automatisch anzuwenden.

---

## ✅ Voraussetzungen

* [.NET 6 oder höher](https://dotnet.microsoft.com/en-us/download) installieren.
* Grundkenntnisse in ASP.NET Core MVC.
* Visual Studio oder VS Code (mit der C#-Erweiterung).

---

## 🏗 Schritt 1 – Projekt erstellen

Öffne dein Terminal oder Visual Studio und erstelle ein neues Projekt:

```bash
dotnet new mvc -n LocalisationDemo
cd LocalisationDemo
````

Dieses Projekt ist eine einfache Webanwendung mit mehrsprachiger Unterstützung.

---

## 📦 Schritt 2 – Lokalisierungsdienste konfigurieren

Öffne `Program.cs` und füge diese Zeilen hinzu:

```csharp
builder.Services.AddLocalization(options => options.ResourcesPath = "Resources");

builder.Services.AddControllersWithViews()
    .AddViewLocalization()
    .AddDataAnnotationsLocalization();
```

Damit weist du .NET an, Ressourcendateien (`.resx`) in einem Ordner namens `Resources` zur Verwaltung der Übersetzungen zu verwenden.

---

## 🌍 Schritt 3 – Unterstützung für mehrere Sprachen

Füge in `Program.cs` diese Konfiguration hinzu:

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

    // Verwendet Cookies, um die vom Nutzer gewählte Sprache zu speichern
    options.RequestCultureProviders.Insert(0, new CookieRequestCultureProvider());
});
```

Aktiviere diese Konfiguration anschließend vor der Routing-Middleware:

```csharp
var locOptions = app.Services.GetRequiredService<IOptions<RequestLocalizationOptions>>();
app.UseRequestLocalization(locOptions.Value);
```

---

## 🗂 Schritt 4 – Übersetzungsdateien erstellen (.resx)

Erstelle einen Ordner namens `Resources`.

Lege darin diese Dateien an:

* `SharedResources.resx` → Standard (Englisch)
* `SharedResources.es.resx` → Spanisch
* `SharedResources.fr.resx` → Französisch

Jede Datei enthält dieselben Schlüssel, aber mit unterschiedlichen Texten. Zum Beispiel:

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

Du kannst auch Validierungsmeldungen übersetzen:

```xml
<data name="RequiredField">
  <value>This field is required.</value>
</data>
```

---

## 📄 Schritt 5 – Die SharedResources-Klasse erstellen

Diese Klasse dient als Referenz für die Lokalisierung:

```csharp
namespace LocalisationDemo
{
    public class SharedResources
    {
    }
}
```

---

## 👨‍🏫 Schritt 6 – Übersetzte Texte im Controller verwenden

In `HomeController.cs`:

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

## 🌐 Schritt 7 – Einen Sprachwähler erstellen

In der View `Index.cshtml`:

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

Und im Controller:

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

Dadurch wird die ausgewählte Sprache in einem **Cookie** gespeichert und das Dropdown bleibt mit der aktuellen Kultur synchron.

---

## 🧪 Schritt 8 – Validierungsmeldungen übersetzen

Erstelle ein Modell mit einer Validierungsmeldung:

```csharp
public class DummyModel
{
    [Required(ErrorMessage = "RequiredField")]
    public string Name { get; set; }
}
```

.NET sucht die Übersetzung von `"RequiredField"` in den `.resx`-Dateien.

---

## 🎉 Endergebnis

Du hast jetzt eine Anwendung, die:

✅ Übersetzte Texte anzeigt
✅ Die Sprache über die Oberfläche wechselt
✅ Die gewählte Sprache über Sitzungen hinweg speichert
✅ Validierungsmeldungen übersetzt
✅ Die ausgewählte Option im Dropdown korrekt hervorhebt

---

## 📎 Nützliche Ressourcen

* [Offizielle Dokumentation zur Lokalisierung in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization)
* [GitHub](https://github.com/AdrianBailador/LocalisationDemoApp)

---
