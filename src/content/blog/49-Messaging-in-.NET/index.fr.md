---
title: "Messaging en .NET : queues, topics, et pourquoi vous en avez besoin"
summary: "Découvrez pourquoi la messagerie asynchrone est essentielle dans les applications .NET, en quoi les queues diffèrent des topics, et quand choisir RabbitMQ, Azure Service Bus ou AWS SQS pour construire des systèmes fiables et découplés"
date: "2026-03-07"
tags: ["dotnet", "csharp", "messaging", "architecture", "rabbitmq", "scalability", "best-practices"]
---

![Messaging en .NET : queues, topics, et pourquoi vous en avez besoin – par Adrian Bailador Panero](Messaging.png)

Une introduction à la messagerie asynchrone en .NET : ce que sont les queues et les topics, comment fonctionne la sémantique de livraison, et quel broker choisir pour votre prochain projet.

---

## Introduction : le problème des appels API directs

Imaginez une application e-commerce. Quand un client passe une commande, votre API doit :

1. Enregistrer la commande en base de données
2. Envoyer un email de confirmation
3. Notifier le système d'entrepôt
4. Mettre à jour l'inventaire
5. Déclencher le calcul des points de fidélité

L'approche naïve consiste à faire tout cela de façon synchrone dans une seule requête HTTP. Votre contrôleur appelle cinq services différents, attend la réponse de chacun, puis renvoie un 200 OK à l'utilisateur.

Ça fonctionne... jusqu'au jour où ça ne fonctionne plus.

Que se passe-t-il si le service d'emails est lent ? L'utilisateur attend. Que se passe-t-il si le système d'entrepôt est en panne ? Toute la commande échoue. Que se passe-t-il sous forte charge ? Votre API devient un goulot d'étranglement, maintenant des connexions ouvertes en attendant la réponse des services en aval.

C'est exactement le problème que résout la messagerie. Plutôt que d'appeler directement les services en aval, vous publiez un message sur un broker. Le broker le stocke. Les services en aval le consomment quand ils sont prêts. Votre API répond immédiatement. Le client obtient une réponse rapide. Tout le reste se produit en arrière-plan, de façon fiable, même si certains services sont temporairement indisponibles.

Dans cet article, je vais couvrir les concepts fondamentaux à connaître avant de se plonger dans un broker spécifique : queues, topics, sémantique de livraison, et les patterns clés qui rendent la messagerie distribuée fiable.

---

## Communication synchrone vs asynchrone

Avant de parler des queues et des topics, il est utile d'être précis sur ce qu'on entend par synchrone et asynchrone.

**La communication synchrone** signifie que l'appelant attend une réponse. Les appels HTTP REST sont synchrones. Votre API appelle le service d'inventaire et se bloque jusqu'à obtenir une réponse. L'appelant et le récepteur sont couplés dans le temps : les deux doivent être disponibles au même instant.

**La communication asynchrone** signifie que l'appelant envoie un message et poursuit son exécution. Le récepteur le traite indépendamment, à son propre rythme, potentiellement bien plus tard. L'appelant et le récepteur sont découplés dans le temps : le récepteur n'a même pas besoin d'être actif au moment où le message est envoyé.

```
// Synchrone — couplage fort
var result = await _inventoryService.UpdateStockAsync(productId, quantity);
// Si le service d'inventaire est en panne, ceci lève une exception. La commande échoue.

// Asynchrone — couplage faible
await _messageBus.PublishAsync(new StockUpdateRequested(productId, quantity));
// Le message est stocké. Même si le service d'inventaire est en panne, il sera traité à sa reprise.
```

La messagerie asynchrone ne remplace pas la communication synchrone, elle la complète. Utilisez HTTP quand vous avez besoin d'une réponse immédiate. Utilisez la messagerie quand vous avez besoin de fiabilité, de scalabilité, ou de découplage.

---

## Queues vs topics : quelle est la différence ?

Ces deux concepts sont le fondement de tout système de messagerie, et ils sont fréquemment confondus.

### Les queues — un producteur, un consommateur

Une queue est une structure de données FIFO (first-in, first-out). Un producteur envoie un message dans la queue. Un consommateur le récupère et le traite. Une fois traité, le message disparaît.

```
Producteur → [Queue] → Consommateur A
```

C'est un pattern **point à point**. Si plusieurs consommateurs lisent la même queue, chaque message est délivré à exactement un seul d'entre eux (competing consumers). C'est idéal pour répartir le travail : plusieurs workers traitent des tâches en parallèle sans dupliquer le travail.

**Utilisez des queues quand :**
- Vous devez répartir le travail entre plusieurs workers
- Chaque message doit être traité exactement une fois
- Vous construisez des files de tâches, des exécuteurs de jobs, ou des gestionnaires de commandes

