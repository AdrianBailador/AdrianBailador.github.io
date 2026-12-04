---

title: Cómo añadir varios idiomas a tu aplicación ASP.NET Core (guía paso a paso de localización)  
summary: "Aprende a añadir soporte de localización a tu aplicación ASP.NET Core, habilitando múltiples idiomas y funcionalidades específicas de cultura."  
date: "2025-05-07"  
tags: ["ASP.NET Core", "Localization", "Multi-language", "Globalization", ".NET"]

---

![Localization](language.png)

---

# 🌐 Cómo añadir varios idiomas a tu aplicación ASP.NET Core (guía paso a paso de localización)

¿Quieres que tu aplicación ASP.NET Core funcione en varios idiomas? En esta guía aprenderás a hacerlo desde cero usando las funcionalidades de **globalización y localización** integradas en .NET.

Verás cómo traducir textos, mensajes de validación, y permitir que los usuarios cambien el idioma desde la interfaz.

---

## 🧠 ¿Qué es la localización en .NET?

La **localización** consiste en adaptar tu aplicación a distintos idiomas y culturas. Esto implica traducir:

* Textos de la interfaz (por ejemplo, "Hello world" o "Submit")
* Mensajes de error y validación
* Fechas, números, divisas, etc.

.NET te permite organizar estas traducciones mediante archivos especiales llamados **.resx**, y aplicarlas automáticamente.

---

## ✅ Requisitos previos

* Instalar [.NET 6 o posterior](https://dotnet.microsoft.com/en-us/download).
* Conocimientos básicos de ASP.NET Core MVC.
* Visual Studio o VS Code (con la extensión de C#).

---

## 🏗 Paso 1 – Crear el proyecto

Abre tu terminal o Visual Studio y crea un nuevo proyecto:

```bash
dotnet new mvc -n LocalisationDemo
cd LocalisationDemo
````

Este proyecto será una aplicación web sencilla con soporte multilingüe.

---

## 📦 Paso 2 – Configurar los servicios de localización

Abre `Program.cs` y añade estas líneas:

```csharp
builder.Services.AddLocalization(options => options.ResourcesPath = "Resources");

builder.Services.AddControllersWithViews()
    .AddViewLocalization()
    .AddDataAnnotationsLocalization();
```

Esto indica a .NET que use archivos de recursos (`.resx`) en una carpeta llamada `Resources` para gestionar las traducciones.

---

## 🌍 Paso 3 – Soporte para varios idiomas

En `Program.cs`, añade esta configuración:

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

    // Usa cookies para recordar el idioma seleccionado por el usuario
    options.RequestCultureProviders.Insert(0, new CookieRequestCultureProvider());
});
```

Después, activa esta configuración antes del middleware de enrutamiento:

```csharp
var locOptions = app.Services.GetRequiredService<IOptions<RequestLocalizationOptions>>();
app.UseRequestLocalization(locOptions.Value);
```

---

## 🗂 Paso 4 – Crear los archivos de traducción (.resx)

Crea una carpeta llamada `Resources`.

Dentro, crea estos archivos:

* `SharedResources.resx` → predeterminado (inglés)
* `SharedResources.es.resx` → español
* `SharedResources.fr.resx` → francés

Cada archivo contendrá las mismas claves pero con textos distintos. Por ejemplo:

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

También puedes traducir mensajes de validación:

```xml
<data name="RequiredField">
  <value>This field is required.</value>
</data>
```

---

## 📄 Paso 5 – Crear la clase SharedResources

Esta clase sirve como referencia para la localización:

```csharp
namespace LocalisationDemo
{
    public class SharedResources
    {
    }
}
```

---

## 👨‍🏫 Paso 6 – Usar los textos traducidos en el controlador

En `HomeController.cs`:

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

## 🌐 Paso 7 – Crear un selector de idioma

En la vista `Index.cshtml`:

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

Y en el controlador:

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

Esto guarda el idioma seleccionado en una **cookie** y mantiene el desplegable sincronizado con la cultura actual.

---

## 🧪 Paso 8 – Traducir mensajes de validación

Crea un modelo con un mensaje de validación:

```csharp
public class DummyModel
{
    [Required(ErrorMessage = "RequiredField")]
    public string Name { get; set; }
}
```

.NET buscará la traducción de `"RequiredField"` en los archivos `.resx`.

---

## 🎉 Resultado final

Ahora tienes una aplicación que:

✅ Muestra textos traducidos
✅ Cambia de idioma desde la interfaz
✅ Recuerda el idioma seleccionado entre sesiones
✅ Traduce los mensajes de validación
✅ Mantiene la opción correcta resaltada en el desplegable

---

## 📎 Recursos útiles

* [Documentación oficial de localización en ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization)
* [GitHub](https://github.com/AdrianBailador/LocalisationDemoApp)

---
