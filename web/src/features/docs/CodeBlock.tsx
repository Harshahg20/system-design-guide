import { useState, type ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import type { Element, RootContent } from 'hast';
import { Button } from '@/components/ui';
import s from './CodeBlock.module.css';

const textOf = (n: RootContent | Element): string => (n.type === 'text' ? n.value : 'children' in n ? (n.children as RootContent[]).map(textOf).join('') : '');

export function codeInfo(node: Element | undefined): { lang: string; text: string } {
  const code = node?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
  const cls = ((code?.properties?.className as string[] | undefined) ?? []).find((c) => c.startsWith('language-'));
  return { lang: cls ? cls.slice(9) : '', text: code ? textOf(code).replace(/\n$/, '') : '' };
}

export function CodeBlock({ lang, text, children }: { lang: string; text: string; children: ReactElement | ReactElement[] | undefined }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1600); } catch { /* clipboard unavailable */ }
  };
  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <span className={s.lang}>{lang || 'text'}</span>
        <Button variant="ghost" size="sm" onClick={copy} aria-label={ok ? 'Copied' : 'Copy code'}>
          {ok ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{ok ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className={s.pre} tabIndex={0}>{children}</pre>
    </div>
  );
}
