#!/usr/bin/env node
/**
 * Content pipeline: reads the guidebook Markdown (parent folder) and emits
 *   public/content/**.md            raw docs fetched lazily by the app
 *   src/generated/manifest.json     tracks → modules → docs (+ headings, read time, kind, difficulty, summary)
 *   src/generated/search.json       section-level search records
 *   src/generated/flashcards.json   cards parsed from interview-prep/rapid-fire-qa
 * The Markdown stays the single source of truth; the UI never duplicates content.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import GithubSlugger from 'github-slugger';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(webRoot, '..');
const OUT_CONTENT = path.join(webRoot, 'public/content');
const OUT_GEN = path.join(webRoot, 'src/generated');

const TRACKS = [
  { id: 'HLD', title: 'High-Level Design', tagline: 'Architecture, scale and distributed systems', root: 'HLD' },
  { id: 'LLD', title: 'Low-Level Design', tagline: 'OOP, patterns and runnable code', root: 'LLD' },
  { id: 'interview-prep', title: 'Interview Prep', tagline: 'Frameworks, question banks, mocks and plans', root: 'interview-prep' },
];

/** Curated module names + one-line descriptions (folder → meta). */
const MODULES = {
  'HLD/01-foundations': ['Foundations', 'Scalability, latency vs throughput, estimation, and how to approach any design.'],
  'HLD/02-cap-consistency-availability': ['CAP, Consistency & Availability', 'CAP/PACELC, consistency models, fail-over and the maths of nines.'],
  'HLD/03-networking-dns-cdn': ['Networking, DNS & CDN', 'DNS, CDNs, HTTP/TCP/UDP, REST vs gRPC vs GraphQL, real-time channels.'],
  'HLD/04-load-balancing-and-app-layer': ['Load Balancing & App Layer', 'L4/L7 balancers, algorithms, stateless scaling, microservices, gateways.'],
  'HLD/05-databases': ['Databases', 'SQL vs NoSQL, replication, sharding, tuning, isolation and transactions.'],
  'HLD/06-caching': ['Caching', 'Cache layers, strategies, eviction, stampedes and Redis.'],
  'HLD/07-asynchronism': ['Asynchronism', 'Queues, back pressure, idempotency, Kafka and pub/sub.'],
  'HLD/08-performance-antipatterns': ['Performance Antipatterns', 'The ten classic performance bugs and how to fix them.'],
  'HLD/09-monitoring': ['Monitoring', 'Health, performance, security and usage monitoring; SLOs and alerts.'],
  'HLD/10-cloud-design-patterns': ['Cloud Design Patterns', 'About thirty named patterns across design, data and messaging.'],
  'HLD/11-reliability-resiliency-security': ['Reliability & Security', 'Circuit breakers, bulkheads, retries, DR, identity and access.'],
  'HLD/12-distributed-systems-advanced': ['Advanced Distributed Systems', 'Raft, sagas, clocks, Bloom filters, locks, gossip and CRDTs.'],
  'HLD/13-case-studies': ['Case Studies', 'Thirty-seven end-to-end designs from URL shortener to stock exchange.'],
  'LLD/01-foundations': ['LLD Foundations', 'Interview framework, OOP, relationships, SOLID, UML, API design.'],
  'LLD/02-creational-patterns': ['Creational Patterns', 'Singleton, factories, builder, prototype, pools and DI.'],
  'LLD/03-structural-patterns': ['Structural Patterns', 'Adapter, bridge, composite, decorator, facade, flyweight, proxy.'],
  'LLD/04-behavioral-patterns': ['Behavioral Patterns', 'Strategy, observer, state, command and the rest of the GoF set.'],
  'LLD/05-concurrency': ['Concurrency', 'Locks, semaphores, patterns and classic multithreading problems.'],
  'LLD/06-lld-problems': ['LLD Problems', 'Thirty-six runnable designs, from parking lot to job scheduler.'],
  'LLD/07-topic-mapping': ['Topic Mapping', 'Roadmap → LLD map, HLD → LLD bridge, pattern × problem matrix.'],
  'interview-prep/rapid-fire-qa': ['Rapid-Fire Q&A', 'Five hundred flashcard-style questions across every module.'],
};

const slugger = new GithubSlugger();
const words = (s) => (s.match(/\S+/g) || []).length;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'web' || e.name === '_meta' ? [] : walk(p);
    return e.name.endsWith('.md') ? [p] : [];
  });
}

const stripMd = (s) =>
  s.replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_>#|~]/g, ' ')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

