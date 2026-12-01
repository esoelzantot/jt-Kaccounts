'use client';

import { useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { KeyRound, UserPlus } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, Skeleton, ui } from '@/components/ui';
import { clientDb } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { ROLES, type Role, type UserProfile } from '@/types';
import { useSave } from './useSave';
import styles from './settings.module.css';

const EMPTY = { email: '', password: '', name: '', role: 'shipper' as Role, shipperId: '', phone: '' };

export function UsersSettings() {
  const { t } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [users, setUsers] = useState<UserProfile[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    getDocs(query(collection(clientDb(), 'users'), orderBy('createdAt', 'desc'), limit(200)))
      .then((s) => setUsers(s.docs.map((d) => ({ ...fromDoc<UserProfile & { id: string }>(d), uid: d.id }))))
      .catch(() => setUsers([]));
  }, [tick]);

  const refresh = () => {
    setTick((n) => n + 1);
    data.reload();
  };

  async function update(body: Record<string, unknown>) {
    if (await save('/api/admin/users', body, 'PATCH')) refresh();
  }

  return (
    <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
      <h2>{t('settings.createUser')}</h2>
      <p className={styles.muted}>{t('settings.noPublicSignup')}</p>
      <form
        className={styles.grid}
        onSubmit={async (e) => {
          e.preventDefault();
          const res = await save('/api/admin/users', {
            email: form.email.trim(),
            password: form.password,
            name: form.name.trim(),
            role: form.role,
            shipperId: form.role === 'shipper' ? form.shipperId : null,
            phone: form.phone.trim() || null,
          });
          if (res) {
            setForm(EMPTY);
            refresh();
          }
        }}
      >
        <Field label={t('settings.name')} htmlFor="u-name">
          <input id="u-name" className={ui.input} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t('settings.email')} htmlFor="u-email">
          <input id="u-email" className={ui.input} type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label={t('settings.password')} htmlFor="u-pass">
          <input id="u-pass" className={ui.input} type="password" dir="ltr" minLength={8} required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Field label={t('settings.role')} htmlFor="u-role">
          <select id="u-role" className={ui.select} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </select>
        </Field>
        {form.role === 'shipper' ? (
          <Field label={t('form.shipper')} htmlFor="u-shipper">
            <select id="u-shipper" className={ui.select} required value={form.shipperId} onChange={(e) => setForm({ ...form, shipperId: e.target.value })}>
              <option value="">{t('form.choose')}</option>
              {data.shippers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={t('settings.phone')} htmlFor="u-phone">
          <input id="u-phone" className={ui.input} dir="ltr" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>
          <UserPlus size={17} aria-hidden /> {t('settings.createUser')}
        </Button>
      </form>

      <h2>{t('settings.users')}</h2>
      {!users ? (
        <Skeleton height={60} />
      ) : (
        <ul className={styles.list}>
          {users.map((u) => (
            <li key={u.uid} className={styles.row}>
              <div className={styles.rowMain}>
                <strong>
                  {u.name} {u.disabled ? <span className={styles.pill}>{t('settings.disabled')}</span> : null}
                </strong>
                <span className={styles.rowMeta}>
                  <span dir="ltr">{u.email}</span>
                  {u.shipperId ? <span>{data.shipperName(u.shipperId)}</span> : null}
                </span>
              </div>
              <div className={styles.rowActions}>
                <select
                  className={`${ui.select} ${styles.compactSelect}`}
                  aria-label={t('settings.role')}
                  value={u.role}
                  disabled={busy}
                  onChange={(e) => {
                    const role = e.target.value as Role;
                    if (role === 'shipper' && !u.shipperId && !data.shippers[0]) return;
                    void update({ uid: u.uid, role, ...(role === 'shipper' && !u.shipperId ? { shipperId: data.shippers[0]?.id } : {}) });
                  }}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </select>
                <Button size="small" onClick={() => setResetFor(resetFor === u.uid ? null : u.uid)}>
                  <KeyRound size={15} aria-hidden /> {t('settings.resetPassword')}
                </Button>
                <Button size="small" variant={u.disabled ? 'default' : 'danger'} disabled={busy} onClick={() => void update({ uid: u.uid, disabled: !u.disabled })}>
                  {u.disabled ? t('settings.enable') : t('settings.disable')}
                </Button>
              </div>
              {resetFor === u.uid ? (
                <form
                  className={`${styles.grid} ${styles.editor}`}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await update({ uid: u.uid, password: newPassword });
                    setResetFor(null);
                    setNewPassword('');
                  }}
                >
                  <Field label={t('settings.newPassword')}>
                    <input className={ui.input} type="password" dir="ltr" minLength={8} required autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                  </Field>
                  <Button type="submit" variant="primary" disabled={busy}>
                    {t('settings.save')}
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
