---
title: "Software Architecture Fundamentals: Patterns, Styles, and Practices"
summary: "A free, opinionated walkthrough of the architectural styles, patterns, and practices that actually show up in production .NET codebases — from monoliths to event-driven systems."
date: "2026-11-23"
tags: ["architecture", "clean-architecture", "ddd", "software-design"]
heroImage: "hero.png"
lessons:
  - title: "Clean Architecture: Explained and Reviewed"
    repoUrl: "https://github.com/AdrianBailador/clean-architecture-dotnet10"
  - title: "Hexagonal Architecture: The Essentials"
    repoUrl: "https://github.com/AdrianBailador/hexagonal-architecture-dotnet10"
  - title: "Domain-Centric (Onion) Architecture"
    repoUrl: "https://github.com/AdrianBailador/onion-architecture-dotnet10"
  - title: "MVC: What It Is and How It Works"
    repoUrl: "https://github.com/AdrianBailador/mvc-pattern-dotnet10"
  - title: "The MVVM Pattern in 10 Minutes"
    repoUrl: "https://github.com/AdrianBailador/mvvm-pattern-dotnet10"
  - title: "Vertical Slice Architecture: An Honest Look"
  - title: "CQRS: Splitting Reads from Writes"
  - title: "Event-Driven Architecture Explained"
  - title: "Domain-Driven Design Without the Jargon"
  - title: "Test-Driven Development, Applied Honestly"
---

Architecture is the umbrella that shapes every other design decision in a system. Underneath it you'll find a few distinct layers that get talked about as if they were interchangeable, and they aren't:

- **Architectures and architectural styles** — monolith, microservices, hexagonal, clean, onion, event-driven, and so on. These describe how a system is split and where its boundaries sit.
- **Patterns** — CQRS, Event Sourcing, MVVM. These describe a specific recurring shape you apply inside or across those boundaries.
- **Practices** — Domain-Driven Design, Test-Driven Development. These aren't architectures at all, but they change how an architecture actually gets built and kept honest over time.

These categories aren't a settled taxonomy — people reasonably disagree about where Onion ends and Clean begins, or whether event-driven counts as an architecture or a style. Treat the grouping above as how this course organizes the material, not a definitive classification.

This course goes through all three layers, one lesson at a time. The goal isn't to crown a "best" architecture — it's that you can look at a real project and know which of these actually fits it, which ones are being cargo-culted, and how to combine them without creating an indirection factory nobody can navigate six months later.

Each lesson is short, opinionated, and paired with a companion repository you can clone and run — code, not just diagrams. Repositories are being published lesson by lesson; a lesson without one yet is marked below.

## 01. Clean Architecture: Explained and Reviewed

Clean Architecture's real contribution isn't the concentric-circles diagram — it's the Dependency Rule: source code dependencies only point inward, toward the domain, never outward toward frameworks or infrastructure. Everything else, the specific layer names, whether you call it "Application" or "UseCases", is naming, not substance.

It earns its complexity in systems with real domain logic worth protecting from framework churn: long-lived codebases, teams big enough that "where does this code go" needs an answer everyone agrees on. It's overkill for CRUD-shaped services with no meaningful business rules, where you'll spend more time mapping between layers than the mapping ever saves you.

