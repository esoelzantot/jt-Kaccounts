'use client';

import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, BellRing, Copy, Eye, Flame } from 'lucide-react';
import type { Ticket } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import { useData } from '@/components/providers/DataProvider';
import { IconButton, StatusBadge, ui } from '@/components/ui';
import { SlaChip } from '@/components/sla/SlaChip';
import { formatDateTime, formatTime } from '@/lib/time';
import { isReplyClockStatus } from '@/lib/sla';
import styles from './table.module.css';

const col = createColumnHelper<Ticket>();

export interface TableProps {
  tickets: Ticket[];
  offset: number;
  now: Date;
  staff: boolean;
  sortDir: 'asc' | 'desc';
  dateSortable: boolean;
  onToggleDateSort: () => void;
  onView: (id: string) => void;
}

export function ReminderCell({ at, now }: { at: Date | null; now: Date }) {
  const { locale } = useI18n();
  if (!at) return <span className={styles.muted}>—</span>;
  const due = at.getTime() <= now.getTime();
  return (
    <span className={`${styles.reminder} ${due ? styles.reminderDue : ''}`}>
      {due ? <BellRing size={14} aria-hidden /> : null}
      <span className="num">{formatDateTime(at, locale)}</span>
    </span>
  );
}

export function RequestsTable({ tickets, offset, now, staff, sortDir, dateSortable, onToggleDateSort, onView }: TableProps) {
  const { t, locale } = useI18n();
  const data = useData();
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo(
    () => [
      col.display({
        id: 'index',
        header: () => t('table.index'),
        cell: (c) => <span className={`${styles.muted} num`}>{offset + c.row.index + 1}</span>,
      }),
      col.accessor('createdAt', {
        id: 'date',
        enableSorting: false,
        header: () =>
          dateSortable ? (
            <button type="button" className={styles.sortBtn} onClick={onToggleDateSort}>
              {t('table.date')}
              {sortDir === 'desc' ? <ArrowDown size={14} aria-hidden /> : <ArrowUp size={14} aria-hidden />}
            </button>
          ) : (
            t('table.date')
          ),
        cell: (c) => (
          <span className={`${styles.date} num`}>
            <span>{formatDateTime(c.getValue(), locale, false)}</span>
            <span className={styles.muted}>{formatTime(c.getValue(), locale)}</span>
          </span>
        ),
      }),
      col.accessor('waybill', {
        header: () => t('table.waybill'),
        cell: (c) => (
          <span className={styles.waybillCell}>
            <span className={`${styles.waybill} num`}>{c.getValue()}</span>
            {c.row.original.isUrgent ? (
              <span className={`${ui.badge} ${ui.urgent} ${styles.tiny}`} title={t('table.urgent')}>
                <Flame size={12} aria-hidden />
              </span>
            ) : null}
            {c.row.original.duplicateOfTicketId ? <Copy size={13} className={styles.muted} aria-label={t('drawer.duplicateOf')} /> : null}
          </span>
        ),
      }),
      ...(staff
        ? [
            col.accessor((r) => data.shipperName(r.shipperId), {
              id: 'shipper',
              header: () => t('table.shipper'),
              cell: (c) => <span className={styles.clip}>{c.getValue()}</span>,
            }),
          ]
        : []),
      col.accessor((r) => data.problemName(r.problemTypeId), {
        id: 'problem',
        header: () => t('table.problem'),
        cell: (c) => <span className={styles.clip}>{c.getValue()}</span>,
      }),
      col.accessor('note', {
        header: () => t('table.note'),
        enableSorting: false,
        cell: (c) => (
          <span className={`${styles.clip} ${styles.soft}`} title={c.getValue()} dir="auto">
            {c.getValue() || '—'}
          </span>
        ),
      }),
      col.accessor('lastReplyPreview', {
        id: 'reply',
        header: () => t('table.reply'),
        enableSorting: false,
        cell: (c) =>
          c.getValue() ? (
            <span className={`${styles.clip} ${styles.soft}`} title={c.getValue()} dir="auto">
              {c.getValue()}
            </span>
          ) : (
            <span className={styles.muted}>{t('table.noReply')}</span>
          ),
      }),
      col.accessor((r) => r.reminderAt?.getTime() ?? Infinity, {
        id: 'reminder',
        header: () => t('table.reminder'),
        cell: (c) => <ReminderCell at={c.row.original.reminderAt} now={now} />,
      }),
      col.accessor('status', {
        header: () => t('table.status'),
        cell: (c) => (
          <span className={styles.statusCell}>
            <StatusBadge status={c.getValue()} />
            {isReplyClockStatus(c.getValue()) ? <SlaChip dueAt={c.row.original.replyDueAt} now={now} /> : null}
          </span>
        ),
      }),
      col.display({
        id: 'view',
        header: () => <span className="sr-only">{t('table.view')}</span>,
        cell: (c) => (
          <IconButton label={`${t('table.view')} ${c.row.original.waybill}`} onClick={() => onView(c.row.original.id)}>
            <Eye size={19} />
          </IconButton>
        ),
      }),
    ],
    [t, locale, offset, now, staff, data, sortDir, dateSortable, onToggleDateSort, onView],
  );

  const table = useReactTable({
    data: tickets,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className={styles.scroller}>
      <table className={styles.table}>
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const sortable = h.column.getCanSort();
                const dir = h.column.getIsSorted();
                return (
                  <th key={h.id} className={styles[`col_${h.column.id}`]} aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {sortable ? (
                      <button type="button" className={styles.sortBtn} onClick={h.column.getToggleSortingHandler()} title={t('table.sortedInPage')}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {dir === 'asc' ? <ArrowUp size={14} /> : dir === 'desc' ? <ArrowDown size={14} /> : <ArrowUpDown size={13} className={styles.muted} />}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              className={row.original.replyDueAt && isReplyClockStatus(row.original.status) && row.original.replyDueAt <= now ? styles.rowOverdue : undefined}
              onDoubleClick={() => onView(row.original.id)}
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className={styles[`col_${cell.column.id}`]}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className={styles.skeleton} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={styles.skelRow}>
          <span className={ui.skeleton} style={{ inlineSize: 24, blockSize: 12 }} />
          <span className={ui.skeleton} style={{ blockSize: 12 }} />
          <span className={ui.skeleton} style={{ blockSize: 12 }} />
          <span className={ui.skeleton} style={{ blockSize: 12 }} />
          <span className={ui.skeleton} style={{ inlineSize: 90, blockSize: 22, borderRadius: 999 }} />
        </div>
      ))}
    </div>
  );
}
