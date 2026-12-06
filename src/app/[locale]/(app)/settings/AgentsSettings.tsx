'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Pencil, Power, RotateCcw, UserPlus } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, Field, IconButton, Skeleton, ui } from '@/components/ui';
import { agentLoad, effectiveAgent, isAgentAvailable, isCustomerActive, type AgentLike } from '@/lib/customers';
import type { Shipper, UserProfile } from '@/types';
import { AdminSheet } from './AdminSheet';
import { useSave } from './useSave';
import styles from './settings.module.css';

const SHOW_DEPENDENTS = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Draft {
  uid?: string;
  name: string;
  email: string;
  password: string;
  phone: string;
}

/** Select values for "where this agent is the sub agent": keep / clear / an agent uid. */
const KEEP = '__keep';
const CLEAR = '__clear';

/**
 * Admin "Agents" tab. Agents are K Account users (`users` with role kaccount): create via POST /api/admin/users,
 * edit name/phone via PATCH, deactivate via POST /api/admin/agents/deactivate after deciding what happens to
 * their customers. Every write is admin-verified on the server.
 */
export function AgentsSettings() {
  const { t, locale } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [deactivating, setDeactivating] = useState<UserProfile | null>(null);
  const [mainTo, setMainTo] = useState('');
  const [backupTo, setBackupTo] = useState(KEEP);
  const [reactivating, setReactivating] = useState<UserProfile | null>(null);

  const agentsMap = useMemo(() => new Map<string, AgentLike>(data.staffUsers.map((u) => [u.uid, u])), [data.staffUsers]);
  const agents = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.staffUsers
      .filter((u) => u.role === 'kaccount')
      .filter((u) => !needle || u.name.toLowerCase().includes(needle) || (u.email ?? '').toLowerCase().includes(needle))
      .sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled) || a.name.localeCompare(b.name, locale));
  }, [data.staffUsers, q, locale]);
  const anyAgents = data.staffUsers.some((u) => u.role === 'kaccount');

  // Dependents of the agent being deactivated (active and inactive customers both need a decision).
  const deps = useMemo(() => {
    if (!deactivating) return { asMain: [] as Shipper[], asSub: [] as Shipper[] };
    return {
      asMain: data.shippers.filter((c) => c.primaryKAccountUid === deactivating.uid),
      asSub: data.shippers.filter((c) => c.backupKAccountUid === deactivating.uid),
    };
  }, [deactivating, data.shippers]);

  /** Active customers that would be left with no available agent after this deactivation (shown as a warning). */
  const leftWithoutAgent = useMemo(() => {
    if (!deactivating) return 0;
    const after = new Map(agentsMap);
    after.set(deactivating.uid, { ...deactivating, disabled: true });
    const touched = new Map<string, Shipper>();
    for (const c of [...deps.asMain, ...deps.asSub]) touched.set(c.id, c);
    let n = 0;
    for (const c of touched.values()) {
      if (!isCustomerActive(c)) continue;
      let main = c.primaryKAccountUid;
      let backup = c.backupKAccountUid ?? null;
      if (main === deactivating.uid && mainTo) {
        main = mainTo;
        if (backup === mainTo) backup = null;
      }
      if (backup === deactivating.uid && backupTo !== KEEP) backup = backupTo === CLEAR || backupTo === main ? null : backupTo;
      if (!effectiveAgent({ primaryKAccountUid: main, backupKAccountUid: backup }, after).uid) n++;
    }
    return n;
  }, [deactivating, deps, agentsMap, mainTo, backupTo]);

  const targets = (exclude: string) =>
    data.staffUsers.filter((u) => u.uid !== exclude && isAgentAvailable(u)).sort((a, b) => a.name.localeCompare(b.name, locale));

  function openEditor(u?: UserProfile) {
    setErrors({});
    setDraft(u ? { uid: u.uid, name: u.name, email: u.email ?? '', password: '', phone: u.phone ?? '' } : { name: '', email: '', password: '', phone: '' });
  }

  function validate(d: Draft): Partial<Record<keyof Draft, string>> {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!d.name.trim()) e.name = t('agents.errName');
    if (!d.uid) {
      if (!EMAIL_RE.test(d.email.trim())) e.email = t('agents.errEmail');
      if (d.password.length < 8) e.password = t('agents.errPassword');
    }
    return e;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    const res = draft.uid
      ? await save('/api/admin/users', { uid: draft.uid, name: draft.name.trim(), phone: draft.phone.trim() || null }, 'PATCH', t('agents.saved'))
      : await save(
          '/api/admin/users',
          { email: draft.email.trim(), password: draft.password, name: draft.name.trim(), role: 'kaccount', shipperId: null, phone: draft.phone.trim() || null },
          'POST',
          t('agents.created'),
        );
    if (res) {
      setDraft(null);
      data.reload();
    }
  }

  function openDeactivate(u: UserProfile) {
    setMainTo('');
    setBackupTo(KEEP);
    setDeactivating(u);
  }

  async function deactivate() {
    if (!deactivating) return;
    const backup = backupTo === KEEP ? { mode: 'keep' } : backupTo === CLEAR ? { mode: 'clear' } : { mode: 'reassign', to: backupTo };
    const res = await save('/api/admin/agents/deactivate', { uid: deactivating.uid, mainTo: mainTo || null, backup }, 'POST', t('agents.deactivated'));
    if (res) {
      setDeactivating(null);
      data.reload();
    }
  }

  async function reactivate() {
    if (!reactivating) return;
    const res = await save('/api/admin/users', { uid: reactivating.uid, disabled: false }, 'PATCH', t('agents.reactivated'));
    if (res) {
      setReactivating(null);
      data.reload();
    }
  }

  const depList = (list: Shipper[]) => (
    <ul className={styles.depList}>
      {list.slice(0, SHOW_DEPENDENTS).map((c) => (
        <li key={c.id}>
          {c.name}{' '}
          {c.code ? (
            <bdi className={styles.code} dir="ltr">
              {c.code}
            </bdi>
          ) : null}
          {!isCustomerActive(c) ? <span className={styles.pill}>{t('customers.inactive')}</span> : null}
        </li>
      ))}
      {list.length > SHOW_DEPENDENTS ? <li className={styles.muted}>{t('agents.more', { n: list.length - SHOW_DEPENDENTS })}</li> : null}
    </ul>
  );

  return (
    <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
      <div className={styles.pager}>
        <h2>{t('settings.agents')}</h2>
        <Button variant="primary" onClick={() => openEditor()}>
          <UserPlus size={16} aria-hidden /> {t('agents.add')}
        </Button>
      </div>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <span className="sr-only">{t('agents.search')}</span>
          <input className={ui.input} type="search" value={q} placeholder={t('agents.search')} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {!data.ready ? (
        <ul className={styles.list} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className={styles.row}>
              <div className={styles.rowMain}>
                <Skeleton width="35%" height={16} />
                <Skeleton width="55%" height={12} />
              </div>
            </li>
          ))}
        </ul>
      ) : data.error ? (
        <ErrorState onRetry={data.reload} />
      ) : !anyAgents ? (
        <EmptyState scene="inbox" title={t('agents.empty')} body={t('agents.emptyBody')} />
      ) : agents.length === 0 ? (
        <EmptyState scene="search" title={t('agents.noResults')} />
      ) : (
        <ul className={styles.list}>
          {agents.map((u) => {
            const load = agentLoad(u.uid, data.shippers);
            return (
              <li key={u.uid} className={`${styles.row} ${u.disabled ? styles.rowInactive : ''}`}>
                <div className={styles.rowMain}>
                  <div className={styles.rowTitle}>
                    <strong>{u.name}</strong>
                    {u.disabled ? <span className={styles.warnPill}>{t('agents.inactive')}</span> : <span className={styles.okPill}>{t('agents.active')}</span>}
                  </div>
                  <div className={styles.rowMeta}>
                    {u.email ? (
                      <bdi dir="ltr">
                        <a href={`mailto:${u.email}`}>{u.email}</a>
                      </bdi>
                    ) : null}
                    {u.phone ? (
                      <bdi dir="ltr">
                        <a href={`tel:${u.phone}`}>{u.phone}</a>
                      </bdi>
                    ) : null}
                    <span className="num">{t('agents.load', { main: load.main, backup: load.backup })}</span>
                  </div>
                </div>
                <div className={styles.rowActions}>
                  <IconButton label={t('agents.edit')} onClick={() => openEditor(u)}>
                    <Pencil size={18} />
                  </IconButton>
                  {u.disabled ? (
                    <IconButton label={t('agents.reactivate')} onClick={() => setReactivating(u)}>
                      <RotateCcw size={18} />
                    </IconButton>
                  ) : (
                    <IconButton label={t('agents.deactivate')} onClick={() => openDeactivate(u)}>
                      <Power size={18} />
                    </IconButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Add / edit */}
      <AdminSheet open={!!draft} title={draft?.uid ? t('agents.edit') : t('agents.add')} confirmLabel={t('settings.save')} busy={busy} formId="agent-form" onClose={() => setDraft(null)}>
        {draft ? (
          <form id="agent-form" className={styles.sheetForm} onSubmit={submit} noValidate>
            {!draft.uid ? <p className={styles.muted}>{t('agents.newAccountHint')}</p> : null}
            <Field label={t('agents.name')} htmlFor="ag-name" error={errors.name}>
              <input id="ag-name" className={ui.input} value={draft.name} maxLength={100} aria-invalid={!!errors.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label={t('agents.email')} htmlFor="ag-email" error={errors.email}>
              <input
                id="ag-email"
                className={ui.input}
                type="email"
                dir="ltr"
                value={draft.email}
                disabled={!!draft.uid}
                aria-invalid={!!errors.email}
                autoComplete="off"
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </Field>
            {!draft.uid ? (
              <Field label={t('agents.password')} htmlFor="ag-pass" error={errors.password}>
                <input
                  id="ag-pass"
                  className={ui.input}
                  type="password"
                  dir="ltr"
                  value={draft.password}
                  aria-invalid={!!errors.password}
                  autoComplete="new-password"
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                />
              </Field>
            ) : null}
            <Field label={`${t('agents.phone')} · ${t('common.optional')}`} htmlFor="ag-phone">
              <input id="ag-phone" className={ui.input} type="tel" dir="ltr" maxLength={20} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            </Field>
          </form>
        ) : null}
      </AdminSheet>

      {/* Deactivate: show dependent customers, allow reassigning, then confirm */}
      <AdminSheet
        open={!!deactivating}
        title={deactivating ? t('agents.deactivateTitle', { name: deactivating.name }) : ''}
        confirmLabel={t('agents.confirmDeactivate')}
        danger
        busy={busy}
        onConfirm={() => void deactivate()}
        onClose={() => setDeactivating(null)}
      >
        {deactivating ? (
          <>
            <p className={styles.muted}>{t('agents.deactivateIntro')}</p>
            {deps.asMain.length === 0 && deps.asSub.length === 0 ? <p>{t('agents.noDependents')}</p> : null}
            {deps.asMain.length ? (
              <Field label={t('agents.asMain', { n: deps.asMain.length })} htmlFor="ag-main-to">
                {depList(deps.asMain)}
                <select id="ag-main-to" className={ui.select} value={mainTo} onChange={(e) => setMainTo(e.target.value)}>
                  <option value="">{t('agents.mainKeep')}</option>
                  {targets(deactivating.uid).map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {t('agents.moveTo', { name: u.name })}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            {deps.asSub.length ? (
              <Field label={t('agents.asSub', { n: deps.asSub.length })} htmlFor="ag-sub-to">
                {depList(deps.asSub)}
                <select id="ag-sub-to" className={ui.select} value={backupTo} onChange={(e) => setBackupTo(e.target.value)}>
                  <option value={KEEP}>{t('agents.subKeep')}</option>
                  <option value={CLEAR}>{t('agents.subClear')}</option>
                  {targets(deactivating.uid).map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {t('agents.moveTo', { name: u.name })}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            {leftWithoutAgent > 0 ? (
              <p className={styles.callout} role="alert">
                <AlertTriangle size={16} aria-hidden /> {t('agents.warnUnassigned', { n: leftWithoutAgent })}
              </p>
            ) : null}
          </>
        ) : null}
      </AdminSheet>

      {/* Reactivate */}
      <AdminSheet
        open={!!reactivating}
        title={reactivating ? t('agents.reactivateTitle', { name: reactivating.name }) : ''}
        confirmLabel={t('agents.reactivate')}
        busy={busy}
        onConfirm={() => void reactivate()}
        onClose={() => setReactivating(null)}
      >
        <p className={styles.muted}>{t('agents.reactivateBody')}</p>
      </AdminSheet>
    </section>
  );
}
