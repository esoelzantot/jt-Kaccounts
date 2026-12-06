'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, Field, IconButton, Skeleton, ui } from '@/components/ui';
import { effectiveAgent, isAgentAvailable, isCustomerActive, type AgentLike } from '@/lib/customers';
import { CUSTOMER_CODE_RE } from '@/lib/schemas';
import type { MessageKey } from '@/i18n';
import type { Shipper, UserProfile } from '@/types';
import { AdminSheet } from './AdminSheet';
import { useSave } from './useSave';
import styles from './settings.module.css';

const PAGE_SIZE = 25;

type Filter = 'all' | 'noMain' | 'usingSub' | 'inactive';
type Sort = 'name' | 'code' | 'agent' | 'newest';

const FILTERS: { key: Filter; label: MessageKey }[] = [
  { key: 'all', label: 'customers.filterAll' },
  { key: 'noMain', label: 'customers.filterNoMain' },
  { key: 'usingSub', label: 'customers.filterUsingSub' },
  { key: 'inactive', label: 'customers.filterInactive' },
];

const SORTS: { key: Sort; label: MessageKey }[] = [
  { key: 'name', label: 'customers.sortName' },
  { key: 'code', label: 'customers.sortCode' },
  { key: 'agent', label: 'customers.sortAgent' },
  { key: 'newest', label: 'customers.sortNewest' },
];

interface Draft {
  id?: string;
  name: string;
  code: string;
  primaryKAccountUid: string;
  backupKAccountUid: string;
  active: boolean;
}

const EMPTY_DRAFT: Draft = { name: '', code: '', primaryKAccountUid: '', backupKAccountUid: '', active: true };

/** A customer row with its effective agent worked out once. */
interface Row {
  c: Shipper;
  active: boolean;
  agentUid: string | null;
  viaBackup: boolean;
  mainUnavailable: boolean;
}

/**
 * Admin "Customers" tab. Customers are the existing `shippers` docs; this adds a unique code, a sub (backup)
 * agent and soft delete (`active`). All writes go through POST /api/admin/customers (admin-verified on the server).
 */
