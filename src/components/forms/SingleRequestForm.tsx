'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, Field, ui } from '@/components/ui';
import { announceTicketsChanged, api, ApiError } from '@/lib/api';
import { matchesFormat, normalizeWaybill, safeRegex } from '@/lib/bulk-parse';
import type { DuplicateMatch } from '@/lib/duplicates';
import { imageStorage } from '@/lib/image-storage';
import { isStaff } from '@/lib/permissions';
import { validateExtraFields, type FieldError } from '@/lib/problem-fields';
import { ImagePicker, type PickedImage } from './ImagePicker';
import { DuplicateWarning } from './DuplicateWarning';
import styles from './forms.module.css';
import { errorMessage } from '@/lib/errorMessage';

export function SingleRequestForm() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const toast = useToast();
  const router = useRouter();
  const staff = isStaff(claims.role);

  const [shipperId, setShipperId] = useState('');
  const [waybill, setWaybill] = useState('');
  const [problemTypeId, setProblemTypeId] = useState('');
  const [note, setNote] = useState('');
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [images, setImages] = useState<PickedImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<DuplicateMatch | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldError[]>([]);

  const regex = useMemo(() => safeRegex(data.settings.waybillRegex), [data.settings.waybillRegex]);
  const normalized = normalizeWaybill(waybill);
  const formatWarn = normalized.length >= 3 && !matchesFormat(normalized, regex);
  const pt = data.problemTypes.find((p) => p.id === problemTypeId);
  const activeTypes = data.problemTypes.filter((p) => p.active);

  async function submit(opts: { force?: boolean; followUpOfTicketId?: string } = {}) {
    setBusy(true);
    try {
      // Only pre-check when images would be uploaded first; otherwise the create call answers 409 duplicate itself.
      if (images.length && !opts.force && !opts.followUpOfTicketId) {
        const { duplicates } = await api<{ duplicates: DuplicateMatch[] }>('/api/tickets/duplicates', {
          body: { waybills: [normalized], ...(staff ? { shipperId } : {}) },
        });
        if (duplicates[0]) {
          setDup(duplicates[0]);
          return;
        }
      }
      const uploaded = await imageStorage.upload(
        images.map((i) => i.file),
        staff ? { shipperId } : {},
      );
      const res = await api<{ ticketId: string; followUp: boolean }>('/api/tickets', {
        body: {
          waybill: normalized,
          problemTypeId,
          note: note.trim(),
          images: uploaded,
          extra,
          ...(staff ? { shipperId } : {}),
          force: !!opts.force,
          ...(opts.followUpOfTicketId ? { followUpOfTicketId: opts.followUpOfTicketId } : {}),
        },
      });
      announceTicketsChanged();
      toast(res.followUp ? t('form.followedUp') : t('form.created'));
      router.push(`/${locale}/requests?ticket=${res.ticketId}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'duplicate') {
        const d = (err.details as { duplicates?: DuplicateMatch[] } | undefined)?.duplicates?.[0];
        if (d) return setDup(d);
      }
      toast(errorMessage(t, err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pt) {
      const res = validateExtraFields(pt.extraFields, extra);
      if (!res.ok) return setFieldErrors(res.errors);
    }
    setFieldErrors([]);
    void submit();
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate={false}>
      <div className={styles.grid2}>
        {staff ? (
          <Field label={t('form.shipper')} htmlFor="shipper">
            <select id="shipper" className={ui.select} required value={shipperId} onChange={(e) => setShipperId(e.target.value)}>
              <option value="">{t('form.choose')}</option>
              {data.shippers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={t('form.waybill')} htmlFor="waybill" warning={formatWarn ? t('form.formatWarning') : undefined}>
          <input
            id="waybill"
            className={`${ui.input} ${styles.mono}`}
            dir="ltr"
            required
            minLength={3}
            maxLength={40}
            autoComplete="off"
            value={waybill}
            onChange={(e) => {
              setWaybill(e.target.value);
              setDup(null);
            }}
          />
        </Field>
        <Field label={t('form.problemType')} htmlFor="problem">
          <select id="problem" className={ui.select} required value={problemTypeId} onChange={(e) => setProblemTypeId(e.target.value)}>
            <option value="">{t('form.choose')}</option>
            {activeTypes.map((p) => (
              <option key={p.id} value={p.id}>
                {locale === 'ar' ? p.nameAr : p.nameEn}
              </option>
            ))}
          </select>
        </Field>
        {pt?.extraFields.map((f) => {
          const err = fieldErrors.find((e) => e.key === f.key);
          return (
            <Field
              key={f.key}
              htmlFor={`x-${f.key}`}
              label={`${locale === 'ar' ? f.labelAr : f.labelEn}${f.required ? ' *' : ''}`}
              error={err ? (err.code === 'number' ? t('form.numberInvalid') : t('form.required')) : undefined}
            >
              <input
                id={`x-${f.key}`}
                className={ui.input}
                inputMode={f.type === 'number' ? 'decimal' : undefined}
                dir={f.type === 'number' ? 'ltr' : undefined}
                required={f.required}
                value={extra[f.key] ?? ''}
                onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}
              />
            </Field>
          );
        })}
      </div>
      <Field label={t('form.note')} htmlFor="note">
        <textarea id="note" className={ui.textarea} maxLength={2000} value={note} placeholder={t('form.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label={t('form.images')} hint={t('form.imagesHint')}>
        <ImagePicker value={images} onChange={setImages} />
      </Field>

      {dup ? (
        <DuplicateWarning
          match={dup}
          busy={busy}
          onCancel={() => setDup(null)}
          onOpen={() => router.push(`/${locale}/requests?ticket=${dup.ticketId}`)}
          onFollowUp={() => void submit({ followUpOfTicketId: dup.ticketId })}
          onCreateAnyway={() => void submit({ force: true })}
        />
      ) : (
        <div className={styles.actions}>
          <Button type="submit" variant="primary" disabled={busy || !normalized || !problemTypeId || (staff && !shipperId)}>
            {busy ? t('form.submitting') : t('form.submit')}
          </Button>
        </div>
      )}
    </form>
  );
}
