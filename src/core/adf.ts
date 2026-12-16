/** Minimal Atlassian Document Format helpers (pure, no Forge imports). */

export interface AdfNode {
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  version?: number;
}

const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'tableRow', 'rule']);

/** Flatten ADF (or a plain string) to text, one line per block. */
export function adfToText(doc: unknown): string {
  if (doc == null) return '';
  if (typeof doc === 'string') return doc;
  const lines: string[] = [];
  let cur = '';
  const walk = (node: AdfNode): void => {
    if (node.type === 'text' && node.text) cur += node.text;
    else if (node.type === 'hardBreak') {
      lines.push(cur);
      cur = '';
    }
    for (const child of node.content ?? []) walk(child);
    if (BLOCKS.has(node.type)) {
      if (cur.length) lines.push(cur);
      cur = '';
    }
  };
  walk(doc as AdfNode);
  if (cur.length) lines.push(cur);
  return lines.join('\n');
}

/** Build an ADF document: one paragraph per line, "## " lines become headings. */
export function textToAdf(text: string): AdfNode {
  const content: AdfNode[] = text
    .split(/\r?\n/)
    .filter((l) => l.trim().length)
    .map((line) =>
      line.startsWith('## ')
        ? { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: line.slice(3) }] }
        : { type: 'paragraph', content: [{ type: 'text', text: line }] },
    );
  return { type: 'doc', version: 1, content };
}
