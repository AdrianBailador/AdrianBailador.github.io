---
title: "Entwurfsmuster"
summary: "Dieses Repository enthält eine Visual Studio Code-Lösung zur Implementierung verschiedener Entwurfsmuster in C# mit .NET Core. Jedes Entwurfsmuster ist in einem eigenen Konsolenprojekt innerhalb der Lösung implementiert."
date: "Apr 30 2024"
draft: false
tags:
- C#
- .NET
repoUrl: https://github.com/AdrianBailador/DesignPatterns
---


# Entwurfsmuster

Dieses Repository enthält eine Visual Studio Code-Lösung zur Implementierung verschiedener Entwurfsmuster in C# mit .NET Core. Jedes Entwurfsmuster ist in einem eigenen Konsolenprojekt innerhalb der Lösung implementiert.

## Projektstruktur

Das Repository ist wie folgt aufgebaut:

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

Jeder Ordner repräsentiert ein Entwurfsmuster und enthält ein Konsolenprojekt, das dieses jeweilige Muster implementiert.

## Ausführung

1. Öffne ein Terminal und navigiere in das Verzeichnis des Projekts, das du ausführen möchtest. Um beispielsweise das Singleton-Pattern auszuführen:

```bash
cd /path/to/project/DesignPatternsSolution/SingletonPattern
```

2. Baue das Projekt mit dem Befehl `dotnet build`:

```bash
dotnet build
```

3. Führe das Programm anschließend mit dem Befehl `dotnet run` aus:

```bash
dotnet run
```

Dieser Befehl baut das Projekt bei Bedarf und führt anschließend die Anwendung aus.

Wenn du statt aller Projekte in der Lösung nur ein bestimmtes Projekt ausführen möchtest, kannst du den Projektnamen nach dem Befehl `dotnet run` angeben. Zum Beispiel:

```bash
dotnet run --project SingletonPattern
```

Dadurch wird nur das Projekt `SingletonPattern` ausgeführt. Ersetze `SingletonPattern` durch den Namen des Projekts, das du ausführen möchtest.

## Implementierte Entwurfsmuster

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

Jedes Entwurfsmuster ist in seinem eigenen Projekt implementiert und enthält Codebeispiele, die seine Verwendung demonstrieren.
