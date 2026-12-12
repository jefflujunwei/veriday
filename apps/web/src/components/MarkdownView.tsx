import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];
    if (raw.startsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-[var(--ink-primary)]">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[0.85em] font-mono"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('*')) {
      tokens.push(
        <em key={key++} className="italic">
          {raw.slice(1, -1)}
        </em>,
      );
    } else if (match[2] && match[3]) {
      tokens.push(
        <a
          key={key++}
          href={match[3]}
          target="_blank"
          rel="noreferrer"
          className="underline decoration-[var(--accent)] underline-offset-2 text-[var(--accent)]"
        >
          {match[2]}
        </a>,
      );
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export const MarkdownView: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  if (!content.trim()) {
    return (
      <p className={`text-sm italic text-[var(--ink-muted)] ${className}`}>
        暂无备注，点击编辑记录进展、要点或交办明细...
      </p>
    );
  }

  const lines = content.split('\n');
  return (
    <div className={`space-y-1.5 text-sm leading-relaxed text-[var(--ink-secondary)] ${className}`}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1.5" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="pt-1 text-sm font-semibold text-[var(--ink-primary)]">
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="pt-1 text-base font-semibold text-[var(--ink-primary)]">
              {renderInline(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="pt-1 text-lg font-semibold text-[var(--ink-primary)]">
              {renderInline(trimmed.slice(2))}
            </h2>
          );
        }
        if (trimmed.startsWith('> ')) {
          const isConflict = trimmed.includes('冲突保留版本');
          return (
            <blockquote
              key={idx}
              className={`border-l-2 pl-3 py-0.5 text-xs rounded-r-md ${
                isConflict
                  ? 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-strong)] text-[var(--ink-secondary)]'
              }`}
            >
              {renderInline(trimmed.slice(2))}
            </blockquote>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)] opacity-75" />
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
};