### Les topics — un producteur, plusieurs consommateurs

Un topic (parfois appelé exchange ou canal pub/sub) permet à un producteur d'envoyer un message qui est délivré simultanément à plusieurs consommateurs indépendants. Chaque consommateur reçoit sa propre copie.

```
Producteur → [Topic] → Consommateur A (envoie l'email)
                     → Consommateur B (met à jour l'entrepôt)
                     → Consommateur C (calcule les points)
```

C'est le pattern **publish/subscribe** (pub/sub). Quand un événement `OrderPlaced` est publié, chaque service qui s'intéresse aux commandes le reçoit indépendamment. Le service de commandes ne sait pas, et n'a pas besoin de savoir, qui écoute.

**Utilisez des topics quand :**
- Plusieurs services indépendants doivent réagir au même événement
- Vous voulez ajouter de nouveaux abonnés sans modifier le producteur
- Vous construisez une architecture orientée événements

### La différence concrète en code

```csharp
// Queue : envoyer une commande à traiter une seule fois
await bus.Send(new ProcessPaymentCommand
{
    OrderId = orderId,
    Amount = total
});

// Topic : publier un événement auquel plusieurs services peuvent réagir
await bus.Publish(new OrderPlacedEvent
{
    OrderId = orderId,
    CustomerId = customerId,
    TotalAmount = total,
    PlacedAt = DateTime.UtcNow
});
```

La convention de nommage révèle l'intention : les commandes sont envoyées (vers une queue précise), les événements sont publiés (pour qui veut bien les écouter).

---

## Sémantique de livraison : at most once, at least once, exactly once

C'est ici que les choses se corsent, et que beaucoup de développeurs commettent des erreurs qui conduisent à de la corruption de données ou à des pertes silencieuses.

### At most once

Le broker délivre le message une seule fois et ne retente rien si quelque chose échoue. Le message peut être perdu si le consommateur plante en cours de traitement. Pas de doublons, mais perte de données possible.

```
Broker → Consommateur (plante en cours de traitement)
Le message est perdu. Pas de retry.
```

**Quand l'utiliser :** métriques, analytics, événements de log — des données où une perte occasionnelle est acceptable.

### At least once

Le broker conserve le message jusqu'à ce que le consommateur l'acquitte (ack) explicitement. Si le consommateur plante avant d'acquitter, le broker le redélivre. Cela garantit l'absence de perte de données, mais le même message peut être délivré plusieurs fois.

```
Broker → Consommateur (traite mais plante avant l'ack)
Broker → Consommateur (redélivrance — le message est traité deux fois)
```

**C'est le comportement par défaut dans la plupart des systèmes en production.** RabbitMQ, Azure Service Bus et AWS SQS utilisent tous par défaut la livraison at-least-once.

**La conséquence :** vos consommateurs doivent être idempotents — traiter deux fois le même message doit produire le même résultat que le traiter une seule fois.

```csharp
public async Task HandleAsync(OrderPlacedEvent message)
{
    // ✅ Idempotent — cette vérification évite le traitement en doublon
    if (await _db.Orders.AnyAsync(o => o.Id == message.OrderId))
        return;

    await _db.Orders.AddAsync(new Order(message));
    await _db.SaveChangesAsync();
}
```

### Exactly once

Le broker garantit que chaque message est traité exactement une fois. En théorie, c'est l'idéal. En pratique, une véritable livraison exactly-once est extrêmement difficile à obtenir dans des systèmes distribués et s'accompagne d'une surcharge de performance significative.

**La plupart des équipes n'ont pas besoin d'une livraison exactly-once au niveau du broker.** Une livraison at-least-once combinée à des consommateurs idempotents produit le même résultat en pratique.

---

## Concepts clés que tout développeur .NET devrait connaître

### Dead Letter Queues (DLQ)

Quand un message ne peut pas être traité — à cause d'une exception, d'une incompatibilité de schéma, ou de trop nombreux échecs de retry — il est déplacé vers une dead letter queue plutôt que d'être perdu.

```
[Queue principale] → Consommateur (échoue 3 fois)
                          ↓
                 [Dead Letter Queue] ← inspecter, corriger, rejouer
```

Les dead letter queues sont essentielles pour l'observabilité. Sans elles, les messages en échec disparaissent silencieusement. Avec elles, vous pouvez inspecter ce qui a mal tourné, corriger le bug, et rejouer les messages.

### Clés d'idempotence

Puisque la livraison at-least-once implique que des doublons sont possibles, les consommateurs doivent pouvoir les détecter. Une clé d'idempotence est un identifiant unique par message que le consommateur vérifie avant de traiter.

