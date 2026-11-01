import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import type { RunStatus } from '../api';
import { money } from '../lib/format';

export function Money({ value, className = '' }: { value: number | null | undefined; className?: string }) {
  return (
    <span className={`money ${className}`}>
      <span className="cur">AED</span> {money(value)}
    </span>
  );
}

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'brand';
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

const RUN_STATUS: Record<RunStatus, { tone: Tone; label: string }> = {
  DRAFT: { tone: 'neutral', label: 'Draft' },
  CALCULATED: { tone: 'info', label: 'Being checked' },
  APPROVED: { tone: 'brand', label: 'Approved' },
  POSTED: { tone: 'good', label: 'Paid' },
  CANCELLED: { tone: 'bad', label: 'Cancelled' },
};
export function RunStatusBadge({ status }: { status: RunStatus }) {
  const s = RUN_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PersonStatusBadge({ code, name }: { code: string | null; name: string | null }) {
  const c = (code ?? '').toUpperCase();
  const tone: Tone = c === 'ACTIVE' ? 'good'
    : ['ON_HOLD'].includes(c) ? 'bad'
    : c.startsWith('OFFBOARD') ? 'warn'
    : c ? 'info' : 'neutral';
  return <Badge tone={tone}>{name ?? 'No status'}</Badge>;
}

export function Avatar({ initials, size = 40 }: { initials: string | null; size?: number }) {
  const text = (initials ?? '?').slice(0, 2);
  const hue = [...text].reduce((h, ch) => h + ch.charCodeAt(0) * 37, 0) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, ['--hue' as string]: hue }} aria-hidden>
      {text}
    </span>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <Loader2 className="spin" size={20} /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <AlertTriangle size={18} />
      <span>{message}</span>
      {onRetry && <button className="btn btn-ghost btn-sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

/** Side panel on desktop, bottom sheet on phones. */
export function Sheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode;
}) {
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="sheet" role="dialog" aria-modal="true" aria-labelledby={id}>
        <header className="sheet-head">
          <h2 id={id}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </aside>
    </div>
  );
}

/** Confirmation dialog with optional required reason. */
export function Confirm({ open, title, body, confirmLabel, tone = 'primary', reasonLabel, onConfirm, onClose }: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  reasonLabel?: string;
  onConfirm: (reason: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) { setReason(''); setBusy(false); setTimeout(() => ref.current?.focus(), 0); }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);
  if (!open) return null;
  const blocked = Boolean(reasonLabel) && !reason.trim();
  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        <div className="dialog-body">{body}</div>
        {reasonLabel && (
          <label className="field">
            <span>{reasonLabel}</span>
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </label>
        )}
        <div className="dialog-actions">
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Go back</button>
          <button
            ref={ref}
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy || blocked}
            onClick={async () => {
              setBusy(true);
              try { await onConfirm(reason.trim()); } finally { setBusy(false); }
            }}
          >
            {busy && <Loader2 className="spin" size={16} />} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
