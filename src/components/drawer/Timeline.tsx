'use client';

import { Fragment, useState } from 'react';
import { AlarmClock, ArrowRightLeft, Check, Clock3, Lock, RotateCw, ShieldAlert, Trash2, TriangleAlert, Users } from 'lucide-react';
import type { TicketImage } from '@/types';
import type { TimelineItem } from '@/hooks/useTicketDetail';
import { useImageSources, type ImageSource } from '@/hooks/useImageSources';
import { useI18n } from '@/components/providers/I18nProvider';
import { EmptyState, Lightbox, StatusBadge } from '@/components/ui';
import { addDaysToKey, dateKey, formatDateTime, formatTime } from '@/lib/time';
import { initials } from '@/components/inbox/ShipperRail';
import styles from './drawer.module.css';

function Images({ images }: { images: TicketImage[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const sources = useImageSources(images, 240);
  if (!images?.length) return null;
  const ready = sources.filter((x): x is ImageSource => !!x);
  return (
    <div className={styles.imgs}>
      {images.map((img, n) => {
        const src = sources[n];
        return src ? (
          <button key={img.publicId} type="button" className={styles.imgBtn} aria-label={t('lightbox.open')} onClick={() => setOpen(ready.indexOf(src))}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src.thumb} alt="" loading="lazy" />
          </button>
        ) : (
          <span key={img.publicId} className={styles.imgBtn} aria-busy="true" />
        );
      })}
      {open !== null && ready.length ? (
        <Lightbox images={ready.map((x) => x.full)} downloads={ready.map((x) => x.download)} index={open} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  );
}

/** Who a bubble belongs to, for grouping; system events break a group. */
function bubbleKey(it: TimelineItem): string {
  if (it.kind === 'note') return `note:${it.authorUid}`;
  if (it.type === 'shipper_message' || it.type === 'staff_reply') return `${it.type}:${it.authorUid}:${it.onBehalfOfUid ?? ''}`;
  return '';
}

/** One chat row: initials avatar + tinted bubble. Header (name, type pill, time) shows only on the first of a group. */
function Bubble({
  kind,
  side,
  cont,
  name,
  pill,
  verb,
  time,
  sent,
  children,
}: {
  kind: 'shipper' | 'staff' | 'note';
  side: 'in' | 'out';
  cont: boolean;
  name: string;
  pill: React.ReactNode;
  verb?: string | null;
  time: React.ReactNode;
  sent?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <li className={styles.row} data-kind={kind} data-side={side} data-cont={cont ? '' : undefined}>
      <span className={`${styles.avatar} ${kind === 'staff' ? styles.avatarAgent : ''}`} aria-hidden>
        {/* The J&T team speaks through the support mascot; shippers keep their initials. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {kind === 'staff' ? <img src="/brand/rabbit-agent.webp" alt="" width={32} height={32} /> : initials(name)}
      </span>
      <div className={styles.bubble}>
        {cont ? (
          <span className="sr-only">{name}</span>
        ) : (
          <div className={styles.itemHead}>
            <strong>{name}</strong>
            <span className={styles.rolePill}>{pill}</span>
            {verb ? <span className={styles.verb}>{verb}</span> : null}
            {time}
          </div>
        )}
        {children}
        {cont || sent ? (
          <span className={styles.stamp}>
            {cont ? time : null}
            {sent ? <Check size={13} strokeWidth={2.5} aria-label={t('drawer.sent')} /> : null}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/**
 * One request's conversation as chat bubbles. The viewer's own side sits on
 * the end (like WhatsApp); status changes and system events are small pills.
 */
export function Timeline({ items, viewerIsStaff, children }: { items: TimelineItem[]; viewerIsStaff: boolean; children?: React.ReactNode }) {
  const { t, locale } = useI18n();
  if (!items.length && !children) return <EmptyState scene="inbox" title={t('empty.timeline')} />;
  const today = dateKey(new Date());
  let prevDay = '';
  // Grouping: consecutive bubbles from the same author (same kind, same day, within 10 minutes) share one avatar + header.
  let prevWho = '';
  let prevAt = 0;

  return (
    <ol className={styles.timeline}>
      {items.map((it) => {
        // Day separators, like a chat app.
        const day = dateKey(it.createdAt);
        const sep =
          day !== prevDay ? (
            <li className={styles.daySep} aria-hidden={false}>
              {day === today ? t('inbox.today') : day === addDaysToKey(today, -1) ? t('inbox.yesterday') : formatDateTime(new Date(`${day}T12:00:00Z`), locale, false)}
            </li>
          ) : null;
        prevDay = day;
        const who = bubbleKey(it);
        const cont = !sep && !!who && who === prevWho && it.createdAt.getTime() - prevAt < 10 * 60_000;
        prevWho = who;
        prevAt = it.createdAt.getTime();
        return (
          <Fragment key={`${it.kind}-${it.id}`}>
            {sep}
            {renderItem(it, cont)}
          </Fragment>
        );
      })}
      {children}
    </ol>
  );

  function renderItem(it: TimelineItem, cont: boolean) {
        const time = <time className={`${styles.time} num`} title={formatDateTime(it.createdAt, locale)}>{formatTime(it.createdAt, locale)}</time>;

        if (it.kind === 'note') {
          return (
            <Bubble key={`n-${it.id}`} kind="note" side="out" cont={cont} name={it.authorName} pill={<><Lock size={11} aria-hidden /> {t('events.internal')}</>} time={time}>
              <p className={styles.text} dir="auto">
                {it.text}
              </p>
              <Images images={it.images} />
            </Bubble>
          );
        }

        const meta = it.meta ?? {};
        switch (it.type) {
          case 'shipper_message':
          case 'staff_reply': {
            const staffSide = it.type === 'staff_reply';
            const own = staffSide === viewerIsStaff;
            const verb = meta.kind === 'created' ? t('events.created') : meta.kind === 'follow_up' ? t('events.followUp') : null;
            const name = it.onBehalfOfName ? t('drawer.onBehalf', { name: it.authorName, of: it.onBehalfOfName }) : it.authorName;
            return (
              <Bubble
                key={it.id}
                kind={staffSide ? 'staff' : 'shipper'}
                side={own ? 'out' : 'in'}
                cont={cont && !verb}
                name={name}
                pill={staffSide ? t('drawer.team') : t('roles.shipper')}
                verb={verb}
                time={time}
                sent={own}
              >
                {it.text ? (
                  <p className={styles.text} dir="auto">
                    {it.text}
                  </p>
                ) : null}
                <Images images={it.images} />
              </Bubble>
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
  }
}

export interface PendingMessage {
  key: string;
  text: string;
  previews: string[];
  internal: boolean;
  state: 'sending' | 'failed';
}

/** A message the user just sent, shown immediately (optimistic) until the server copy arrives. */
export function PendingBubble({ msg, staff = false, onRetry, onDiscard }: { msg: PendingMessage; staff?: boolean; onRetry: () => void; onDiscard: () => void }) {
  const { t } = useI18n();
  const failed = msg.state === 'failed';
  return (
    <li
      className={`${styles.row} ${styles.pending}`}
      data-kind={msg.internal ? 'note' : staff ? 'staff' : 'shipper'}
      data-side="out"
      data-cont=""
      data-failed={failed ? '' : undefined}
      aria-live="polite"
    >
      <span className={styles.avatar} aria-hidden />
      <div className={styles.bubble}>
        {msg.text ? (
          <p className={styles.text} dir="auto">
            {msg.text}
          </p>
        ) : null}
        {msg.previews.length ? (
          <div className={styles.imgs}>
            {msg.previews.map((u) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={u} src={u} alt="" />
            ))}
          </div>
        ) : null}
        {failed ? (
          <span className={styles.failedRow} role="alert">
            <TriangleAlert size={13} aria-hidden /> {t('drawer.failed')}
            <button type="button" onClick={onRetry}>
              <RotateCw size={13} aria-hidden /> {t('errors.retry')}
            </button>
            <button type="button" onClick={onDiscard} aria-label={t('form.remove')}>
              <Trash2 size={13} aria-hidden />
            </button>
          </span>
        ) : (
          <span className={styles.stamp}>
            <span className={styles.time}>{t('drawer.sending')}</span>
            <Clock3 size={12} aria-hidden />
          </span>
        )}
      </div>
    </li>
  );
}
