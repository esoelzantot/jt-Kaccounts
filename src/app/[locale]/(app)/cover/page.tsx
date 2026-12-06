'use client';

import { useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { ArrowLeftRight } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, EmptyState, Field, Skeleton, ui } from '@/components/ui';
import { api } from '@/lib/api';
import { clientDb } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { isAdmin } from '@/lib/permissions';
import { isDelegationActive } from '@/lib/effective-assignee';
import { formatDateTime } from '@/lib/time';
import type { Delegation } from '@/types';
import styles from '../settings/settings.module.css';
import { errorMessage } from '@/lib/errorMessage';

function localInput(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function CoverPage() {
  const { t, locale } = useI18n();
  const { claims, user } = useSession();
  const data = useData();
  const toast = useToast();
  const admin = isAdmin(claims.role);
  const [list, setList] = useState<Delegation[] | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(() => ({
    fromUid: user.uid,
    toUid: '',
    startAt: localInput(new Date()),
    endAt: localInput(new Date(Date.now() + 3 * 86400000)),
  }));

  useEffect(() => {
    const col = collection(clientDb(), 'delegations');
    const queries = admin
      ? [query(col, orderBy('createdAt', 'desc'), limit(50))]
      : [query(col, where('fromUid', '==', user.uid), limit(50)), query(col, where('toUid', '==', user.uid), limit(50))];
    Promise.all(queries.map((q) => getDocs(q)))
      .then((snaps) => {
        const all = new Map<string, Delegation>();
        snaps.forEach((s) => s.docs.forEach((d) => all.set(d.id, fromDoc<Delegation>(d))));
        setList([...all.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()));
      })
      .catch(() => setList([]));
  }, [admin, user.uid, tick]);

  // Admin only (AppShell redirects everyone else; POST/DELETE /api/delegations require admin).
  if (!admin) return <EmptyState scene="error" title={t('errors.forbidden')} />;

  const now = new Date();
  const staffOptions = data.staffUsers.filter((u) => !u.disabled);

  async function create() {
    setBusy(true);
    try {
      await api('/api/delegations', {
        body: { ...form, startAt: new Date(form.startAt).toISOString(), endAt: new Date(form.endAt).toISOString() },
      });
      toast(t('cover.created'));
      setTick((n) => n + 1);
      data.reload();
    } catch (err) {
      toast(errorMessage(t, err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function end(id: string) {
    setBusy(true);
    try {
      await api(`/api/delegations/${id}`, { method: 'DELETE' });
      setTick((n) => n + 1);
      data.reload();
    } catch (err) {
      toast(errorMessage(t, err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <h1>{t('cover.title')}</h1>
      <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
        <p className={styles.muted}>{t('cover.intro')}</p>
        <form
          className={styles.grid}
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Field label={t('cover.from')} htmlFor="c-from">
            <select id="c-from" className={ui.select} value={form.fromUid} disabled={!admin} onChange={(e) => setForm({ ...form, fromUid: e.target.value })}>
              {staffOptions.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('cover.to')} htmlFor="c-to">
            <select id="c-to" className={ui.select} required value={form.toUid} onChange={(e) => setForm({ ...form, toUid: e.target.value })}>
              <option value="">{t('form.choose')}</option>
              {staffOptions
                .filter((u) => u.uid !== form.fromUid)
                .map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label={t('cover.start')} htmlFor="c-start">
            <input id="c-start" type="datetime-local" className={ui.input} required value={form.startAt} onChange={(e) => setForm({ ...form, startAt: e.target.value })} />
          </Field>
          <Field label={t('cover.end')} htmlFor="c-end">
            <input id="c-end" type="datetime-local" className={ui.input} required min={form.startAt} value={form.endAt} onChange={(e) => setForm({ ...form, endAt: e.target.value })} />
          </Field>
          <Button type="submit" variant="primary" disabled={busy || !form.toUid}>
            <ArrowLeftRight size={17} aria-hidden /> {t('cover.create')}
          </Button>
        </form>
      </section>

      <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
        {!list ? (
          <Skeleton height={60} />
        ) : list.length === 0 ? (
          <EmptyState scene="calm" title={t('cover.none')} />
        ) : (
          <ul className={styles.list}>
            {list.map((d) => {
              const active = isDelegationActive(d, now);
              const upcoming = d.startAt > now;
              return (
                <li key={d.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <strong>
                      {data.userName(d.toUid)} ← {data.userName(d.fromUid)}
                    </strong>
                    <span className={`${styles.rowMeta} num`}>
                      {formatDateTime(d.startAt, locale)} → {formatDateTime(d.endAt, locale)}
                    </span>
                  </div>
                  <div className={styles.rowActions}>
                    <span className={`${ui.badge} ${active ? ui.st_resolved : upcoming ? ui.st_waiting_us : ui.st_closed}`}>
                      {active ? t('cover.active') : upcoming ? t('cover.upcoming') : t('cover.ended')}
                    </span>
                    {active || upcoming ? (
                      <Button size="small" onClick={() => void end(d.id)} disabled={busy}>
                        {t('cover.endNow')}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
