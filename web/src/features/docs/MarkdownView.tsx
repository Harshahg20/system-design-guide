import { memo, useMemo, useState, Children, type ComponentProps, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';
import rehypeHighlight from 'rehype-highlight';
import { Link } from 'react-router-dom';
import { Eye, ExternalLink } from 'lucide-react';
import { resolveHref } from '@/lib/content';
import { Button } from '@/components/ui';
import { CodeBlock, codeInfo } from './CodeBlock';
import { Mermaid } from './Mermaid';
import { languages } from './hljs';
import { rehypeSections } from './rehypeSections';
import s from './MarkdownView.module.css';

const rehypePlugins = [
  rehypeSlug,
  [rehypeHighlight, { languages, detect: false, plainText: ['mermaid', 'text', 'txt', 'ascii'], aliases: { text: 'plaintext' } }],
  rehypeSections,
] as never;

function Heading({ level, id, children }: { level: 2 | 3 | 4; id?: string; children?: ReactNode }) {
  const Tag = `h${level}` as 'h2';
  return <Tag id={id}>{children}{id && <a className="anchor" href={`#${id}`} aria-label="Link to this section">#</a>}</Tag>;
}

function Section({ practice, ...props }: ComponentProps<'section'> & { practice: boolean; node?: unknown }) {
  const kind = (props as Record<string, unknown>)['data-kind'] as string | undefined;
  const [shown, setShown] = useState(false);
  const { node: _n, children, ...rest } = props as ComponentProps<'section'> & { node?: unknown };
  void _n;
  if (kind !== 'answer' || !practice || shown) return <section {...rest}>{children}</section>;
  const [head, ...body] = Children.toArray(children);
  return (
    <section {...rest}>
      {head}
      <div className={s.veilWrap}>
        <div className={s.blurred} aria-hidden>{body}</div>
        <div className={s.veil}>
          <p>Practice mode: answer out loud first, then check yourself.</p>
          <Button variant="primary" onClick={() => setShown(true)}><Eye size={16} aria-hidden />Reveal answers</Button>
        </div>
      </div>
    </section>
  );
}

interface Props { id: string; source: string; practice?: boolean }

export const MarkdownView = memo(function MarkdownView({ id, source, practice = false }: Props) {
  const components = useMemo<Components>(() => ({
    h2: ({ id: hid, children }) => <Heading level={2} id={hid}>{children}</Heading>,
    h3: ({ id: hid, children }) => <Heading level={3} id={hid}>{children}</Heading>,
    h4: ({ id: hid, children }) => <Heading level={4} id={hid}>{children}</Heading>,
    section: (p) => <Section {...(p as ComponentProps<'section'>)} practice={practice} />,
    table: ({ children }) => <div className="table-wrap" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>,
    a: ({ href = '', children }) => {
      if (href.startsWith('#')) return <a href={href}>{children}</a>;
      const r = resolveHref(id, href);
      if (r.external) return <a href={r.to} target="_blank" rel="noopener noreferrer">{children}<ExternalLink size={12} aria-hidden className={s.ext} /><span className="sr-only"> (opens in new tab)</span></a>;
      const [path, hash] = r.to.split('#');
      return <Link to={{ pathname: path, hash: hash ? `#${hash}` : '' }}>{children}</Link>;
    },
    pre: ({ node, children }) => {
      const { lang, text } = codeInfo(node as never);
      if (lang === 'mermaid') return <Mermaid chart={text} />;
      return <CodeBlock lang={lang} text={text}>{children as never}</CodeBlock>;
    },
  }), [id, practice]);

  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins} components={components}>{source}</ReactMarkdown>
    </div>
  );
});
