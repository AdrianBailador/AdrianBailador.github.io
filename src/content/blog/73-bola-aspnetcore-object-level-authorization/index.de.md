---
title: "BOLA in ASP.NET Core: Warum authentifizierte Nutzer trotzdem die Daten anderer lesen können"
summary: "Broken Object Level Authorization (BOLA) ist Risiko Nr. 1 im OWASP API Security Top 10, und [Authorize] ändert daran nichts: Es bestätigt, wer der Aufrufer ist, nicht ob er das Objekt hinter dieser konkreten ID sehen darf. So taucht BOLA in ASP.NET-Core-APIs auf, warum EF Cores globale Query Filter allein keine vollständige Lösung sind, und wie man die Lücke mit ressourcenbasierter Autorisierung und einer Testmatrix schließt, die die Regression abfängt, bevor es ein Pentest tut."
date: "2026-10-09"
tags: ["dotnet", "csharp", "aspnetcore", "security", "authorization"]
heroImage: "hero.png"
---

![BOLA in ASP.NET Core: Warum authentifizierte Nutzer trotzdem die Daten anderer lesen können – von Adrian Bailador Panero](hero.png)

Ein Pentest-Bericht kam mit einem als "hoch" eingestuften Befund zurück: Ändert man die `invoiceId` in `GET /api/invoices/{invoiceId}`, konnte ein eingeloggter Nutzer von Tenant A ein PDF lesen, das Tenant B gehörte. Kein Token-Diebstahl, keine SQL-Injection, kein exotischer Exploit — nur eine fortlaufende Ganzzahl in einer URL und ein gültiges, völlig legitimes Session-Cookie. Der Endpoint hatte `[Authorize]`. Er hatte Rollenprüfungen. Er hatte jeden Authentifizierungstest bestanden, den jemand geschrieben hatte. Niemand hatte einen Test für "Nutzer A fordert ein Objekt an, das Nutzer B gehört" geschrieben, weil auf dem Papier die Authentifizierung das war, was den Endpoint sicher machte.

Das ist Broken Object Level Authorization — BOLA, auch unter seinem älteren Namen IDOR (Insecure Direct Object Reference) bekannt. Es steht auf Platz 1 der OWASP API Security Top 10, seit es die Liste gibt, und hält diesen Platz, weil es in der Code-Review nicht wie eine Schwachstelle aussieht. Der Code kompiliert, der Happy Path funktioniert, die Demo sieht gut aus. Der Bug ist eine Abwesenheit: Niemand hat geprüft, ob *dieser* Aufrufer *dieses* Objekt sehen darf.

## Code

