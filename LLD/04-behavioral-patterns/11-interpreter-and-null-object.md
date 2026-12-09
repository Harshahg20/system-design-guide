# Interpreter and Null Object Patterns

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~15 min
> **Prerequisites:** [Composite](../03-structural-patterns/03-composite.md), [Visitor](07-visitor.md), [Strategy](03-strategy.md)

Two small patterns that are grouped here because both are about *replacing conditional logic with objects*: **Interpreter** turns a mini-language (rules, filters, expressions) into an object tree you can evaluate; **Null Object** turns "no object" into a harmless object so callers stop writing `if x is None`.

---

## Part A: Interpreter

### 1. Intent

Given a language, define a **representation for its grammar** along with an interpreter that uses the representation to evaluate sentences. Each grammar rule becomes a class with an `interpret(context)` method; a sentence is an **abstract syntax tree (AST)** built from those classes (a [Composite](../03-structural-patterns/03-composite.md)).

### 2. Problem it solves (the "before")

A shopping cart / file search needs user-configurable rules ("size > 10 AND name endswith .log"). Hard-coded `if` chains can't be changed without a deploy.

```python
def matches(f):
    # rule baked in; every new rule combination means new code
    return f["size"] > 10 and f["name"].endswith(".log")

def search(files):
    return [f["name"] for f in files if matches(f)]

if __name__ == "__main__":
    files = [{"name": "a.log", "size": 50}, {"name": "b.txt", "size": 5}]
    print(search(files))
```

**Pain:** rules can't come from config/UI/DB; combining rules (AND/OR/NOT) multiplies functions; no way to inspect, serialise, or reuse a rule.

### 3. Structure

```mermaid
classDiagram
    class Expression {
        <<interface>>
        +interpret(ctx) bool
    }
    class Terminal {
        +interpret(ctx)
    }
    class SizeGreater
    class NameEndsWith
    class And { -left; -right }
    class Or { -left; -right }
    class Not { -inner }
    Expression <|.. SizeGreater
    Expression <|.. NameEndsWith
    Expression <|.. And
    Expression <|.. Or
    Expression <|.. Not
    And o--> Expression
    Or o--> Expression
    Not o--> Expression
```

*Terminal expressions* are leaves (comparisons); *non-terminal expressions* combine others (And/Or/Not).

### 4. Implementation (after)

A tiny rule engine: expression classes + a recursive-descent parser for `size > 10 and (name endswith .log or not name endswith .tmp)`.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
import re


class Expr(ABC):
    @abstractmethod
    def interpret(self, ctx: dict) -> bool: ...


class SizeGt(Expr):
    def __init__(self, n: int): self.n = n
    def interpret(self, ctx): return ctx["size"] > self.n

class NameEndsWith(Expr):
    def __init__(self, suffix: str): self.suffix = suffix
    def interpret(self, ctx): return ctx["name"].endswith(self.suffix)

class And(Expr):
    def __init__(self, l: Expr, r: Expr): self.l, self.r = l, r
    def interpret(self, ctx): return self.l.interpret(ctx) and self.r.interpret(ctx)

class Or(Expr):
    def __init__(self, l: Expr, r: Expr): self.l, self.r = l, r
    def interpret(self, ctx): return self.l.interpret(ctx) or self.r.interpret(ctx)

class Not(Expr):
    def __init__(self, e: Expr): self.e = e
    def interpret(self, ctx): return not self.e.interpret(ctx)


class Parser:
    """Grammar:  or_expr  := and_expr ('or' and_expr)*
                 and_expr := unary ('and' unary)*
                 unary    := 'not' unary | '(' or_expr ')' | atom
                 atom     := 'size' '>' NUMBER | 'name' 'endswith' WORD"""
    def __init__(self, text: str):
        self.toks = re.findall(r"\(|\)|>|[^\s()>]+", text)
        self.i = 0
    def peek(self): return self.toks[self.i] if self.i < len(self.toks) else None
    def eat(self, expected=None):
        t = self.peek()
        if t is None or (expected and t != expected):
            raise SyntaxError(f"expected {expected!r}, got {t!r}")
        self.i += 1
        return t
    def parse(self) -> Expr:
        e = self.or_expr()
        if self.peek() is not None: raise SyntaxError(f"trailing {self.peek()!r}")
        return e
    def or_expr(self):
        e = self.and_expr()
        while self.peek() == "or":
            self.eat(); e = Or(e, self.and_expr())
        return e
    def and_expr(self):
        e = self.unary()
        while self.peek() == "and":
            self.eat(); e = And(e, self.unary())
        return e
    def unary(self):
        if self.peek() == "not": self.eat(); return Not(self.unary())
        if self.peek() == "(":
            self.eat(); e = self.or_expr(); self.eat(")"); return e
        return self.atom()
    def atom(self):
        field = self.eat()
        if field == "size": self.eat(">"); return SizeGt(int(self.eat()))
        if field == "name": self.eat("endswith"); return NameEndsWith(self.eat())
        raise SyntaxError(f"unknown field {field!r}")


