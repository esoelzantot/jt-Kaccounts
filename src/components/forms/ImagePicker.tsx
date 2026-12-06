'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { ALLOWED_MIME, compressImage } from '@/lib/image-storage';
import { MAX_IMAGES } from '@/lib/schemas';
import { Button } from '@/components/ui';
import styles from './forms.module.css';

export interface PickedImage {
  file: File;
  url: string;
}

/** Pick up to 3 images, compress them client-side (up to 5 MB each), preview and remove before sending. */
export function ImagePicker({ value, onChange, compact }: { value: PickedImage[]; onChange: (v: PickedImage[]) => void; compact?: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => value.forEach((v) => URL.revokeObjectURL(v.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const files = [...list];
    if (files.some((f) => !ALLOWED_MIME.includes(f.type))) toast(t('errors.imageType'), 'error');
    const room = MAX_IMAGES - value.length;
    if (files.length > room) toast(t('errors.tooManyImages'), 'error');
    const accepted = files.filter((f) => ALLOWED_MIME.includes(f.type)).slice(0, Math.max(0, room));
    setBusy(true);
    try {
      const out: PickedImage[] = [];
      for (const f of accepted) {
        const c = await compressImage(f);
        out.push({ file: c, url: URL.createObjectURL(c) });
      }
      onChange([...value, ...out]);
    } catch {
      toast(t('errors.imageType'), 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className={styles.images}>
      {value.map((img, i) => (
        <figure key={img.url} className={styles.thumb}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.url} alt="" />
          <button
            type="button"
            className={styles.thumbRemove}
            aria-label={t('form.remove')}
            onClick={() => {
              URL.revokeObjectURL(img.url);
              onChange(value.filter((_, j) => j !== i));
            }}
          >
            <X size={14} />
          </button>
        </figure>
      ))}
      {value.length < MAX_IMAGES ? (
        <>
          <input ref={input} type="file" accept={ALLOWED_MIME.join(',')} multiple hidden onChange={(e) => void onFiles(e.target.files)} />
          <Button size={compact ? 'small' : undefined} onClick={() => input.current?.click()} disabled={busy}>
            <ImagePlus size={18} aria-hidden />
            {busy ? t('form.compressing') : compact ? null : t('form.addImages')}
          </Button>
        </>
      ) : null}
    </div>
  );
}
