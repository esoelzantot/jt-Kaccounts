'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { Copy, Flame, MessagesSquare } from 'lucide-react';
import type { Ticket } from '@/types';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, Journey, Lightbox, StatusBadge, ui } from '@/components/ui';
import { SlaChip } from '@/components/sla/SlaChip';
import { isReplyClockStatus } from '@/lib/sla';
import { addDaysToKey, dateKey, formatDateTime, formatTime } from '@/lib/time';
import { useImageSources, type ImageSource } from '@/hooks/useImageSources';
import { TagChip } from './TagChip';
import s from './inbox.module.css';

function dayLabel(key: string, today: string, locale: string, t: (k: 'inbox.today' | 'inbox.yesterday') => string) {
  if (key === today) return t('inbox.today');
  if (key === addDaysToKey(today, -1)) return t('inbox.yesterday');
  return formatDateTime(new Date(`${key}T12:00:00Z`), locale, false);
}

export function RequestBubble({
  tk,
  now,
  side,
  showShipper,
  selected,
  onOpen,
}: {
  tk: Ticket;
  now: Date;
  side: 'in' | 'out';
  showShipper: boolean;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const data = useData();
  const toast = useToast();
  const pt = data.problemTypes.find((p) => p.id === tk.problemTypeId);
  const late = isReplyClockStatus(tk.status) && !!tk.replyDueAt && tk.replyDueAt <= now;
  const replies = tk.replyCount;
  const [viewing, setViewing] = useState<number | null>(null);
  const sources = useImageSources(tk.images, 160);
  const ready = sources.filter((x): x is ImageSource => !!x);

  // The reply clock is our internal promise: staff see it, shippers see the journey instead.
  const viewerIsShipper = side === 'out';

  return (
    <article
      className={s.msg}
      data-side={side}
      data-late={late && !viewerIsShipper}
      data-turn={viewerIsShipper ? tk.status === 'waiting_shipper' : tk.status === 'new' || tk.status === 'waiting_us'}
      aria-current={selected}
      tabIndex={0}
      role="button"
      data-ticket={tk.id}
      aria-label={`${tk.waybill} · ${pt ? (locale === 'ar' ? pt.nameAr : pt.nameEn) : ''} · ${t(`status.${viewerIsShipper && tk.status === 'waiting_shipper' ? 'waiting_you' : tk.status}`)}`}
      onClick={() => onOpen(tk.id)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(tk.id))}
    >
      <div className={s.msgTop}>
        {showShipper ? <span className={s.sender}>{data.shipperName(tk.shipperId)}</span> : null}
        <TagChip pt={pt} size="sm" />
        {tk.isUrgent ? (
          <span className={`${ui.badge} ${ui.urgent} ${ui.badgeSmall}`}>
            <Flame size={11} aria-hidden /> {t('table.urgent')}
          </span>
        ) : null}
        <span className={s.spacer} />
        <time className={`${s.msgTime} num`} dateTime={tk.createdAt.toISOString()}>
          {formatTime(tk.createdAt, locale)}
        </time>
      </div>
      <div className={s.waybillRow}>
        <span className={`${s.waybill} waybill`}>{tk.waybill}</span>
        <button
          type="button"
          className={s.copyBtn}
          aria-label={t('inbox.copy')}
          title={t('inbox.copy')}
          onClick={(e) => {
            e.stopPropagation();
            void navigator.clipboard?.writeText(tk.waybill).then(() => toast(t('inbox.copied')));
          }}
        >
          <Copy size={14} />
        </button>
      </div>
      {tk.note ? (
        <p className={s.note} dir="auto">
          {tk.note}
        </p>
      ) : null}
      {tk.images.length ? (
        <div className={s.thumbs}>
          {tk.images.map((img, n) => {
            const src = sources[n];
            if (!src) return <span key={img.publicId} className={s.thumbBtn} aria-busy="true" />;
            return (
            <button
              key={img.publicId}
              type="button"
              className={s.thumbBtn}
              aria-label={t('lightbox.open')}
              // The card itself opens the thread; a thumbnail opens the image viewer instead.
              onClick={(e) => {
                e.stopPropagation();
                setViewing(ready.indexOf(src));
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src.thumb} alt="" loading="lazy" />
            </button>
            );
          })}
          {viewing !== null && ready.length ? (
            <Lightbox images={ready.map((x) => x.full)} downloads={ready.map((x) => x.download)} index={viewing} onClose={() => setViewing(null)} />
          ) : null}
        </div>
      ) : null}
      <div className={s.msgFoot}>
        <Journey status={tk.status} viewerIsShipper={viewerIsShipper} overdue={late && !viewerIsShipper} />
        <StatusBadge status={tk.status} viewerIsShipper={viewerIsShipper} size="small" />
        {!viewerIsShipper && isReplyClockStatus(tk.status) ? <SlaChip dueAt={tk.replyDueAt} now={now} /> : null}
        <span className={s.spacer} />
        <span className={s.replyCount} data-zero={replies === 0 ? '' : undefined}>
          <MessagesSquare size={13} aria-hidden />
          {replies === 0 ? t('inbox.noReplies') : replies === 1 ? t('inbox.reply1') : t('inbox.replies', { n: replies })}
        </span>
      </div>
    </article>
  );
}

/** The group "chat": requests oldest -> newest with day separators, pinned to the bottom. */
export function Feed({
  tickets,
  now,
  viewerIsShipper,
  showShipper,
  selectedId,
  hasMore,
  onMore,
  onOpen,
  empty,
  scrollKey,
}: {
  tickets: Ticket[];
  now: Date;
  viewerIsShipper: boolean;
  showShipper: boolean;
  selectedId: string | null;
  hasMore: boolean;
  onMore: () => void;
  onOpen: (id: string) => void;
  empty: React.ReactNode;
  scrollKey: string;
}) {
  const { t, locale } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);
  const lastKey = useRef('');
  const today = dateKey(now);

  // Stick to the newest request (like a chat) on open, filter change, or a new arrival.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const changedView = lastKey.current !== scrollKey || lastCount.current === 0;
    const grewAtEnd = tickets.length > lastCount.current && !changedView;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (changedView || (grewAtEnd && nearBottom)) el.scrollTop = el.scrollHeight;
    lastCount.current = tickets.length;
    lastKey.current = scrollKey;
  }, [tickets.length, scrollKey]);

  let prevDay = '';
  return (
    <div className={s.feed} ref={ref} role="feed" aria-busy={false}>
      {hasMore ? (
        <Button size="small" className={s.loadEarlier} onClick={onMore}>
          {t('inbox.loadEarlier')}
        </Button>
      ) : null}
      {tickets.length === 0
        ? empty
        : tickets.map((tk) => {
            const day = dateKey(tk.createdAt);
            const sep = day !== prevDay;
            prevDay = day;
            return (
              <Fragment key={tk.id}>
                {sep ? <div className={s.daySep}>{dayLabel(day, today, locale, t)}</div> : null}
                <RequestBubble tk={tk} now={now} side={viewerIsShipper ? 'out' : 'in'} showShipper={showShipper} selected={selectedId === tk.id} onOpen={onOpen} />
              </Fragment>
            );
          })}
    </div>
  );
}
