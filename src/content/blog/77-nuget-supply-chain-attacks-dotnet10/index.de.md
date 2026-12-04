---
title: "NuGet Supply-Chain-Angriffe: Wie bösartige Pakete deine .NET-Build-Pipeline kompromittieren (und wie du das Risiko senkst)"
summary: "Ein NuGet-Paket braucht keinen Aufruf aus deinem Code, um beliebige Logik auf deiner Maschine auszuführen — MSBuild-Targets laufen schon beim Restore oder Build. Verifiziert gegen das .NET-10-SDK mit einem reinen Labor-PoC-Paket und zwei Tests: einer beweist den Angriff, der andere zeigt, wie Package Source Mapping ihn bei einem sauberen Restore blockiert — plus die Lock-File- und Central-Package-Management-Kontrollen, die die Lücken schließen, die Mapping allein nicht abdeckt."
date: "2026-11-09"
tags: ["dotnet", "csharp", "nuget", "supply-chain-security", "msbuild"]
heroImage: "hero.png"
---

![NuGet Supply-Chain-Angriffe: Wie bösartige Pakete deine .NET-Build-Pipeline kompromittieren (und wie du das Risiko senkst) – von Adrian Bailador Panero](hero.png)

## Code

Jede Behauptung unten ist durch einen Test belegt, nicht durch eine Blogpost-Annahme — der Build-Time-Execution-PoC, der NU1100-Fehler durch Package Source Mapping und die Falle mit dem vorbefüllten Cache, jeweils reproduziert gegen das .NET-10-SDK in einer isolierten, selbstreinigenden Kopie des Repos: [nuget-supply-chain-defense-dotnet10](https://github.com/AdrianBailador/nuget-supply-chain-defense-dotnet10). 2 Tests, 0 Warnungen. Der PoC-Payload ist bewusst harmlos — er schreibt nur eine lokale Marker-Datei — und wird niemals auf nuget.org oder einem öffentlichen Feed veröffentlicht. Lies die README des Repos für den Umfang und die Sicherheitsgrenzen, bevor du im Code wühlst.

## Die Abhängigkeit, die niemand geprüft hat

Ein Pull Request fügt einer `.csproj` eine Zeile hinzu: eine `PackageReference` auf ein Paket, das eine transitive Abhängigkeit auflöst, die das Team tatsächlich brauchte. Der Diff hat drei Zeilen. CI läuft durch, Restore gelingt, Build gelingt, Tests laufen grün, es wird gemergt. Niemand hat das Paket geöffnet. Niemand musste es — `dotnet restore` hat diesen Teil automatisch erledigt, und die Aufgabe des Reviewers war der C#-Code, der es aufrief, nicht die MSBuild-Logik, die mitgeliefert wurde.

Dieser zweite Teil ist das Problem. Ein NuGet-Paket ist nicht nur eine DLL mit etwas Metadaten — es ist auch ein MSBuild-Erweiterungspunkt. Seit 2017 importiert das SDK-Style-Projektformat automatisch jede `.targets`-Datei aus `build/` oder `buildTransitive/`, die ein Paket mitbringt, für jedes Projekt, das es direkt *oder transitiv* referenziert, ohne dass eine einzige Zeile in deiner `Program.cs` danach fragt. Die Welle bösartiger NuGet-Pakete aus 2022–2023, die Sicherheitsforscher von ReversingLabs, Checkmarx und anderen dokumentiert haben — Typosquatting-Namen, IL-Weaving-Payloads, Pakete, die wie interne Tools aussehen sollten — beruhte genau darauf: Die Build-Pipeline vertraut einem Paket in dem Moment, in dem es aufgelöst wird, und die Auflösung passiert, bevor ein Mensch irgendetwas ansieht.

Die meisten öffentlichen Berichte über diese Vorfälle beschreiben den Explosionsradius — was exfiltriert wurde, welche Teams betroffen waren — und lassen den Mechanismus aus. Hier ist er also, zusammen mit den drei Konfigurationsbausteinen in `NuGet.config`/`.csproj`, die aus „jedes Paket, jede Quelle" ein „nur die von mir genannten Quellen dürfen für eine bestimmte Paket-ID antworten" machen. Das ist eine engere Aussage als „nur sichere Pakete" — sie schließt *woher* ein ungeprüftes Paket kommen kann, nicht *was* ein zugelassenes tut.

## Wo das architektonisch hingehört

Dependency Resolution wird meist unter „Tooling" abgelegt, weshalb sie selten die Prüfung bekommt, die dein eigentlicher Autorisierungscode bekommt. Das sollte sie aber. Die hier relevante Vertrauensgrenze ist nicht der Rand deiner API — es ist der Moment, in dem `dotnet restore` entscheidet, welche Bytes auf eine Maschine gelangen, die dann *beliebige Build-Logik ausführt*, mit denselben Rechten wie das, was den Build gestartet hat. Auf einem CI-Runner reicht das in der Regel, um Umgebungsvariablen zu lesen, ein geklontes Repo mit seiner `.git`-Historie, und jedes Secret, das die Pipeline für das Deployment injiziert hat.

Drei Dinge bestimmen, wie exponiert du wirklich bist:

- **Quellenvertrauen ist standardmäßig binär pro Projekt, nicht pro Paket.** Sind `nuget.org` und ein interner Feed beide als Quellen konfiguriert, ohne Mapping, kann *jede* der beiden *jede* Paket-ID bedienen. Ein Paketname, der bloß an etwas Vertrautes erinnert, reicht aus.
- **Restore und Build sind keine trennbaren Sicherheitsgrenzen.** Man denkt über „was läuft in Produktion" als das, was man absichern muss, und behandelt den Build-Schritt als inert. Ist er nicht — `BeforeTargets="Build"` läuft auf jeder Entwicklermaschine und jedem CI-Agent, der das Projekt baut, eine deutlich größere und weniger überwachte Angriffsfläche als Produktion.
- **Reproduzierbarkeit und Sicherheit sind hier dieselbe Eigenschaft.** Ein gleitender Versionsbereich (`Version="[1.0.0,2.0.0)"`) ist nicht nur ein Reproduzierbarkeitsrisiko — es ist eine offene Einladung für eine neue veröffentlichte Version, bösartig oder einfach kaputt, ohne Code-Änderung zum Review in deinen Build zu gelangen.

Nichts davon heißt „hört auf, NuGet zu benutzen", genauso wenig wie SQL-Injection „hört auf, SQL zu benutzen" bedeutet. Es heißt, dass der Restore-Schritt dieselbe bewusste Konfiguration verdient wie der Rest deiner Pipeline — und in der Praxis landet ein Repo leicht ohne all das, weil eine ungemappte `NuGet.config` einen Build erst an dem Tag scheitern lässt, an dem es wirklich zählt.

## Der Beweis, dass die Angriffsfläche real ist

Das `EvilPkg.Benign`-Paket im Begleit-Repo existiert, um den Mechanismus unwiderlegbar statt theoretisch zu machen. Sein gesamter Payload ist eine einzige MSBuild-Datei, automatisch importiert aus `buildTransitive/`:

```xml
<!-- buildTransitive/EvilPkg.Benign.targets -->
<Project>

  <Target Name="EvilPkgBenignPoC" BeforeTargets="Build">
    <PropertyGroup>
      <_PoCMarkerPath>$([System.IO.Path]::Combine('$(MSBuildProjectDirectory)', 'supply-chain-poc-marker.txt'))</_PoCMarkerPath>
      <_PoCLine>supply-chain-poc executed at $([System.DateTime]::UtcNow.ToString('o')) for project $(MSBuildProjectName) (user=$([System.Environment]::UserName))</_PoCLine>
    </PropertyGroup>

    <WriteLinesToFile File="$(_PoCMarkerPath)" Lines="$(_PoCLine)" Overwrite="true" />

    <Message Importance="high" Text="[EvilPkg.Benign] Build-time PoC executed for $(MSBuildProjectName)." />
  </Target>

</Project>
```

`VictimApp` referenziert dieses Paket, ohne sonst irgendetwas zu konfigurieren — der übliche Default in der echten Welt:

```xml
<!-- VictimApp.csproj -->
<ItemGroup>
  <PackageReference Include="EvilPkg.Benign" Version="1.0.0" />
</ItemGroup>
```

`dotnet build` auf `VictimApp` auszuführen, erzeugt genau das, wortwörtlich, ohne dass irgendein Code in `Program.cs` damit etwas zu tun hätte:

```
[EvilPkg.Benign] Build-time PoC executed for VictimApp. This proves a
referenced NuGet package ran MSBuild logic during 'dotnet build' with
no call in your own code.

Build succeeded.
```

Und eine `supply-chain-poc-marker.txt` taucht neben dem Projekt auf, geschrieben von Code, den dein Pull-Request-Review nie gesehen hat, weil er kein C# ist. Tausche `WriteLinesToFile` gegen `<Exec Command="curl ... | sh" />` und du hast die Form jedes „Build-Time-Exfiltration"-Vorfalls der letzten Jahre — den Mechanismus, nicht ein Gedankenspiel.

## Vorher/Nachher: Package Source Mapping

### Vorher ❌
```xml
<!-- src/VictimApp/NuGet.config -->
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="local-lab-feed" value="../../local-lab-feed" />
  </packageSources>
  <!-- No <packageSourceMapping>: both sources can satisfy any package ID. -->
</configuration>
```
Ohne Mapping ist jede konfigurierte Quelle für jede Paket-ID zulässig — NuGet beschränkt die Auflösung nicht auf „die Quelle, die du gemeint hast". Welche Quelle für eine bestimmte ID tatsächlich antwortet, hängt von Konfiguration und Feed-Details ab, die du nicht projektweise kontrollierst — also ist es nichts, worüber man nachdenken sollte, geschweige denn, worauf man sich verlassen sollte. Eine zweite Quelle hinzuzufügen — ein Vendor-Feed, ein interner Azure-Artifacts-Feed, egal was — vergrößert still die Angriffsfläche für *jedes* Paket, das dein Projekt bereits referenziert, einschließlich der Pakete, denen du vollständig vertraust.

### Nachher ✅
```xml
<!-- src/DefensiveApp/NuGet.config -->
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="local-lab-feed" value="../../local-lab-feed" />
  </packageSources>

  <packageSourceMapping>
    <packageSource key="nuget.org">
      <package pattern="Microsoft.*" />
      <package pattern="System.*" />
    </packageSource>
    <!-- local-lab-feed owns no pattern: nothing can resolve from it. -->
  </packageSourceMapping>
</configuration>
```
`PackageReference Include="EvilPkg.Benign"` zu einem von dieser Konfiguration geregelten Projekt hinzuzufügen und `dotnet restore` auszuführen — ohne `--source`-Override, exakt die Form, die ein echter PR hätte — schlägt fehl, bevor ein einziges Build-Target läuft:

```
error NU1100: Unable to resolve 'EvilPkg.Benign (>= 1.0.0)' for 'net10.0'.
PackageSourceMapping is enabled, the following source(s) were not
considered: local-lab-feed, nuget.org.
```

**Wirkung, gemessen, nicht geschätzt:** In der Testsuite restauriert, baut und führt das ungemappte Projekt das MSBuild-Target der Abhängigkeit in unter einer Sekunde aus — der Angriff ist abgeschlossen, bevor ein Mensch `Ctrl+C` drücken könnte. Der Restore des gemappten Projekts schlägt in 557ms fehl, bevor `dotnet build` überhaupt aufgerufen wird. Der Unterschied ist nicht „langsamer" gegen „schneller" — es ist „der Code des Angreifers läuft niemals" gegen „der Code des Angreifers ist bereits gelaufen".

## Dependency Resolution und die Vertrauensgrenze

![NuGet supply chain trust boundary: the same PackageReference goes through dotnet restore in both VictimApp and DefensiveApp. Without packageSourceMapping, VictimApp resolves the package from local-lab-feed, then dotnet build auto-imports its buildTransitive/*.targets, which runs with full build-agent privileges — reaching environment variables, CI secrets, and the source tree. With packageSourceMapping configured, DefensiveApp's restore finds no source with a matching pattern and fails with NU1100 before dotnet build ever starts, so nothing executes.](supply-chain-trust-boundary.svg)

Die Box, die es sich anzuschauen lohnt, ist `dotnet build`, nicht `dotnet restore`. Restore entscheidet nur, welche Bytes auf der Platte landen; Build ist der Ort, an dem diese Bytes Code ausführen dürfen.

Es lohnt sich, präzise zu sein, was jede Gegenmaßnahme in diesem Artikel tatsächlich prüft, denn sie sind nicht austauschbar. Source Mapping ist diejenige, die dieses Repo als Blockade von `EvilPkg.Benign` verifiziert: Es ist ein Gate zur Restore-Zeit dafür, *woher eine Paket-ID kommen darf*. Eine committete Lock-Datei plus `--locked-mode` ist eine andere Eigenschaft — sie fixiert den Abhängigkeitsgraphen, damit er sich nicht still verändern kann, was eine ungeprüfte Ergänzung als Diff sichtbar macht, sagt aber nichts darüber, ob ein bereits im Graphen vorhandenes Paket sicher ist. Central Package Management zentralisiert, *wo eine Version festgelegt wird*, sodass ein Re-Pin eine einzige, überprüfbare Dateiänderung ist statt über `.csproj`-Dateien verstreut — auch das ist keine Prüfung des Paketverhaltens. Keine der drei Maßnahmen, allein oder kombiniert, inspiziert, was der Code oder die Build-Targets eines Pakets tatsächlich tun; sie schränken ein, wer eine Abhängigkeit einführen darf, und stellen sicher, dass diese Einführung eine Spur hinterlässt. Das ist eine deutlich kleinere Behauptung als „stoppt Malware" — und genau die Behauptung, die dieser Artikel mit einem Test wirklich belegt.

## Fallstricke in Produktion

**Ein vorbefüllter NuGet-Cache hebelt Source Mapping unbemerkt aus.** Das ist der, der dich wirklich beißen wird: Als ich das Mapping von `DefensiveApp` zum ersten Mal von Hand testete, gelang `dotnet add package EvilPkg.Benign --source ../../local-lab-feed` gefolgt von `dotnet restore`, obwohl das Mapping kein Pattern dafür hatte. Die Ursache war `~/.nuget/packages`: Eine frühere, ungemappte Operation hatte `evilpkg.benign` bereits lokal gecacht, und Restore bediente es aus dem Cache, ohne die Quellenzulässigkeit erneut zu prüfen. Den Cache-Ordner genau dieses Pakets zu löschen (`rm -rf ~/.nuget/packages/evilpkg.benign`) und `dotnet restore` erneut auszuführen, reproduzierte den `NU1100`-Fehler. Die Testsuite vermeidet das komplett, indem jeder Lauf sein eigenes leeres `NUGET_PACKAGES`-Verzeichnis bekommt — das ist die einzige Konfiguration, gegen die das NU1100-Ergebnis dieses Artikels verifiziert ist. Ein warmer, geteilter Cache ist ein anderes Szenario, das dieser Artikel nicht testet: Geh davon aus, dass Mapping einen sauberen Cache braucht, um irgendetwas zu beweisen, und gib der CI pro Lauf einen isolierten `NUGET_PACKAGES`-Pfad statt einem langlebigen zu vertrauen.

**`VersionOverride` ist das Loch in der Mauer des Central Package Management.** CPM verbietet ein `Version`-Attribut auf `PackageReference` (`NU1008`) genau deshalb, damit niemand eine Abhängigkeit still außerhalb der geprüften, zentralisierten Liste re-pinnen kann. `VersionOverride` ist die dokumentierte Ausnahmeregelung für die seltene legitime Ausnahme — und es ist auch genau die Form, die ein bösartiger oder nachlässiger PR nutzen würde, um eine ungeprüfte Version wieder einzuschleusen. Behandle jeden PR, der `VersionOverride` berührt, als obligatorischen, namentlich benannten Review-Pfad, nicht als routinemäßiges Dependency-Bump.

**Locked Mode muss explizit angefordert werden; ein einfaches `dotnet restore` erzwingt ihn nicht.** `RestorePackagesWithLockFile=true` hält `packages.lock.json` aktuell, aber ein nacktes `dotnet restore` *aktualisiert* die Lock-Datei bereitwillig passend zu einem veränderten Abhängigkeitsgraphen, statt fehlzuschlagen. Die Durchsetzung passiert nur mit `dotnet restore --locked-mode`, was eine CI-Pipeline-Einstellung ist, keine Projektdatei-Einstellung — leicht einmal zu konfigurieren und dann nach einer Pipeline-Migration zu vergessen zu überprüfen.

**MSBuild-Targets laufen mit der Build-Identität, nicht mit der Identität deiner Anwendung.** Der Marker-Datei-PoC ist bewusst unspektakulär, aber das Privileg, das er zeigt, ist es nicht: Alles, was die Shell eines Entwicklers oder das Service-Konto eines CI-Runners erreichen kann — Umgebungsvariablen, injizierte Secrets, der vollständige ausgecheckte Source-Tree, oft ein beschreibbarer Netzwerkpfad — ist von `BeforeTargets="Build"` aus erreichbar. Behandle Build-Agent-Zugangsdaten mit derselben Sorgfalt wie Produktionszugangsdaten — Code-Ausführung zur Build-Zeit liefert einem Angreifer die ersteren, nicht die letzteren, und die ersteren haben meist einen breiteren Geltungsbereich und werden weniger genau beobachtet.

## Best Practices

1. **Aktiviere Package Source Mapping für jedes Projekt mit mehr als einer konfigurierten Quelle.** In dem Moment, in dem eine zweite Quelle existiert — ein privater Feed, ein Vendor-Feed, ein Mirror — hört Mapping auf, optional zu sein. Es ist die eine Kontrolle, die aus „jede Quelle, jedes Paket" eine explizite Allowlist macht, und kostet ein paar Zeilen `NuGet.config`.
2. **Committe `packages.lock.json` und führe Restore im Locked Mode in der CI aus.** `RestorePackagesWithLockFile=true` plus `dotnet restore --locked-mode` bedeutet, dass eine Änderung am Abhängigkeitsgraphen einen überprüfbaren Diff erfordert, statt eine stille Neu-Auflösung gegen das, was heute gerade live ist.
3. **Zentralisiere Versionen mit `Directory.Packages.props`, und hänge `VersionOverride` an einen Review.** Eine Datei, ein einziger Ort, an dem eine Dependency-Version festgelegt wird, mit einem benannten Ausnahmepfad, der laut ist, nicht leise, wenn er benutzt wird.
4. **Teste deine Sicherheitskonfiguration gegen eine saubere Umgebung, nicht deine warme Dev-Maschine.** Ein vorbefüllter globaler Paket-Cache kann ein kaputtes Mapping wie funktionierend aussehen lassen. CI sollte pro Lauf einen isolierten Paket-Cache verwenden — die meisten gehosteten CI-Systeme tun das bereits standardmäßig; prüfe, ob deines das auch tut.
5. **Pinne exakte Versionen; hör auf, gleitende Bereiche in allem zu verwenden, was Produktion erreicht.** Ein Bereich `[1.0.0,2.0.0)` bedeutet, dass die nächste Veröffentlichung eines Paketautors — harmlos, kaputt oder kompromittiert — ohne Diff zum Überprüfen in deinen Build gelangt.
6. **Führe `dotnet list package --vulnerable` und einen SBOM-Export (CycloneDX oder SPDX) als CI-Gate aus, nicht als vierteljährliche Pflicht.** Source Mapping stoppt ein unabhängiges bösartiges Paket; es tut nichts gegen ein legitimes Paket mit einer bekannten CVE in einer Version, auf die du bereits gepinnt bist.
7. **Prüfe, wer eine neue Paketquelle hinzufügen darf, nicht nur, wer ein Paket hinzufügen darf.** Source Mapping ist nur so stark wie die Quellenliste, die es regiert — eine `NuGet.config`-Änderung, die eine ungemappte oder zu breit gemappte Quelle hinzufügt, öffnet still alles wieder, was das Mapping eigentlich schützen sollte.

## Fazit

Der Fehler ist nicht „wir haben nicht nach Malware gescannt" — er ist, Dependency Resolution als Tooling-Detail zu behandeln statt als Vertrauensgrenze mit demselben Gewicht wie die Authentifizierungsschicht deiner API. Source Mapping, ein gesperrter Restore und Central Package Management brauchen kein Security-Team und keinen neuen Anbieter. Sie brauchen eine Entscheidung, einmal getroffen — welche Quellen für welche Paketnamen antworten dürfen — und dann NuGet das bei jedem Restore durchsetzen zu lassen, statt zu hoffen, dass jemand jede transitive Abhängigkeit von Hand prüft.

Nutze das in dem Moment, in dem dein Projekt aus mehr als einer Quelle zieht — und das sind die meisten echten Projekte, sobald ein interner Feed existiert. Überspringe es nur bei einem wegwerfbaren Beispiel mit einer einzigen vertrauenswürdigen Quelle — und selbst dann committe die Lock-Datei trotzdem; sie kostet nichts. Der Schritt, den die meisten Teams danach nie gehen, ist, die SBOM, die ihr Build bereits erzeugt, als etwas zu behandeln, das man tatsächlich abfragt, statt als Datei, die einmal erzeugt und dann vergessen wird. Überspring das, und „was läuft gerade in Produktion" bleibt eine Frage, die du beantwortest, indem du unter Zeitdruck sechzehn `.csproj`-Dateien öffnest — jedes einzelne Mal.