if __name__ == "__main__":
    rule = Parser("size > 10 and (name endswith .log or not name endswith .tmp)").parse()
    files = [{"name": "a.log", "size": 50}, {"name": "b.tmp", "size": 50},
             {"name": "c.txt", "size": 5}, {"name": "d.md", "size": 99}]
    print([f["name"] for f in files if rule.interpret(f)])
    try:
        Parser("size > ").parse()
    except SyntaxError as e:
        print("syntax error:", e)
```

**Design notes**

- Interpreter is **only worth it for small, stable grammars**. For anything bigger, use a parser generator (ANTLR, `lark`, `pyparsing`) and process the tree with a [Visitor](07-visitor.md).
- Separate **parsing** (text → AST) from **interpretation** (AST → result); Interpreter *per se* is just the AST + `interpret`, the parser is a separate concern interviewers often skip.
- Python shortcuts: build predicates as closures/lambdas (`lambda f: f.size > 10`) and compose with `all`/`any`; this is the [Specification pattern](https://en.wikipedia.org/wiki/Specification_pattern). Never `eval()` untrusted rule text.

### 5. Real-world usage (Interpreter)

| Where | Detail |
|---|---|
| Java | `java.util.regex.Pattern`, `java.text.Format`, Spring Expression Language (SpEL), JPA Criteria/Specification, `javax.el` |
| Python | `re` module, `ast`, `string.Template`, SQLAlchemy expression trees (`User.age > 18` builds an AST) |
| Systems | SQL engines (parse → plan), rules engines (Drools), feature-flag targeting rules, alert rule languages (PromQL) |

**LLD interview problems that use it:** [Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) (coupon/discount rule expressions), [In-Memory File System](../06-lld-problems/34-in-memory-file-system.md) (`find` filters: name/size/type combined with AND/OR/NOT).

---

## Part B: Null Object

### 1. Intent

Provide an **object with neutral ("do nothing") behaviour** as a substitute for `None`/`null`, so clients can call methods uniformly without null checks.

### 2. Problem it solves (the "before")

Every call site guards against a missing logger/discount/user.

```python
class Order:
    def __init__(self, logger=None, discount=None):
        self.logger, self.discount = logger, discount

    def total(self, amount):
        if self.discount is not None:                 # null check #1
            amount = self.discount.apply(amount)
        if self.logger is not None:                   # null check #2
            self.logger.info(f"total={amount}")
        return amount

if __name__ == "__main__":
    print(Order().total(100))
```

**Pain:** conditionals everywhere, forgetting one gives `AttributeError`/`NullPointerException`, and the "absence" semantics are not documented in one place.

### 3. Structure

```mermaid
classDiagram
    class Discount {
        <<interface>>
        +apply(amount) float
    }
    class PercentDiscount { +apply(amount) float }
    class NoDiscount { +apply(amount) float }
    Discount <|.. PercentDiscount
    Discount <|.. NoDiscount
    class Order { -discount: Discount }
    Order o--> Discount
```

### 4. Implementation (after)

```python
from __future__ import annotations
from abc import ABC, abstractmethod


class Logger(ABC):
    @abstractmethod
    def info(self, msg: str) -> None: ...

class ConsoleLogger(Logger):
    def info(self, msg): print("LOG:", msg)

class NullLogger(Logger):                 # stateless ⇒ one shared instance is fine
    def info(self, msg): pass


class Discount(ABC):
    @abstractmethod
    def apply(self, amount: float) -> float: ...

class PercentDiscount(Discount):
    def __init__(self, pct: float): self.pct = pct
    def apply(self, amount): return amount * (1 - self.pct / 100)

class NoDiscount(Discount):
    def apply(self, amount): return amount


class Order:
    def __init__(self, logger: Logger | None = None, discount: Discount | None = None):
        # normalise ONCE at the boundary; no checks anywhere else
        self.logger = logger or NullLogger()
        self.discount = discount or NoDiscount()

    def total(self, amount: float) -> float:
        amount = self.discount.apply(amount)
        self.logger.info(f"total={amount}")
        return amount


class Chess:                               # Null Object for "empty square"
    class Piece:
        symbol = "?"
        def moves(self): return ["..."]
    class Empty(Piece):
        symbol = "."
        def moves(self): return []         # behaves correctly, no special case


if __name__ == "__main__":
    print(Order().total(100))                                          # silent
    print(Order(ConsoleLogger(), PercentDiscount(10)).total(100))      # logged + discounted
    board = [Chess.Empty(), Chess.Piece()]
    print([p.symbol for p in board], [len(p.moves()) for p in board])
