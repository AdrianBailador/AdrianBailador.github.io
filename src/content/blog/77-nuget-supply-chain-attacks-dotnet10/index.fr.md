---
title: "Attaques de la Chaîne d'Approvisionnement NuGet : Comment des Packages Malveillants Compromettent votre Pipeline de Build .NET (et Comment Réduire le Risque)"
summary: "Un package NuGet n'a pas besoin que votre code l'appelle pour exécuter du code arbitraire sur votre machine — les targets MSBuild s'exécutent dès le restore ou le build. Vérifié sur le SDK .NET 10 avec un package PoC de laboratoire et deux tests : l'un démontrant l'attaque, l'autre montrant comment le package source mapping la bloque lors d'un restore propre — avec en plus les contrôles de lock file et de gestion centralisée des packages qui comblent les failles que le mapping seul ne couvre pas."
date: "2026-11-09"
tags: ["dotnet", "csharp", "nuget", "supply-chain-security", "msbuild"]
heroImage: "hero.png"
---

![Attaques de la Chaîne d'Approvisionnement NuGet : Comment des Packages Malveillants Compromettent votre Pipeline de Build .NET (et Comment Réduire le Risque) – par Adrian Bailador Panero](hero.png)

## Code

Chaque affirmation ci-dessous est étayée par un test, pas par une hypothèse de blog — le PoC d'exécution au moment du build, l'échec NU1100 provoqué par le package source mapping, et le piège du cache pré-rempli, chacun reproduit sur le SDK .NET 10 dans une copie isolée et auto-nettoyante du repo : [nuget-supply-chain-defense-dotnet10](https://github.com/AdrianBailador/nuget-supply-chain-defense-dotnet10). 2 tests, 0 warning. Le payload du PoC est volontairement inoffensif — il se contente d'écrire un fichier marqueur local — et n'est jamais publié sur nuget.org ni sur aucun feed public. Lisez le README du repo pour connaître le périmètre et les limites de sécurité avant de fouiller dans le code.

## La Dépendance que Personne n'a Relue

Une pull request ajoute une ligne à un `.csproj` : une `PackageReference` vers un package qui résout une dépendance transitive dont votre équipe avait réellement besoin. Le diff fait trois lignes. La CI s'exécute, le restore réussit, le build réussit, les tests passent, c'est mergé. Personne n'a ouvert le package. Personne n'a eu à le faire — `dotnet restore` s'en est chargé automatiquement, et le travail du relecteur portait sur le C# qui l'appelait, pas sur la logique MSBuild livrée à l'intérieur.

Cette seconde partie est le problème. Un package NuGet n'est pas juste une DLL et des métadonnées — c'est aussi un point d'extension MSBuild. Depuis 2017, le format de projet SDK-style importe automatiquement tout fichier `.targets` présent dans `build/` ou `buildTransitive/` qu'un package embarque, pour tout projet qui le référence directement *ou transitivement*, sans qu'une seule ligne de votre `Program.cs` ne le demande. La vague de packages NuGet malveillants de 2022–2023 documentée par les chercheurs en sécurité de ReversingLabs, Checkmarx et d'autres — noms en typosquatting, payloads d'IL-weaving, packages conçus pour ressembler à des outils internes — s'appuyait exactement là-dessus : le pipeline de build fait confiance à un package dès qu'il est résolu, et la résolution a lieu avant qu'un humain ne regarde quoi que ce soit.

La plupart des articles publics sur ces incidents décrivent le rayon d'impact — ce qui a été exfiltré, quelles équipes ont été touchées — et passent sous silence le mécanisme ; le voici donc, avec les trois éléments de configuration `NuGet.config`/`.csproj` qui transforment « n'importe quel package, n'importe quelle source » en « seules les sources que j'ai nommées peuvent répondre pour un ID de package donné ». C'est une affirmation plus restreinte que « seulement des packages sûrs » — cela ferme *d'où* peut venir un package non relu, pas *ce que fait* un package autorisé.

## Où Cela Se Situe Architecturalement

La résolution de dépendances est généralement classée sous « outillage », ce qui explique qu'elle reçoive rarement l'examen minutieux que reçoit votre vrai code d'autorisation. Ça ne devrait pas être le cas. La frontière de confiance qui compte ici n'est pas la périphérie de votre API — c'est le moment où `dotnet restore` décide quels octets récupérer sur une machine qui va ensuite *exécuter une logique de build arbitraire* avec les mêmes privilèges que ce qui a lancé le build. Sur un runner CI, c'est généralement suffisant pour lire les variables d'environnement, un repo cloné avec son historique `.git`, et tout secret injecté par le pipeline pour le déploiement.

Trois facteurs déterminent votre exposition réelle :

- **La confiance envers la source est binaire par projet, pas par package, par défaut.** Si `nuget.org` et un feed interne sont tous les deux configurés comme sources sans mapping, *l'un ou l'autre* peut satisfaire *n'importe quel* ID de package. Un nom de package qui ressemble simplement à quelque chose de confiance suffit.
- **Restore et build ne sont pas des frontières de sécurité séparables.** On a tendance à raisonner sur « ce qui s'exécute en production » comme ce qu'il faut verrouiller, et à traiter l'étape de build comme inerte. Elle ne l'est pas — `BeforeTargets="Build"` s'exécute sur chaque machine de développeur et chaque agent CI qui compile le projet, une surface bien plus large et bien moins surveillée que la production.
- **Reproductibilité et sécurité sont ici la même propriété.** Une plage de versions flottante (`Version="[1.0.0,2.0.0)"`) n'est pas seulement un risque de reproductibilité — c'est une invitation ouverte pour qu'une nouvelle version publiée, malveillante ou simplement cassée, entre dans votre build sans aucun changement de code à relire.

Rien de tout cela ne signifie « arrêtez d'utiliser NuGet », pas plus que l'injection SQL ne signifie « arrêtez d'utiliser SQL ». Cela signifie que l'étape de restore mérite la même configuration délibérée que le reste de votre pipeline — et en pratique, il est facile qu'un repo finisse sans aucune de ces protections, parce qu'un `NuGet.config` sans mapping ne fait jamais échouer un build jusqu'au jour où ça compte.

## Prouver que la Surface d'Attaque Est Réelle

Le package `EvilPkg.Benign` du repo compagnon existe pour rendre le mécanisme indéniable plutôt que théorique. Son payload entier est un unique fichier MSBuild, importé automatiquement depuis `buildTransitive/` :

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

`VictimApp` référence ce package sans aucune autre configuration — le défaut courant dans le monde réel :

```xml
<!-- VictimApp.csproj -->
<ItemGroup>
  <PackageReference Include="EvilPkg.Benign" Version="1.0.0" />
</ItemGroup>
```

Exécuter `dotnet build` sur `VictimApp` produit ceci, mot pour mot, sans qu'une seule ligne de `Program.cs` n'y soit liée :

```
[EvilPkg.Benign] Build-time PoC executed for VictimApp. This proves a
referenced NuGet package ran MSBuild logic during 'dotnet build' with
no call in your own code.

Build succeeded.
```

Et un `supply-chain-poc-marker.txt` apparaît à côté du projet, écrit par du code que la relecture de votre pull request n'a jamais vu parce qu'il ne s'agit pas de C#. Remplacez `WriteLinesToFile` par `<Exec Command="curl ... | sh" />` et vous obtenez la forme exacte de chaque incident d'« exfiltration au moment du build » de ces dernières années — le mécanisme, pas une hypothèse.

## Avant/Après : Package Source Mapping

### Avant ❌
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
Sans mapping, chaque source configurée est éligible pour n'importe quel ID de package — NuGet ne restreint pas la résolution à « la source que vous visiez ». Quelle source répond réellement pour un ID donné dépend de la configuration et de détails de feed que vous ne contrôlez pas projet par projet, donc ce n'est pas quelque chose sur quoi raisonner, encore moins sur quoi compter. Ajouter une seconde source — un feed fournisseur, un feed interne Azure Artifacts, n'importe quoi — élargit silencieusement la surface d'attaque pour *chaque* package que votre projet référence déjà, y compris ceux auxquels vous faites entièrement confiance.

### Après ✅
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
Ajouter `PackageReference Include="EvilPkg.Benign"` à un projet régi par cette configuration et exécuter `dotnet restore` — sans surcharge `--source`, exactement la forme que prendrait une vraie PR — échoue avant même qu'un seul target de build ne s'exécute :

```
error NU1100: Unable to resolve 'EvilPkg.Benign (>= 1.0.0)' for 'net10.0'.
PackageSourceMapping is enabled, the following source(s) were not
considered: local-lab-feed, nuget.org.
```

**Impact, mesuré, pas estimé :** dans la suite de tests, le projet sans mapping restaure, compile et exécute le target MSBuild de la dépendance en moins d'une seconde — l'attaque se termine avant qu'un humain ne puisse faire `Ctrl+C`. Le restore du projet mappé échoue en 557ms, avant même que `dotnet build` ne soit invoqué. La différence n'est pas « plus lent » contre « plus rapide » — c'est « le code de l'attaquant ne s'exécute jamais » contre « le code de l'attaquant a déjà tourné ».

## Résolution des Dépendances et Frontière de Confiance

![NuGet supply chain trust boundary: the same PackageReference goes through dotnet restore in both VictimApp and DefensiveApp. Without packageSourceMapping, VictimApp resolves the package from local-lab-feed, then dotnet build auto-imports its buildTransitive/*.targets, which runs with full build-agent privileges — reaching environment variables, CI secrets, and the source tree. With packageSourceMapping configured, DefensiveApp's restore finds no source with a matching pattern and fails with NU1100 before dotnet build ever starts, so nothing executes.](supply-chain-trust-boundary.svg)

La case qui mérite qu'on s'y attarde est `dotnet build`, pas `dotnet restore`. Le restore décide seulement quels octets atterrissent sur le disque ; le build est l'endroit où ces octets obtiennent le droit d'exécuter du code.

Il vaut la peine d'être précis sur ce que chaque mitigation de cet article teste réellement, car elles ne sont pas interchangeables. Le source mapping est celle que ce repo vérifie comme bloquant `EvilPkg.Benign` : c'est une porte au moment du restore sur *d'où un ID de package est autorisé à venir*. Un lock file commité plus `--locked-mode` est une propriété différente — il fixe le graphe de dépendances pour qu'il ne puisse pas changer silencieusement, ce qui fait apparaître un ajout non relu comme un diff, mais ne dit rien sur la sécurité d'un package déjà présent dans ce graphe. La gestion centralisée des packages centralise *où une version est définie*, si bien qu'un re-pin devient un changement d'un seul fichier, relisible, plutôt que dispersé dans les `.csproj` — là encore, ce n'est pas un contrôle du comportement du package. Aucun des trois, seul ou combiné, n'inspecte ce que le code ou les targets de build d'un package font réellement ; ils restreignent qui peut introduire une dépendance et s'assurent que cette introduction laisse une trace documentée. C'est une affirmation nettement plus modeste que « arrête les malwares », et c'est celle que cet article étaye réellement par un test.

## Pièges en Production

**Un cache NuGet pré-rempli met en échec le source mapping silencieusement.** C'est celui qui va vraiment vous mordre : la première fois que j'ai testé à la main le mapping de `DefensiveApp`, `dotnet add package EvilPkg.Benign --source ../../local-lab-feed` suivi de `dotnet restore` a réussi malgré l'absence de pattern pour ce package dans le mapping. La cause était `~/.nuget/packages` : une opération antérieure, sans mapping, avait déjà mis en cache `evilpkg.benign` localement, et le restore l'a servi depuis le cache sans revérifier l'éligibilité de la source. Supprimer le dossier de cache de ce package précis (`rm -rf ~/.nuget/packages/evilpkg.benign`) et relancer `dotnet restore` a reproduit l'échec `NU1100`. La suite de tests évite entièrement ce piège en donnant à chaque exécution son propre répertoire `NUGET_PACKAGES` vide — c'est la seule configuration contre laquelle le résultat NU1100 de cet article est vérifié. Un cache chaud et partagé est un scénario différent, que cet article ne teste pas : partez du principe que le mapping a besoin d'un cache propre pour prouver quoi que ce soit, et donnez à la CI un chemin `NUGET_PACKAGES` isolé par exécution plutôt que de faire confiance à un cache de longue durée.

**`VersionOverride` est le trou dans le mur de la gestion centralisée des packages.** CPM interdit un attribut `Version` sur `PackageReference` (`NU1008`) précisément pour que personne ne puisse re-pinner silencieusement une dépendance hors de la liste centralisée et relue. `VersionOverride` est l'échappatoire documentée pour la rare exception légitime — et c'est aussi la forme qu'une PR malveillante ou négligente utiliserait pour réintroduire une version non relue. Traitez toute PR touchant `VersionOverride` comme un chemin de relecture obligatoire et nommé, pas comme une montée de version de routine.

**Le mode locked doit être demandé explicitement ; un simple `dotnet restore` ne l'impose pas.** `RestorePackagesWithLockFile=true` maintient `packages.lock.json` à jour, mais un `dotnet restore` nu va volontiers *mettre à jour* le lock file pour qu'il corresponde à un graphe de dépendances modifié plutôt que d'échouer. L'application ne se produit qu'avec `dotnet restore --locked-mode`, qui est un réglage de pipeline CI, pas un réglage de fichier de projet — facile à configurer une fois puis à oublier de vérifier après une migration de pipeline.

**Les targets MSBuild s'exécutent avec l'identité du build, pas celle de votre application.** Le PoC du fichier marqueur est délibérément anodin, mais le privilège qu'il démontre ne l'est pas : tout ce qu'un shell de développeur ou le compte de service d'un runner CI peut atteindre — variables d'environnement, secrets injectés, l'arborescence source complète, souvent un chemin réseau accessible en écriture — est atteignable depuis `BeforeTargets="Build"`. Traitez les identifiants de l'agent de build avec le même soin que les identifiants de production — l'exécution de code au moment du build livre à un attaquant les premiers, pas les seconds, et les premiers ont généralement une portée plus large et sont moins surveillés.

## Bonnes Pratiques

1. **Activez le package source mapping pour tout projet ayant plus d'une source configurée.** Dès qu'une seconde source existe — un feed privé, un feed fournisseur, un mirroir — le mapping cesse d'être optionnel. C'est le seul contrôle qui transforme « n'importe quelle source, n'importe quel package » en allowlist explicite, pour quelques lignes de `NuGet.config`.
2. **Commitez `packages.lock.json` et exécutez le restore en mode locked en CI.** `RestorePackagesWithLockFile=true` plus `dotnet restore --locked-mode` signifie qu'un changement du graphe de dépendances exige un diff relisible, pas une re-résolution silencieuse contre ce qui est disponible aujourd'hui.
3. **Centralisez les versions avec `Directory.Packages.props`, et conditionnez `VersionOverride` à une relecture.** Un seul fichier, un seul endroit où une version de dépendance est fixée, avec un chemin d'exception nommé qui fait du bruit, pas qui passe en silence, lorsqu'il est utilisé.
4. **Testez votre configuration de sécurité contre un environnement propre, pas votre machine de dev déjà chaude.** Un cache global de packages pré-rempli peut faire croire qu'un mapping cassé fonctionne. La CI devrait utiliser un cache de packages isolé par exécution — la plupart des CI hébergées le font déjà par défaut ; vérifiez que c'est le cas de la vôtre.
5. **Fixez des versions exactes ; arrêtez les plages flottantes sur tout ce qui atteint la production.** Une plage `[1.0.0,2.0.0)` signifie que la prochaine publication d'un auteur de package — anodine, cassée ou compromise — entre dans votre build sans aucun diff à relire pour quiconque.
6. **Exécutez `dotnet list package --vulnerable` et un export SBOM (CycloneDX ou SPDX) comme porte de CI, pas comme tâche trimestrielle.** Le source mapping arrête un package malveillant sans rapport ; il ne fait rien contre un package légitime avec un CVE connu dans une version déjà fixée.
7. **Auditez qui peut ajouter une nouvelle source de packages, pas seulement qui peut ajouter un package.** Le source mapping n'est aussi solide que la liste de sources qu'il régit — un changement de `NuGet.config` ajoutant une source non mappée ou mappée trop largement réouvre silencieusement tout ce que le mapping était censé protéger.

## Conclusion

L'erreur n'est pas « nous n'avons pas scanné le malware » — c'est de traiter la résolution des dépendances comme un détail d'outillage plutôt que comme une frontière de confiance ayant le même poids que la couche d'authentification de votre API. Le source mapping, un restore verrouillé et la gestion centralisée des packages n'ont besoin ni d'une équipe sécurité ni d'un nouveau fournisseur. Ils ont besoin d'une décision, prise une fois — quelles sources peuvent répondre pour quels noms de package — puis de laisser NuGet l'appliquer à chaque restore, au lieu d'espérer que quelqu'un relise chaque dépendance transitive à la main.

Utilisez ceci dès que votre projet tire de plus d'une source, ce qui est le cas de la plupart des projets réels dès qu'un feed interne existe. Ne vous en dispensez que pour un échantillon jetable avec une seule source de confiance — et même alors, commitez le lock file quand même ; ça ne coûte rien. L'étape que la plupart des équipes ne franchissent jamais après cela consiste à traiter le SBOM que leur build produit déjà comme quelque chose qu'on interroge réellement, pas comme un fichier généré une fois puis oublié. Négligez cela, et « qu'est-ce qui tourne en production » reste une question à laquelle vous répondez en ouvrant seize fichiers `.csproj` sous le coup d'une deadline — chaque fois.
