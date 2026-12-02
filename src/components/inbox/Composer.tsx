'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ClipboardList, ImagePlus, SendHorizontal, X } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { DuplicateWarning } from '@/components/forms/DuplicateWarning';
import { ui } from '@/components/ui';
import { announceTicketsChanged, api, ApiError } from '@/lib/api';
import { matchesFormat, normalizeWaybill, safeRegex } from '@/lib/bulk-parse';
import type { DuplicateMatch } from '@/lib/duplicates';
import { ALLOWED_MIME, compressImage, imageStorage } from '@/lib/image-storage';
import { validateExtraFields } from '@/lib/problem-fields';
import { MAX_IMAGES } from '@/lib/schemas';
import { tagSoftVar, tagVar } from '@/lib/tags';
import s from './inbox.module.css';
import f from '@/components/forms/forms.module.css';
import { errorMessage } from '@/lib/errorMessage';

/**
 * New request, sent like a WhatsApp message: pick a tag, type the waybill and
 * what happened, attach photos, send. Duplicate check runs before sending.
 */
export function Composer({ shipperId, onCreated, onOpen }: { shipperId: string | null; onCreated: (id: string) => void; onOpen: (id: string) => void }) {
  const { t, locale } = useI18n();
  const data = useData();
  const toast = useToast();
  const [tag, setTag] = useState('');
  const [waybill, setWaybill] = useState('');
  const [note, setNote] = useState('');
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [images, setImages] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<DuplicateMatch | null>(null);
  // Phones: start as one input; open the tag row and note once the user engages.
  const [active, setActive] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const tags = data.problemTypes.filter((p) => p.active);
  const pt = tags.find((p) => p.id === tag);
  const regex = useMemo(() => safeRegex(data.settings.waybillRegex), [data.settings.waybillRegex]);
  const wb = normalizeWaybill(waybill);
  const formatWarn = wb.length >= 3 && !matchesFormat(wb, regex);
  const extraOk = !pt || validateExtraFields(pt.extraFields, extra).ok;
  const ready = !!shipperId && !!pt && wb.length >= 3 && extraOk && !busy;

  const errText = (err: unknown) => errorMessage(t, err);

  function reset() {
    images.forEach((i) => URL.revokeObjectURL(i.url));
    setWaybill('');
    setNote('');
    setExtra({});
    setImages([]);
    setDup(null);
    setActive(false);
  }

  async function send(opts: { force?: boolean; followUpOfTicketId?: string } = {}) {
    if (!shipperId || !pt) return;
    setBusy(true);
    try {
      // Only pre-check when images would be uploaded first; otherwise the create call answers 409 duplicate itself.
      if (images.length && !opts.force && !opts.followUpOfTicketId) {
        const { duplicates } = await api<{ duplicates: DuplicateMatch[] }>('/api/tickets/duplicates', { body: { waybills: [wb], shipperId } });
        if (duplicates[0]) {
          setDup(duplicates[0]);
          return;
        }
      }
      const uploaded = await imageStorage.upload(
        images.map((i) => i.file),
        {},
      );
      const res = await api<{ ticketId: string; followUp: boolean }>('/api/tickets', {
        body: { waybill: wb, problemTypeId: pt.id, note: note.trim(), images: uploaded, extra, shipperId, force: !!opts.force, ...(opts.followUpOfTicketId ? { followUpOfTicketId: opts.followUpOfTicketId } : {}) },
      });
      announceTicketsChanged();
      toast(res.followUp ? t('form.followedUp') : t('form.created'));
      reset();
      if (res.followUp) onOpen(res.ticketId);
      else onCreated(res.ticketId);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'duplicate') {
        const d = (err.details as { duplicates?: DuplicateMatch[] } | undefined)?.duplicates?.[0];
        if (d) return setDup(d);
      }
      toast(errText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_IMAGES - images.length;
    const accepted = [...list].filter((x) => ALLOWED_MIME.includes(x.type)).slice(0, room);
    if (accepted.length < list.length) toast(t('errors.imageType'), 'error');
    try {
      const out: { file: File; url: string }[] = [];
      for (const file of accepted) {
        const c = await compressImage(file);
        out.push({ file: c, url: URL.createObjectURL(c) });
      }
      setImages((prev) => [...prev, ...out]);
    } catch {
      toast(t('errors.imageType'), 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  if (!shipperId) return <div className={s.composerHint}>{t('inbox.pickGroup')}</div>;

  return (
    <form
      className={`${s.composer} ${active || tag || waybill || note ? s.composerOpen : ''}`}
      onFocus={() => setActive(true)}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void send();
      }}
    >
      {dup ? (
        <DuplicateWarning
          match={dup}
          busy={busy}
          onCancel={() => setDup(null)}
          onOpen={() => {
            setDup(null);
            onOpen(dup.ticketId);
          }}
          onFollowUp={() => void send({ followUpOfTicketId: dup.ticketId })}
          onCreateAnyway={() => void send({ force: true })}
        />
      ) : null}

      <div className={`${s.chipsRow} ${s.chipsWrap} ${s.composerMore}`} role="radiogroup" aria-label={t('inbox.pickTag')}>
        {tags.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={tag === p.id}
            aria-pressed={tag === p.id}
            className={s.filterChip}
            style={{ ['--tag' as string]: tagVar(p.colorSlot), ['--tag-soft' as string]: tagSoftVar(p.colorSlot) }}
            onClick={() => setTag(tag === p.id ? '' : p.id)}
          >
            <span className={s.tagDot} aria-hidden />
            {locale === 'ar' ? p.nameAr : p.nameEn}
          </button>
        ))}
        <Link href={`/${locale}/requests/new?mode=bulk`} className={`${s.filterChip}`} title={t('inbox.bulk')}>
          <ClipboardList size={15} aria-hidden /> {t('inbox.bulk')}
        </Link>
      </div>

      {pt?.extraFields.length ? (
        <div className={s.extraRow}>
          {pt.extraFields.map((x) => (
            <input
              key={x.key}
              className={ui.input}
              aria-label={locale === 'ar' ? x.labelAr : x.labelEn}
              placeholder={`${locale === 'ar' ? x.labelAr : x.labelEn}${x.required ? ' *' : ''}`}
              inputMode={x.type === 'number' ? 'decimal' : undefined}
              dir={x.type === 'number' ? 'ltr' : undefined}
              value={extra[x.key] ?? ''}
              onChange={(e) => setExtra({ ...extra, [x.key]: e.target.value })}
            />
          ))}
        </div>
      ) : null}

      {images.length ? (
        <div className={s.previews}>
          {images.map((img, i) => (
            <figure key={img.url} className={f.thumb}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" />
              <button
                type="button"
                className={f.thumbRemove}
                aria-label={t('form.remove')}
                onClick={() => {
                  URL.revokeObjectURL(img.url);
                  setImages(images.filter((_, j) => j !== i));
                }}
              >
                <X size={14} />
              </button>
            </figure>
          ))}
        </div>
      ) : null}

      <div className={s.composerRow}>
        <div className={s.waybillCell}>
          <input
            className={`${s.composerInput} ${s.composerWaybill}`}
            dir="ltr"
            value={waybill}
            onChange={(e) => {
              setWaybill(e.target.value);
              setDup(null);
            }}
            placeholder={t('inbox.waybillPh')}
            aria-label={t('form.waybill')}
            autoComplete="off"
          />
        </div>
        <textarea
          className={`${s.composerInput} ${s.composerMore}`}
          rows={1}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            e.target.style.blockSize = 'auto';
            e.target.style.blockSize = `${Math.min(140, e.target.scrollHeight + 2)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && ready) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={t('inbox.notePh')}
          aria-label={t('form.note')}
        />
        <input ref={fileRef} type="file" hidden multiple accept={ALLOWED_MIME.join(',')} onChange={(e) => void addFiles(e.target.files)} />
        <button type="button" className={s.attachBtn} aria-label={t('form.addImages')} title={t('form.imagesHint')} disabled={images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
          <ImagePlus size={19} />
        </button>
        <button type="submit" className={s.sendBtn} aria-label={t('inbox.send')} title={!pt ? t('inbox.pickTag') : t('inbox.send')} disabled={!ready}>
          <SendHorizontal size={20} />
        </button>
      </div>
      {formatWarn ? <span className={s.warnLine}>{t('form.formatWarning')}</span> : null}
    </form>
  );
}
