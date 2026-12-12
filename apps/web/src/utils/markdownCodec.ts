import type { JSONContent } from '@tiptap/core';
import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: true,
});

const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'STRONG',
  'B',
  'EM',
  'I',
  'DEL',
  'S',
  'U',
  'CODE',
  'PRE',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'LI',
  'A',
  'HR',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'INPUT',
  'LABEL',
  'SPAN',
  'DIV',
]);

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  );
}

function sanitizeNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return doc.createTextNode(node.textContent ?? '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    }
    return frag;
  }

  const out = doc.createElement(tag.toLowerCase());
  if (tag === 'A') {
    const href = el.getAttribute('href') ?? '';
    if (isSafeUrl(href)) {
      out.setAttribute('href', href);
      out.setAttribute('target', '_blank');
      out.setAttribute('rel', 'noreferrer noopener');
    }
  } else if (tag === 'CODE') {
    const cls = el.getAttribute('class') ?? '';
    const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(cls);
    if (langMatch) out.setAttribute('class', `language-${langMatch[1]}`);
  } else if (tag === 'INPUT') {
    if (el.getAttribute('type') === 'checkbox') {
      out.setAttribute('type', 'checkbox');
      if (el.hasAttribute('checked')) out.setAttribute('checked', 'checked');
      out.setAttribute('disabled', 'disabled');
    } else {
      return null;
    }
  } else if (tag === 'UL' || tag === 'LI') {
    const dataType = el.getAttribute('data-type');
    if (dataType === 'taskList' || dataType === 'taskItem') {
      out.setAttribute('data-type', dataType);
    }
    const dataChecked = el.getAttribute('data-checked');
    if (dataChecked === 'true' || dataChecked === 'false') {
      out.setAttribute('data-checked', dataChecked);
    }
  } else if (tag === 'TH' || tag === 'TD') {
    const colspan = el.getAttribute('colspan');
    const rowspan = el.getAttribute('rowspan');
    if (colspan && /^\d+$/.test(colspan)) out.setAttribute('colspan', colspan);
    if (rowspan && /^\d+$/.test(rowspan)) out.setAttribute('rowspan', rowspan);
  }

  for (const child of Array.from(el.childNodes)) {
    const cleanChild = sanitizeNode(child, doc);
    if (cleanChild) out.appendChild(cleanChild);
  }
  return out;
}

/**
 * Converts GFM checkbox <ul><li><input type="checkbox">...</li></ul> into TipTap's
 * native <ul data-type="taskList"><li data-type="taskItem" data-checked="true|false"> format.
 */
function upgradeGfmTaskLists(root: HTMLElement, doc: Document): void {
  const lists = Array.from(root.querySelectorAll('ul'));
  for (const ul of lists) {
    const directItems = Array.from(ul.children).filter(
      (c): c is HTMLLIElement => c.tagName.toUpperCase() === 'LI',
    );
    const hasTaskItem = directItems.some((li) => {
      const firstCheckbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
      return Boolean(firstCheckbox);
    });
    if (!hasTaskItem) continue;

    ul.setAttribute('data-type', 'taskList');
    for (const li of directItems) {
      const cb = li.querySelector(
        ':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]',
      ) as HTMLInputElement | null;
      if (!cb) continue;
      const checked = cb.hasAttribute('checked');
      cb.remove();
      // Trim leading single space left right after removed checkbox input
      const firstTextParent = li.firstElementChild?.tagName.toUpperCase() === 'P' ? li.firstElementChild : li;
      if (firstTextParent.firstChild?.nodeType === Node.TEXT_NODE) {
        firstTextParent.firstChild.textContent = (firstTextParent.firstChild.textContent ?? '').replace(/^\s+/, '');
      }
      // Ensure TipTap taskItem wraps direct text in <p>
      const hasParagraph = Array.from(li.children).some((c) => c.tagName.toUpperCase() === 'P');
      if (!hasParagraph) {
        const p = doc.createElement('p');
        const nestedLists: Element[] = [];
        for (const child of Array.from(li.childNodes)) {
          if (
            child.nodeType === Node.ELEMENT_NODE &&
            ['UL', 'OL'].includes((child as Element).tagName.toUpperCase())
          ) {
            nestedLists.push(child as Element);
          } else {
            p.appendChild(child);
          }
        }
        li.appendChild(p);
        for (const nl of nestedLists) li.appendChild(nl);
      }
      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', checked ? 'true' : 'false');
    }
  }
}

/**
 * Parses GFM Markdown into sanitized TipTap-compatible HTML.
 */
export function markdownToTipTapHtml(md: string): string {
  const trimmed = md ?? '';
  if (!trimmed.trim()) return '';
  const rawHtml = marked.parse(trimmed, { async: false }) as string;
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return rawHtml;
  }
  const parser = new DOMParser();
  const parsed = parser.parseFromString(rawHtml, 'text/html');
  const outDoc = document.implementation.createHTMLDocument('');
  const container = outDoc.createElement('div');
  for (const child of Array.from(parsed.body.childNodes)) {
    const clean = sanitizeNode(child, outDoc);
    if (clean) container.appendChild(clean);
  }
  upgradeGfmTaskLists(container, outDoc);
  return container.innerHTML;
}

/**
 * Heuristic check to detect whether pasted plain text contains Markdown syntax
 * so pasting Markdown immediately renders as rich WYSIWYG content.
 */