function classify(id) {
  const base = path.basename(id);
  if (base === 'README') return 'readme';
  if (id.startsWith('HLD/13-case-studies/')) return 'case-study';
  if (id.startsWith('LLD/06-lld-problems/')) return 'lld-problem';
  if (/^LLD\/0[234]-/.test(id)) return 'pattern';
  if (id.startsWith('interview-prep/rapid-fire-qa/')) return 'qa';
  if (id.startsWith('interview-prep/')) return 'guide';
  return 'concept';
}

function parseDoc(abs) {
  const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
  const id = rel.replace(/\.md$/, '');
  const raw = fs.readFileSync(abs, 'utf8');
  const lines = raw.split('\n');
  let inFence = false;
  const headings = [];
  const sl = new GithubSlugger();
  let title = id;
  for (const l of lines) {
    if (/^```/.test(l)) inFence = !inFence;
    if (inFence) continue;
    const m = /^(#{1,3})\s+(.*)$/.exec(l);
    if (m) {
      const text = m[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').trim();
      const slug = sl.slug(text);
      if (m[1].length === 1 && title === id) title = text;
      else if (m[1].length > 1) headings.push({ depth: m[1].length, text, slug });
    }
  }
  const metaLine = lines.find((l) => /^>\s*\*\*(Difficulty|Level|Roadmap)/.test(l)) || '';
  const diffRaw = /\*\*Difficulty:\*\*\s*([A-Za-z–-]+)/.exec(metaLine)?.[1] || /\*\*Level:\*\*\s*([A-Za-z]+)/.exec(metaLine)?.[1] || '';
  const d = diffRaw.toLowerCase();
  const difficulty = d.startsWith('easy') || d.startsWith('begin') ? 'easy' : d.startsWith('hard') || d.startsWith('adv') ? 'hard' : d.startsWith('med') || d.startsWith('inter') ? 'medium' : null;
  const reportedAt = /Frequently reported at:\*?\*?\s*([^·(]+)/i.exec(metaLine)?.[1]?.trim() || null;

  // summary: first plain paragraph after H1, clipped on a word/sentence boundary
  const clip = (s) => { if (s.length <= 200) return s; const cut = s.slice(0, 200); const sent = cut.lastIndexOf('. '); return sent > 90 ? cut.slice(0, sent + 1) : cut.slice(0, cut.lastIndexOf(' ')).replace(/[,:;(\s]+$/, '') + '…'; };
  let summary = '';
  inFence = false;
  let seenH1 = false;
  const buf = [];
  for (const l of lines) {
    if (/^```/.test(l)) inFence = !inFence;
    if (inFence) continue;
    if (/^#\s/.test(l)) { seenH1 = true; continue; }
    if (!seenH1) continue;
    if (/^(#{2,}|>|\||-|\*|\d+\.|---|\s*$)/.test(l)) { if (buf.length) break; else continue; }
    buf.push(l);
  }
  summary = clip(stripMd(buf.join(' ')));
  if (!summary) {
    const tl = /##\s*1\.?\s*TL;DR[\s\S]*?\n\s*[-*]\s+(.*)/.exec(raw);
    if (tl) summary = clip(stripMd(tl[1]));
  }
  const order = Number(/^(\d+)-/.exec(path.basename(id))?.[1] ?? (path.basename(id) === 'README' ? 0 : 999));
  const w = words(stripMd(raw)) + words((raw.match(/```[\s\S]*?```/g) || []).join(' ')) * 0.5;
  return { id, abs, rel, raw, title, headings, difficulty, reportedAt, summary, order, kind: classify(id), words: Math.round(w), minutes: Math.max(1, Math.round(w / 210)) };
}

function main() {
  fs.rmSync(OUT_CONTENT, { recursive: true, force: true });
  fs.mkdirSync(OUT_CONTENT, { recursive: true });
  fs.mkdirSync(OUT_GEN, { recursive: true });

  const files = [
    path.join(repoRoot, 'README.md'),
    path.join(repoRoot, 'ROADMAP_COVERAGE.md'),
    ...TRACKS.flatMap((t) => walk(path.join(repoRoot, t.root))),
  ];
  const docs = files.filter((f) => fs.existsSync(f)).map(parseDoc);

  // copy raw markdown
  for (const d of docs) {
    const dest = path.join(OUT_CONTENT, d.id + '.md');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, d.raw);
  }

  // modules
  const modules = {};
  for (const d of docs) {
    const parts = d.id.split('/');
    if (parts.length < 3) continue;
    const modId = parts.slice(0, parts.length - 1).join('/');
    const meta = MODULES[modId];
    if (!meta) continue;
    modules[modId] ??= { id: modId, track: parts[0], number: Number(/^(\d+)-/.exec(parts[parts.length - 2])?.[1] ?? 0), title: meta[0], description: meta[1], docs: [] };
    if (d.kind !== 'readme') modules[modId].docs.push(d.id);
  }
  for (const m of Object.values(modules)) {
    m.docs.sort((a, b) => docs.find((x) => x.id === a).order - docs.find((x) => x.id === b).order);
    m.readme = docs.some((x) => x.id === m.id + '/README') ? m.id + '/README' : null;
    m.minutes = m.docs.reduce((s, id) => s + docs.find((x) => x.id === id).minutes, 0);
  }

  const manifestDocs = {};
  for (const d of docs) {
    const parts = d.id.split('/');
    const modId = parts.length >= 3 ? parts.slice(0, -1).join('/') : null;
    manifestDocs[d.id] = {
      id: d.id, title: d.title, kind: d.kind, track: parts.length > 1 ? parts[0] : null,
      module: modId && modules[modId] ? modId : null, order: d.order, minutes: d.minutes, words: d.words,
      difficulty: d.difficulty, reportedAt: d.reportedAt, summary: d.summary,
      headings: d.headings.filter((h) => h.depth === 2),
    };
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    tracks: TRACKS.map((t) => ({
      id: t.id, title: t.title, tagline: t.tagline,
      modules: Object.values(modules).filter((m) => m.track === t.id).sort((a, b) => a.id.localeCompare(b.id)).map((m) => m.id),
    })),
    modules,
    docs: manifestDocs,
  };
  fs.writeFileSync(path.join(OUT_GEN, 'manifest.json'), JSON.stringify(manifest));

  // search records (section level)
  const search = [];
  for (const d of docs) {
    const lines = d.raw.split('\n');
    let inFence = false, cur = { heading: '', slug: '', text: [] };
    const sl = new GithubSlugger();
    const flush = () => {
      const text = stripMd(cur.text.join(' ')).slice(0, 700);
      if (text.length > 20 || cur.heading) search.push({ id: `${d.id}#${cur.slug}`, doc: d.id, title: d.title, heading: cur.heading, text });
    };
    for (const l of lines) {
      if (/^```/.test(l)) inFence = !inFence;
      const m = !inFence && /^(#{1,3})\s+(.*)$/.exec(l);
      if (m) {
        const slug = sl.slug(m[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').trim());
        if (m[1].length === 1) continue;
        flush();
        cur = { heading: m[2].replace(/[`*_]/g, '').trim(), slug, text: [] };
      } else cur.text.push(l);
    }
    flush();
  }
  fs.writeFileSync(path.join(OUT_GEN, 'search.json'), JSON.stringify(search));

  // flashcards
  const cards = [];
  for (const d of docs.filter((x) => x.kind === 'qa')) {
    const lines = d.raw.split('\n');
    let section = '', cur = null, inFence = false;
    const push = () => {
      if (!cur) return;
      let a = cur.a.join('\n').trim();
      let deep = null;
      a = a.replace(/^Deep-dive:\s*\[[^\]]*\]\(([^)]+)\)\s*$/gm, (_, href) => { deep = href; return ''; }).trim();
      if (deep) {
        const abs = path.normalize(path.join(path.dirname(d.rel), deep.split('#')[0]));
        deep = abs.split(path.sep).join('/').replace(/\.md$/, '');
      }
      cards.push({ id: `${d.id}#Q${cur.n}`, doc: d.id, section, level: cur.level, q: cur.q, a, deep });
      cur = null;
    };
    for (const l of lines) {
      if (/^```/.test(l)) inFence = !inFence;
      const h2 = !inFence && /^##\s+(.*)$/.exec(l);
      const q = !inFence && /^\*\*Q(\d+)\.\s*(🟢|🟡|🔴)\s*(.+?)\*\*\s*$/.exec(l);
      if (h2) { push(); section = h2[1].replace(/^\d+\.\s*/, '').trim(); }
      else if (q) { push(); cur = { n: Number(q[1]), level: q[2] === '🟢' ? 1 : q[2] === '🟡' ? 2 : 3, q: q[3], a: [] }; }
      else if (cur && !/^---\s*$/.test(l)) cur.a.push(l);
    }
    push();
  }
  fs.writeFileSync(path.join(OUT_GEN, 'flashcards.json'), JSON.stringify(cards));

  const sz = (f) => (fs.statSync(f).size / 1024).toFixed(0) + ' KB';
  console.log(`✔ content: ${docs.length} docs, ${Object.keys(modules).length} modules, ${search.length} search records, ${cards.length} flashcards`);
  console.log(`  manifest ${sz(path.join(OUT_GEN, 'manifest.json'))} · search ${sz(path.join(OUT_GEN, 'search.json'))} · flashcards ${sz(path.join(OUT_GEN, 'flashcards.json'))}`);
}

main();
