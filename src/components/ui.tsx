import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'btn-animated inline-flex items-center justify-center gap-2 font-medium rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

  const sizes = {
    sm: 'text-xs px-2.5 py-1.5',
    md: 'text-sm px-3.5 py-2',
    lg: 'text-sm px-5 py-2.5',
  }[size];

  const variants = {
    primary: 'btn-shimmer bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] shadow-xs',
    secondary: 'bg-[var(--surface-muted)] text-[var(--ink)] hover:bg-[var(--surface-hover)] border border-[var(--border)]',
    outline: 'bg-transparent text-[var(--ink)] border border-[var(--border-strong)] hover:bg-[var(--surface-muted)]',
    ghost: 'bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]',
    danger: 'bg-[var(--expense)] text-white hover:opacity-90',
  }[variant];

  return (
    <button className={`${base} ${sizes} ${variants} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({
  className = '',
  children,
  onClick,
}: {
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-[var(--shadow-sm)] ${
        onClick ? 'cursor-pointer card-interactive hover:border-[var(--border-strong)]' : 'transition-shadow duration-200 hover:shadow-[var(--shadow-md)]'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function Input({
  label,
  error,
  hint,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string }) {
  return (
    <label className="block">
      {label && <span className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">{label}</span>}
      <input
        className={`w-full rounded-lg border bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-muted)] px-3 py-2 text-sm transition-colors focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] ${
          error ? 'border-[var(--expense)]' : 'border-[var(--border-strong)]'
        } ${className}`}
        {...props}
      />
      {error && <span className="block text-xs text-[var(--expense)] mt-1">{error}</span>}
      {!error && hint && <span className="block text-xs text-[var(--ink-muted)] mt-1">{hint}</span>}
    </label>
  );
}

export function Select({
  label,
  error,
  children,
  className = '',
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string }) {
  return (
    <label className="block">
      {label && <span className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">{label}</span>}
      <select
        className={`w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && <span className="block text-xs text-[var(--expense)] mt-1">{error}</span>}
    </label>
  );
}

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: 'neutral' | 'income' | 'expense' | 'accent' | 'warn';
  className?: string;
  children: React.ReactNode;
}) {
  const styles = {
    neutral: 'bg-[var(--neutral-soft)] text-[var(--ink-secondary)]',
    income: 'bg-[var(--income-soft)] text-[var(--income)]',
    expense: 'bg-[var(--expense-soft)] text-[var(--expense)]',
    accent: 'bg-[var(--accent-soft)] text-[var(--accent)]',
    warn: 'bg-[var(--warn-soft)] text-[var(--warn)]',
  }[tone];

  return (
    <span className={`inline-flex items-center gap-1 text-[0.72rem] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${styles} ${className}`}>
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px] backdrop-fade no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-[var(--shadow-md)] overflow-hidden modal-spring`}
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-[var(--border)] shrink-0">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">{title}</h2>
            {subtitle && <p className="text-xs text-[var(--ink-muted)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="w-11 h-11 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center text-[var(--ink-muted)] mb-3">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[var(--ink)]">{title}</h3>
      <p className="text-xs text-[var(--ink-muted)] max-w-xs mt-1 leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
