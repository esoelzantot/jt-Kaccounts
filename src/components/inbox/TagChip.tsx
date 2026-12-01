'use client';

import type { ProblemType } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import { tagName, tagSoftVar, tagVar } from '@/lib/tags';
import s from './inbox.module.css';

/** A request's tag: colour dot + name (never colour alone). */
export function TagChip({ pt, size = 'md' }: { pt: ProblemType | undefined; size?: 'sm' | 'md' }) {
  const { locale } = useI18n();
  if (!pt) return null;
  return (
    <span
      className={`${s.tag} ${size === 'sm' ? s.tagSm : ''}`}
      style={{ ['--tag' as string]: tagVar(pt.colorSlot), ['--tag-soft' as string]: tagSoftVar(pt.colorSlot) }}
    >
      <span className={s.tagDot} aria-hidden />
      {tagName(pt, locale)}
    </span>
  );
}
