'use client';

import { Eye, Flame, MessageSquareReply } from 'lucide-react';
import type { Ticket } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import { useData } from '@/components/providers/DataProvider';
import { Button, StatusBadge, ui } from '@/components/ui';
import { SlaChip } from '@/components/sla/SlaChip';
import { ReminderCell } from '@/components/table/RequestsTable';
import { formatDateTime } from '@/lib/time';
import { isReplyClockStatus } from '@/lib/sla';
import styles from './cards.module.css';

/** Compact-screen version of the table: one grid card per request. */
export function RequestCards({ tickets, now, staff, onView }: { tickets: Ticket[]; now: Date; staff: boolean; onView: (id: string) => void }) {
  const { t, locale } = useI18n();
  const data = useData();
  return (
    <ul className={styles.list}>
      {tickets.map((tk) => {
        const overdue = isReplyClockStatus(tk.status) && !!tk.replyDueAt && tk.replyDueAt <= now;
        return (
          <li key={tk.id} className={`${styles.card} ${overdue ? styles.overdue : ''}`}>
            <div className={styles.top}>
              <span className={`${styles.waybill} num`}>{tk.waybill}</span>
              <StatusBadge status={tk.status} />
            </div>
            <div className={styles.meta}>
              <span>{data.problemName(tk.problemTypeId)}</span>
              {tk.isUrgent ? (
                <span className={`${ui.badge} ${ui.urgent}`}>
                  <Flame size={12} aria-hidden /> {t('table.urgent')}
                </span>
              ) : null}
              {isReplyClockStatus(tk.status) ? <SlaChip dueAt={tk.replyDueAt} now={now} /> : null}
            </div>
            {staff ? <span className={styles.shipper}>{data.shipperName(tk.shipperId)}</span> : null}
            <p className={styles.reply}>
              <MessageSquareReply size={15} aria-hidden />
              <span dir="auto">{tk.lastReplyPreview || <em className={styles.muted}>{t('table.noReply')}</em>}</span>
            </p>
            <div className={styles.bottom}>
              <span className={`${styles.muted} num`}>{formatDateTime(tk.createdAt, locale)}</span>
              {tk.reminderAt ? <ReminderCell at={tk.reminderAt} now={now} /> : null}
              <Button size="small" onClick={() => onView(tk.id)} className={styles.view}>
                <Eye size={16} aria-hidden /> {t('table.view')}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function CardsSkeleton() {
  return (
    <ul className={styles.list} aria-busy="true">
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className={styles.card}>
          <span className={ui.skeleton} style={{ inlineSize: '55%', blockSize: 16 }} />
          <span className={ui.skeleton} style={{ inlineSize: '35%', blockSize: 12 }} />
          <span className={ui.skeleton} style={{ inlineSize: '80%', blockSize: 12 }} />
        </li>
      ))}
    </ul>
  );
}
