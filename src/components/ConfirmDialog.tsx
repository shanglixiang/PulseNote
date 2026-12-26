import React, { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmDialogOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmDialogProps {
  options: ConfirmDialogOptions | null;
  onResolve: (confirmed: boolean) => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ options, onResolve }) => {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!options) return;
    cancelBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onResolve(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [options, onResolve]);

  if (!options) return null;

  const isDanger = options.danger ?? true;

  return (
    <div
      className="confirm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => onResolve(false)}
    >
      <div className="confirm-window" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-header">
          <div className="confirm-title-row">
            <span className={`confirm-icon-wrap${isDanger ? ' danger' : ''}`}>
              <AlertTriangle size={17} />
            </span>
            <strong id="confirm-dialog-title" className="confirm-title">
              {options.title}
            </strong>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => onResolve(false)}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        {options.description && (
          <div className="confirm-description">{options.description}</div>
        )}

        <div className="confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            onClick={() => onResolve(false)}
          >
            {options.cancelLabel ?? '取消'}
          </button>
          <button
            type="button"
            className={`btn${isDanger ? ' btn-danger-solid' : ' btn-primary'}`}
            onClick={() => onResolve(true)}
          >
            {options.confirmLabel ?? '确认删除'}
          </button>
        </div>
      </div>
    </div>
  );
};
