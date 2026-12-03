'use client';

import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Hourglass, Lock, Monitor, Moon, Reply, Sparkles, Sun, TriangleAlert, X } from 'lucide-react';
import { applyTheme, readThemePref, type ThemePref } from '@/lib/theme';
import type { TicketStatus } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import s from './ui.module.css';

export { s as ui };
export { Journey, journeyIndex } from './Journey';
export { Lightbox } from './Lightbox';

type BtnVariant = 'default' | 'primary' | 'ghost' | 'danger';

export function Button({
  variant = 'default',
  size,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'small' }) {
  const cls = [s.btn, variant !== 'default' ? s[variant] : '', size === 'small' ? s.small : '', className ?? ''].join(' ');
  return <button type="button" {...rest} className={cls} />;
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`${s.iconBtn} ${className ?? ''}`}>
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  warning,
  children,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  warning?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <span className={s.errorText} role="alert">
          {error}
        </span>
      ) : warning ? (
        <span className={s.warnText}>
          <AlertTriangle size={14} aria-hidden /> {warning}
        </span>
      ) : hint ? (
        <span className={s.hint}>{hint}</span>
      ) : null}
    </div>
  );
}

// Status system: colour + icon + label, the same everywhere (never colour alone).
export const STATUS_ICON: Record<TicketStatus, typeof Sparkles> = {
  new: Sparkles,
  waiting_us: Hourglass,
  waiting_shipper: Reply,
  resolved: CheckCircle2,
  closed: Lock,
};

export function StatusBadge({ status, viewerIsShipper, size }: { status: TicketStatus; viewerIsShipper?: boolean; size?: 'small' }) {
  const { t } = useI18n();
  const Icon = STATUS_ICON[status];
  // A shipper reads "waiting on the shipper" as "waiting on you".
  const label = viewerIsShipper && status === 'waiting_shipper' ? t('status.waiting_you') : t(`status.${status}`);
  return (
    <span className={`${s.badge} ${s[`st_${status}`]} ${size === 'small' ? s.badgeSmall : ''}`}>
      <Icon size={size === 'small' ? 12 : 14} strokeWidth={2.25} aria-hidden />
      {label}
    </span>
  );
}

/** Overdue marker: always icon + text, in the danger colour (not the brand red). */
export function OverdueBadge({ label }: { label: ReactNode }) {
  return (
    <span className={`${s.badge} ${s.st_overdue}`}>
      <TriangleAlert size={13} strokeWidth={2.25} aria-hidden />
      {label}
    </span>
  );
}

