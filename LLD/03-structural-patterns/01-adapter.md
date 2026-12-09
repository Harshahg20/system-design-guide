# Adapter Pattern

> **Category:** Structural · **Level:** Beginner · **Read time:** ~13 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [SOLID (DIP, OCP)](../01-foundations/04-solid-principles.md), [Class relationships](../01-foundations/03-class-relationships.md)

## Intent
Convert the interface of an existing class into the interface that clients **expect**, so classes with incompatible interfaces can work together **without modifying either**.

## Problem it solves
Your code is written against `PaymentGateway.pay(amount_in_rupees)`, but the vendor SDK you must integrate exposes `make_charge(cents, currency, card_token)` and raises its own exceptions. You can't edit the SDK (third-party, legacy, generated), and you don't want vendor types leaking through your domain.

**Before** — client code calls vendor APIs directly; switching vendors rewrites business logic:

```python
class StripeSdk:                                        # 3rd-party, can't change
    def make_charge(self, cents: int, currency: str, token: str) -> dict:
        return {"id": "ch_123", "paid": True, "amount": cents}


class PaypalSdk:                                        # another vendor, different shape
    def send_payment(self, total: str, to_account: str) -> str:
        return f"PAYPAL-OK-{total}"


class CheckoutService:
    def __init__(self, vendor: str):
        self.vendor = vendor
        self.stripe, self.paypal = StripeSdk(), PaypalSdk()

    def checkout(self, rupees: float, token: str) -> bool:
        # ❌ business code knows each vendor's quirks (units, return shapes)
        if self.vendor == "stripe":
            return self.stripe.make_charge(int(rupees * 100), "INR", token)["paid"]
        elif self.vendor == "paypal":
            return self.paypal.send_payment(f"{rupees:.2f}", token).startswith("PAYPAL-OK")
        raise ValueError(self.vendor)


if __name__ == "__main__":
    print(CheckoutService("stripe").checkout(499.0, "tok_1"))
    print(CheckoutService("paypal").checkout(499.0, "acct_9"))
    # Every new vendor edits CheckoutService; vendor exceptions/units leak in
```

**Pain:** domain code polluted with vendor details, OCP violated, hard to test, vendor swap = rewrite.

## Structure

```mermaid
classDiagram
    class Client
    class Target {
        <<interface>>
        +request()
    }
    class Adapter {
        -adaptee: Adaptee
        +request()
    }
    class Adaptee {
        +specific_request()
    }
    Client --> Target
    Target <|.. Adapter
    Adapter --> Adaptee : delegates (object adapter)
```

Two forms:
- **Object adapter (composition)** — adapter *holds* an adaptee instance. Preferred; works in every language, can adapt subclasses of adaptee.
- **Class adapter (inheritance)** — adapter *extends* the adaptee and implements the target (needs multiple inheritance; in Python possible, in Java only if target is an interface).

## Implementation
Object adapters for two payment SDKs behind one domain interface, translating **units, return values and errors**; plus a **two-way/function adapter** and an adapter for a legacy data format.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from dataclasses import dataclass


# ---------- Target: what OUR domain wants -------------------------------------
@dataclass(frozen=True)
class PaymentResult:
    ok: bool
    reference: str


class PaymentError(Exception):
    pass


class PaymentGateway(ABC):
    @abstractmethod
    def pay(self, rupees: float, instrument: str) -> PaymentResult: ...


# ---------- Adaptees: 3rd-party SDKs (unchangeable) ---------------------------
class StripeSdk:
    class CardDeclined(Exception): ...

    def make_charge(self, cents: int, currency: str, token: str) -> dict:
        if token == "tok_bad":
            raise StripeSdk.CardDeclined("declined")
        return {"id": f"ch_{token}", "paid": True, "amount": cents}


class PaypalSdk:
    def send_payment(self, total: str, to_account: str) -> str:
        return "PAYPAL-FAIL" if to_account == "acct_bad" else f"PAYPAL-OK-{to_account}"


# ---------- Adapters ----------------------------------------------------------
class StripeAdapter(PaymentGateway):
    def __init__(self, sdk: StripeSdk):
        self._sdk = sdk

    def pay(self, rupees, instrument):
        try:
            r = self._sdk.make_charge(round(rupees * 100), "INR", instrument)   # unit conversion
            return PaymentResult(r["paid"], r["id"])
        except StripeSdk.CardDeclined as e:
            raise PaymentError(f"stripe declined: {e}") from e                   # error translation


