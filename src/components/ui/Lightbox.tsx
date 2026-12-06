'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import s from './lightbox.module.css';

/**
 * In-app image viewer: images open over the app instead of a new browser tab.
 * Esc closes, arrow keys / swipe move between images, the image toggles zoom on click.
 */
export function Lightbox({
  images,
  downloads,
  index,
  onClose,
}: {
  images: string[];
  /** Download link per image (private storage signs its own); defaults to a Cloudinary attachment URL. */
  downloads?: string[];
  index: number;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [i, setI] = useState(index);
  const [zoom, setZoom] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  const many = images.length > 1;
  const rtl = locale === 'ar';

  const go = useCallback(
    (step: number) => {
      setZoom(false);
      setI((n) => (n + step + images.length) % images.length);
    },
    [images.length],
  );

  useEffect(() => {
    // Capture phase on window so Esc closes only the viewer, not the drawer/inbox underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      } else if (many && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.stopPropagation();
        e.preventDefault();
        const forward = e.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
        go(forward ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
      opener?.focus?.();
    };
  }, [onClose, go, many, rtl]);

  const src = images[i] ?? '';
  // Cloudinary serves the original as a download with fl_attachment.
  const downloadUrl = downloads?.[i] ?? (src.includes('/upload/') ? src.replace('/upload/', '/upload/fl_attachment/') : src);
  const PrevIcon = rtl ? ChevronRight : ChevronLeft;
  const NextIcon = rtl ? ChevronLeft : ChevronRight;

  return createPortal(
    <div
      className={s.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t('lightbox.title')}
      // React events bubble through portals: keep viewer clicks/keys from reaching the card or drawer behind it.
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const start = touchX.current;
        const end = e.changedTouches[0]?.clientX;
        touchX.current = null;
        if (!many || zoom || start === null || end === undefined || Math.abs(end - start) < 50) return;
        // Swipe toward the reading direction's start = next image.
        const swipedLeft = end < start;
        go(swipedLeft !== rtl ? 1 : -1);
      }}
    >
      <div className={s.bar}>
        {many ? (
          <span className={`${s.counter} num`} aria-live="polite">
            {i + 1} / {images.length}
          </span>
        ) : (
          <span />
        )}
        <div className={s.actions}>
          <button type="button" className={s.btn} onClick={() => setZoom((z) => !z)} aria-pressed={zoom} aria-label={zoom ? t('lightbox.zoomOut') : t('lightbox.zoomIn')} title={zoom ? t('lightbox.zoomOut') : t('lightbox.zoomIn')}>
            {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
          </button>
          <a className={s.btn} href={downloadUrl} download aria-label={t('lightbox.download')} title={t('lightbox.download')}>
            <Download size={20} />
          </a>
          <button ref={closeRef} type="button" className={s.btn} onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
            <X size={22} />
          </button>
        </div>
      </div>

      <div className={`${s.stage} ${zoom ? s.zoomed : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={src} src={src} alt="" className={s.img} onClick={() => setZoom((z) => !z)} draggable={false} />
      </div>

      {many ? (
        <>
          <button type="button" className={`${s.nav} ${s.prev}`} onClick={() => go(-1)} aria-label={t('lightbox.prev')}>
            <PrevIcon size={26} />
          </button>
          <button type="button" className={`${s.nav} ${s.next}`} onClick={() => go(1)} aria-label={t('lightbox.next')}>
            <NextIcon size={26} />
          </button>
          <div className={s.strip}>
            {images.map((u, n) => (
              <button key={u} type="button" className={s.thumb} aria-current={n === i} aria-label={`${n + 1} / ${images.length}`} onClick={() => (setZoom(false), setI(n))}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u.replace('/upload/', '/upload/c_fill,w_120,h_120,q_auto,f_auto/')} alt="" />
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>,
    document.body,
  );
}
