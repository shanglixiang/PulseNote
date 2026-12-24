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
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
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
    return lines.map((raw, idx) => {
      const line = raw.trimEnd();
      if (!line.trim()) return <div key={idx} style={{ height: 8 }} />;
      if (line.startsWith('### ')) return <h3 key={idx}>{renderInlineMarkdown(line.slice(4))}</h3>;
      if (line.startsWith('## ')) return <h2 key={idx}>{renderInlineMarkdown(line.slice(3))}</h2>;
      if (line.startsWith('# ')) return <h1 key={idx}>{renderInlineMarkdown(line.slice(2))}</h1>;
      if (line.startsWith('> ')) {
        return <blockquote key={idx}>{renderInlineMarkdown(line.slice(2))}</blockquote>;
      }
      const checkMatch = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
      if (checkMatch) {
        const done = checkMatch[2].trim().length > 0;
        const indent = Math.min(24, checkMatch[1].length * 8);
        return (
          <div
            key={idx}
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
      }
      const bulletMatch = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      if (bulletMatch) {
        const indent = Math.min(24, bulletMatch[1].length * 8);
        return (
          <div key={idx} style={{ display: 'flex', gap: 7, marginLeft: indent, marginBottom: 3 }}>
            <span style={{ color: 'var(--accent)' }}>•</span>
            <span>{renderInlineMarkdown(bulletMatch[2])}</span>
          </div>
        );
      }
      return (
        <p key={idx} style={{ margin: '3px 0' }}>
          {renderInlineMarkdown(line)}
        </p>
      );
    });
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
            placeholder={placeholder}
          />
        )}
        {mode !== 'edit' && <MarkdownPreview content={value} full={mode === 'preview'} />}
      </div>
    </div>
  );
};