```csharp
public class ProcessPaymentHandler
{
    private readonly IIdempotencyStore _store;

    public async Task HandleAsync(ProcessPaymentCommand command)
    {
        // Vérifier si déjà traité
        if (await _store.ExistsAsync(command.MessageId))
            return;

        await ProcessPaymentAsync(command);

        // Marquer comme traité
        await _store.MarkAsync(command.MessageId);
    }
}
```

### Fenêtres de déduplication

Certains brokers (Azure Service Bus, AWS SQS FIFO) supportent la déduplication côté serveur. Dans une fenêtre de temps donnée, les messages partageant le même ID de déduplication sont automatiquement écartés.

```csharp
// Azure Service Bus — définir l'ID du message pour la déduplication
var message = new ServiceBusMessage(payload)
{
    MessageId = $"order-{orderId}-placed"  // Le broker déduplique sur cette valeur
};
```

### Politiques de retry et backoff

La plupart des brokers supportent les retries automatiques en cas d'échec. La clé est d'utiliser un backoff exponentiel — augmenter progressivement le délai entre les tentatives pour ne pas surcharger un service en aval déjà en difficulté.

```csharp
// Politique de retry de MassTransit
cfg.UseMessageRetry(r =>
    r.Exponential(
        retryLimit: 5,
        minInterval: TimeSpan.FromSeconds(1),
        maxInterval: TimeSpan.FromMinutes(5),
        intervalDelta: TimeSpan.FromSeconds(5)
    ));
```

---

## Quel broker choisir

Les trois options les plus répandues dans l'écosystème .NET ont chacune leurs propres forces.

### RabbitMQ

Open source, auto-hébergé, extrêmement flexible. Il prend en charge des règles de routage complexes, plusieurs types d'exchange, et un contrôle fin sur le flux de messages. Le protocole AMQP offre des fonctionnalités que les services managés dans le cloud n'offrent pas.

**Choisissez RabbitMQ quand :** vous avez besoin d'un contrôle total, voulez l'auto-héberger, ou avez besoin de routage avancé. Idéal pour des déploiements on-premises ou conteneurisés.

```bash
docker run -d --hostname rabbit --name rabbitmq \
  -p 5672:5672 -p 15672:15672 \
  rabbitmq:3-management
```

### Azure Service Bus

Messagerie entièrement managée, de niveau entreprise, sur Azure. Supporte queues, topics, subscriptions, sessions (pour un traitement ordonné), avec une intégration native à l'écosystème Azure.

**Choisissez Azure Service Bus quand :** vous êtes déjà sur Azure et voulez zéro gestion d'infrastructure. Excellent SLA, géo-redondance intégrée, et intégration profonde avec Azure Functions et Logic Apps.

### AWS SQS + SNS

SQS est un service de queue managé. SNS est un service pub/sub managé. Ils sont conçus pour être utilisés ensemble — SNS diffuse (fan-out) vers plusieurs queues SQS. Extrêmement scalable, facturé à l'usage, et profondément intégré à l'écosystème AWS.

**Choisissez SQS + SNS quand :** vous êtes sur AWS et voulez une messagerie entièrement managée et hautement scalable sans charge opérationnelle.

### Comparatif rapide

| | RabbitMQ | Azure Service Bus | AWS SQS + SNS |
|---|---|---|---|
| **Hébergement** | Auto-géré | Entièrement managé | Entièrement managé |
| **Protocole** | AMQP | AMQP / HTTPS | HTTPS |
| **Flexibilité de routage** | Très élevée | Moyenne | Moyenne |
| **Coût** | Infrastructure uniquement | À l'opération | À l'opération |
| **Idéal pour** | On-prem / conteneurs | Charges Azure | Charges AWS |

---

## Quand utiliser la messagerie (et quand ne PAS l'utiliser)

La messagerie ajoute de la complexité. Elle introduit de la cohérence éventuelle, impose des consommateurs idempotents, et ajoute une charge opérationnelle. Ce n'est pas toujours le bon outil.

