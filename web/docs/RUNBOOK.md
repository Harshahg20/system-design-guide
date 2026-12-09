# Runbook

Operational guide for building, shipping and troubleshooting System Design Studio. It is a static single-page app: no server, database or secrets.

## Requirements
Node 18+ (tested on 24), npm. macOS with Homebrew: `export PATH=/opt/homebrew/bin:$PATH`.

## Routine commands
| Task | Command |
|---|---|
| Install | `npm install` |
| Dev server (regenerates content first) | `npm run dev` → http://localhost:5173 |
| Regenerate content only | `npm run build:content` |
| Validate palettes / contrast | `npm run verify:contrast` |
| Typecheck | `npm run typecheck` |
| Production build | `npm run build` → `dist/` |
| Serve the build locally | `npm run preview` → http://localhost:4173 |

## Build pipeline
`build-palettes.mjs` (validates colours, writes `generated-palettes.css`, `module-hues.json`) → `build-content.mjs` (scans `../HLD`, `../LLD`, `../interview-prep`; writes `src/generated/{manifest,search,flashcards}.json` and copies Markdown to `public/content/`) → `tsc --noEmit` → `vite build`.
Generated files are never edited by hand and can be rebuilt any time.

## Deploy
The output is plain static files in `dist/`.

1. `npm run build`
2. Upload `dist/` to any static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages, S3 + CDN, nginx).
3. **SPA fallback is required**: unknown paths must serve `index.html` (routes like `/doc/...` are client-side).
   - Netlify: `public/_redirects` (already included) containing `/* /index.html 200`
   - nginx: `try_files $uri /index.html;`
   - GitHub Pages: copy `index.html` to `404.html`
4. Sub-path hosting: set `base` in `vite.config.ts` (the router picks it up automatically).
5. Caching: `assets/*` are content-hashed, so cache them for a year. Do not long-cache `index.html`, `content/*` or `search.json`.

## Release checklist
- [ ] `npm run verify:contrast` passes
- [ ] `npm run build` passes (typecheck + build)
- [ ] `npm run preview`: open Home, a case study (diagram renders), a lab, Flashcards, Progress; toggle dark mode; press `⌘K` and search
- [ ] Browser console shows no errors
- [ ] Narrow window (about 390 px): top bar, menu drawer, document readable

## Troubleshooting
| Symptom | Cause / fix |
|---|---|
| `command not found: node` | `export PATH=/opt/homebrew/bin:$PATH` |
| `tsc`: cannot find `*.module.css` or `import.meta.env` | `src/vite-env.d.ts` missing (`/// <reference types="vite/client" />`) |
| `build:content` fails or palette validator errors | Read the message: it names the failing colour pair or file. Fix `palettes.json` or the offending Markdown |
| New doc missing from sidebar | Content not regenerated: `npm run build:content`; check the file name starts with `NN-` and has a `# Title` |
| Link in a doc goes to Not found | Target path or `.md` name is wrong; links resolve relative to the current file |
| Page blank after deploy, deep link 404s | SPA fallback missing (see Deploy step 3) |
| Docs load but 404 on `content/...` | Wrong `base`, or `public/content` was not generated before build |
| Mermaid shows "Could not render diagram" | Invalid Mermaid syntax; a `;` inside sequence-diagram message text is a common culprit (use `,`) |
| Search returns nothing / slow first open | `search.json` (~3 MB) failed to load or is still loading; check the network tab |
| Dark mode flashes on load | The inline theme script in `index.html` was removed or edited |
| Stale progress or odd flashcard state | Clear it: Progress → Reset everything, or remove `sds:*` keys in browser storage |
| `vite preview` connection refused | `npm run build` deletes `dist/`; restart the preview after each build |
| Port in use | `npm run dev -- --port 5180` |

## Data and privacy
All user state (read marks, bookmarks, practice toggle, flashcard boxes, theme) lives in `localStorage` under the `sds:` prefix. Nothing leaves the browser. Backing up = nothing to do; migrating = not supported (per-browser).

## Rollback
Redeploy the previous `dist/` (keep a copy per release, or use git tags). There is no data migration to undo.

## Ownership map
| Area | Where |
|---|---|
| Content source | `../HLD`, `../LLD`, `../interview-prep` |
| Colours | `src/design/palettes.json` |
| Design tokens | `src/styles/tokens.css` |
| Shell, nav, search | `src/app/` |
| Reader | `src/features/docs/` |
| Labs | `src/features/labs/<id>/` |
| Flashcards logic | `src/lib/flashcards.ts` |
