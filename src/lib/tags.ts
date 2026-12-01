import type { ProblemType } from '@/types';

/**
 * Tag colours = the validated categorical palette (dataviz reference, light mode).
 * A tag keeps its slot forever (set in Settings), so colours follow the tag, never its rank.
 * Adjacent slots are colour-blind separable; slots 3-5 are < 3:1 on white, so tags always
 * carry a text label and charts carry direct labels + a table view.
 */
export const TAG_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export function tagVar(slot: number | undefined): string {
  const s = slot && slot >= 1 && slot <= 8 ? slot : 1;
  return `var(--tag-${s})`;
}

export function tagSoftVar(slot: number | undefined): string {
  const s = slot && slot >= 1 && slot <= 8 ? slot : 1;
  return `var(--tag-${s}-soft)`;
}

export function tagName(pt: Pick<ProblemType, 'nameAr' | 'nameEn'> | undefined, locale: string): string {
  if (!pt) return '';
  return locale === 'ar' ? pt.nameAr : pt.nameEn;
}
