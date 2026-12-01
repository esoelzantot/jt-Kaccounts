'use client';

import { useState } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { demoSignIn } from '@/lib/demo-client';
import { ROLES, type Role } from '@/types';
import styles from './demo.module.css';
import { errorMessage } from '@/lib/errorMessage';

/** Visible only when NEXT_PUBLIC_DEMO_MODE=true: jump between seeded role accounts. */
export function DemoSwitcher({ current }: { current: Role }) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function onChange(role: Role) {
    if (role === current) return;
    setBusy(true);
    try {
      await demoSignIn(role);
    } catch (err) {
      toast(errorMessage(t, err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className={styles.wrap} title={t('demo.label')}>
      <span className={styles.tag}>{t('demo.label')}</span>
      <select className={styles.select} value={current} disabled={busy} onChange={(e) => void onChange(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {t(`roles.${r}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
