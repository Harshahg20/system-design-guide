# System Design Studio

A reading, practice and recall UI over the guidebook in the parent folder (`../HLD`, `../LLD`, `../interview-prep`).
The Markdown files stay the single source of truth; this app indexes and renders them.

```bash
cd web
npm install
npm run dev        # http://localhost:5173  (regenerates content + palettes first)
npm run build      # typecheck + production build into dist/
npm run preview
npm run verify:contrast
```

## Features
- **Reader**: Markdown with GFM tables, syntax highlighting, copy buttons, theme-aware Mermaid diagrams (with an expand/zoom viewer), TOC with scroll-spy, reading progress bar, prev/next.
- **Practice mode**: hides "answer" sections (worked answers, follow-ups, Q&A) until you reveal them.
- **Command palette**: `⌘K` / `Ctrl+K` / `/`. Full-text search across every heading and paragraph (MiniSearch, lazy loaded).
- **Labs**: 9 interactive simulators (capacity, availability, quorum, load balancing, consistent hashing, cache eviction, rate limiting, circuit breaker, Bloom filter).
- **Flashcards**: 500 questions, Leitner boxes, keyboard driven (`Space`, `1`/`2`/`3`).
- **Progress**: read/unread, bookmarks, per-module bars. Stored in `localStorage` only (`sds:` prefix).
- **Light / dark** theme, no flash on load, follows the OS until you choose.

## Folder structure
```
web/
  scripts/
    build-palettes.mjs     palette generator + WCAG AA validator (fails the build on a regression)
    build-content.mjs      reads ../ markdown → manifest / search / flashcards JSON, copies md to public/
  src/
    design/palettes.json   the ONLY place colours are chosen
    styles/                tokens.css (spacing, type, radius, motion) · base.css · prose.css · generated-palettes.css
    components/            reusable, feature-agnostic: ui/ (Button, Badge, Panel, Segmented, Slider…), PageHeader, ModuleCard, DocRow
    lib/                   content, search, progress, flashcards, storage, theme, format (no React UI)
    app/                   shell: AppShell, Sidebar, CommandPalette, ThemeToggle, useAccent
    features/
      home/ module/ docs/ labs/ flashcards/ progress/
      labs/<lab>/          index.tsx + logic.ts (pure, testable) + <lab>.module.css
    generated/             build output (do not edit)
```

## Colour system
Each module gets one accent hue (Tailwind scale) that the shell applies with `data-module="…"`; everything inside reads `--accent`, `--accent-soft`, `--accent-line`, `--accent-solid`. Neutrals are shared, so pages feel like one product while each module stays recognisable.

| Area | Hue | Area | Hue |
|---|---|---|---|
| Home / foundations | indigo | Databases | emerald |
| Caching | amber | Load balancing | sky |
| Networking | cyan | Async | orange |
| Reliability | rose | Distributed systems | violet |
| Case studies | blue | LLD tracks | teal / fuchsia / lime family |

Rules enforced by `npm run verify:contrast`: body text ≥ 7:1, muted/faint text ≥ 4.5:1, accent-on-soft ≥ 4.5:1, white-on-solid ≥ 4.5:1, in both themes.

## Design guidelines followed
WCAG 2.2 AA (contrast, 40 px minimum targets, visible focus rings, skip link, landmarks, `aria-current`, no colour-only state), `prefers-reduced-motion`, 4 px spacing scale, 760 px reading measure, one type family (Inter) plus JetBrains Mono for code, restrained elevation and motion.

## Adding things
- **A module/doc**: add Markdown to the guidebook, then `npm run build:content`. Titles/descriptions live in the `MODULES` map in `scripts/build-content.mjs`; its hue in `palettes.json`.
- **A lab**: create `features/labs/<id>/` (use `LabLayout`), then register it in `features/labs/registry.ts`.
- **A colour**: edit `palettes.json` and run `npm run build:content`; the validator will tell you if it fails AA.