```

**Design notes**

- Use it when "absence" has a **sensible default behaviour** (no-op, zero, empty list). Don't use it to *hide errors*: a missing payment method should fail loudly, not silently succeed with a `NullPayment`.
- Make Null Objects **stateless singletons** (flyweight style) and immutable.
- Python idioms that are Null Objects in disguise: empty list/tuple instead of `None`, `logging.NullHandler`, `contextlib.nullcontext`, `unittest.mock.Mock` (a general-purpose null).
- Complement with `Optional`/`Option` types for cases where absence must be explicit and handled by the caller.

### 5. Real-world usage (Null Object)

| Where | Detail |
|---|---|
| Java | `Collections.emptyList()`, `InputStream.nullInputStream()`, `Optional.empty()` (related), `NOPLogger` in SLF4J |
| Python | `logging.NullHandler`, `contextlib.nullcontext`, `os.devnull`, empty iterables |
| Frameworks | Spring `NoOpCacheManager`, "no-op" metrics/tracer implementations |

**LLD interview problems that use it:** [Logging Framework](../06-lld-problems/05-logging-framework.md) (`NullAppender`), [LRU Cache](../06-lld-problems/13-lru-cache.md) (sentinel head/tail nodes, `NullValue` for cache-miss semantics), [Chess](../06-lld-problems/25-chess-game.md) (empty square).

---

## 6. Pros and cons

| | ✅ Pros | ❌ Cons |
|---|---|---|
| **Interpreter** | Rules are data: configurable, composable, testable; grammar maps 1:1 to classes | Class explosion for big grammars; slow for complex languages; parser is extra work |
| **Null Object** | Removes null checks; uniform polymorphic code; documents default behaviour | May hide bugs (silent no-ops); extra class per interface; overuse obscures "missing" state |

## 7. Pattern vs look-alike

| | Interpreter | Visitor | Composite | Strategy |
|---|---|---|---|---|
| Role | Defines **grammar + evaluation** | Defines **new operations** over a tree | The **tree structure** | A single swappable algorithm |
| Relationship | AST is a Composite; evaluation can be moved into a Visitor when there are many operations (eval, print, optimise) | | | |

| | Null Object | Optional/Maybe | Strategy | State |
|---|---|---|---|---|
| Idea | Neutral object stands in for absence | Type forces caller to handle absence | Null Object is often "the do-nothing strategy" | `NullState` can model terminal/"idle" state |

See also [Proxy](../03-structural-patterns/07-proxy.md) (a Null Object is a degenerate stand-in) and the [selection cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is Interpreter used for?** — Representing and evaluating a small language/rule set as an AST of expression objects (filters, rules, formulas).
2. **Interpreter vs Composite vs Visitor?** — AST is a Composite; Interpreter puts `interpret` in nodes; Visitor extracts operations from nodes so you can add many (eval, pretty-print, optimise).
3. **When *not* to use Interpreter?** — Large/complex grammars (use parser generators), performance-critical evaluation (compile instead), or when closures/specifications suffice.
4. **How would you design a rule engine for discounts?** — `Rule` expressions (`CartTotalGt`, `HasItem`, `And/Or/Not`) with `evaluate(cart)`; parse from JSON config; first-match or best-discount strategy over rules.
5. **How do you support `find` in a file system?** — Composable `Filter` expressions (name, size, type, AND/OR/NOT) evaluated while walking the tree with an [Iterator](01-iterator.md) ([problem 34](../06-lld-problems/34-in-memory-file-system.md)).
6. **What is the Null Object pattern?** — A do-nothing implementation of an interface used instead of `None`, so clients need no null checks.
7. **Null Object vs Optional?** — Null Object hides absence behind default behaviour (callee decides); Optional makes absence explicit (caller decides). Use Null Object when a no-op is valid, Optional when absence matters.
8. **Risks of Null Object?** — Silent failures; the "do nothing" may be wrong semantics (e.g. payments); more classes.
9. **Should Null Objects be singletons?** — If stateless and immutable, yes (shared instance); otherwise create per use.
10. **Where in an LRU Cache?** — Sentinel head/tail nodes in the doubly linked list remove edge-case null checks on insert/remove ([problem 13](../06-lld-problems/13-lru-cache.md)).

**Interviewer's lens:** Interpreter: do you keep parsing separate and know when the pattern is too heavy? Null Object: do you apply it where a no-op is *correct* and not as a way to hide errors?

## 9. Common mistakes

- Using `eval()` to "interpret" user-supplied rules (code injection).
- Mixing parser and evaluator logic in the same classes.
- Building Interpreter for a language that is growing (should be a real parser).
- Null Objects with hidden side effects or state shared across users.
- Using Null Object where an exception is the right response to absence.
- Returning `None` from a few paths despite the Null Object convention.

## 10. Cheat sheet

- Interpreter: grammar rule → class; sentence → AST; `interpret(ctx)`.
- Small stable grammar only; otherwise a parser library + Visitor.
- Null Object: neutral implementation instead of `None`; stateless singleton.
- Don't hide errors behind a Null Object; use Optional when absence matters.
- Empty collections, `NullHandler`, `nullcontext` are everyday Null Objects.
- Next: [Pattern selection cheat sheet](12-pattern-selection-cheatsheet.md).
