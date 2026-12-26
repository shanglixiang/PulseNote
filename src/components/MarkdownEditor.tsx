import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Columns2, Edit3, Eye, Heading2, ListTodo, Bold, Quote } from 'lucide-react';

interface MarkdownEditorProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  minHeight?: number;
  defaultMode?: 'edit' | 'split' | 'preview';
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('[') && match[2]) {
      const label = token.slice(1, token.indexOf(']('));
      const href = match[2];
      parts.push(
        <a
          key={key++}
          href={href}
          className="md-link"
          onClick={(e) => {
            e.preventDefault();
            void window.pulseNote?.openExternal(href);
          }}
        >
          {label}
        </a>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(<del key={key++}>{token.slice(2, -2)}</del>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

export const MarkdownPreview: React.FC<{ content: string; full?: boolean }> = ({
  content,
  full = true
}) => {
  const blocks = useMemo(() => {
    const lines = content.split(/\r?\n/);
    const out: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const raw = lines[i];
      const line = raw.trimEnd();
      const trimmed = line.trim();

      // Fenced code blocks (``` or ~~~)
      const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
      if (fenceMatch) {
        const fenceChar = fenceMatch[1][0];
        const fenceLen = fenceMatch[1].length;
        const lang = fenceMatch[2].trim();
        const codeLines: string[] = [];
        const startIdx = i;
        i += 1;
        while (i < lines.length) {
          const t = lines[i].trim();
          if (
            t.startsWith(fenceChar.repeat(fenceLen)) &&
            t.replace(new RegExp(`^${fenceChar}+`), '').trim() === ''
          ) {
            i += 1;
            break;
          }
          codeLines.push(lines[i]);
          i += 1;
        }
        out.push(
          <pre key={`code-${startIdx}`} className="md-code-block">
            {lang && <div className="md-code-lang">{lang}</div>}
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        continue;
      }

      if (!trimmed) {
        out.push(<div key={i} style={{ height: 8 }} />);
        i += 1;
        continue;
      }

      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        out.push(<hr key={i} className="md-hr" />);
        i += 1;
        continue;
      }

      if (line.startsWith('#### ')) {
        out.push(<h4 key={i}>{renderInlineMarkdown(line.slice(5))}</h4>);
        i += 1;
        continue;
      }
      if (line.startsWith('### ')) {
        out.push(<h3 key={i}>{renderInlineMarkdown(line.slice(4))}</h3>);
        i += 1;
        continue;
      }
      if (line.startsWith('## ')) {
        out.push(<h2 key={i}>{renderInlineMarkdown(line.slice(3))}</h2>);
        i += 1;
        continue;
      }
      if (line.startsWith('# ')) {
        out.push(<h1 key={i}>{renderInlineMarkdown(line.slice(2))}</h1>);
        i += 1;
        continue;
      }
      if (line.startsWith('> ')) {
        out.push(<blockquote key={i}>{renderInlineMarkdown(line.slice(2))}</blockquote>);
        i += 1;
        continue;
      }

      const checkMatch = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
      if (checkMatch) {
        const done = checkMatch[2].trim().length > 0;
        const indent = Math.min(24, checkMatch[1].length * 8);
        out.push(
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 7,
              marginLeft: indent,
              marginBottom: 4,
              color: done ? 'var(--text-muted)' : 'var(--text-primary)',
              textDecoration: done ? 'line-through' : 'none'
            }}
          >
            <span
              style={{
                width: 14,
                height: 14,
                marginTop: 4,
                borderRadius: 4,
                border: `1.5px solid ${done ? '#10b981' : 'var(--border-strong)'}`,
                background: done ? '#10b981' : 'transparent',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: 10
              }}
            >
              {done ? '✓' : ''}
            </span>
            <span>{renderInlineMarkdown(checkMatch[3])}</span>
          </div>
        );
        i += 1;
        continue;
      }

      const orderedMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
      if (orderedMatch) {
        const indent = Math.min(24, orderedMatch[1].length * 8);
        out.push(
          <div key={i} style={{ display: 'flex', gap: 7, marginLeft: indent, marginBottom: 3 }}>
            <span style={{ color: 'var(--accent)', fontWeight: 600, minWidth: 16 }}>
              {orderedMatch[2]}.
            </span>
            <span>{renderInlineMarkdown(orderedMatch[3])}</span>
          </div>
        );
        i += 1;
        continue;
      }

      const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      if (bulletMatch) {
        const indent = Math.min(24, bulletMatch[1].length * 8);
        out.push(
          <div key={i} style={{ display: 'flex', gap: 7, marginLeft: indent, marginBottom: 3 }}>
            <span style={{ color: 'var(--accent)' }}>•</span>
            <span>{renderInlineMarkdown(bulletMatch[2])}</span>
          </div>
        );
        i += 1;
        continue;
      }

      out.push(
        <p key={i} style={{ margin: '3px 0' }}>
          {renderInlineMarkdown(line)}
        </p>
      );
      i += 1;
    }

    return out;
  }, [content]);

  return (
    <div className={`md-preview${full ? ' full' : ''}`}>
      {content.trim() ? blocks : <span style={{ color: 'var(--text-muted)' }}>暂无内容...</span>}
    </div>
  );
};

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  placeholder = '支持 Markdown 语法：# 标题、- [ ] 待办、**加粗**、> 引用...',
  minHeight = 280,
  defaultMode = 'split'
}) => {
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>(defaultMode);
  const [copied, setCopied] = useState(false);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  const insertSnippet = (before: string, after = '') => {
    const el = taRef.current;
    if (!el) {
      onChange(value + before + after);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end);
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + selected.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = value.slice(0, start) + '  ' + value.slice(end);
      onChange(next);
      requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start !== end) return;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const currentLine = value.slice(lineStart, start);

      const taskMatch = /^(\s*[-*+]\s+\[[ xX]\]\s+)(.*)$/.exec(currentLine);
      const bulletMatch = !taskMatch ? /^(\s*[-*+]\s+)(.*)$/.exec(currentLine) : null;
      const orderedMatch =
        !taskMatch && !bulletMatch ? /^(\s*)(\d+)\.\s+(.*)$/.exec(currentLine) : null;

      if (taskMatch || bulletMatch || orderedMatch) {
        e.preventDefault();
        const body = taskMatch ? taskMatch[2] : bulletMatch ? bulletMatch[2] : orderedMatch![3];
        if (!body.trim()) {
          const next = value.slice(0, lineStart) + value.slice(end);
          onChange(next);
          requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
          return;
        }
        const continuation = taskMatch
          ? `\n${taskMatch[1].replace(/\[[xX]\]/, '[ ]')}`
          : bulletMatch
          ? `\n${bulletMatch[1]}`
          : `\n${orderedMatch![1]}${Number(orderedMatch![2]) + 1}. `;
        const next = value.slice(0, start) + continuation + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          const pos = start + continuation.length;
          el.setSelectionRange(pos, pos);
        });
      }
    }
  };

  return (
    <div className="md-editor" style={{ minHeight }}>
      <div className="md-toolbar">
        <div className="md-toolbar-group">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            title="二级标题"
            onClick={() => insertSnippet('\n## ')}
          >
            <Heading2 size={13} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            title="任务清单"
            onClick={() => insertSnippet('\n- [ ] ')}
          >
            <ListTodo size={13} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            title="加粗"
            onClick={() => insertSnippet('**', '**')}
          >
            <Bold size={13} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            title="引用"
            onClick={() => insertSnippet('\n> ')}
          >
            <Quote size={13} />
          </button>
        </div>

        <div className="md-toolbar-group">
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn${mode === 'edit' ? ' active' : ''}`}
              onClick={() => setMode('edit')}
              style={{ padding: '0 8px' }}
            >
              <Edit3 size={12} style={{ marginRight: 4, verticalAlign: -1 }} /> 编辑
            </button>
            <button
              type="button"
              className={`segmented-btn${mode === 'split' ? ' active' : ''}`}
              onClick={() => setMode('split')}
              style={{ padding: '0 8px' }}
            >
              <Columns2 size={12} style={{ marginRight: 4, verticalAlign: -1 }} /> 分屏
            </button>
            <button
              type="button"
              className={`segmented-btn${mode === 'preview' ? ' active' : ''}`}
              onClick={() => setMode('preview')}
              style={{ padding: '0 8px' }}
            >
              <Eye size={12} style={{ marginRight: 4, verticalAlign: -1 }} /> 预览
            </button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleCopy}>
            {copied ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
            {copied ? '已复制' : '复制'}
          </button>
        </div>
      </div>

      <div className={`md-body${mode === 'split' ? ' split' : ''}`}>
        {mode !== 'preview' && (
          <textarea
            ref={taRef}
            className="md-textarea"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
          />
        )}
        {mode !== 'edit' && <MarkdownPreview content={value} full={mode === 'preview'} />}
      </div>
    </div>
  );
};