/** Keyboard shortcut hint. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}

/** Light / dark / system switch. Applies instantly; the head script restores it on load. */
export function ThemeToggle() {
  const { t } = useI18n();
  const [pref, setPref] = useState<ThemePref>('system');
  useEffect(() => setPref(readThemePref()), []);
  useEffect(() => {
    if (pref !== 'system') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const sync = () => applyTheme('system');
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [pref]);
  const opts: { v: ThemePref; icon: typeof Sun }[] = [
    { v: 'light', icon: Sun },
    { v: 'system', icon: Monitor },
    { v: 'dark', icon: Moon },
  ];
  return (
    <div className={`${s.segmented} ${s.segmentedIcons}`} role="radiogroup" aria-label={t('theme.label')}>
      {opts.map(({ v, icon: Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={pref === v}
          aria-pressed={pref === v}
          title={t(`theme.${v}`)}
          onClick={() => {
            setPref(v);
            applyTheme(v);
          }}
        >
          <Icon size={15} aria-hidden />
          <span>{t(`theme.${v}`)}</span>
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ width = '100%', height = 14, style }: { width?: number | string; height?: number; style?: React.CSSProperties }) {
  return <span className={s.skeleton} style={{ inlineSize: width, blockSize: height, ...style }} aria-hidden />;
}

export function Scene({ kind }: { kind: 'inbox' | 'calm' | 'search' | 'error' | 'chart' | 'bell' | 'mascot' }) {
  // Small, token-coloured illustrations so each empty state has its own scene.
  const common = { className: s.scene, viewBox: '0 0 132 100', fill: 'none', 'aria-hidden': true } as const;
  const base = <ellipse cx="66" cy="90" rx="46" ry="6" fill="var(--surface-sunken)" />;
  switch (kind) {
    case 'mascot':
      // eslint-disable-next-line @next/next/no-img-element
      return <img src="/brand/jt-mascot.png" alt="" aria-hidden className={s.mascot} />;
    case 'inbox':
      return (
        <svg {...common}>
          {base}
          <rect x="26" y="30" width="80" height="52" rx="10" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="2" />
          <path d="M26 58h24l6 10h20l6-10h24" stroke="var(--border-strong)" strokeWidth="2" />
          <rect x="44" y="12" width="44" height="30" rx="6" fill="var(--primary-soft)" stroke="var(--primary)" strokeWidth="2" />
          <path d="M52 22h28M52 30h18" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'calm':
      return (
        <svg {...common}>
          {base}
          <circle cx="66" cy="48" r="32" fill="var(--success-soft)" />
          <path d="M52 49l10 10 19-21" stroke="var(--success)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          {base}
          <circle cx="58" cy="44" r="24" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="3" />
          <path d="M76 62l16 16" stroke="var(--primary)" strokeWidth="5" strokeLinecap="round" />
          <path d="M48 44h20" stroke="var(--ink-muted)" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'error':
      return (
        <svg {...common}>
          {base}
          <path d="M66 14l38 66H28z" fill="var(--danger-soft)" stroke="var(--danger)" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M66 40v18M66 66v2" stroke="var(--danger)" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    case 'chart':
      return (
        <svg {...common}>
          {base}
          <rect x="30" y="50" width="14" height="30" rx="3" fill="var(--border-strong)" />
          <rect x="52" y="34" width="14" height="46" rx="3" fill="var(--primary-soft)" stroke="var(--primary)" strokeWidth="2" />
          <rect x="74" y="58" width="14" height="22" rx="3" fill="var(--border-strong)" />
          <rect x="96" y="44" width="10" height="36" rx="3" fill="var(--border)" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          {base}
          <path d="M66 18c-14 0-22 10-22 24v14l-6 10h56l-6-10V42c0-14-8-24-22-24z" fill="var(--surface)" stroke="var(--border-strong)" strokeWidth="2.5" />
          <circle cx="66" cy="74" r="6" fill="var(--primary)" />
        </svg>
      );
  }
}

export function EmptyState({ scene = 'inbox', title, body, action }: { scene?: Parameters<typeof Scene>[0]['kind']; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.state}>
      <Scene kind={scene} />
      <h3>{title}</h3>
      {body ? <p>{body}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message?: ReactNode; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className={s.state} role="alert">
      <Scene kind="error" />
      <h3>{message ?? t('errors.loadFailed')}</h3>
      {onRetry ? <Button onClick={onRetry}>{t('errors.retry')}</Button> : null}
    </div>
  );
}

/** Side drawer on desktop, bottom sheet on compact screens. Esc and backdrop close it. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  variant,
  bare,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant: 'side' | 'bottom';
  /** The child renders its own header/body/footer. */
  bare?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className={s.backdrop} onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={`${s.sheet} ${variant === 'side' ? s.sheetSide : s.sheetBottom} ${bare ? s.sheetBare : ''}`}
      >
        {bare ? (
          children
        ) : (
          <>
        <div className={s.sheetHeader}>
          {variant === 'bottom' ? <span className={s.grabber} aria-hidden /> : null}
          <div id={id} style={{ minWidth: 0 }}>
            {title}
          </div>
          <IconButton label={t('drawer.closeDrawer')} onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>
        <div className={s.sheetBody}>{children}</div>
        {footer}
          </>
        )}
      </div>
    </>
  );
}