**Repository:** [clean-architecture-dotnet10](https://github.com/AdrianBailador/clean-architecture-dotnet10) — a .NET 10 order-placement API: `Domain` → `Application` → `Infrastructure` (EF Core) → `Api` (minimal APIs), 26 tests, CI on every push.

### The rule, enforced by a test, not a diagram

Most "Clean Architecture" repos enforce the Dependency Rule by convention and just hope nobody breaks it in a rushed PR. This one enforces it with a reflection test that fails the build the moment it's violated:

```csharp
[Fact]
public void Domain_does_not_reference_any_Entity_Framework_package()
{
    Assert.DoesNotContain(
        ReferencedAssemblyNames(DomainAssembly),
        name => name.StartsWith("Microsoft.EntityFrameworkCore"));
}
```

If someone adds `using Microsoft.EntityFrameworkCore;` to a class in `CleanArchitecture.Domain` six months from now because it was the path of least resistance, this test fails in CI — not in a code review nobody had time to do properly.

### Where the one business rule lives

This sample is built around one thing: a 10% loyalty discount on orders of $100 or more, and where it lives — exactly one place.

```csharp
public Money Total()
{
    var subtotal = Subtotal();
    return subtotal.Amount >= LoyaltyDiscountThreshold
        ? subtotal.ApplyDiscount(LoyaltyDiscountPercentage)
        : subtotal;
}
```

`PlaceOrderInteractor` in the Application layer calls `order.Total()`. It has no idea a discount exists. Neither does the EF Core repository, or the minimal API endpoint. That's the Dependency Rule paying off in a way a diagram never shows you: for this rule specifically, the only file that has to change is `Order.cs` — not every future business rule stays this contained, but the ones that genuinely belong to the domain usually do.

### What the repo doesn't hide: the EF Core gotcha

An early draft of this sample threw `No suitable constructor was found for the type 'OrderLine'` the first time it actually ran, not when it compiled. `OrderLine`'s only public constructor takes a `Money` parameter, and `Money` is mapped as an owned reference, not a scalar column — so EF Core can't bind it through a constructor the way it binds a `string` or an `int`. The fix is a private, EF-only parameterless constructor, so EF falls back to setting properties through their backing fields instead:

```csharp
private OrderLine()
{
    ProductName = string.Empty;
    UnitPrice = Money.Zero;
}
```

That's the kind of friction Clean Architecture is supposed to contain to one layer, and here it does: the fix lives entirely in `CleanArchitecture.Domain`'s `OrderLine.cs` and the mapping configuration in `CleanArchitecture.Infrastructure`. `PlaceOrderInteractor`, the tests that exercise it, and the API endpoint never had to change.

## 02. Hexagonal Architecture: The Essentials

Hexagonal Architecture (Ports and Adapters) and Clean Architecture overlap quite a bit — both enforce the same inward-pointing dependency rule — but they aren't interchangeable names for the same thing; each carries its own vocabulary and emphasis. The distinct vocabulary Hexagonal brings is useful on its own: **ports** are interfaces that express what the application core needs (a repository, a clock, a payment gateway) — whether you place them in the domain or in an application/use-case layer is a design choice, not a rule — and **adapters** are the concrete implementations that plug into those ports from the outside.

The practical payoff shows up in testing: swap a database adapter for an in-memory one behind the same port, and your domain tests never touch infrastructure. The failure mode to watch for is defining ports that leak infrastructure concepts (an `IRepository` with `IQueryable` in its signature isn't a port, it's EF Core wearing a trench coat).

**Repository:** [hexagonal-architecture-dotnet10](https://github.com/AdrianBailador/hexagonal-architecture-dotnet10) — a .NET 10 room-booking API: `Core` (domain + ports + use case) sits in the middle, with `Adapters.Persistence` (EF Core), `Adapters.Infrastructure` (clock + notifications), and `Api` (minimal APIs) plugged in from the outside. 18 tests, CI on every push.

### A port with a fuse, not just a name

The line above about `IQueryable` wearing a trench coat isn't just a warning — it's a test in this repo. `IBookingRepository` is an outbound port:

```csharp
public interface IBookingRepository
{
    Task<IReadOnlyList<Booking>> GetByRoomIdAsync(Guid roomId, CancellationToken ct = default);
    Task<Booking?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task AddAsync(Booking booking, CancellationToken ct = default);
}
```

Every method returns a concrete shape the core already understands, never a queryable handle into whatever database sits behind the adapter. A reflection test scans every outbound port's methods for `IQueryable` anywhere in a parameter or return type, directly or nested in a generic, and fails the build the moment one shows up:

```csharp
[Fact]
public void Outbound_ports_do_not_expose_IQueryable()
{
    foreach (var port in OutboundPortInterfaces())
    {
        foreach (var method in port.GetMethods())
        {
            var typesInSignature = method.GetParameters()
                .Select(p => p.ParameterType)
                .Append(method.ReturnType);

            Assert.DoesNotContain(typesInSignature, LeaksIQueryable);
        }
    }
}
```

(Trimmed for length — the full version in `PortLeakageTests.cs` includes `OutboundPortInterfaces()`, which finds every outbound port interface by namespace, and `LeaksIQueryable`, which recurses into generic arguments so a buried `Task<PagedResult<IQueryable<Booking>>>` doesn't slip through either.)

That's the difference between a principle you write in a README and one you actually enforce.

### Where the business rule lives, and where it doesn't

The one rule this sample protects: a room can't have two overlapping bookings, and you can't book one in the past. Both live in `Booking.Create(...)`, in the domain, not in the API layer or the repository:

```csharp
public static Booking Create(
    Guid roomId, TimeRange range, string bookedBy,
    DateTimeOffset now, IEnumerable<Booking> existingBookingsForRoom)
{
    if (range.Start < now)
        throw new BookingInPastException(roomId, range);

    if (existingBookingsForRoom.Any(b => b.Range.OverlapsWith(range)))
        throw new DoubleBookingException(roomId, range);

    return new Booking(Guid.NewGuid(), roomId, range, bookedBy);
}
```

Notice what *isn't* there: no `IClock`. The domain takes a plain `DateTimeOffset now` as a value — it's the interactor, the layer that actually depends on ports, that reads `clock.UtcNow` and hands it down. The domain stays free of ports entirely; only the use case orchestrating it knows the outside world exists. That distinction is easy to lose once a codebase has a few dozen entities and someone decides it'd be "cleaner" to just inject `IClock` everywhere.

One simplification worth naming honestly: `existingBookingsForRoom` is already scoped to one room by `GetByRoomIdAsync` before it reaches the domain, not every booking in the system — but it's still the *entire* list for that room, handed to a static factory. That's fine while a room's booking list stays small. A room with years of history would want the interactor narrowing the query by date range first, or a dedicated `HasConflict(range)` check on the repository instead of materializing the whole collection just to run an overlap loop over it.

### The boundary bug the tests exist to catch

An early draft of `TimeRange.OverlapsWith` compared ranges with `<=` instead of `<`, and it rejected every back-to-back booking: a meeting from 9:00 to 10:00 and another starting at 10:00 were flagged as a conflict, because the comparison treated the shared instant as overlap.

```csharp
public bool OverlapsWith(TimeRange other) =>
    Start < other.End && other.Start < End;
```

Strict inequality fixes it, but the fix isn't the interesting part — the test is. `TimeRangeTests.Back_to_back_ranges_do_not_overlap` asserts the exact case that broke, so if anyone "simplifies" this comparison back to `<=`, it fails the build instead of shipping quietly.

## 03. Domain-Centric (Onion) Architecture

Onion Architecture was one of the earlier formulations of "dependencies point inward," predating Clean Architecture by a few years. Picture concentric layers — Domain Model at the center, Domain Services around it, Application Services next, Infrastructure and UI on the outside — where each ring can only reference the rings inside it.

What it adds to the conversation that's worth keeping: the domain model shouldn't depend on infrastructure or framework concerns that shape how it's written. No `IRepository` interface sitting in the domain layer that's secretly shaped by a specific ORM. A genuinely neutral dependency doesn't break the rule by itself — the point isn't "zero NuGet packages," it's that nothing outside the domain gets to dictate its design.

**Repository:** [onion-architecture-dotnet10](https://github.com/AdrianBailador/onion-architecture-dotnet10) — a .NET 10 library-loan API: `Domain` (entities + repository interfaces) at the center, `DomainServices` (`BorrowingPolicy`) one ring out, `Application` (use cases + `IClock`) next, then `Infrastructure` (EF Core) and `Api` (minimal APIs) on the outside. 20 tests, CI on every push.

### The extra ring, enforced, not just drawn

Clean, Hexagonal, and Onion all draw the same inward-pointing boundary — they just name and subdivide it differently, and in practice any of the three can end up enforcing more than one internal restriction. Onion's specific contribution is naming an intermediate ring explicitly instead of folding it into a single "core": Domain Model, then Domain Services, each with its own line to defend. In this sample, `Domain` can't see `DomainServices`, and neither of them can see `Application` or `Infrastructure`.

Repository interfaces live inside `Domain` itself here — `IBookRepository`, `IMemberRepository`, `ILoanRepository` — right next to the entities they persist. That's a common Onion placement, not a rule the style imposes: the real requirement is that the interface expresses something the business needs ("find the loans for this member"), not something a specific persistence technology needs ("give me an `IQueryable` so I can compose a LINQ query later"). Whether that interface sits in `Domain` or one ring further out is a design choice shaped by how the team thinks about the domain; what isn't negotiable is which direction it gets implemented from, and that it stays free of the trap Lesson 2 named — a repository interface shaped by a specific ORM isn't neutral anymore, no matter which ring it sits in. Two reflection tests make both boundaries non-negotiable regardless:

```csharp
[Fact]
public void Domain_does_not_reference_any_outer_ring()
{
    var forbidden = new[]
    {
        "OnionArchitecture.DomainServices",
        "OnionArchitecture.Application",
        "OnionArchitecture.Infrastructure",
        "Microsoft.EntityFrameworkCore",
    };

    var referenced = typeof(Book).Assembly.GetReferencedAssemblies().Select(a => a.Name);

    Assert.DoesNotContain(referenced, name => forbidden.Any(f => name!.StartsWith(f)));
}
```

`Domain` doesn't reference `DomainServices` at all — not even that one ring out. A second test holds `DomainServices` to the same bar against `Application` and `Infrastructure`. Neither test cares what the code inside those projects does; they fail the build the moment a `.csproj` gains a reference it shouldn't have, which costs a few seconds of CI time instead of a design review nobody scheduled.

### Where the cross-entity rule lives, and why it isn't an Application Service

The one rule worth protecting here can't honestly live on `Book`, `Member`, or `Loan` alone, because it needs all three to make a decision: a member can borrow a book only if that book has no active loan, the member has no overdue loan, and the member is under the active-loan limit. That's the shape "logic that combines entities" takes — and it's worth being precise about why that's a Domain Service and not an Application Service, since both sound like "the place business logic lives."

The dividing line: `Evaluate` is a pure, deterministic decision made entirely from data already in hand — three entities and a date in, an approval or a reason out. No repository call, no clock read, no awareness that an HTTP request is even happening. The moment a use case needs to *gather* that data — fetch the book, fetch the member's loans, ask what today is — that's orchestration, and orchestration is `Application`'s job, not `DomainServices`'. `BorrowBookService` does exactly that gathering, then hands the result to `Evaluate`:

```csharp
public static class BorrowingPolicy
{
    public const int MaxActiveLoans = 3;

    public static BorrowDecision Evaluate(
        Member member, Book book,
        IEnumerable<Loan> loansForBook, IEnumerable<Loan> loansForMember,
        DateOnly today)
    {
        if (loansForBook.Any(loan => loan.IsActive))
            return BorrowDecision.Denied($"'{book.Title}' is already on loan.");

        var activeMemberLoans = loansForMember.Where(loan => loan.IsActive).ToList();

        if (activeMemberLoans.Any(loan => loan.IsOverdue(today)))
            return BorrowDecision.Denied($"{member.Name} has an overdue loan and cannot borrow more books.");

        if (activeMemberLoans.Count >= MaxActiveLoans)
            return BorrowDecision.Denied($"{member.Name} already has {MaxActiveLoans} active loans.");

        return BorrowDecision.Approved();
    }
}
```

`BorrowDecision` — the small result type `Evaluate` returns, `IsApproved` plus an optional `Reason` — lives right next to `BorrowingPolicy` in `DomainServices`. That placement is what keeps the dependency pointing the right way: `Application` reads a plain record that `DomainServices` already owns, the same as it would read the return value of any other method, instead of `DomainServices` needing to know about some result type `Application` defined for its own convenience.

`BorrowBookService`, in the Application ring, loads both loan lists and today's date, then hands them to `Evaluate` and does nothing else with the decision but act on it. `BorrowingPolicy` has no idea an EF Core `DbContext` exists three rings away — it only knows `Loan`, `Book`, and `Member`, which is what "domain service" is supposed to mean and rarely does in codebases where this kind of logic just ends up as a 40-line `if` block in a controller.

### The bug that only shows up once a book comes back

An early draft of `Evaluate` counted a member's loans like this: `memberLoans.Count() >= MaxActiveLoans`, full stop, no filtering first. It worked in every test that only ever gave a member loans they still held. The first member who returned three books and then tried to borrow a fourth got denied anyway, because the policy was counting their entire borrowing history, not their three *returned* loans against an otherwise-empty active count.

```csharp
var activeMemberLoans = loansForMember.Where(loan => loan.IsActive).ToList();
```

One `.Where` fixes it, and `BorrowingPolicyTests.Evaluate_counts_only_active_loans_not_the_members_full_history` pins the fix down: five returned loans, zero active ones, decision still approved. The honest caveat: this only works because `Loan.IsActive` is unambiguous (`ReturnedOn is null`). The moment "active" needs a more nuanced definition — a grace period, a renewal that extends the same loan instead of opening a new one — this policy and that test both need to grow with it, not just the property.

A second, smaller boundary bug lived in `Loan.IsOverdue`: an early version compared `today >= DueDate`, which flagged a loan as overdue on the day it was due — the exact day a member might reasonably walk in to renew it. `LoanTests.Loan_due_today_is_not_overdue` asserts the due date itself is still fine; only the day after counts.

That closes the trio: Clean, Hexagonal, and Onion are the same Dependency Rule described three times, each adding its own vocabulary and its own place to draw the next boundary. From here the course moves to patterns that live inside those layers, starting with the one everyone already thinks they know.

## 04. MVC: What It Is and How It Works

Model-View-Controller predates almost every pattern in this course, and most people who say they're using it in a web API are actually using a Controller-Service-Repository split with no real "View" in sight — which is fine, but it's not MVC. The pattern's actual claim is narrower: the Controller mediates input, the Model owns state and behavior, the View renders it, and the three collaborate through clear contracts instead of coupling to each other's internals — the Controller still picks a View and hands it data to render; the point isn't zero interaction between them, it's zero dependence on implementation detail.

It's still the right default for anything with server-rendered pages or a tightly coupled UI layer. It stops being the right abstraction the moment your "business logic" starts leaking into controllers because there was never an explicit layer for it to live in instead.

**Repository:** [mvc-pattern-dotnet10](https://github.com/AdrianBailador/mvc-pattern-dotnet10) — a .NET 10 shopping-cart app, built as an actual ASP.NET Core MVC app: `Domain` (`Cart`, `CartItem`, `ICartRepository`) plays the Model's role here — state plus the rules that govern it — while `Infrastructure` (EF Core) persists it, and `Web` holds the Controllers and Razor Views. "Model" in MVC is a broader label than any one layer name; this sample just gives it a concrete home. 9 tests, CI on every push.

### The boundary a Controller isn't supposed to cross

"Depend on contracts, not internals" is easy to state and easy to violate the first time a Controller needs to save something, because the quickest fix is always to `new` up the EF Core repository right there and move on. This sample makes that boundary a build failure instead of a code-review comment:

```csharp
[Fact]
public void Controllers_do_not_depend_on_infrastructure_types()
{
    var controllerTypes = typeof(CartController).Assembly.GetTypes()
        .Where(t => t.Namespace == "MvcPattern.Web.Controllers");

    foreach (var controller in controllerTypes)
    {
        foreach (var ctor in controller.GetConstructors())
            foreach (var parameter in ctor.GetParameters())
                Assert.False(LeaksInfrastructure(parameter.ParameterType));

        // ...the same check against every field, method parameter, and return type.
    }
}
```

`CartController`'s constructor takes `ICartRepository` — an interface defined in `Domain` — not `EfCartRepository`. `Program.cs`, the composition root, is the only place in the whole solution that knows `EfCartRepository` exists.

### Where the discount lives, and what the Controller is actually allowed to know

The rule: buy 5 or more of the same product and that line gets a 15% discount. It lives on `CartItem`, in the Model, not in `CartController`:

```csharp
public bool HasBulkDiscount => Quantity >= BulkDiscountThreshold;

public decimal LineTotal()
{
    var subtotal = UnitPrice * Quantity;
    return HasBulkDiscount
        ? subtotal * (1 - BulkDiscountPercentage)
        : subtotal;
}
```

`CartController` never computes a discount. It reads `item.HasBulkDiscount` to decide whether the View shows a badge, and it reads `item.LineTotal()` to display a number — the same two members it would call if it were a unit test. That does couple the Controller to `CartItem`'s shape, which isn't free — change those member names and the Controller breaks with them. For a small, tightly coupled MVC app like this one, that's a reasonable trade: the alternative is a second, parallel place where "is this item discounted" gets decided, which is worse. A larger app with multiple Controllers reading the same Model would want a dedicated view-model mapper instead of spreading that coupling across every Controller that touches `Cart`.

### The bug that only showed up once a cart already existed

This one wasn't staged for the lesson — it's what actually happened building the sample. `GetOrCreateAsync` saved a brand-new, empty cart to the database immediately, before any item existed. That seemed harmless: an empty cart with zero owned rows. But it left the cart tracked as `Unchanged`. The first time an item was added afterward and saved, `SaveChangesAsync` threw `DbUpdateConcurrencyException`: "Attempted to update or delete an entity that does not exist in the store" — the error EF Core raises when it expects to `UPDATE` a row that was never actually inserted.

Inspecting `ChangeTracker.DebugView.LongView` at that point confirmed why: the new owned `CartItem` inside an `Unchanged` `Cart` was tracked as `Modified`, not `Added`. EF Core's change tracking derives a new entity's state from its parent's state when the parent is already tracked rather than re-deriving it from scratch (see [EF Core's change tracking docs](https://learn.microsoft.com/en-us/ef/core/change-tracking/)) — an `Unchanged` parent doesn't get the same "this subtree is new" treatment an `Added` parent does. The rule of thumb that actually matters: don't give EF Core a reason to treat an aggregate as "already there" before it has any content worth persisting.

The fix removes the premature save entirely:

```csharp
public async Task<Cart> GetOrCreateAsync(Guid cartId, CancellationToken ct = default)
{
    var cart = await context.Carts.Include(c => c.Items)
        .FirstOrDefaultAsync(c => c.Id == cartId, ct);

    if (cart is not null)
        return cart;

    // Deliberately not saved here. A brand-new cart is only ever tracked as
    // Added, never persisted empty — its first item is saved in the same insert.
    var created = new Cart(cartId);
    context.Carts.Add(created);
    return created;
}
```

A brand-new cart now stays `Added` until the Controller actually calls `SaveAsync`, which is the only place `SaveChangesAsync` runs. `EfCartRepositoryTests.A_newly_created_carts_first_item_survives_a_reload` reloads the cart through a fresh `DbContext` afterward and asserts the item is actually there — not just that the call didn't throw, which would have passed even with the bug still in place on an empty cart with no items added.

## 05. The MVVM Pattern in 10 Minutes

Model-View-ViewModel's core idea is separating the View from presentation logic through a ViewModel that exposes state and commands the View binds to. The binding itself can be one-way or two-way depending on the platform — but two-way binding is what made MVVM the obvious default in WPF and MAUI, and it's also why the pattern is a poor fit for a stateless HTTP API that has no binding engine to exploit in the first place.

The pitfall worth naming: a "ViewModel" that quietly accumulates business logic because it's the only class that's easy to unit test. If your ViewModel is making HTTP calls or applying business rules instead of exposing state for the View, it's stopped being a ViewModel and become an undeclared service layer.

**Repository:** [mvvm-pattern-dotnet10](https://github.com/AdrianBailador/mvvm-pattern-dotnet10) — a .NET 10 WPF expense-report app: `Domain` (`ExpenseReport`, `ExpenseEntry`, `IExpenseReportRepository`) plays the Model's role, `Infrastructure` (EF Core InMemory) persists it, `ViewModels` (`ExpenseReportViewModel`, built on CommunityToolkit.Mvvm) exposes state and commands, and `App` holds the WPF `View` bound to it. 10 tests, CI on every push — on `windows-latest` this time, since the View needs Windows to build.

### The boundary a ViewModel isn't supposed to cross

The same discipline Lesson 4 enforced on Controllers applies here, with the same quick-fix temptation: the moment a ViewModel needs to persist something, it's tempting to `new` up the EF Core repository right there instead of taking it as a dependency. A reflection test turns that into a CI failure instead of a design smell someone has to notice in review:

```csharp
[Fact]
public void ViewModels_do_not_depend_on_infrastructure_types()
{
    var viewModelTypes = typeof(ExpenseReportViewModel).Assembly.GetTypes()
        .Where(t => t.Namespace == "MvvmPattern.ViewModels");

    foreach (var viewModel in viewModelTypes)
    {
        foreach (var ctor in viewModel.GetConstructors())
            foreach (var parameter in ctor.GetParameters())
                Assert.False(LeaksInfrastructure(parameter.ParameterType));

        // ...the same check against every field, method parameter, and return type.
    }
}
```

`ExpenseReportViewModel`'s constructor takes `IExpenseReportRepository` — an interface defined in `Domain` — not `EfExpenseReportRepository`. The composition root in `App.xaml.cs` is the only place that knows the EF Core type exists at all, the same role `Program.cs` played for the Controller in Lesson 4.

### Where the budget rule lives, and what the ViewModel is actually allowed to know

The rule: a report can be submitted only if it has at least one entry and its total doesn't exceed its budget. Both checks live on `ExpenseReport` in `Domain`, not in the ViewModel:

```csharp
public bool IsOverBudget() => Total() > Budget;
public bool CanSubmit() => _entries.Count > 0 && !IsOverBudget();
```

`ExpenseReportViewModel` doesn't recompute any of that. It hands that predicate straight to `SubmitCommand`, built with CommunityToolkit.Mvvm's `AsyncRelayCommand`:

```csharp
public IAsyncRelayCommand SubmitCommand { get; }

public ExpenseReportViewModel(IExpenseReportRepository repository, ExpenseReport report)
{
    // ...
    SubmitCommand = new AsyncRelayCommand(SubmitAsync, () => _report.CanSubmit());
}
```

`() => _report.CanSubmit()` is the only thing `SubmitCommand` is told about when it's allowed to run — nothing wires it up to `_report` changing after construction, which is exactly what makes the bug below possible. The ViewModel also reads `IsOverBudget` directly to decide whether the View shows a warning. That's the part of MVVM worth repeating from the intro: the moment a ViewModel starts deciding *whether* a report is submittable instead of just *asking* the Model, it stops exposing state and starts duplicating a rule that already has one legitimate home.

### The bug that only showed up once a button needed to re-enable itself

This is the one that wasn't staged for the lesson. The first working draft of `AddEntry` added the entry to the domain report, updated `Entries`, and raised `PropertyChanged` for `Total` and `IsOverBudget` — all correct. Clicking "Add" in the running app, the Submit button enabled itself right on cue. The bug was invisible by hand.

It wasn't invisible to a test that calls the ViewModel directly, with no UI events in between:

```csharp
[Fact]
public void Adding_a_valid_entry_notifies_the_submit_commands_can_execute_state()
{
    var viewModel = CreateViewModel(budget: 100m);
    var canExecuteChangedRaised = false;
    viewModel.SubmitCommand.CanExecuteChanged += (_, _) => canExecuteChangedRaised = true;

    viewModel.NewEntryDescription = "Taxi";
    viewModel.NewEntryAmount = 40m;
    viewModel.AddEntryCommand.Execute(null);

    Assert.True(canExecuteChangedRaised);
}
```

This failed on the first run. The confusing part: `SubmitCommand.CanExecute(null)` already returned the correct answer when called directly — the predicate re-evaluates every time it's invoked, bug or no bug. What was actually missing is the `CanExecuteChanged` *event*, the one a bound `Button` listens for to know it should bother re-querying `CanExecute` at all. Nothing in `AddEntry` was raising it.

The reason this survived manual testing: WPF can re-query a command's `CanExecute` in response to ordinary UI activity — a focus change, a click, a keypress — which can mask a missing `NotifyCanExecuteChanged` call during interactive use. A test that only ever talks to the ViewModel skips all of that UI activity, so it caught the gap in the first run instead of leaving it to surface as a user occasionally needing to click somewhere unrelated before Submit would light up. The fix is one line, added where `Total` and `IsOverBudget` were already being re-announced:

```csharp
SubmitCommand.NotifyCanExecuteChanged();
```

## 06. Vertical Slice Architecture: An Honest Look

Instead of slicing a codebase horizontally by technical layer (controllers, services, repositories), Vertical Slice Architecture slices it by feature: everything a single use case needs — request, handler, persistence call, response — lives together, often in one file. MediatR-style handlers are the most common way to see this in .NET.

The honest trade-off: you get low coupling between features and very little ceremony per use case, at the cost of duplication across slices that share similar logic. That duplication is often the right call — premature sharing between features that will diverge is how you end up with a shared abstraction nobody can safely change. It's the wrong call when the duplication really is identical logic that will need to change in lockstep.

*Repository: coming soon.*

## 07. CQRS: Splitting Reads from Writes

CQRS — Command Query Responsibility Segregation — separates the model that handles writes (commands that change state) from the model that handles reads (queries that return data), instead of making one entity do both jobs. The insight behind it: a write model worth its salt enforces invariants and business rules, while a good read model is denormalized and shaped exactly for what the UI needs. Forcing both through the same model is a compromise that serves neither well.

Separating the models doesn't by itself mean separate databases — that's a further decision, not a requirement of CQRS. Martin Fowler's warning on this is worth keeping in mind: CQRS is a pattern to reach for when the complexity it adds is actually earning its keep, not a default to apply everywhere out of habit.

In .NET this shows up as two things wearing one name. **Lightweight CQRS** — a single database, separate command and query handlers (MediatR-style) — is really just the handler-per-use-case organization Vertical Slice Architecture already gives you, with a vocabulary for it. **Full CQRS** — genuinely separate read and write stores, kept in sync via events and often paired with Event Sourcing — is infrastructure most line-of-business apps don't need. Default to the lightweight version. Reach for separate stores only when your read and write loads differ enough in scale or shape that one database can't serve both well.

*Repository: coming soon.*

## 08. Event-Driven Architecture Explained

Event-Driven Architecture inverts the usual request-response flow: instead of a caller asking a service to do something and waiting for a result, a service publishes a fact ("OrderPlaced") and anyone interested reacts to it, asynchronously, without the publisher knowing or caring who's listening. This is what actually decouples services at scale — not the network boundary, the fact that producers and consumers don't share a contract beyond the event shape.

The part that doesn't survive contact with production without deliberate design: eventual consistency, message ordering, and idempotent consumers (because "at least once" delivery is the realistic guarantee, not "exactly once"). Adopt this when you need independent deployability and genuine decoupling between bounded contexts — not because synchronous HTTP calls felt old-fashioned.

*Repository: coming soon.*

## 09. Domain-Driven Design Without the Jargon

Strip away the vocabulary (Aggregates, Bounded Contexts, Ubiquitous Language) and DDD is a practice with one core demand: the code should use the same words, and enforce the same rules, that the actual domain experts use when they talk about the problem. A `Shipment` that can transition from `Delivered` back to `Pending` is a DDD failure before it's a bug — the domain model allowed a state transition the real world doesn't.

DDD's tactical patterns (Aggregates as consistency boundaries, Value Objects for anything defined entirely by its attributes, Repositories per Aggregate root) are the part most teams adopt. The strategic side — Bounded Contexts, and the explicit acknowledgment that "Customer" means something different to Billing than it does to Support — is the part most teams skip, and it's usually the half that would have prevented the integration mess they're currently debugging.

*Repository: coming soon.*

## 10. Test-Driven Development, Applied Honestly

Test-Driven Development is a design discipline before it's a testing strategy: write a failing test for the behavior you want, write the minimum code to pass it, then refactor — red, green, refactor, repeated in minutes-long cycles, not hours. The tests that come out of that loop are a side effect; the actual product is a design that was never allowed to grow untested code in the first place.

Where TDD earns its keep: logic with real branching and edge cases — domain rules, calculations, state machines — where writing the test first forces you to name the behavior before you implement it. Where it's cargo cult: wiring code, DTOs, anything that's a thin pass-through to a framework, where writing the test first adds ceremony without adding design pressure. The failure mode worth naming: teams that measure TDD success by coverage percentage instead of whether the tests ever caught a regression — 100% coverage on trivial getters proves discipline, not safety.

*Repository: coming soon.*

---

New lessons and repositories are added incrementally. Subscribe below to get notified when the next one ships.
