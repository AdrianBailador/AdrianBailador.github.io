---
title: "Novedades de C# 14: más potencia, menos código"
summary: "El ecosistema .NET sigue evolucionando, y con el lanzamiento de C# 14 junto a .NET 10, los desarrolladores cuentan ahora con un nuevo conjunto de funcionalidades que hacen el lenguaje aún más expresivo, conciso y potente. En este artículo recorro las mejoras clave de esta nueva versión, con ejemplos claros y prácticos."
date: "2025-04-25"
tags: [".NET", "C#"]
---

![CSharp 14](CSharp14.png)

---

## 1. Extension Members: más allá de los métodos de extensión

C# 14 lleva los métodos de extensión a otro nivel. Ahora puedes definir propiedades, indexadores y más dentro de bloques `extension`, lo que te da más capacidad para ampliar tipos existentes:

```csharp
public static class EnumerableExtensions
{
    extension<T>(IEnumerable<T> source)
    {
        public bool IsEmpty => !source.Any();
        public T this[int index] => source.Skip(index).First();
    }
}
```

Esto es ideal para encapsular lógica reutilizable sin tocar el tipo original.

---

## 2. Asignación condicional nula mejorada

El operador `??=` recibe una mejora: ahora funciona con expresiones condicionales nulas más complejas:

```csharp
myObject?.Property ??= defaultValue;
```

Una forma limpia y elegante de asignar valores solo cuando algo es nulo, sin necesidad de sentencias if.

---

## 3. `nameof` admite tipos genéricos abiertos

Ahora puedes obtener el nombre de un tipo genérico abierto usando `nameof`:

```csharp
nameof(List<>); // Devuelve "List"
```

Muy útil para logging, generación de código o escenarios de validación.

---

## 4. Mejor soporte para `Span<T>` y `ReadOnlySpan<T>`

C# 14 amplía las conversiones implícitas entre `Span<T>`, `ReadOnlySpan<T>` y arrays (`T[]`), haciendo las operaciones de memoria de alto rendimiento más seguras y fáciles de trabajar.

---

## 5. Lambdas con modificadores

Las lambdas ahora pueden usar modificadores como `ref`, `out`, `in` o `scoped` sin necesidad de tipos de parámetro explícitos:

```csharp
TryParse<int> parse = (text, out result) => int.TryParse(text, out result);
```

Esto es especialmente útil con APIs que implican referencias o parámetros de salida.

---

## 6. Acceso al campo subyacente de auto-propiedades con `field`

Una funcionalidad sutil pero útil: ahora puedes acceder directamente al campo subyacente (backing field) de una propiedad autoimplementada:

```csharp
public string Message
{
    get;
    set => field = value ?? throw new ArgumentNullException(nameof(value));
}
```

Esto te permite añadir validación sin tener que declarar manualmente un campo privado.

---

## 7. Constructores y eventos parciales

El concepto de miembros parciales se amplía: ahora puedes declarar **constructores parciales** y **eventos parciales**. Esto resulta especialmente útil en escenarios de generación de código o cuando se trabaja con clases parcialmente generadas.

---
