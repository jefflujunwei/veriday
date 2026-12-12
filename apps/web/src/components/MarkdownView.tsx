import React, { useMemo } from 'react';
import { markdownToTipTapHtml } from '../utils/markdownCodec';

export const MarkdownView: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  const html = useMemo(() => markdownToTipTapHtml(content), [content]);

  if (!content.trim()) {
    return (
      <p className={`text-sm italic text-[var(--ink-muted)] ${className}`}>
        暂无备注，点击编辑记录进展、要点或交办明细...
      </p>
    );
  }

  return (
    <div
      className={`veriday-md text-sm ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