class PaypalAdapter(PaymentGateway):
    def __init__(self, sdk: PaypalSdk):
        self._sdk = sdk

    def pay(self, rupees, instrument):
        resp = self._sdk.send_payment(f"{rupees:.2f}", instrument)               # format conversion
        return PaymentResult(resp.startswith("PAYPAL-OK"), resp)


# ---------- Client is vendor-agnostic -----------------------------------------
class CheckoutService:
    def __init__(self, gateway: PaymentGateway):
        self._gw = gateway

    def checkout(self, rupees: float, instrument: str) -> str:
        try:
            r = self._gw.pay(rupees, instrument)
        except PaymentError as e:
            return f"FAILED: {e}"
        return f"OK {r.reference}" if r.ok else f"DECLINED {r.reference}"


# ---------- Function adapter: adapt a callable to an interface ------------------
class CallableGateway(PaymentGateway):
    def __init__(self, fn):
        self._fn = fn

    def pay(self, rupees, instrument):
        return PaymentResult(*self._fn(rupees, instrument))


# ---------- Legacy data adapter: XML-ish string -> dict the domain expects ------
class LegacyReport:
    def dump(self) -> str:
        return "name=Asha;age=31;city=Pune"


class ReportAdapter:
    def __init__(self, legacy: LegacyReport):
        self._legacy = legacy

    def as_dict(self) -> dict:
        return dict(pair.split("=") for pair in self._legacy.dump().split(";"))


if __name__ == "__main__":
    for gw, instr in ((StripeAdapter(StripeSdk()), "tok_1"),
                      (StripeAdapter(StripeSdk()), "tok_bad"),
                      (PaypalAdapter(PaypalSdk()), "acct_9"),
                      (PaypalAdapter(PaypalSdk()), "acct_bad"),
                      (CallableGateway(lambda amt, i: (True, f"fake-{amt}")), "x")):
        print(type(gw).__name__.ljust(16), CheckoutService(gw).checkout(499.0, instr))
    print(ReportAdapter(LegacyReport()).as_dict())
