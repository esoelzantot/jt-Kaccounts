'use client';

import { Fragment, useEffect, useRef } from 'react';
import { Copy, Flame, MessagesSquare } from 'lucide-react';
import type { Ticket } from '@/types';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, StatusBadge, ui } from '@/components/ui';
import { SlaChip } from '@/components/sla/SlaChip';
import { isReplyClockStatus } from '@/lib/sla';
import { addDaysToKey, dateKey, formatDateTime, formatTime } from '@/lib/time';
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

  return (
    <article
      className={s.msg}
      data-side={side}
      data-late={late}
      aria-current={selected}
      tabIndex={0}
      role="button"
      aria-label={`${tk.waybill} · ${pt ? (locale === 'ar' ? pt.nameAr : pt.nameEn) : ''}`}
      onClick={() => onOpen(tk.id)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(tk.id))}
    >
      {showShipper ? <span className={s.sender}>{data.shipperName(tk.shipperId)}</span> : null}
      <div className={s.msgTop}>
        <TagChip pt={pt} />
        {tk.isUrgent ? (
          <span className={`${ui.badge} ${ui.urgent}`}>
            <Flame size={12} aria-hidden /> {t('table.urgent')}
          </span>
        ) : null}
        <span className={`${s.waybill} num`}>{tk.waybill}</span>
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
          {tk.images.map((img) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={img.publicId} src={img.url.replace('/upload/', '/upload/c_fill,w_160,h_160,q_auto,f_auto/')} alt="" loading="lazy" />
          ))}
        </div>
      ) : null}
      {tk.lastReplyPreview ? (
        <div className={s.quote}>
          <strong>{tk.lastReplyByName || 'K Account'}</strong>
          <span dir="auto">{tk.lastReplyPreview}</span>
        </div>
      ) : (
        <div className={`${s.quote} ${s.quoteWaiting}`}>{t('inbox.noReplies')}</div>
      )}
      <div className={s.msgFoot}>
        <StatusBadge status={tk.status} />
        {isReplyClockStatus(tk.status) ? <SlaChip dueAt={tk.replyDueAt} now={now} /> : null}
        <span className={s.spacer} />
        <span className={s.replyCount}>
          <MessagesSquare size={14} aria-hidden />
          {replies === 1 ? t('inbox.reply1') : t('inbox.replies', { n: replies })}
        </span>
        <span className="num">{formatTime(tk.createdAt, locale)}</span>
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
