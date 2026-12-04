---
title: "The Coffee Timer"
summary: "Ein Pomodoro-Fokus-Timer mit Aufgabenverfolgung, visuellen Themes und Premium-Funktionen wie Spotify-Wiedergabe und einem Produktivitätskalender. Backend in .NET mit Supabase, Abo-Prüfungen laufen serverseitig."
date: "Sep 06 2026"
draft: false
tags:
- dotnet
- csharp
- supabase
- productivity
- pomodoro
demoUrl: https://thecoffeetimer.com/
---

![Die App The Coffee Timer, ein Pomodoro-Fokus-Timer mit Aufgabenverfolgung und einem Produktivitätskalender](screenshot.png)

The Coffee Timer ist ein Pomodoro-Fokus-Timer: Arbeits-, kurze und lange Pausensessions, eine Aufgabenliste, die sich einer Session zuordnen lässt, fünf visuelle Themes und ein Produktivitätskalender, der abgeschlossene Sessions über die Zeit nachverfolgt. Der Gastmodus funktioniert ohne Konto; eine Anmeldung synchronisiert die Daten über Geräte hinweg und schaltet die Spotify-Wiedergabe während der Fokussessions frei.

Das Frontend spricht mit einem .NET-Backend, dahinter übernimmt Supabase Daten und Authentifizierung — Abo- und Feature-Flag-Prüfungen laufen serverseitig, statt Supabase direkt vom Client aus anzusprechen, aus den Gründen, die in [Wie ich Supabase Rate Limiting in Produktion gelöst habe](/blog/52-Supabase-Rate-Limiting) beschrieben sind.
