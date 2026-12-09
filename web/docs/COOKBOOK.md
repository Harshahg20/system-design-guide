# Cookbook

Copy-paste recipes for common changes. All commands run from `web/`. Add `export PATH=/opt/homebrew/bin:$PATH` on macOS if `node`/`npm` are not found.

## 1. Add or edit a guidebook page
1. Create or edit a Markdown file under `../HLD`, `../LLD` or `../interview-prep` (name it `NN-slug.md`; the number sets the order).
2. Start with one `# Title` line. The first paragraph becomes the card summary (clipped to about 200 chars).
3. Optional metadata as a blockquote under the title: `> **Difficulty:** Easy`, `> **Frequently reported at:** …`. Difficulty is parsed from it.
4. `npm run build:content`, or just `npm run dev` (it regenerates first).

Section headings that match "worked answer", "model answer", "follow-up", "interview Q&A", "level calibration" or "solution" are blurred in Practice mode.

## 2. Add a module (a new numbered folder)
1. Create the folder, e.g. `../HLD/14-security/` with a `README.md` and docs.
2. In `scripts/build-content.mjs`, add an entry to `MODULES`:
   `'HLD/14-security': ['Security', 'One-line description.']`
3. In `src/design/palettes.json` → `modules`, map it to a hue: `"HLD/14-security": "slate"`.
4. `npm run verify:contrast`, then `npm run build:content`. The validator fails if the hue breaks AA contrast.

## 3. Add flashcards
In any `rapid-fire-qa` doc use this exact shape:
```
**Q7. 🟡 What does a quorum read guarantee?**
R + W > N means read and write sets overlap, so a read sees the latest write.
Deep-dive: [Consistency patterns](../../HLD/02-cap-consistency-availability/03-consistency-patterns.md)
```
🟢 = warm-up, 🟡 = core, 🔴 = deep. The `Deep-dive:` link becomes the card's deep-dive button. Rebuild content.

## 4. Add an interactive lab
1. Make `src/features/labs/<id>/` with:
   - `logic.ts` — pure functions, no React, no `Math.random` (use a seeded PRNG so runs are reproducible)
   - `index.tsx` — default export, built on `LabLayout` (`controls`, `stats`, children, `tryThis`, `insight`)
   - `<id>.module.css` — only tokens (`var(--c-*)`, `var(--s-*)`), never hex colours
2. Register it in `src/features/labs/registry.ts` (`id`, `title`, `blurb`, `module` for its colour, `related` doc ids, `tag`, lazy `Component`).
3. Check: keyboard-only use, text/shape in addition to colour for state, both themes.

## 5. Change a colour or add a hue
Edit `src/design/palettes.json` only, then `npm run verify:contrast`. Never hard-code colours in components; use `--accent`, `--accent-soft`, `--accent-line`, `--accent-solid`, or the neutral/semantic variables in `src/styles/tokens.css`.

## 6. Add a reusable UI component
Put it in `src/components/ui/index.tsx` (+ `ui.module.css`) if it is generic; otherwise next to its feature. Rules: 40 px minimum hit area, visible `:focus-visible`, label every control, no colour-only state, respect `prefers-reduced-motion`.

## 7. Add a route
Add a lazy `Route` in `src/App.tsx`, create `features/<name>/<Name>Page.tsx` (default export), and add its accent key in `src/app/useAccent.ts` plus `palettes.json`.

## 8. Link between docs
Use relative Markdown links ending in `.md` (`../06-caching/01-caching-strategies.md#section`). `resolveHref` turns them into app routes; module and track READMEs map to the module/track pages. External links open in a new tab automatically.

## 9. Use the app for interview practice
- Case study: turn on **Practice mode**, read only the problem and clarifying questions, design for 35 minutes on paper, then reveal the follow-ups and compare.
- Daily: a 15-minute flashcard session (Due + new), then one lab related to your weakest module.
- Weekly: reset nothing; check **Progress** for modules under 30 % and read those next.

## 10. Host under a sub-path
Set `base` in `vite.config.ts` (e.g. `base: '/system-design/'`) and rebuild. Content URLs use `import.meta.env.BASE_URL`, so nothing else changes (the router already reads `BASE_URL` as its `basename`).
