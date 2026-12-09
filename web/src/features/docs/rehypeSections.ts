import type { Element, Root, RootContent } from 'hast';

const ANSWER = /(worked answers?|model answers?|follow-?ups?|interview q(&|and)a|level calibration|solutions?)/i;

const textOf = (n: RootContent): string => (n.type === 'text' ? n.value : n.type === 'element' ? n.children.map(textOf).join('') : '');

/** Groups top-level nodes into <section> blocks, one per H2, tagged so the UI can veil "answer" sections in practice mode. */
export function rehypeSections() {
  return (tree: Root) => {
    const out: RootContent[] = [];
    let cur: Element | null = null;
    const open = (heading: string, kind: string): Element => ({
      type: 'element', tagName: 'section',
      properties: { className: ['doc-section'], dataKind: kind, dataHeading: heading },
      children: [],
    });
    for (const node of tree.children) {
      if (node.type === 'element' && node.tagName === 'h2') {
        const heading = textOf(node);
        cur = open(heading, ANSWER.test(heading) ? 'answer' : 'content');
        out.push(cur);
        cur.children.push(node);
      } else if (cur) {
        if (node.type !== 'doctype') cur.children.push(node);
      } else if (node.type === 'element') {
        cur = open('', 'intro');
        out.push(cur);
        cur.children.push(node);
      } else {
        out.push(node);
      }
    }
    tree.children = out;
  };
}
