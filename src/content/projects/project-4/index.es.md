---
title: "Patrones de Diseño"
summary: "Este repositorio contiene una solución de Visual Studio Code para implementar varios patrones de diseño en C# usando .NET Core. Cada patrón de diseño está implementado en un proyecto de consola independiente dentro de la solución."
date: "Apr 30 2024"
draft: false
tags:
- C#
- .NET
repoUrl: https://github.com/AdrianBailador/DesignPatterns
---


# Patrones de Diseño

Este repositorio contiene una solución de Visual Studio Code para implementar varios patrones de diseño en C# usando .NET Core. Cada patrón de diseño está implementado en un proyecto de consola independiente dentro de la solución.

## Estructura del proyecto

El repositorio está organizado de la siguiente manera:

```
DesignPatternsSolution/
│
├── SingletonPattern/
│   ├── Program.cs
│   └── ...
│
├── FactoryPattern/
│   ├── Program.cs
│   └── ...
│
├── BuilderPattern/
│   ├── Program.cs
│   └── ...
│
├── ...
```

Cada carpeta representa un patrón de diseño y contiene un proyecto de consola que lo implementa.

## Cómo ejecutarlo

1. Abre una terminal y navega al directorio del proyecto que quieras ejecutar. Por ejemplo, para ejecutar el patrón Singleton:

```bash
cd /path/to/project/DesignPatternsSolution/SingletonPattern
```

2. Compila el proyecto con el comando `dotnet build`:

```bash
dotnet build
```

3. Una vez compilado, ejecuta el programa con el comando `dotnet run`:

```bash
dotnet run
```

Este comando compilará el proyecto si es necesario y luego ejecutará la aplicación.

Si quieres ejecutar un proyecto concreto en lugar de todos los proyectos de la solución, puedes indicar el nombre del proyecto después del comando `dotnet run`. Por ejemplo:

```bash
dotnet run --project SingletonPattern
```

Esto ejecutará únicamente el proyecto `SingletonPattern`. Sustituye `SingletonPattern` por el nombre del proyecto que quieras ejecutar.

## Patrones de diseño implementados

1. Singleton
2. Factory
3. Builder
4. Dependency Injection
5. Adapter
6. Decorator
7. Facade
8. Bridge
9. Observer
10. Command
11. Strategy

Cada patrón de diseño está implementado en su propio proyecto y contiene ejemplos de código que muestran su uso.
