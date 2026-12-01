'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, ui } from '@/components/ui';
import { CAIRO_TZ } from '@/lib/time';
import type { GlobalSettings } from '@/types';
import type { MessageKey } from '@/i18n';
import { useSave } from './useSave';
import styles from './settings.module.css';

const DEFAULT_HOURS = { timezone: CAIRO_TZ, days: [0, 1, 2, 3, 4, 6], start: '09:00', end: '17:00' };

export function GeneralSettings() {
  const { t } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [form, setForm] = useState<GlobalSettings>(data.settings);
  const [hoursOn, setHoursOn] = useState(!!data.settings.businessHours);

  useEffect(() => {
    setForm(data.settings);
    setHoursOn(!!data.settings.businessHours);
  }, [data.settings]);

  const hours = form.businessHours ?? DEFAULT_HOURS;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await save('/api/admin/settings', { ...form, businessHours: hoursOn ? hours : null }, 'PUT');
    if (ok) data.reload();
  }

  return (
    <form className={`${ui.card} ${ui.cardPad} ${styles.form}`} onSubmit={onSubmit}>
      <div className={styles.grid}>
        <Field label={t('settings.replySla')} htmlFor="sla">
          <input id="sla" type="number" min={1} max={1440} className={ui.input} value={form.replySlaMinutes} onChange={(e) => setForm({ ...form, replySlaMinutes: Number(e.target.value) })} />
        </Field>
        <Field label={t('settings.autoCloseDays')} htmlFor="ac">
          <input id="ac" type="number" min={1} max={60} className={ui.input} value={form.autoCloseDays} onChange={(e) => setForm({ ...form, autoCloseDays: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label={t('settings.waybillRegex')} hint={t('settings.regexHint')} htmlFor="re">
        <input id="re" dir="ltr" className={`${ui.input}`} style={{ fontFamily: 'var(--font-mono)' }} value={form.waybillRegex} onChange={(e) => setForm({ ...form, waybillRegex: e.target.value })} />
      </Field>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 12 }}>
        <legend className={ui.label}>{t('settings.businessHours')}</legend>
        <label className={ui.checkbox}>
          <input type="checkbox" checked={hoursOn} onChange={(e) => setHoursOn(e.target.checked)} />
          {t('settings.businessHoursOn')}
        </label>
        {hoursOn ? (
          <>
            <div className={styles.days}>
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={styles.day}
                  aria-pressed={hours.days.includes(d)}
                  onClick={() =>
                    setForm({
                      ...form,
                      businessHours: { ...hours, days: hours.days.includes(d) ? hours.days.filter((x) => x !== d) : [...hours.days, d].sort() },
                    })
                  }
                >
                  {t(`weekdays.d${d}` as MessageKey)}
                </button>
              ))}
            </div>
            <div className={styles.grid}>
              <Field label={t('settings.start')} htmlFor="bs">
                <input id="bs" type="time" className={ui.input} value={hours.start} onChange={(e) => setForm({ ...form, businessHours: { ...hours, start: e.target.value } })} />
              </Field>
              <Field label={t('settings.end')} htmlFor="be">
                <input id="be" type="time" className={ui.input} value={hours.end} onChange={(e) => setForm({ ...form, businessHours: { ...hours, end: e.target.value } })} />
              </Field>
            </div>
          </>
        ) : null}
      </fieldset>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={busy}>
          {t('settings.save')}
        </Button>
      </div>
    </form>
  );
}
