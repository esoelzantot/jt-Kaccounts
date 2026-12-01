'use client';

import { Search } from 'lucide-react';
import { TICKET_STATUSES } from '@/types';
import type { TicketFilters } from '@/lib/ticket-query';
import { useI18n } from '@/components/providers/I18nProvider';
import { useData } from '@/components/providers/DataProvider';
import { ui } from '@/components/ui';
import styles from './filters.module.css';

export function WaybillSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return (
    <label className={styles.search}>
      <Search size={18} aria-hidden />
      <span className="sr-only">{t('filters.search')}</span>
      <input
        type="search"
        inputMode="search"
        dir="ltr"
        placeholder={t('filters.search')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        title={t('filters.searchHint')}
      />
    </label>
  );
}

/** Status / problem / dates / shipper fields. Laid out by the parent grid (inline bar or bottom sheet). */
export function FilterFields({
  value,
  onChange,
  staff,
  myShippersOnly,
  onMyShippersOnly,
}: {
  value: TicketFilters;
  onChange: (f: TicketFilters) => void;
  staff: boolean;
  myShippersOnly: boolean;
  onMyShippersOnly: (v: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const data = useData();
  const set = <K extends keyof TicketFilters>(k: K, v: TicketFilters[K]) => onChange({ ...value, [k]: v });

  return (
    <>
      <select className={ui.select} aria-label={t('filters.status')} value={value.status} onChange={(e) => set('status', e.target.value as TicketFilters['status'])}>
        <option value="">{t('filters.anyStatus')}</option>
        {TICKET_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`status.${s}`)}
          </option>
        ))}
      </select>
      <select className={ui.select} aria-label={t('filters.problemType')} value={value.problemTypeId} onChange={(e) => set('problemTypeId', e.target.value)}>
        <option value="">{t('filters.anyProblem')}</option>
        {data.problemTypes.map((p) => (
          <option key={p.id} value={p.id}>
            {locale === 'ar' ? p.nameAr : p.nameEn}
          </option>
        ))}
      </select>
      <label className={styles.date}>
        <span>{t('filters.from')}</span>
        <input type="date" className={ui.input} value={value.from} max={value.to || undefined} onChange={(e) => set('from', e.target.value)} />
      </label>
      <label className={styles.date}>
        <span>{t('filters.to')}</span>
        <input type="date" className={ui.input} value={value.to} min={value.from || undefined} onChange={(e) => set('to', e.target.value)} />
      </label>
      {staff ? (
        <>
          <select className={ui.select} aria-label={t('filters.shipper')} value={value.shipperId} onChange={(e) => set('shipperId', e.target.value)}>
            <option value="">{t('filters.anyShipper')}</option>
            {data.shippers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <label className={`${ui.checkbox} ${styles.toggle}`}>
            <input type="checkbox" checked={myShippersOnly} disabled={!!value.shipperId} onChange={(e) => onMyShippersOnly(e.target.checked)} />
            {t('filters.myShippers')}
          </label>
        </>
      ) : null}
    </>
  );
}