export function CustomersSettings() {
  const { t, locale } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [confirm, setConfirm] = useState<Shipper | null>(null);

  // Agents = staff accounts (K accounts, and admins who may also own customers).
  const agents = useMemo(() => new Map<string, AgentLike & UserProfile>(data.staffUsers.map((u) => [u.uid, u])), [data.staffUsers]);
  const agentName = (uid: string | null | undefined, fallback?: string | null) => (uid ? (agents.get(uid)?.name ?? fallback ?? data.userName(uid)) : '—');

  const rows = useMemo<Row[]>(
    () =>
      data.shippers.map((c) => {
        const eff = effectiveAgent(c, agents);
        return { c, active: isCustomerActive(c), agentUid: eff.uid, viaBackup: eff.viaBackup, mainUnavailable: eff.mainUnavailable };
      }),
    [data.shippers, agents],
  );

  const counts = useMemo(
    () => ({
      all: rows.filter((r) => r.active).length,
      noMain: rows.filter((r) => r.active && r.mainUnavailable).length,
      usingSub: rows.filter((r) => r.active && r.viaBackup).length,
      inactive: rows.filter((r) => !r.active).length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
    const effName = (r: Row) => (r.agentUid ? (agents.get(r.agentUid)?.name ?? '') : '');
    return rows
      .filter((r) => {
        if (filter === 'inactive') return !r.active;
        if (!r.active) return false;
        if (filter === 'noMain') return r.mainUnavailable;
        if (filter === 'usingSub') return r.viaBackup;
        return true;
      })
      .filter((r) => !needle || r.c.name.toLowerCase().includes(needle) || (r.c.code ?? '').toLowerCase().includes(needle))
      .sort((a, b) => {
        if (sort === 'code') return collator.compare(a.c.code ?? '￿', b.c.code ?? '￿');
        if (sort === 'agent') return collator.compare(effName(a) || '￿', effName(b) || '￿');
        if (sort === 'newest') return (b.c.createdAt?.getTime?.() ?? 0) - (a.c.createdAt?.getTime?.() ?? 0);
        return collator.compare(a.c.name, b.c.name);
      });
  }, [rows, q, filter, sort, locale, agents]);

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const pageRows = visible.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  /** Agents that can be picked; the customer's current agent stays listed even if it was deactivated. */
  const agentOptions = (keep: string) =>
    data.staffUsers
      .filter((u) => isAgentAvailable(u) || u.uid === keep)
      .sort((a, b) => a.name.localeCompare(b.name, locale))
      .map((u) => (
        <option key={u.uid} value={u.uid}>
          {isAgentAvailable(u) ? u.name : t('customers.unavailableOption', { name: u.name })}
        </option>
      ));

  function openEditor(c?: Shipper) {
    setErrors({});
    setDraft(
      c
        ? { id: c.id, name: c.name, code: c.code ?? '', primaryKAccountUid: c.primaryKAccountUid ?? '', backupKAccountUid: c.backupKAccountUid ?? '', active: isCustomerActive(c) }
        : EMPTY_DRAFT,
    );
  }

  /** Same rules as the server schema, so most mistakes are caught before the request. */
  function validate(d: Draft): Partial<Record<keyof Draft, string>> {
    const e: Partial<Record<keyof Draft, string>> = {};
    if (!d.name.trim()) e.name = t('customers.errName');
    if (!d.code.trim()) e.code = t('customers.errCode');
    else if (!CUSTOMER_CODE_RE.test(d.code.trim())) e.code = t('errors.code_invalid');
    else {
      const key = d.code.trim().toLowerCase();
      const clash = data.shippers.find((s) => s.id !== d.id && (s.codeLower ?? s.code?.trim().toLowerCase()) === key);
      if (clash) e.code = t('errors.code_exists');
    }
    if (!d.primaryKAccountUid) e.primaryKAccountUid = t('customers.errMain');
    if (d.backupKAccountUid && d.backupKAccountUid === d.primaryKAccountUid) e.backupKAccountUid = t('errors.same_agent');
    return e;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    const res = await save(
      '/api/admin/customers',
      {
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name.trim(),
        code: draft.code.trim(),
        primaryKAccountUid: draft.primaryKAccountUid,
        backupKAccountUid: draft.backupKAccountUid || null,
        active: draft.active,
      },
      'POST',
      t('customers.saved'),
    );
    if (res) {
      setDraft(null);
      data.reload();
    }
  }

  /** Soft delete / restore. Legacy customers without a code must get one first (the server requires it). */
  async function toggleActive(c: Shipper) {
    if (!c.code) {
      setConfirm(null);
      openEditor(c);
      return;
    }
    const nextActive = !isCustomerActive(c);
    const res = await save(
      '/api/admin/customers',
      { id: c.id, name: c.name, code: c.code, primaryKAccountUid: c.primaryKAccountUid, backupKAccountUid: c.backupKAccountUid ?? null, active: nextActive },
      'POST',
      t(nextActive ? 'customers.reactivated' : 'customers.deactivated'),
    );
    if (res) {
      setConfirm(null);
      data.reload();
    }
  }

  return (
    <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
      <div className={styles.pager}>
        <h2>{t('settings.customers')}</h2>
        <Button variant="primary" onClick={() => openEditor()}>
          <Plus size={16} aria-hidden /> {t('customers.add')}
        </Button>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <span className="sr-only">{t('customers.search')}</span>
          <input
            className={ui.input}
            type="search"
            value={q}
            placeholder={t('customers.search')}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label className={styles.tagTitle}>
          <span className={styles.muted}>{t('customers.sort')}</span>
          <select className={`${ui.select} ${styles.compactSelect}`} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {t(s.label)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.filters} role="group" aria-label={t('filters.title')}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={styles.chip}
            aria-pressed={filter === f.key}
            onClick={() => {
              setFilter(f.key);
              setPage(0);
            }}
          >
            {t(f.label)} <span className={`${styles.chipCount} num`}>{counts[f.key]}</span>
          </button>
        ))}
      </div>

      {!data.ready ? (
        <ul className={styles.list} aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className={styles.row}>
              <div className={styles.rowMain}>
                <Skeleton width="40%" height={16} />
                <Skeleton width="65%" height={12} />
              </div>
            </li>
          ))}
        </ul>
      ) : data.error ? (
        <ErrorState onRetry={data.reload} />
      ) : rows.length === 0 ? (
        <EmptyState scene="inbox" title={t('customers.empty')} body={t('customers.emptyBody')} />
      ) : visible.length === 0 ? (
        <EmptyState scene="search" title={t('customers.noResults')} body={t('customers.noResultsBody')} />
      ) : (
        <>
          <ul className={styles.list}>
            {pageRows.map((r) => {
              const c = r.c;
              return (
                <li key={c.id} className={`${styles.row} ${r.active ? '' : styles.rowInactive}`}>
                  <div className={styles.rowMain}>
                    <div className={styles.rowTitle}>
                      <strong>{c.name}</strong>
                      {c.code ? (
                        <bdi className={styles.code} dir="ltr">
                          {c.code}
                        </bdi>
                      ) : (
                        <span className={styles.pill}>{t('customers.noCode')}</span>
                      )}
                      {!r.active ? <span className={styles.pill}>{t('customers.inactive')}</span> : null}
                    </div>
                    <div className={styles.rowMeta}>
                      <span>
                        {t('customers.mainAgent')}:{' '}
                        <span className={r.mainUnavailable ? styles.struck : undefined}>{agentName(c.primaryKAccountUid, c.primaryKAccountName)}</span>
                      </span>
                      {/* The sub agent is shown only when it actually stands in for the main one. */}
                      {r.viaBackup && r.agentUid ? (
                        <span className={styles.rowTitle}>
                          {t('customers.subAgent')}: {agentName(r.agentUid, c.backupKAccountName)} <span className={styles.tagSub}>{t('customers.backupTag')}</span>
                        </span>
                      ) : null}
                      {r.mainUnavailable && !r.agentUid ? (
                        <span className={styles.warnPill}>
                          <AlertTriangle size={12} aria-hidden /> {t('customers.noAgent')}
                        </span>
                      ) : r.mainUnavailable ? (
                        <span className={styles.warnPill}>
                          <AlertTriangle size={12} aria-hidden /> {t('customers.mainUnavailable')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className={styles.rowActions}>
                    <IconButton label={t('customers.edit')} onClick={() => openEditor(c)}>
                      <Pencil size={18} />
                    </IconButton>
                    <IconButton label={r.active ? t('customers.deactivate') : t('customers.reactivate')} onClick={() => setConfirm(c)}>
                      {r.active ? <Power size={18} /> : <RotateCcw size={18} />}
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className={styles.pager}>
            <span className={`${styles.muted} num`}>
              {t('customers.count', { n: visible.length })} · {t('customers.page', { p: current + 1, n: pages })}
            </span>
            {pages > 1 ? (
              <span className={styles.actions}>
                <Button size="small" disabled={current === 0} onClick={() => setPage(current - 1)}>
                  {t('customers.prev')}
                </Button>
                <Button size="small" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                  {t('customers.next')}
                </Button>
              </span>
            ) : null}
          </div>
        </>
      )}

      {/* Add / edit */}
      <AdminSheet
        open={!!draft}
        title={draft?.id ? t('customers.edit') : t('customers.add')}
        confirmLabel={t('settings.save')}
        busy={busy}
        formId="customer-form"
        onClose={() => setDraft(null)}
      >
        {draft ? (
          <form id="customer-form" className={styles.sheetForm} onSubmit={submit} noValidate>
            <Field label={t('customers.name')} htmlFor="cu-name" error={errors.name}>
              <input
                id="cu-name"
                className={ui.input}
                value={draft.name}
                aria-invalid={!!errors.name}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            <Field label={t('customers.code')} htmlFor="cu-code" error={errors.code} hint={t('customers.codeHint')}>
              <input
                id="cu-code"
                className={ui.input}
                dir="ltr"
                value={draft.code}
                aria-invalid={!!errors.code}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
              />
            </Field>
            <Field label={t('customers.mainAgent')} htmlFor="cu-main" error={errors.primaryKAccountUid}>
              <select
                id="cu-main"
                className={ui.select}
                value={draft.primaryKAccountUid}
                aria-invalid={!!errors.primaryKAccountUid}
                onChange={(e) => setDraft({ ...draft, primaryKAccountUid: e.target.value })}
              >
                <option value="">{t('form.choose')}</option>
                {agentOptions(draft.primaryKAccountUid)}
              </select>
            </Field>
            <Field label={`${t('customers.subAgent')} · ${t('common.optional')}`} htmlFor="cu-sub" error={errors.backupKAccountUid}>
              <select
                id="cu-sub"
                className={ui.select}
                value={draft.backupKAccountUid}
                aria-invalid={!!errors.backupKAccountUid}
                onChange={(e) => setDraft({ ...draft, backupKAccountUid: e.target.value })}
              >
                <option value="">{t('customers.subNone')}</option>
                {agentOptions(draft.backupKAccountUid)}
              </select>
            </Field>
          </form>
        ) : null}
      </AdminSheet>

      {/* Soft delete / restore */}
      <AdminSheet
        open={!!confirm}
        title={confirm ? t(isCustomerActive(confirm) ? 'customers.deactivateTitle' : 'customers.reactivateTitle', { name: confirm.name }) : ''}
        confirmLabel={confirm && isCustomerActive(confirm) ? t('customers.deactivate') : t('customers.reactivate')}
        danger={!!confirm && isCustomerActive(confirm)}
        busy={busy}
        onConfirm={() => confirm && void toggleActive(confirm)}
        onClose={() => setConfirm(null)}
      >
        {confirm && isCustomerActive(confirm) ? <p className={styles.muted}>{t('customers.deactivateBody')}</p> : null}
        {confirm && !confirm.code ? <p className={styles.callout}>{t('customers.errCode')}</p> : null}
      </AdminSheet>
    </section>
  );
}
