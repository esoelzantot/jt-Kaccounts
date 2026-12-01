'use client';

import { Timer } from 'lucide-react';
import { slaState, splitDuration } from '@/lib/sla';
import { useI18n } from '@/components/providers/I18nProvider';
import type { TranslateFn } from '@/i18n';
import { ui } from '@/components/ui';

export function formatMinutes(minutes: number, t: TranslateFn): string {
  const { d, h, m } = splitDuration(minutes);
  if (d > 0) return h ? `${t('sla.d', { n: d })} ${t('sla.h', { n: h })}` : t('sla.d', { n: d });
  if (h > 0) return m ? `${t('sla.h', { n: h })} ${t('sla.m', { n: m })}` : t('sla.h', { n: h });
  return t('sla.m', { n: m });
}

/** Live countdown computed on the client from the stored deadline. */
export function SlaChip({ dueAt, now }: { dueAt: Date | null; now: Date }) {
  const { t } = useI18n();
  const st = slaState(dueAt, now);
  if (st.kind === 'none') return null;
  const time = formatMinutes(st.minutes, t);
  const cls = st.kind === 'overdue' ? ui.sla_overdue : st.kind === 'warn' ? ui.sla_warn : '';
  return (
    <span className={`${ui.sla} ${cls}`} title={dueAt?.toLocaleString()}>
      {st.kind === 'overdue' ? <span className={ui.pulse} aria-hidden /> : <Timer size={13} aria-hidden />}
      {st.kind === 'overdue' ? t('sla.overdue', { time }) : t('sla.left', { time })}
    </span>
  );
}