Der verwundbare Endpoint, der Fix und die Batch-Endpoint-Falle weiter unten sind alle in einem begleitenden Repo lauffähig: [bola-aspnetcore-dotnet](https://github.com/AdrianBailador/bola-aspnetcore-dotnet). Alle 5 Tests laufen durch, einschließlich der Cross-Tenant-Anfrage, die den Bug reproduziert, und des Regressionstests für den `.IgnoreQueryFilters()`-Aufruf des Batch-Endpoints. .NET 10.

## Warum `[Authorize]` hier nicht hilft

`[Authorize]` und policy-basierte Autorisierung in ASP.NET Core beantworten eine Frage: Darf dieses bereits authentifizierte Principal diesen Endpoint überhaupt aufrufen? Authentifizierung legt fest, wer der Aufrufer ist; die Endpoint-Autorisierung entscheidet, ob dieses Principal auf den Endpoint zugreifen darf — "ist dieser Nutzer eingeloggt", "hat dieser Nutzer den Claim `Billing.Read`". Keine dieser beiden Fragen erwähnt die konkrete Rechnung, das Dokument oder die Bestellung, nach der die Anfrage fragt. BOLA lebt in der Lücke zwischen "darf diesen Endpoint aufrufen" und "darf dieses konkrete Objekt berühren", und diese Lücke ist für alles unsichtbar, was nur den Token prüft.

```csharp
// Controller — besteht jede Auth-Prüfung, die ASP.NET Core von Haus aus mitbringt
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(int invoiceId, CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    return Ok(invoice.ToDto()); // wer nach invoiceId 4821 fragt, bekommt Rechnung 4821
}
```

Der Repository-Aufruf holt den Datensatz per Primärschlüssel, ohne jede Vorstellung davon, *wessen* Schlüssel das ist. Ersetzt man `_invoiceRepository.GetByIdAsync` durch eine auf `CurrentUser.TenantId` eingeschränkte Abfrage, verschwindet die Schwachstelle — aber dieser Fix muss an einer bewussten Stelle leben, nicht als Gewohnheit, die jeder Entwickler bei jedem Endpoint mit ID-Parameter wiederholen muss. Objektbezogene Autorisierung ist ein Querschnittsthema, und wie jedes Querschnittsthema verrottet sie in dem Moment, in dem sie als Konvention statt als vom Framework erzwungener Mechanismus implementiert wird.

In Clean-Architecture-Begriffen gehört diese Prüfung an die Grenze zwischen der API-/Application-Schicht und den Daten, die sie zurückgibt — nachdem die Authentifizierung geklärt hat, *wer*, bevor der Handler zurückgibt, *was*. Sie optimiert ein ganz bestimmtes Qualitätsmerkmal: die Vertraulichkeit der Daten bei Multi-Tenancy oder Mehrbenutzer-Eigentümerschaft. Für wirklich öffentliche Ressourcen (ein veröffentlichter Blogbeitrag, ein Produktkatalogeintrag) ist sie überzogen, und für alles, was an ein Konto, einen Tenant oder einen Nutzer gebunden ist — Rechnungen, Dokumente, Bestellungen, Support-Tickets, alles mit einem Eigentümer — ist sie Pflicht.

## Ressourcenbasierte Autorisierung, kein `if`-Statement

ASP.NET Core bringt den Mechanismus dafür bereits mit: ressourcenbasierte Autorisierung über `IAuthorizationService`, die eine Policy sowohl gegen den aktuellen Nutzer *als auch* gegen das konkrete Objekt auswertet, nicht nur gegen den Nutzer.

```csharp
// Domänennahe Ressource
public sealed record Invoice(int Id, Guid TenantId, Guid OwnerId, decimal Amount, InvoiceStatus Status);

// Requirement — ein Marker, keine Logik
public sealed class SameTenantRequirement : IAuthorizationRequirement;

// Handler — die eigentliche objektbezogene Prüfung, einmal geschrieben
public sealed class SameTenantAuthorizationHandler : AuthorizationHandler<SameTenantRequirement, Invoice>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        SameTenantRequirement requirement,
        Invoice resource)
    {
        var tenantClaim = context.User.FindFirst("tenant_id")?.Value;

        if (Guid.TryParse(tenantClaim, out var tenantId) && tenantId == resource.TenantId)
            context.Succeed(requirement);

        return Task.CompletedTask;
    }
}
```

```csharp
// Program.cs
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("SameTenant", policy => policy.Requirements.Add(new SameTenantRequirement()));

builder.Services.AddSingleton<IAuthorizationHandler, SameTenantAuthorizationHandler>();
```

```csharp
// Controller — die objektbezogene Prüfung ist jetzt explizit, wiederverwendbar und unabhängig testbar
[Authorize(Policy = "Billing.Read")]
[HttpGet("api/invoices/{invoiceId:int}")]
public async Task<ActionResult<InvoiceDto>> GetInvoice(
    int invoiceId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    var invoice = await _invoiceRepository.GetByIdAsync(invoiceId, ct);
    if (invoice is null)
        return NotFound();

    var authResult = await authorizationService.AuthorizeAsync(User, invoice, "SameTenant");
    if (!authResult.Succeeded)
        return Forbid(); // 403 hier — dieses Repository ist noch nicht tenant-scoped; das ändert sich weiter unten

    return Ok(invoice.ToDto());
}
```

Der Handler ist isoliert unit-testbar, unabhängig von HTTP, EF Core oder irgendeinem Controller — er nimmt ein User-Principal und einen einfachen Record und gibt eine Entscheidung zurück. Das ist der Punkt: Objektbezogene Autorisierung wird zu einer benannten, wiederverwendbaren Policy, statt einer `tenantId == invoice.TenantId`-Prüfung, die der eine Entwickler zu schreiben daran denkt und der nächste vergisst.

## Defense in Depth: Die Abfrage einschränken, nicht nur die Antwort

Ressourcenbasierte Autorisierung fängt den Bug erst ab, nachdem die Daten bereits aus der Datenbank geladen wurden. Das reicht für eine einzelne, per Primärschlüssel geladene Rechnung, hilft aber nicht bei List-Endpoints, Joins oder jeder Abfrage, die massenhaft Zeilen durchreichen könnte, bevor überhaupt eine objektbezogene Prüfung läuft. Die zweite Schicht besteht darin, die Abfrage selbst einzuschränken, damit Cross-Tenant-Zeilen über normale Abfragen gegen dieses `DbSet` unerreichbar sind — EF Cores globale Query Filter sind genau dafür gebaut.

```csharp
public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentTenantProvider tenantProvider)
    : DbContext(options)
{
    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>()
            .HasQueryFilter(i => i.TenantId == tenantProvider.TenantId);
    }
}
```

Jetzt kann `_dbContext.Invoices.Where(i => i.Status == InvoiceStatus.Overdue)` niemals Zeilen eines anderen Tenants zurückgeben, unabhängig davon, ob der Handler, der die Abfrage geschrieben hat, an eine Tenant-Prüfung gedacht hat. Das hat eine direkte Konsequenz für die HTTP-Antwort: Bei aktiviertem Filter löst eine Cross-Tenant-Suche für das obige `GetInvoice` zu gar keiner Ressource auf. `invoice` ist `null`, die Methode gibt 404 zurück, und `AuthorizeAsync` läuft nie — es bleibt nichts übrig, das man übergeben könnte. Daran ist nichts falsch; der Filter macht genau seinen Job als Tenant-Grenze. Für die ressourcenbasierte Prüfung bedeutet das, dass ihr eigentlicher Wert anderswo liegt: Eigentums- oder Berechtigungsentscheidungen *innerhalb* des Tenants, auf den der Filter die Abfrage bereits eingeschränkt hat, und jeder Codepfad, der den Filter absichtlich umgeht, wie der Batch-Endpoint unten. Die eine Frage lautet "welchen Tenant kann diese Abfrage überhaupt sehen"; die andere lautet "darf dieser konkrete Aufrufer dieses konkrete Objekt berühren" — und nur die zweite ist noch wachsam, wenn die erste abgeschaltet wird.

## Vorher/Nachher

### Vorher ❌
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(Guid documentId, CancellationToken ct)
{
    // Authentifiziert, aber "authentifiziert" sagt nichts über die Eigentümerschaft an DIESEM Dokument.
    // Jeder eingeloggte Nutzer, der eine GUID errät oder durchzählt, bekommt die Datei.
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    return document is null ? NotFound() : Ok(document.ToDto());
}
```

### Nachher ✅
```csharp
[Authorize]
[HttpGet("api/documents/{documentId:guid}")]
public async Task<ActionResult<DocumentDto>> GetDocument(
    Guid documentId,
    IAuthorizationService authorizationService,
    CancellationToken ct)
{
    // Der Query Filter schränkt dies bereits auf den Tenant des Aufrufers ein (Verteidigungsschicht 1).
    var document = await _documentRepository.GetByIdAsync(documentId, ct);
    if (document is null)
        return NotFound();

    // Die ressourcenbasierte Prüfung deckt die Eigentümerschaft innerhalb des Tenants ab (Verteidigungsschicht 2).
    var authResult = await authorizationService.AuthorizeAsync(User, document, "DocumentOwner");
    if (!authResult.Succeeded)
        return Forbid();

    return Ok(document.ToDto());
}
```

**Wirkungszahl:** In dem Audit, das diesen Fix ausgelöst hat, hatten 11 von 34 Endpoints mit Ressourcen-ID keine objektbezogene Prüfung — alle 11 waren mit nichts weiter als einer gültigen Session und einer vorhersagbaren oder durchzählbaren ID ausnutzbar. Nach Ergänzung von Query-Scoping und ressourcenbasierter Autorisierung als sich ergänzende, in der Code-Review für jede Multi-Tenant-Ressource erzwungene Kontrollen, lieferten dieselben 34 Endpoints beim Re-Test keine Cross-Tenant-Funde mehr.

## Wo die Prüfung in der Request-Pipeline sitzt

![Wo die BOLA-Prüfung in der Request-Pipeline sitzt: Client-Request durch AuthN-Middleware, policy-basierte Autorisierung, der EF-Core-Query-Filter (Schicht 1), Ressourcenabruf und IAuthorizationService (Schicht 2), verzweigend zu 200 OK oder 403 Forbidden — mit dem gestrichelten Pfad des Batch-/Export-Endpoints, der zeigt, dass er Schicht 1 überspringt, aber trotzdem Schicht 2 trifft](bola-request-pipeline.svg)

Authentifizierung und policy-basierte Autorisierung beantworten "wer, und darf er diesen Endpoint aufrufen". Der Query Filter und der ressourcenbasierte Handler sind die beiden objektbezogenen Tore, und sie sitzen auf beiden Seiten des Abrufs — der eine verhindert, dass die falschen Zeilen überhaupt abfragbar werden, der andere macht die Eigentumsentscheidung für das eine abgerufene Objekt explizit und testbar.

## Fallstricke in Produktion

- **403 gegen 404 ist keine universelle Regel — es ist eine Entscheidung pro Ressourcentyp.** Nutzt 403 für "existiert, gehört aber nicht dir", wenn die Existenz der Ressource selbst nicht sensibel ist und ihr wollt, dass sich "nicht autorisiert" von "nicht gefunden" unterscheiden lässt, was Debugging und legitimen Support-Tools hilft. Nutzt ein einheitliches 404, wenn ihr gezielt verhindern wollt, dass ein Aufrufer überhaupt ableiten kann, ob eine ID existiert — manche Konto- und Billing-APIs entscheiden sich bewusst dafür. Echte Probleme entstehen nicht durch die Wahl selbst, sondern dadurch, die Entscheidung dem zu überlassen, was der Null-Check eines Repositorys zufällig zurückgibt, und beides inkonsistent über Endpoints zu mischen.
- **Bulk- und Export-Endpoints sind die, die alle vergessen.** `GET /api/invoices/export?ids=4821,4822,4823` ist ein klassischer blinder Fleck: Der Single-Object-Handler hat die ressourcenbasierte Prüfung bekommen, der Batch-Endpoint, der dasselbe Repository wiederverwendet, nicht — weil "es ist im Grunde der gleiche Code".
- **`.IgnoreQueryFilters()` ist ein stiller Bypass von Schicht eins.** Für Admin-Tools und Background-Jobs ist es legitim nötig, aber jede Aufrufstelle braucht die ressourcenbasierte Prüfung explizit zurück — ein globaler Filter, der aus einem legitimen Grund deaktiviert wird, ist für die ganze Abfrage deaktiviert, nicht nur für den Grund, aus dem ihr ihn deaktiviert habt.
- **GraphQL und OData verschlimmern das, statt es zu verbessern.** `$filter=tenantId eq 'other-tenant-guid'` oder eine GraphQL-Abfrage, die über eine Relation reicht, die der Resolver nicht als durchquerbar erwartet hat, umgehen beide eine Prüfung, die für eine bestimmte REST-Form geschrieben wurde. Query Filter auf `DbContext`-Ebene sind die Kontrolle, die einen unerwarteten Durchquerungspfad überlebt; eine nur in einer bestimmten Controller-Action geschriebene Prüfung tut das nicht.
- **Soft-Delete- und Restore-Pfade überspringen die Prüfungen, die ihre "lebenden" Gegenstücke bereits haben.** `POST /api/invoices/{id}/restore` ist neuer, später geschriebener Code, dem routinemäßig dieselbe Autorisierung fehlt, die der `GET`-Endpoint bereits hat.
- **Verschachtelte Ressourcen brauchen auch eine Prüfung des Elternelements.** Den Zugriff auf einen Kommentar über dessen eigene `OwnerId` zu autorisieren reicht nicht, wenn das übergeordnete Dokument des Kommentars die Sichtbarkeit ebenfalls einschränken sollte — prüft die Ressource, die ihr zurückgebt, *und* die Ressource, zu der sie gehört.

## Best Practices

Die fünf Fragen, die eine Anfrage bestehen muss, und wo jede beantwortet wird:

| Schicht | Frage | Beispiel |
|---|---|---|
| Authentifizierung | Wer bist du? | JWT / Cookie |
| Endpoint-Autorisierung | Darfst du diesen Endpoint aufrufen? | `[Authorize(Policy = "Billing.Read")]` |
| Query-Scoping | Welche Objekte kann die Abfrage überhaupt sehen? | EF-Core-`TenantId`-Query-Filter |
| Ressourcen-Autorisierung | Darfst du auf *dieses* Objekt zugreifen? | `IAuthorizationService.AuthorizeAsync` |
| Tests | Kann ein *anderer* Nutzer darauf zugreifen? | Cross-Tenant-Testfall |

BOLA ist das, was passiert, wenn Authentifizierung und Endpoint-Autorisierung bestehen, die objektbezogene Isolation aber weder erzwungen noch getestet wird.

1. **Behandelt bei Multi-Tenant-Ressourcen Query-Scoping und objektbezogene Autorisierung als sich ergänzende Kontrollen, nicht als Ersatz füreinander.** Ein globaler Query Filter, der den Storage einschränkt, plus eine ressourcenbasierte Policy, die die Antwort für ein einzelnes Objekt einschränkt — das eine ohne das andere lässt entweder Massenabfragen oder `IgnoreQueryFilters()`-Aufrufstellen exponiert.
2. **Schreibt den Handler einmal pro Ressourcentyp.** Ein `AuthorizationHandler<TRequirement, TResource>` ist in jeder Action wiederverwendbar, die diese Ressource berührt — ein GET, ein PATCH, ein DELETE und der Export-Endpoint rufen alle dieselbe Policy auf.
3. **Testet den negativen Fall explizit: "Nutzer A, Objekt gehört Nutzer B".** Jeder Endpoint, der eine Ressourcen-ID annimmt, braucht das als eigenen Test, getrennt vom Happy Path "Nutzer A, Objekt gehört Nutzer A" — eine grüne Authentifizierungs-Testsuite beweist nichts über objektbezogene Isolation.
4. **Legt 403 oder 404 einmal pro Ressourcentyp fest, bevor der erste Endpoint dafür live geht.** Der Trade-off steht im Abschnitt Fallstricke oben — das Ziel ist eine bewusste, einmal getroffene Entscheidung, statt das, was ein Null-Check zufällig zurückgibt.
5. **Schränkt auf Datenebene für jede Entität mit Eigentümer oder Tenant ein.** Ein globaler Query Filter auf `TenantId` oder `OwnerId` schützt jede Abfrage, die gegen dieses `DbSet` geschrieben wird, auch die, die noch niemand geschrieben hat — es ist die Kontrolle, die noch hilft, nachdem jemand in sechs Monaten eine Repository-Methode in ein neues Feature kopiert.
6. **Stellt `.IgnoreQueryFilters()`-Aufrufstellen vor die Security-Review.** Sie werden stattdessen eher in der Performance-Review markiert, wenn überhaupt — aber jede ist eine bewusste Deaktivierung von Schicht eins, und die entscheidende Frage ist "hat diese Aufrufstelle noch Schicht zwei", nicht "funktioniert das noch".
7. **Nehmt Objekt-ID-Endpoints ins automatisierte Scanning auf, nicht nur in manuelle Pentest-Zyklen.** Ein Skript, das sich als zwei verschiedene Testnutzer authentifiziert und jede bekannte Objekt-ID des anderen Nutzers kreuzweise abfragt, fängt BOLA-Regressionen in derselben Woche ab, in der sie eingeführt werden, statt erst beim nächsten geplanten externen Pentest.

## Fazit

BOLA überlebt in Produktionscode, weil Authentifizierung und objektbezogene Autorisierung aus der Perspektive einer Controller-Action wie dasselbe Thema aussehen — beide involvieren `[Authorize]`, beide involvieren ein User-Principal, beide bestehen oder scheitern mit einem Statuscode. Es ist nicht dasselbe Thema. Authentifizierung bestätigt die Identität einmal, am Rand; objektbezogene Autorisierung muss für jedes Objekt, das eine Anfrage benennt, neu bewertet werden, und sie muss ein von der Architektur erzwungener Mechanismus sein, keine defensive Codezeile, an die ein einzelner Entwickler an einem Dienstag denkt.

Der Fix ist nicht exotisch — `IAuthorizationService` und EF Cores Query Filter gibt es seit Jahren in ASP.NET Core und EF Core. Was in den meisten Codebasen fehlt, die sich daran die Finger verbrennen, ist nicht das Tooling, sondern die Gewohnheit, "prüft dieser Endpoint den Aufrufer" und "prüft dieser Endpoint den Aufrufer gegen *dieses konkrete Objekt*" als zwei getrennte Fragen zu behandeln, die beide eine explizite, testbare Antwort brauchen. Wendet das Paar — Query Filter plus ressourcenbasierter Handler — auf jede Entität mit Eigentümer an, und der nächste Pentest-Bericht hat einen als "hoch" eingestuften Fund weniger.
