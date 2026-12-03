'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ListFilter, X } from 'lucide-react';
import type { ProblemType } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import { tagSoftVar, tagVar } from '@/lib/tags';
import s from './tagFilter.module.css';

/**
 * Tag filter behind one icon: a popover with every tag, its colour, and its
 * count. Keeps the inbox header to a single row until the user asks for more.
 */
export function TagFilter({
  tags,
  value,
  counts = {},
  onChange,
  pick: pickMode = false,
}: {
  tags: ProblemType[];
  value: string;
  counts?: Record<string, number | undefined>;
  onChange: (id: string) => void;
  /** Pick mode (new request): no "all" option, and the list opens upward from the composer. */
  pick?: boolean;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const active = tags.find((p) => p.id === value);
  const name = (p: ProblemType) => (locale === 'ar' ? p.nameAr : p.nameEn);
  const label = pickMode ? t('inbox.pickTag') : t('inbox.tagsLabel');

  // Close on outside click or Escape (focus returns to the trigger).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      wrap.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div className={`${s.wrap} ${pickMode ? s.pickMode : ''}`} ref={wrap}>
      <button
        type="button"
        className={s.trigger}
        data-active={active ? '' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={label}
        style={
          active
            ? {
                ['--tag' as string]: tagVar(active.colorSlot),
                ['--tag-soft' as string]: tagSoftVar(active.colorSlot),
              }
            : undefined
        }
        onClick={() => setOpen((o) => !o)}
      >
        {active ? <span className={s.dot} aria-hidden /> : <ListFilter size={16} aria-hidden />}
        <span className={s.triggerText}>{active ? name(active) : label}</span>
      </button>
      {active ? (
        <button type="button" className={s.clear} aria-label={t('inbox.clearTag')} title={t('inbox.clearTag')} onClick={() => onChange('')}>
          <X size={14} />
        </button>
      ) : null}

      {open ? (
        <div className={s.panel} role="listbox" aria-label={label}>
          <div className={s.panelHead}>
            <strong>{pickMode ? t('inbox.pickTag') : t('inbox.filterByTag')}</strong>
            {value ? (
              <button type="button" className={s.reset} onClick={() => pick('')}>
                {t('inbox.clearTag')}
              </button>
            ) : null}
          </div>
          <div className={s.options}>
            {pickMode ? null : (
              <button type="button" role="option" aria-selected={!value} className={s.option} onClick={() => pick('')}>
                <span className={`${s.swatch} ${s.swatchAll}`} aria-hidden />
                <span className={s.optName}>{t('inbox.allTags')}</span>
                {counts[''] !== undefined ? <span className={`${s.optCount} num`}>{counts['']}</span> : null}
                {!value ? <Check size={16} className={s.check} aria-hidden /> : null}
              </button>
            )}
            {tags.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={value === p.id}
                className={s.option}
                style={{
                  ['--tag' as string]: tagVar(p.colorSlot),
                  ['--tag-soft' as string]: tagSoftVar(p.colorSlot),
                }}
                onClick={() => pick(p.id)}
              >
                <span className={s.swatch} aria-hidden />
                <span className={s.optName}>{name(p)}</span>
                {counts[p.id] !== undefined ? <span className={`${s.optCount} num`}>{counts[p.id]}</span> : null}
                {value === p.id ? <Check size={16} className={s.check} aria-hidden /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