**Utilisez la messagerie quand :**
- Les opérations sont lentes et n'ont pas besoin d'un résultat immédiat (envoi d'emails, génération de PDF, traitement de rapports)
- Plusieurs services doivent réagir indépendamment au même événement
- Vous devez absorber des pics de trafic et protéger les services en aval
- La fiabilité compte plus que l'immédiateté — le travail doit finir par se produire même si un service est temporairement en panne

**N'utilisez pas la messagerie quand :**
- Vous avez besoin d'une réponse immédiate — utilisez HTTP
- L'opération est simple et se déroule dans un seul bounded context
- Vous ajoutez une complexité inutile à un problème qu'un simple appel de service résout déjà
- Votre équipe n'est pas prête pour la complexité opérationnelle d'un broker de messages

Une erreur courante est de se tourner vers la messagerie trop tôt. Commencez par des appels synchrones, identifiez où le couplage, la latence, ou la fiabilité deviennent un problème, et introduisez la messagerie précisément à ces endroits.

---

## Erreurs courantes et comment les éviter

**Traiter les messages sans vérification d'idempotence**
La livraison at-least-once implique que des doublons se produiront. Sans idempotence, vous facturerez deux fois vos clients, enverrez des emails en double, ou créerez des enregistrements dupliqués. Vérifiez toujours si un message a déjà été traité avant d'agir sur celui-ci.

---

**Ne pas configurer de dead letter queue**
Sans DLQ, les messages en échec sont silencieusement abandonnés ou provoquent des boucles de retry infinies. Configurez toujours une DLQ et mettez en place des alertes quand des messages y arrivent.

```csharp
// RabbitMQ — déclarer un dead letter exchange
channel.QueueDeclare("orders", arguments: new Dictionary<string, object>
{
    { "x-dead-letter-exchange", "orders.dlx" },
    { "x-max-retries", 3 }
});
```

---

**Mettre trop de données dans le payload du message**
Les messages doivent contenir juste assez d'information pour identifier l'événement et déclencher le traitement — pas des graphes d'objets entiers. Des payloads volumineux augmentent la latence et compliquent l'évolution du schéma. Utilisez le pattern Claim Check pour les données volumineuses : stockez le payload ailleurs et ne mettez qu'une référence dans le message.

```csharp
// ❌ Trop de données dans le message
new OrderPlacedEvent { Order = entireOrderObjectWithAllRelations };

// ✅ Juste les identifiants — les consommateurs récupèrent ce dont ils ont besoin
new OrderPlacedEvent { OrderId = orderId, CustomerId = customerId };
```

---

**Ignorer l'ordonnancement des messages**
La plupart des brokers ne garantissent pas l'ordre des messages par défaut. Si votre consommateur suppose que `OrderUpdated` arrive toujours après `OrderCreated`, vous aurez des bugs subtils. Soit vous concevez vos consommateurs pour gérer des messages désordonnés, soit vous utilisez des garanties d'ordre (SQS FIFO, sessions Service Bus) là où l'ordre compte réellement.

---

**Oublier l'évolution du schéma**
Une fois les messages publiés, les consommateurs dépendent de leur forme. Changer le nom d'un champ ou supprimer une propriété casse les consommateurs. N'utilisez que des changements additifs — ajoutez de nouveaux champs optionnels, ne supprimez et ne renommez jamais les champs existants. Envisagez un schema registry pour les grandes équipes.

---

## Bonnes pratiques

- **Commencez par une queue, passez aux topics quand vous avez plusieurs consommateurs.** Ne sur-architecturez pas dès le premier jour.
- **Rendez chaque consommateur idempotent.** Supposez que chaque message sera délivré plus d'une fois.
- **Configurez toujours des dead letter queues.** Les messages en échec doivent être observables, jamais perdus silencieusement.
- **Utilisez un backoff exponentiel pour les retries.** Surcharger un service déjà défaillant ne fait qu'aggraver la situation.
- **Gardez les payloads de messages petits.** Incluez des identifiants, pas des objets complets.
- **Nommez les messages comme des événements au passé.** `OrderPlaced`, pas `PlaceOrder`. Les événements décrivent ce qui s'est passé ; les commandes décrivent ce qu'il faut faire.
- **Versionnez vos contrats de messages.** Anticipez l'évolution du schéma avant de livrer.
- **Surveillez le lag des consommateurs.** Si les messages s'accumulent dans une queue plus vite qu'ils ne sont consommés, quelque chose ne va pas.

---

## Conclusion

La messagerie est l'un des outils les plus puissants pour construire des applications .NET résilientes et scalables — et l'un des plus mal compris. Les idées fondamentales sont plus simples qu'il n'y paraît : des queues pour répartir le travail point à point, des topics pour diffuser des événements à plusieurs consommateurs, et une livraison at-least-once avec des consommateurs idempotents comme approche par défaut.

Comprendre ces fondamentaux avant de choisir un broker vous évitera les pièges les plus courants : des messages qui disparaissent silencieusement, des consommateurs qui traitent le même événement plusieurs fois, et des systèmes qui échouent de façon peu évidente sous charge.

Dans le prochain article de cette série, nous mettrons ces concepts en pratique avec RabbitMQ : mise en place avec Docker, envoi et consommation de messages en .NET, implémentation de dead letter queues, et construction d'un véritable exemple de traitement de commandes depuis zéro.

---
