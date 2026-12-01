'use client';

import { AlarmClock, ArrowRightLeft, Lock, ShieldAlert, Users } from 'lucide-react';
import type { TicketImage } from '@/types';
import type { TimelineItem } from '@/hooks/useTicketDetail';
import { useI18n } from '@/components/providers/I18nProvider';
import { EmptyState, StatusBadge } from '@/components/ui';
import { formatDateTime, formatTime } from '@/lib/time';
import styles from './drawer.module.css';

function Images({ images }: { images: TicketImage[] }) {
  if (!images?.length) return null;
  return (
    <div className={styles.imgs}>
      {images.map((img) => (
        <a key={img.publicId} href={img.url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.url.replace('/upload/', '/upload/c_fill,w_240,h_240,q_auto,f_auto/')} alt="" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

/**
 * One request's conversation as chat bubbles. The viewer's own side sits on
 * the end (like WhatsApp); status changes and system events are small pills.
 */
export function Timeline({ items, viewerIsStaff }: { items: TimelineItem[]; viewerIsStaff: boolean }) {
  const { t, locale } = useI18n();
  if (!items.length) return <EmptyState scene="inbox" title={t('empty.timeline')} />;

  return (
    <ol className={styles.timeline}>
      {items.map((it) => {
        const time = <time className={`${styles.time} num`} title={formatDateTime(it.createdAt, locale)}>{formatTime(it.createdAt, locale)}</time>;

        if (it.kind === 'note') {
          return (
            <li key={`n-${it.id}`} className={`${styles.bubble} ${styles.note}`} data-side="out">
              <div className={styles.itemHead}>
                <Lock size={13} aria-hidden />
                <strong>{it.authorName}</strong>
                <span className={styles.noteTag}>{t('events.internal')}</span>
              </div>
              <p className={styles.text} dir="auto">
                {it.text}
              </p>
              <Images images={it.images} />
              {time}
            </li>
          );
        }

        const meta = it.meta ?? {};
        switch (it.type) {
          case 'shipper_message':
          case 'staff_reply': {
            const staffSide = it.type === 'staff_reply';
            const own = staffSide === viewerIsStaff;
            const verb = meta.kind === 'created' ? t('events.created') : meta.kind === 'follow_up' ? t('events.followUp') : null;
            return (
              <li key={it.id} className={`${styles.bubble} ${staffSide ? styles.staff : styles.shipper} ${meta.kind === 'created' ? styles.opening : ''}`} data-side={own ? 'out' : 'in'}>
                <div className={styles.itemHead}>
                  <strong>{it.onBehalfOfName ? t('drawer.onBehalf', { name: it.authorName, of: it.onBehalfOfName }) : it.authorName}</strong>
                  {verb ? <span className={styles.verb}>{verb}</span> : null}
                </div>
                {it.text ? (
                  <p className={styles.text} dir="auto">
                    {it.text}
                  </p>
                ) : null}
                <Images images={it.images} />
                {time}
              </li>
            );
          }
          case 'status_change':
            return (
              <li key={it.id} className={styles.system}>
                <ArrowRightLeft size={13} aria-hidden />
                {meta.autoClosed ? (
                  <span>{t('events.autoClosed', { days: String(meta.days ?? '') })}</span>
                ) : (
                  <span className={styles.sysLine}>
                    {meta.auto ? t('events.autoStatus') : `${it.authorName} · ${t('events.statusChange')}`}
                    {it.to ? <StatusBadge status={it.to} /> : null}
                  </span>
                )}
                {it.text ? <em className={styles.sysNote}>“{it.text}”</em> : null}
                {time}
              </li>
            );
          case 'reminder_set':
            if (!viewerIsStaff) return null;
            return (
              <li key={it.id} className={styles.system}>
                <AlarmClock size={13} aria-hidden />
                <span>
                  {it.authorName} · {meta.at ? t('events.reminderSet', { at: formatDateTime(new Date(String(meta.at)), locale) }) : t('events.reminderCleared')}
                </span>
                {time}
              </li>
            );
          case 'sla_breached':
            if (!viewerIsStaff) return null;
            return (
              <li key={it.id} className={`${styles.system} ${styles.breach}`}>
                <ShieldAlert size={13} aria-hidden />
                <span>{t('events.slaBreached')}</span>
                {time}
              </li>
            );
          case 'delegate_change':
            return (
              <li key={it.id} className={styles.system}>
                <Users size={13} aria-hidden />
                <span>
                  {meta.action === 'ended'
                    ? t('events.delegateEnded', { to: String(meta.toName ?? ''), from: String(meta.fromName ?? '') })
                    : t('events.delegateAssigned', {
                        to: String(meta.toName ?? ''),
                        from: String(meta.fromName ?? ''),
                        end: meta.endAt ? formatDateTime(new Date(String(meta.endAt)), locale) : '',
                      })}
                </span>
                {time}
              </li>
            );
        }
        return null;
      })}
    </ol>
  );
}
