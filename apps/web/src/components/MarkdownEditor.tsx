import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { TableKit } from '@tiptap/extension-table';
import {
  Bold,
  CheckSquare,
  Code,
  Code2,
  Eye,
  FileCode2,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Minus,
  Quote,
  Strikethrough,
  Table2,
} from 'lucide-react';
import {
  looksLikeMarkdown,
  markdownToTipTapHtml,
  tiptapJsonToMarkdown,
} from '../utils/markdownCodec';

interface MarkdownEditorProps {
  value: string;
  onChange: (nextMd: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  compact?: boolean;
  debounceMs?: number;
  onPasteFiles?: (files: File[]) => void;
  onDirtyChange?: (hasPendingSave: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  /** Optional ref that parent can call synchronously before closing drawer/switching items; returns latest flushed markdown */
  flushRef?: React.MutableRefObject<(() => string) | null>;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  placeholder = '输入内容，或直接粘贴 Markdown（标题、清单、表格、代码块将自动所见即所得呈现）...',
  minHeightClass = 'min-h-[140px]',
  compact = false,
  debounceMs = 650,
  onPasteFiles,
  onDirtyChange,
  onFocusChange,
  flushRef,
}) => {
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceDraft, setSourceDraft] = useState(value);
  const lastEmittedRef = useRef<string>(value);
  const pendingMdRef = useRef<string | null>(null);
  const dirtyFlagRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const isComposingRef = useRef(false);
  const isFocusedRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onPasteFilesRef = useRef(onPasteFiles);
  const onDirtyChangeRef = useRef(onDirtyChange);
  const onFocusChangeRef = useRef(onFocusChange);
  onChangeRef.current = onChange;
  onPasteFilesRef.current = onPasteFiles;
  onDirtyChangeRef.current = onDirtyChange;
  onFocusChangeRef.current = onFocusChange;

  const setPendingState = useCallback((pending: boolean) => {
    if (dirtyFlagRef.current !== pending) {
      dirtyFlagRef.current = pending;
      onDirtyChangeRef.current?.(pending);
    }
  }, []);

