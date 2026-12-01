'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LayoutDashboard, Plus } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, ui } from '@/components/ui';
import { useSave } from './useSave';
import styles from './settings.module.css';

export function ShippersSettings() {
  const { t, locale } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [name, setName] = useState('');
  const [primary, setPrimary] = useState('');
  const kaccounts = data.staffUsers.filter((u) => !u.disabled);

  async function saveShipper(body: { id?: string; name: string; primaryKAccountUid: string }) {
    const res = await save('/api/admin/shippers', body);
    if (res) data.reload();
    return !!res;
  }

  return (
    <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
      <h2>{t('settings.shippers')}</h2>
      <form
        className={styles.grid}
        onSubmit={async (e) => {
          e.preventDefault();
          if (await saveShipper({ name: name.trim(), primaryKAccountUid: primary })) {
            setName('');
            setPrimary('');
          }
        }}
      >
        <Field label={t('settings.name')} htmlFor="sh-name">
          <input id="sh-name" className={ui.input} required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('settings.primaryK')} htmlFor="sh-k">
          <select id="sh-k" className={ui.select} required value={primary} onChange={(e) => setPrimary(e.target.value)}>
            <option value="">{t('form.choose')}</option>
            {kaccounts.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name}
              </option>
            ))}
          </select>
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>
          <Plus size={16} aria-hidden /> {t('settings.add')}
        </Button>
      </form>
      <ul className={styles.list}>
        {data.shippers.map((s) => (
          <li key={s.id} className={styles.row}>
            <div className={styles.rowMain}>
              <strong>{s.name}</strong>
              <span className={`${styles.rowMeta} num`}>{s.id}</span>
            </div>
            <div className={styles.rowActions}>
              <Link href={`/${locale}/dashboard?shipper=${s.id}`} className={`${ui.btn} ${ui.small}`}>
                <LayoutDashboard size={15} aria-hidden /> {t('dashboard.open')}
              </Link>
              <label className={styles.muted}>{t('settings.primaryK')}</label>
              <select
                className={`${ui.select} ${styles.compactSelect}`}
                value={s.primaryKAccountUid}
                disabled={busy}
                onChange={(e) => void saveShipper({ id: s.id, name: s.name, primaryKAccountUid: e.target.value })}
              >
                {kaccounts.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
