---
title: "Patrons de conception"
summary: "Ce dépôt contient une solution Visual Studio Code pour l'implémentation de divers patrons de conception en C# avec .NET Core. Chaque patron de conception est implémenté dans un projet console distinct au sein de la solution."
date: "Apr 30 2024"
draft: false
tags:
- C#
- .NET
repoUrl: https://github.com/AdrianBailador/DesignPatterns
---


# Patrons de conception

Ce dépôt contient une solution Visual Studio Code pour l'implémentation de divers patrons de conception en C# avec .NET Core. Chaque patron de conception est implémenté dans un projet console distinct au sein de la solution.

## Structure du projet

Le dépôt est organisé comme suit :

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

Chaque dossier représente un patron de conception et contient un projet console qui l'implémente.

## Comment l'exécuter

1. Ouvrez un terminal et accédez au répertoire du projet que vous souhaitez exécuter. Par exemple, pour exécuter le patron Singleton :

```bash
cd /path/to/project/DesignPatternsSolution/SingletonPattern
```

2. Compilez le projet avec la commande `dotnet build` :

```bash
dotnet build
```

3. Une fois compilé, exécutez le programme avec la commande `dotnet run` :

```bash
dotnet run
```

Cette commande compilera le projet si nécessaire, puis exécutera l'application.

Si vous souhaitez exécuter un projet spécifique plutôt que tous les projets de la solution, vous pouvez indiquer le nom du projet après la commande `dotnet run`. Par exemple :

```bash
dotnet run --project SingletonPattern
```

Cela n'exécutera que le projet `SingletonPattern`. Remplacez `SingletonPattern` par le nom du projet que vous souhaitez exécuter.

## Patrons de conception implémentés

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

Chaque patron de conception est implémenté dans son propre projet et contient des exemples de code illustrant son utilisation.