```

A new vendor = one new adapter class; `CheckoutService` is untouched. Tests inject a `CallableGateway` or fake.

## Real-world usage
- **Python stdlib:** `io.TextIOWrapper` (adapts a byte stream to text), `functools.partial`, `logging.LoggerAdapter` (adds context to a logger), `socket.makefile()`, `asyncio.to_thread` / `loop.run_in_executor` (sync → async), `wsgiref` / ASGI-WSGI adapters (`asgiref.sync`), `collections.abc` registration of virtual subclasses.
- **Java:** `Arrays.asList(array)` (array → List), `InputStreamReader` (byte stream → character reader), `Collections.enumeration()`, `Executors.callable(Runnable)`, Spring `HandlerAdapter` (DispatcherServlet calls any controller type), JDBC drivers adapt vendor protocols to `java.sql.*`.
- **Python ecosystem:** SQLAlchemy dialects, Django DB backends, `requests` `HTTPAdapter` (transport adapter mounts), Django-storages (S3/GCS behind `Storage`), DB-API drivers, OpenAI-compatible API shims.
- **Architecture:** *ports & adapters (hexagonal)*, **anti-corruption layer** in DDD, gateway wrappers around SDKs ([see HLD cloud patterns: Anti-Corruption Layer](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)).
- **Interview problems:** [Notification system](../06-lld-problems/24-notification-system.md) (provider SDK adapters: Twilio/SES/FCM), [Digital wallet](../06-lld-problems/22-digital-wallet.md) (bank/UPI gateways), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (payment/shipping vendors), [Food delivery](../06-lld-problems/28-food-delivery.md) (map/payment providers), [Music streaming](../06-lld-problems/31-music-streaming.md) (audio format adapters), [Logging framework](../06-lld-problems/05-logging-framework.md) (adapting sinks), [Ride sharing](../06-lld-problems/27-ride-sharing.md) (maps/pricing APIs).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Reuse existing/3rd-party code without changing it (OCP) | One more class per adaptee; indirection |
| Single place for conversions: units, formats, errors | Poor adaptees may need a lot of glue; leaky abstractions |
| Isolates vendor lock-in; easy to swap/mocks (DIP) | Chains of adapters hurt readability/perf |
| SRP: conversion logic separated from business logic | Can mask a design problem you could fix at the source |

## Pattern vs look-alike patterns

| Pattern | Intent | Interface relation | Example |
|---|---|---|---|
| **Adapter** | Make an **incompatible** interface match one the client expects | **Changes** the interface | Stripe SDK → `PaymentGateway` |
| **[Facade](05-facade.md)** | **Simplify** a complex subsystem | Defines a **new, simpler** interface over *many* classes | `OrderFacade` over inventory+payment+shipping |
| **[Proxy](07-proxy.md)** | **Control access** (lazy, cache, security, remote) | **Same** interface as the real subject | Caching proxy for `ImageLoader` |
| **[Decorator](04-decorator.md)** | **Add behaviour** dynamically | **Same** interface (enhanced) | `GzipStream(FileStream)` |
| **[Bridge](02-bridge.md)** | Decouple abstraction and implementation **up-front** by design | Two hierarchies composed | `Shape` × `Renderer` |
| **Anti-Corruption Layer** | Adapter(s) + translators protecting a domain model from a legacy/external model | Larger-scale Adapter | Legacy billing system boundary |

**Mnemonic:** Adapter *changes* the interface · Decorator *keeps* it and adds · Proxy *keeps* it and guards · Facade *simplifies* many into one · Bridge is designed *in advance*, Adapter fixes *after the fact*.

## Thread-safety notes
- A **stateless adapter** (pure translation) is thread-safe if the adaptee is.
- **Thread-safety is inherited from the adaptee**: if the SDK client object isn't thread-safe (e.g., a `requests.Session` shared carelessly, a DB connection), the adapter must serialise access (lock) or create one adaptee per thread/request (pool).
- Adapters that **cache conversions** or hold counters need synchronisation.
- Be careful adapting **sync → async**: blocking the event loop; use `run_in_executor`/`to_thread`, and propagate cancellation/timeouts.
- Translate **exceptions** consistently so retry/circuit-breaker logic upstream works with domain errors, not vendor ones.

## Interview Q&A

**1. What is the Adapter pattern?**
A wrapper that translates calls from the interface a client expects (Target) to the interface of an existing class (Adaptee), enabling reuse without modifying either side.

**2. Object adapter vs class adapter?**
Object adapter uses composition (holds the adaptee), more flexible and the norm. Class adapter uses inheritance from the adaptee (needs multiple inheritance), tighter coupling, can override adaptee behaviour, but can't adapt subclasses at runtime.

**3. Adapter vs Facade?**
Adapter makes *one* incompatible interface fit *another*; Facade provides a *simplified* interface to a whole subsystem. Adapter is about **compatibility**, Facade about **convenience**.

**4. Adapter vs Proxy vs Decorator?**
All wrap an object. Adapter changes the interface; Proxy keeps it to control access; Decorator keeps it to add responsibilities.

**5. Where does the Adapter fit in hexagonal architecture?**
Adapters implement the *ports* (interfaces defined by the domain) on top of infrastructure: SQL repos, HTTP clients, message brokers. Domain depends only on ports.

**6. How do you handle errors in adapters?**
Catch vendor exceptions and re-raise domain-specific ones (`from e` to retain cause), map status codes, and normalise retryable vs non-retryable failures. Never leak vendor types.

**7. How would you add a new payment provider to your checkout?**
Write `NewProviderAdapter(PaymentGateway)` converting units and error semantics, register it in the factory/config. No change to `CheckoutService` (OCP). Add a contract test that every adapter passes.

**8. Can an adapter adapt many adaptees?**
Yes ("two-way" or multi-source adapters) but beware low cohesion; if it orchestrates several, you're building a Facade.

**9. How is Adapter used in Python's standard library?**
`io.TextIOWrapper`, `logging.LoggerAdapter`, `functools.partial` (adapting signatures), `asyncio.to_thread`.

**10. What are the downsides?**
More indirection; an adapter that grows large signals mismatched abstractions. If you own the source, refactor the interface instead of adapting.

## Common mistakes
- ❌ Leaking adaptee types/exceptions through the target interface.
- ❌ Putting business logic inside the adapter (it should only translate).
- ❌ Adapter that changes semantics silently (units, rounding, timezone).
- ❌ Creating an adapter for a class you own and could just change.
- ❌ Confusing Adapter with Facade/Proxy in an interview.
- ❌ Forgetting contract tests so adapters behave consistently.
- ❌ Ignoring thread-safety of the wrapped client.

## Cheat sheet
- **Intent:** make incompatible interfaces work together by wrapping.
- **Prefer:** object (composition) adapter.
- **Translate:** method names, units, data shapes, **errors**.
- **Use when:** 3rd-party/legacy code, vendor swap, DIP ports.
- **vs Facade:** compat vs simplify · **vs Proxy/Decorator:** changes interface vs keeps it.
- **Test:** one shared contract test run against every adapter.
- **Related:** [Facade](05-facade.md) · [Proxy](07-proxy.md) · [Decorator](04-decorator.md) · [Bridge](02-bridge.md) · [Factory Method](../02-creational-patterns/02-factory-method.md)