export function looksLikeMarkdown(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  const patterns: RegExp[] = [
    /^#{1,6}\s+\S/m, // Headings
    /^\s*[-*+]\s+\[[ xX]\]\s+/m, // Task checklists
    /^\s*[-*+]\s+\S/m, // Bullet list
    /^\s*\d+\.\s+\S/m, // Ordered list
    /^\s*>\s+\S/m, // Blockquote
    /^```/m, // Fenced code block
    /^\s*\|.+\|\s*\n\s*\|[\s:|-]+\|/m, // GFM table
    /^\s*([-*_])\1{2,}\s*$/m, // Horizontal rule
    /\*\*[^*\n]+\*\*/, // Bold
    /~~[^~\n]+~~/, // Strikethrough
    /`[^`\n]+`/, // Inline code
    /\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)/, // Markdown link
  ];
  return patterns.some((re) => re.test(s));
}

function serializeInlineNodes(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '\n';
      if (node.type !== 'text') return serializeInlineNodes(node.content);
      let text = node.text ?? '';
      const marks = node.marks ?? [];
      const hasCode = marks.some((m) => m.type === 'code');
      if (hasCode) {
        text = text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
      }
      for (const mark of marks) {
        if (mark.type === 'bold') text = `**${text}**`;
        else if (mark.type === 'italic') text = `*${text}*`;
        else if (mark.type === 'strike') text = `~~${text}~~`;
        else if (mark.type === 'link') {
          const href = String(mark.attrs?.href ?? '').trim();
          if (href) text = `[${text}](${href})`;
        }
      }
      return text;
    })
    .join('');
}

function serializeTable(node: JSONContent): string {
  const rows = node.content ?? [];
  if (rows.length === 0) return '';
  const matrix: string[][] = rows.map((row) =>
    (row.content ?? []).map((cell) => {
      const inner = (cell.content ?? [])
        .map((child) => serializeInlineNodes(child.content))
        .join(' ')
        .replace(/\n+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      return inner || ' ';
    }),
  );
  const colCount = Math.max(1, ...matrix.map((r) => r.length));
  const padRow = (r: string[]) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push(' ');
    return `| ${copy.join(' | ')} |`;
  };
  const header = padRow(matrix[0] ?? []);
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = matrix.slice(1).map(padRow);
  return [header, sep, ...body].join('\n');
}

function serializeBlocks(nodes: JSONContent[] | undefined, indent = ''): string {
  if (!nodes || nodes.length === 0) return '';
  const blocks: string[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const level = Math.max(1, Math.min(6, Number(node.attrs?.level ?? 1)));
        const text = serializeInlineNodes(node.content).trim();
        blocks.push(`${'#'.repeat(level)} ${text}`);
        break;
      }
      case 'paragraph': {
        const text = serializeInlineNodes(node.content);
        blocks.push(text);
        break;
      }
      case 'blockquote': {
        const inner = serializeBlocks(node.content).trim();
        const quoted = inner
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
        blocks.push(quoted);
        break;
      }
      case 'codeBlock': {
        const lang = String(node.attrs?.language ?? '').trim();
        const codeText = (node.content ?? []).map((n) => n.text ?? '').join('');
        blocks.push(`\`\`\`${lang}\n${codeText}\n\`\`\``);
        break;
      }
      case 'horizontalRule': {
        blocks.push('---');
        break;
      }
      case 'table': {
        const tbl = serializeTable(node);
        if (tbl) blocks.push(tbl);
        break;
      }
      case 'bulletList': {
        const lines = (node.content ?? []).map((li) => serializeListItem(li, `${indent}- `, `${indent}  `));
        blocks.push(lines.join('\n'));
        break;
      }
      case 'orderedList': {
        const start = Number(node.attrs?.start ?? 1);
        const lines = (node.content ?? []).map((li, idx) =>
          serializeListItem(li, `${indent}${start + idx}. `, `${indent}   `),
        );
        blocks.push(lines.join('\n'));
        break;
      }
      case 'taskList': {
        const lines = (node.content ?? []).map((li) => {
          const checked = Boolean(li.attrs?.checked);
          return serializeListItem(li, `${indent}- [${checked ? 'x' : ' '}] `, `${indent}  `);
        });
        blocks.push(lines.join('\n'));
        break;
      }
      default: {
        const fallback = serializeInlineNodes(node.content);
        if (fallback) blocks.push(fallback);
      }
    }
  }

  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

function serializeListItem(li: JSONContent, prefix: string, childIndent: string): string {
  const children = li.content ?? [];
  if (children.length === 0) return prefix.trimEnd();
  const parts: string[] = [];
  children.forEach((child, idx) => {
    if (child.type === 'paragraph') {
      const text = serializeInlineNodes(child.content);
      parts.push(idx === 0 ? `${prefix}${text}` : `${childIndent}${text}`);
    } else if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
      parts.push(serializeBlocks([child], childIndent));
    } else {
      const rendered = serializeBlocks([child], childIndent);
      parts.push(idx === 0 ? `${prefix}${rendered}` : rendered);
    }
  });
  return parts.join('\n');
}

/**
 * Serializes TipTap JSON document back to clean, standard GFM Markdown.
 */
export function tiptapJsonToMarkdown(doc: JSONContent): string {
  if (!doc || !doc.content) return '';
  // Empty editor contains a single empty paragraph
  if (
    doc.content.length === 1 &&
    doc.content[0].type === 'paragraph' &&
    (!doc.content[0].content || doc.content[0].content.length === 0)
  ) {
    return '';
  }
  return serializeBlocks(doc.content);
}
