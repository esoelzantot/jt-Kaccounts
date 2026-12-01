'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, CopyX } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, Field, ui } from '@/components/ui';
import { announceTicketsChanged, api, ApiError } from '@/lib/api';
import { BULK_MAX, parseBulk, safeRegex } from '@/lib/bulk-parse';
import type { DuplicateMatch } from '@/lib/duplicates';
import { isStaff } from '@/lib/permissions';
import { validateExtraFields } from '@/lib/problem-fields';
import styles from './forms.module.css';

export function BulkPasteForm() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const toast = useToast();
  const router = useRouter();
  const staff = isStaff(claims.role);

  const [text, setText] = useState('');
  const [shipperId, setShipperId] = useState('');
  const [problemTypeId, setProblemTypeId] = useState('');
  const [note, setNote] = useState('');
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'skip' | 'create'>('skip');
  const [dups, setDups] = useState<DuplicateMatch[]>([]);
  const [busy, setBusy] = useState(false);

  const regex = useMemo(() => safeRegex(data.settings.waybillRegex), [data.settings.waybillRegex]);
  const parsed = useMemo(() => parseBulk(text, regex, BULK_MAX), [text, regex]);
  const pt = data.problemTypes.find((p) => p.id === problemTypeId);
  const waybillsKey = parsed.rows.map((r) => r.waybill).join(',');

  // Duplicate check, debounced while typing/pasting.
  useEffect(() => {
    setDups([]);
    if (!parsed.rows.length || (staff && !shipperId)) return;
    const id = window.setTimeout(async () => {
      try {
        const res = await api<{ duplicates: DuplicateMatch[] }>('/api/tickets/duplicates', {
          body: { waybills: parsed.rows.map((r) => r.waybill), ...(staff ? { shipperId } : {}) },
        });
        setDups(res.duplicates);
      } catch {
        /* the server re-checks on submit */
      }
    }, 600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waybillsKey, shipperId, staff]);

  const dupSet = new Set(dups.map((d) => d.waybill));
  const createCount = mode === 'skip' ? parsed.rows.filter((r) => !dupSet.has(r.waybill)).length : parsed.rows.length;
  const extraOk = !pt || validateExtraFields(pt.extraFields, extra).ok;

  async function submit() {
    setBusy(true);
    try {
      const res = await api<{ created: { id: string }[]; skipped: DuplicateMatch[] }>('/api/tickets/bulk', {
        body: {
          waybills: parsed.rows.map((r) => r.waybill),
          problemTypeId,
          note: note.trim(),
          extra,
          duplicateMode: mode,
          ...(staff ? { shipperId } : {}),
        },
      });
      announceTicketsChanged();
      toast(t('bulk.result', { created: res.created.length, skipped: res.skipped.length }));
      router.push(`/${locale}/requests`);
    } catch (err) {
      const key = err instanceof ApiError ? (`errors.${err.code}` as Parameters<typeof t>[0]) : null;
      toast(key && t(key) !== key ? t(key) : t('errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.form}>
      <div className={styles.grid2}>
        {staff ? (
          <Field label={t('form.shipper')} htmlFor="b-shipper">
            <select id="b-shipper" className={ui.select} value={shipperId} onChange={(e) => setShipperId(e.target.value)}>
              <option value="">{t('form.choose')}</option>
              {data.shippers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={t('form.problemType')} htmlFor="b-problem">
          <select id="b-problem" className={ui.select} value={problemTypeId} onChange={(e) => setProblemTypeId(e.target.value)}>
            <option value="">{t('form.choose')}</option>
            {data.problemTypes
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === 'ar' ? p.nameAr : p.nameEn}
                </option>
              ))}
          </select>
        </Field>
        {pt?.extraFields.map((f) => (
          <Field key={f.key} htmlFor={`bx-${f.key}`} label={`${locale === 'ar' ? f.labelAr : f.labelEn}${f.required ? ' *' : ''}`}>
            <input id={`bx-${f.key}`} className={ui.input} value={extra[f.key] ?? ''} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
          </Field>
        ))}
      </div>
      <Field label={t('bulk.paste')} hint={t('bulk.pasteHint')} htmlFor="b-text">
        <textarea id="b-text" className={`${ui.textarea} ${styles.mono}`} dir="ltr" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label={t('form.note')} htmlFor="b-note">
        <textarea id="b-note" className={ui.textarea} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      {parsed.rows.length ? (
        <>
          <div className={styles.notes}>
            <strong className="num">{t('bulk.count', { n: parsed.rows.length })}</strong>
            {parsed.repeated.length ? <span>{t('bulk.repeated', { n: parsed.repeated.length })}</span> : null}
            {parsed.overLimit ? <span>{t('bulk.overLimit', { max: BULK_MAX, n: parsed.dropped.length })}</span> : null}
          </div>
          <div className={styles.scrollBox}>
            <table className={styles.previewTable}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('table.waybill')}</th>
                  <th>{t('table.status')}</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.map((r) => {
                  const open = dupSet.has(r.waybill);
                  return (
                    <tr key={r.waybill}>
                      <td className="num">{r.index + 1}</td>
                      <td className={`${styles.mono} num`}>
                        {r.waybill}
                        {r.occurrences > 1 ? <span className={styles.warn}> ×{r.occurrences}</span> : null}
                      </td>
                      <td>
                        {open ? (
                          <span className={styles.bad}>
                            <CopyX size={14} aria-hidden /> {t('bulk.rowOpen')}
                          </span>
                        ) : !r.formatOk ? (
                          <span className={styles.warn}>
                            <AlertTriangle size={14} aria-hidden /> {t('bulk.rowFormat')}
                          </span>
                        ) : (
                          <span className={styles.ok}>
                            <CheckCircle2 size={14} aria-hidden /> {t('bulk.rowOk')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {dups.length ? (
            <Field label={t('bulk.dupMode')}>
              <div className={ui.segmented} role="group">
                <button type="button" aria-pressed={mode === 'skip'} onClick={() => setMode('skip')}>
                  {t('bulk.skip')}
                </button>
                <button type="button" aria-pressed={mode === 'create'} onClick={() => setMode('create')}>
                  {t('bulk.create')}
                </button>
              </div>
            </Field>
          ) : null}
        </>
      ) : null}

      <div className={styles.actions}>
        <Button variant="primary" onClick={() => void submit()} disabled={busy || !createCount || !problemTypeId || !extraOk || (staff && !shipperId)}>
          {busy ? t('form.submitting') : t('bulk.submit', { n: createCount })}
        </Button>
      </div>
    </div>
  );
}