  const clearFlushTimer = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    clearFlushTimer();
    let mdToEmit = pendingMdRef.current;
    // If TipTap was updated recently and still waiting for serialization, serialize now
    if (mdToEmit === null && dirtyFlagRef.current && !sourceMode && editorRef.current) {
      mdToEmit = tiptapJsonToMarkdown(editorRef.current.getJSON());
    }
    pendingMdRef.current = null;
    setPendingState(false);
    if (mdToEmit !== null && mdToEmit !== lastEmittedRef.current) {
      lastEmittedRef.current = mdToEmit;
      onChangeRef.current(mdToEmit);
      return mdToEmit;
    }
    return lastEmittedRef.current;
  }, [clearFlushTimer, setPendingState, sourceMode]);

  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = flushPending;
    return () => {
      if (flushRef.current === flushPending) {
        flushRef.current = null;
      }
    };
  }, [flushPending, flushRef]);

  const scheduleWysiwygFlush = useCallback(() => {
    setPendingState(true);
    clearFlushTimer();
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      if (isComposingRef.current) return;
      const ed = editorRef.current;
      if (!ed) return;
      const md = tiptapJsonToMarkdown(ed.getJSON());
      pendingMdRef.current = null;
      setPendingState(false);
      if (md !== lastEmittedRef.current) {
        lastEmittedRef.current = md;
        onChangeRef.current(md);
      }
    }, debounceMs);
  }, [clearFlushTimer, debounceMs, setPendingState]);

  const scheduleSourceFlush = useCallback(
    (nextText: string) => {
      pendingMdRef.current = nextText;
      setPendingState(true);
      clearFlushTimer();
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        if (isComposingRef.current) return;
        const md = pendingMdRef.current;
        pendingMdRef.current = null;
        setPendingState(false);
        if (md !== null && md !== lastEmittedRef.current) {
          lastEmittedRef.current = md;
          onChangeRef.current(md);
        }
      }, debounceMs);
    },
    [clearFlushTimer, debounceMs, setPendingState],
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: {
          openOnClick: true,
          autolink: true,
          HTMLAttributes: {
            target: '_blank',
            rel: 'noreferrer noopener',
          },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({
        table: { resizable: false },
      }),
      Placeholder.configure({
        placeholder,
      }),
    ],
    content: markdownToTipTapHtml(value),
    editorProps: {
      attributes: {
        class: `veriday-md focus:outline-none ${minHeightClass} ${
          compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-3 text-sm'
        }`,
      },
      handleDOMEvents: {
        compositionstart: () => {
          isComposingRef.current = true;
          clearFlushTimer();
          return false;
        },
        compositionend: () => {
          isComposingRef.current = false;
          scheduleWysiwygFlush();
          return false;
        },
        focus: () => {
          isFocusedRef.current = true;
          onFocusChangeRef.current?.(true);
          return false;
        },
        blur: () => {
          isFocusedRef.current = false;
          isComposingRef.current = false;
          flushPending();
          onFocusChangeRef.current?.(false);
          return false;
        },
      },
      handlePaste: (view, event) => {
        const dt = event.clipboardData;
        if (!dt) return false;

        // 1. Keep Ctrl+V image / file attachment paste support intact
        const files = Array.from(dt.files ?? []);
        if (files.length > 0 && onPasteFilesRef.current) {
          event.preventDefault();
          onPasteFilesRef.current(files);
          return true;
        }

        // 2. Intercept pasted Markdown plain text and render immediately as WYSIWYG nodes
        const plain = dt.getData('text/plain');
        if (plain && looksLikeMarkdown(plain)) {
          event.preventDefault();
          const html = markdownToTipTapHtml(plain);
          if (html && editorRef.current) {
            editorRef.current.chain().focus().insertContent(html).run();
            return true;
          }
          // Fallback plain insert
          view.dispatch(view.state.tr.insertText(plain));
          return true;
        }
        return false;
      },
    },
    onUpdate: () => {
      // Do NOT serialize JSON->Markdown or invoke React/IndexedDB save on every single keystroke;
      // wait for a brief pause (and never during Chinese IME composition) so typing stays 60fps.
      if (isComposingRef.current) {
        setPendingState(true);
        return;
      }
      scheduleWysiwygFlush();
    },
  });

  const editorRef = useRef(editor);
  editorRef.current = editor;

  // Flush any buffered edits when the tab hides or before the editor unmounts (e.g. closing drawer)
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushPending();
      }
    };
    const onPageHide = () => flushPending();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      if (isFocusedRef.current) {
        isFocusedRef.current = false;
        onFocusChangeRef.current?.(false);
      }
      flushPending();
    };
  }, [flushPending]);

  // Sync external value changes ONLY when user is NOT actively typing/composing or holding unsaved local text
  useEffect(() => {
    if (value === lastEmittedRef.current) return;
    if (dirtyFlagRef.current || isComposingRef.current || isFocusedRef.current) return;
    lastEmittedRef.current = value;
    setSourceDraft(value);
    if (!sourceMode && editor) {
      editor.commands.setContent(markdownToTipTapHtml(value), { emitUpdate: false });
    }
  }, [editor, sourceMode, value]);

  const toggleSourceMode = () => {
    flushPending();
    if (sourceMode) {
      const nextMd = lastEmittedRef.current;
      if (editor) {
        editor.commands.setContent(markdownToTipTapHtml(nextMd), { emitUpdate: false });
      }
      setSourceMode(false);
    } else {
      const currentMd = editor ? tiptapJsonToMarkdown(editor.getJSON()) : lastEmittedRef.current;
      lastEmittedRef.current = currentMd;
      setSourceDraft(currentMd);
      setSourceMode(true);
    }
  };

  const toolBtn = (
    active: boolean,
    title: string,
    onClick: () => void,
    icon: React.ReactNode,
  ) => (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => {
        // Prevent stealing editor selection focus
        e.preventDefault();
        onClick();
      }}
      className={`rounded-lg p-1 transition ${
        active
          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
          : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
      }`}
    >
      {icon}
    </button>
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] focus-within:border-[var(--accent)] transition-colors">
      {/* Compact WYSIWYG Formatting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-[var(--border-warm)]/80 bg-[var(--bg-card)]/75 px-2 py-1">
        {!sourceMode && editor ? (
          <div className="flex flex-wrap items-center gap-0.5">
            {toolBtn(
              editor.isActive('heading', { level: 1 }),
              '一级标题 (# )',
              () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
              <Heading1 className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('heading', { level: 2 }),
              '二级标题 (## )',
              () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
              <Heading2 className="h-3.5 w-3.5" />,
            )}
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-warm)]" />
            {toolBtn(
              editor.isActive('bold'),
              '加粗 (Ctrl+B)',
              () => editor.chain().focus().toggleBold().run(),
              <Bold className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('italic'),
              '斜体 (Ctrl+I)',
              () => editor.chain().focus().toggleItalic().run(),
              <Italic className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('strike'),
              '删除线',
              () => editor.chain().focus().toggleStrike().run(),
              <Strikethrough className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('code'),
              '行内代码',
              () => editor.chain().focus().toggleCode().run(),
              <Code className="h-3.5 w-3.5" />,
            )}
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-warm)]" />
            {toolBtn(
              editor.isActive('bulletList'),
              '无序列表 (- )',
              () => editor.chain().focus().toggleBulletList().run(),
              <List className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('orderedList'),
              '有序列表 (1. )',
              () => editor.chain().focus().toggleOrderedList().run(),
              <ListOrdered className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('taskList'),
              '勾选清单 ([] )',
              () => editor.chain().focus().toggleTaskList().run(),
              <CheckSquare className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('blockquote'),
              '引用 (> )',
              () => editor.chain().focus().toggleBlockquote().run(),
              <Quote className="h-3.5 w-3.5" />,
            )}
            {toolBtn(
              editor.isActive('codeBlock'),
              '代码块 (```)',
              () => editor.chain().focus().toggleCodeBlock().run(),
              <Code2 className="h-3.5 w-3.5" />,
            )}
            {!compact && (
              <>
                {toolBtn(
                  editor.isActive('table'),
                  '插入 3×3 表格',
                  () =>
                    editor
                      .chain()
                      .focus()
                      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                      .run(),
                  <Table2 className="h-3.5 w-3.5" />,
                )}
                {toolBtn(
                  false,
                  '分割线 (---)',
                  () => editor.chain().focus().setHorizontalRule().run(),
                  <Minus className="h-3.5 w-3.5" />,
                )}
              </>
            )}
          </div>
        ) : (
          <span className="px-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
            Markdown 源码模式
          </span>
        )}

        <button
          type="button"
          onClick={toggleSourceMode}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] transition"
          title={sourceMode ? '切回所见即所得编辑' : '查看 / 编辑原始 Markdown 源码'}
        >
          {sourceMode ? (
            <>
              <Eye className="h-3 w-3" /> 所见即所得
            </>
          ) : (
            <>
              <FileCode2 className="h-3 w-3" /> 源码
            </>
          )}
        </button>
      </div>

      {/* Editor Body */}
      {sourceMode ? (
        <textarea
          rows={compact ? 4 : 7}
          value={sourceDraft}
          onFocus={() => {
            isFocusedRef.current = true;
            onFocusChangeRef.current?.(true);
          }}
          onBlur={() => {
            isFocusedRef.current = false;
            isComposingRef.current = false;
            flushPending();
            onFocusChangeRef.current?.(false);
          }}
          onCompositionStart={() => {
            isComposingRef.current = true;
            clearFlushTimer();
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            const next = e.currentTarget.value;
            setSourceDraft(next);
            scheduleSourceFlush(next);
          }}
          onChange={(e) => {
            const next = e.target.value;
            setSourceDraft(next);
            if (isComposingRef.current) {
              pendingMdRef.current = next;
              setPendingState(true);
              return;
            }
            scheduleSourceFlush(next);
          }}
          placeholder={placeholder}
          className={`w-full bg-transparent font-mono leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none ${
            compact ? 'p-3 text-xs' : 'p-3.5 text-[13px]'
          }`}
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  );
};
