'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { collection, getCountFromServer, getDocs, query, where, type QueryConstraint } from 'firebase/firestore';
import { ArrowDownRight, ArrowUpRight, BarChart3, CheckCircle2, ChevronLeft, ChevronRight, CircleDot, Hourglass, Inbox, MessagesSquare, Minus, Printer, Reply, ShieldAlert, ShieldCheck, Sparkles, Table2, Users } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, Journey, Skeleton, StatusBadge, ui } from '@/components/ui';
import { formatMinutes, SlaChip } from '@/components/sla/SlaChip';
import { TagChip } from '@/components/inbox/TagChip';
import { initials } from '@/components/inbox/ShipperRail';
import { HBars, Legend, Sparkline, StackedColumns, type StackSeries } from '@/components/dashboard/charts';
import { useFeed } from '@/hooks/useFeed';
import { useNow } from '@/hooks/useNow';
import { isReplyClockStatus } from '@/lib/sla';
import { buildQueryPlan, EMPTY_FILTERS, type QueryPlan, type TabKey } from '@/lib/ticket-query';
import { clientDb } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { OPEN_STATUSES } from '@/lib/duplicates';
import { isStaff } from '@/lib/permissions';
import { aggregateStats } from '@/lib/stats';
import { tagName, tagVar } from '@/lib/tags';
import { addDaysToKey, dateKey, formatDateTime, formatNumber } from '@/lib/time';
import { TICKET_STATUSES, type StatsDoc, type TicketStatus } from '@/types';
import s from '@/components/dashboard/dashboard.module.css';

type Preset = 'last7' | 'last30' | 'last90' | 'thisMonth' | 'lastMonth';

function presetRange(p: Preset): { from: string; to: string } {
  const today = dateKey(new Date());
  if (p === 'last7') return { from: addDaysToKey(today, -6), to: today };
  if (p === 'last30') return { from: addDaysToKey(today, -29), to: today };
  if (p === 'last90') return { from: addDaysToKey(today, -89), to: today };
  const [y, m] = today.split('-').map(Number);
  const offset = p === 'thisMonth' ? 0 : -1;
  const start = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1 + offset, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  return { from: start.toISOString().slice(0, 10), to: offset === 0 ? today : end.toISOString().slice(0, 10) };
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDaysToKey(d, 1)) out.push(d);
  return out;
}

const STATUS_COLOR: Record<TicketStatus, string> = {
  new: 'var(--st-new-fg)',
  waiting_us: 'var(--st-us-fg)',
  waiting_shipper: 'var(--st-shipper-fg)',
  resolved: 'var(--st-resolved-fg)',
  closed: 'var(--st-closed-fg)',
};

interface AnalysisRow {
  key: string;
  label: React.ReactNode;
  plain: string;
  value: number;
  color: string;
  open?: number;
}

/** One breakdown (by type or by status) that the user can read as a chart or as a table. */
function AnalysisPanel({ title, rows, total, unit, openLabel, footOpen }: { title: string; rows: AnalysisRow[]; total: number; unit: string; openLabel?: string; footOpen?: number }) {
  const { t } = useI18n();
  const [asTable, setAsTable] = useState(false);
  const hasOpen = !!openLabel;
  return (
    <section className={s.panel}>
      <div className={s.panelHead}>
        <h2>{title}</h2>
        <div className={`${ui.segmented} ${s.viewToggle}`} role="group" aria-label={title}>
          <button type="button" aria-pressed={!asTable} onClick={() => setAsTable(false)} title={t('dashboard.showChart')}>
            <BarChart3 size={14} aria-hidden /> {t('dashboard.showChart')}
          </button>
          <button type="button" aria-pressed={asTable} onClick={() => setAsTable(true)} title={t('dashboard.showTable')}>
            <Table2 size={14} aria-hidden /> {t('dashboard.showTable')}
          </button>
        </div>
      </div>
      {asTable ? (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>{title}</th>
                <th>{unit}</th>
                <th>{t('dashboard.share')}</th>
                {hasOpen ? <th>{openLabel}</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.label}</td>
                  <td className="num">{r.value}</td>
                  <td className="num">
                    <span className={s.cellMeter}>
                      <span className={s.meter} aria-hidden>
                        <span style={{ inlineSize: `${total ? (r.value / total) * 100 : 0}%`, background: r.color }} />
                      </span>
                      {total ? `${Math.round((r.value / total) * 100)}%` : '—'}
                    </span>
                  </td>
                  {hasOpen ? <td className="num">{r.open ?? '…'}</td> : null}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t('dashboard.totalOn')}</td>
                <td className="num">{total}</td>
                <td className="num">100%</td>
                {hasOpen ? <td className="num">{footOpen ?? '…'}</td> : null}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <HBars total={total} unit={unit} data={rows.map(({ key, label, plain, value, color }) => ({ key, label, plain, value, color }))} />
      )}
    </section>
  );
}

/** Compact KPI: tinted icon chip, label, tabular value, mini sparkline and a delta vs the previous period. */
function KpiCard({
  icon: Icon,
  tone,
  label,
  value,
  spark,
  delta,
  better,
}: {
  icon: typeof Inbox;
  tone: string;
  label: string;
  value: string;
  spark: number[];
  delta: number | null;
  /** Which direction is an improvement; null = neutral (e.g. request volume). */
  better: 'up' | 'down' | null;
}) {
  const { t, locale } = useI18n();
  const flat = delta !== null && Math.abs(delta) < 0.5;
  const trend = delta === null || flat || !better ? 'neutral' : (delta < 0) === (better === 'down') ? 'good' : 'bad';
  const Arrow = delta === null || flat ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const text = delta === null ? '—' : flat ? '0%' : `${delta > 0 ? '+' : '−'}${formatNumber(Math.round(Math.abs(delta)), locale)}%`;
  return (
    <div className={s.kpiCard} data-tone={tone}>
      <div className={s.kpiTop}>
        <span className={s.kpiIcon} aria-hidden>
          <Icon size={16} />
        </span>
        <span className={s.kpiLabel}>{label}</span>
      </div>
      <div className={s.kpiMain}>
        <strong className={`${s.kpiNum} num`}>{value}</strong>
        <Sparkline values={spark} color="var(--kpi)" />
      </div>
      <span className={s.delta} data-trend={trend} title={delta === null ? t('dashboard.noPrev') : t('dashboard.vsPrev')}>
        <Arrow size={13} aria-hidden />
        <span className="num">{text}</span>
        <span className={s.deltaNote}>{delta === null ? t('dashboard.noPrev') : t('dashboard.vsPrev')}</span>
      </span>
    </div>
  );
}

function DashboardInner() {
  const { t, locale } = useI18n();
  const { claims, profile } = useSession();
  const data = useData();
  const now = useNow(30_000);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const staff = isStaff(claims.role);

  const shipperId = staff ? (params.get('shipper') ?? '') : (claims.shipperId ?? '');
  const [preset, setPreset] = useState<Preset | null>('last30');
  const [range, setRange] = useState(() => presetRange('last30'));
  // Stats docs for the selected period AND the equal-length period before it (for the KPI trend deltas).
  const [allDocs, setAllDocs] = useState<StatsDoc[] | null>(null);
  const [openByTag, setOpenByTag] = useState<Record<string, number> | null>(null);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setHeaderSlot(document.getElementById('sd-header-slot')), []);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [asTable, setAsTable] = useState(false);
  const [reload, setReload] = useState(0);

  const scoped = (): QueryConstraint[] => (shipperId ? [where('shipperId', '==', shipperId)] : []);

  // Period data: one small summary doc per shipper per day.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    const prevFrom = addDaysToKey(range.from, -daysBetween(range.from, range.to).length);
    getDocs(query(collection(clientDb(), 'stats'), ...scoped(), where('date', '>=', prevFrom), where('date', '<=', range.to)))
      .then((snap) => {
        if (cancelled) return;
        setAllDocs(snap.docs.map((d) => fromDoc<StatsDoc>(d)));
        setLoading(false);
      })
      .catch((err) => {
        console.error('[dashboard]', err);
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipperId, range, reload]);

  // "Open now" per tag (count() aggregations).
  useEffect(() => {
    if (!data.ready) return;
    let cancelled = false;
    const db = clientDb();
    setOpenByTag(null);
    Promise.all(
      data.problemTypes.map((p) =>
        getCountFromServer(query(collection(db, 'tickets'), ...scoped(), where('status', 'in', [...OPEN_STATUSES]), where('problemTypeId', '==', p.id))).then(
          (r) => [p.id, r.data().count] as const,
        ),
      ),
    )
      .then((rows) => !cancelled && setOpenByTag(Object.fromEntries(rows)))
      .catch(() => !cancelled && setOpenByTag({}));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipperId, data.ready, data.problemTypes, reload]);

  // "Needs you now": the same realtime query the inbox's "needs my action" tab uses.
  const needsReady = data.ready && (!staff || shipperId !== '' || claims.role !== 'kaccount' || !!data.myShipperIds);
  const needsPlan = useMemo<QueryPlan | null>(
    () =>
      needsReady
        ? buildQueryPlan(
            'mine',
            { ...EMPTY_FILTERS, shipperId: staff ? shipperId : '' },
            { role: claims.role, shipperId: claims.shipperId, myShipperIds: data.myShipperIds, myShippersOnly: staff && !shipperId && claims.role === 'kaccount' },
          )
        : null,
    [needsReady, staff, shipperId, claims.role, claims.shipperId, data.myShipperIds],
  );
  const needsFeed = useFeed(needsPlan, 30);
  const needs = useMemo(() => {
    const list = [...needsFeed.tickets];
    // Staff: the closest (or most overdue) reply deadline first. Shipper: oldest first.
    return staff
      ? list.sort((a, b) => (a.replyDueAt?.getTime() ?? Infinity) - (b.replyDueAt?.getTime() ?? Infinity))
      : list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }, [needsFeed.tickets, staff]);

  const docs = useMemo(() => (allDocs ? allDocs.filter((d) => d.date >= range.from && d.date <= range.to) : null), [allDocs, range]);
  const prevSummary = useMemo(() => (allDocs ? aggregateStats(allDocs.filter((d) => d.date < range.from)) : null), [allDocs, range]);
  const summary = useMemo(() => (docs ? aggregateStats(docs, Object.fromEntries(data.shippers.map((x) => [x.id, x.primaryKAccountUid]))) : null), [docs, data.shippers]);

  const tags = useMemo(() => [...data.problemTypes].sort((a, b) => a.colorSlot - b.colorSlot), [data.problemTypes]);
  const series: StackSeries[] = useMemo(
    () => tags.filter((p) => (summary?.totals.byProblemType[p.id] ?? 0) > 0).map((p) => ({ key: p.id, label: tagName(p, locale), color: tagVar(p.colorSlot) })),
    [tags, summary, locale],
  );
  const days = useMemo(() => daysBetween(range.from, range.to), [range]);
  const perDay = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const d of docs ?? []) {
      const row = (out[d.date] ??= {});
      for (const [k, v] of Object.entries(d.byProblemType ?? {})) row[k] = (row[k] ?? 0) + v;
    }
    return out;
  }, [docs]);

  const shipper = data.shippers.find((x) => x.id === shipperId);
  const title = shipperId ? (shipper?.name ?? '') : t('dashboard.titleAll');
  const total = summary?.totals.total ?? 0;
  const openNow = openByTag ? Object.values(openByTag).reduce((a, b) => a + b, 0) : null;
  const ms = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatMinutes(v / 60000, t));
  const fmtDay = (d: string) => formatDateTime(new Date(`${d}T12:00:00Z`), locale, false).replace(/\s?\d{4}$/, '');
  const tagRows = tags
    .map((p) => ({ p, count: summary?.totals.byProblemType[p.id] ?? 0, open: openByTag?.[p.id] ?? 0 }))
    .filter((r) => r.count > 0 || r.open > 0)
    .sort((a, b) => b.count - a.count);

  function setShipper(id: string) {
    const next = new URLSearchParams(params.toString());
    if (id) next.set('shipper', id);
    else next.delete('shipper');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const presets: Preset[] = ['last7', 'last30', 'last90', 'thisMonth', 'lastMonth'];
  const inboxHref = (st?: TabKey, ticket?: string) => {
    const q = new URLSearchParams();
    if (staff && shipperId) q.set('g', shipperId);
    if (st && st !== 'all') q.set('st', st);
    if (ticket) q.set('ticket', ticket);
    const qs = q.toString();
    return `/${locale}/requests${qs ? `?${qs}` : ''}`;
  };
  const ChevronEnd = locale === 'ar' ? ChevronLeft : ChevronRight;
  const byStatus = summary?.totals.byStatus;

  // The shipment-journey pipeline: how many requests sit at each stop.
  const stops: { key: string; label: string; icon: typeof Sparkles; value: number; tone: string; tab: TabKey }[] = [
    { key: 'sent', label: t('journey.sent'), icon: Sparkles, value: byStatus?.new ?? 0, tone: 'new', tab: staff ? 'mine' : 'waiting' },
    { key: 'review', label: t('journey.review'), icon: Hourglass, value: byStatus?.waiting_us ?? 0, tone: 'us', tab: staff ? 'mine' : 'waiting' },
    { key: 'turn', label: staff ? t('journey.shipper') : t('journey.you'), icon: Reply, value: byStatus?.waiting_shipper ?? 0, tone: 'shipper', tab: staff ? 'waiting' : 'mine' },
    { key: 'done', label: t('journey.done'), icon: CheckCircle2, value: (byStatus?.resolved ?? 0) + (byStatus?.closed ?? 0), tone: 'resolved', tab: 'resolved' },
  ];

  // Date range editing: the inputs keep a draft so an inverted range can be flagged instead of applied.
  const [draft, setDraft] = useState(range);
  useEffect(() => setDraft(range), [range]);
  const dateErr = draft.from > draft.to;
  function editDate(key: 'from' | 'to', value: string) {
    if (!value) return;
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (next.from <= next.to) {
      setPreset(null);
      setRange(next);
    }
  }

  // One row: [shipper] · presets (+ custom) · from/to · print.
  const toolbar = (
    <div className={`${s.toolbar} no-print`}>
      {staff ? (
        <select className={`${ui.select} ${s.shipperSelect}`} aria-label={t('dashboard.shipper')} value={shipperId} onChange={(e) => setShipper(e.target.value)}>
          <option value="">{t('dashboard.allShippers')}</option>
          {data.shippers.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      ) : null}
      <div className={s.presetScroll}>
        <div className={`${ui.segmented} ${s.presets}`} role="group" aria-label={t('dashboard.period')}>
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={preset === p}
              onClick={() => {
                setPreset(p);
                setRange(presetRange(p));
              }}
            >
              {t(`dashboard.${p}`)}
            </button>
          ))}
          <button type="button" aria-pressed={preset === null} onClick={() => document.getElementById('dash-from')?.focus()}>
            {t('dashboard.custom')}
          </button>
        </div>
      </div>
      <div className={s.dates}>
        <label className={s.dateField}>
          <span>{t('dashboard.from')}</span>
          <input
            id="dash-from"
            type="date"
            className={ui.input}
            value={draft.from}
            max={draft.to}
            aria-invalid={dateErr || undefined}
            aria-describedby={dateErr ? 'dash-date-err' : undefined}
            onChange={(e) => editDate('from', e.target.value)}
          />
        </label>
        <label className={s.dateField}>
          <span>{t('dashboard.to')}</span>
          <input
            type="date"
            className={ui.input}
            value={draft.to}
            min={draft.from}
            aria-invalid={dateErr || undefined}
            aria-describedby={dateErr ? 'dash-date-err' : undefined}
            onChange={(e) => editDate('to', e.target.value)}
          />
        </label>
      </div>
      <Button size="small" variant="ghost" className={s.printBtn} onClick={() => window.print()} title={t('dashboard.print')}>
        <Printer size={16} aria-hidden /> <span className={s.hideSm}>{t('dashboard.print')}</span>
      </Button>
      {dateErr ? (
        <p id="dash-date-err" role="alert" className={s.dateError}>
          {t('dashboard.dateOrder')}
        </p>
      ) : null}
    </div>
  );

  // Per-day series for the KPI sparklines.
  const daily = useMemo(() => {
    const m = new Map<string, { total: number; open: number; fT: number; fC: number; rT: number; rC: number; inSla: number; missed: number }>();
    for (const d of docs ?? []) {
      const row = m.get(d.date) ?? { total: 0, open: 0, fT: 0, fC: 0, rT: 0, rC: 0, inSla: 0, missed: 0 };
      row.total += d.total ?? 0;
      row.open += OPEN_STATUSES.reduce((a, st) => a + (d.byStatus?.[st] ?? 0), 0);
      row.fT += d.firstResponseTotalMs ?? 0;
      row.fC += d.firstResponseCount ?? 0;
      row.rT += d.resolutionTotalMs ?? 0;
      row.rC += d.resolutionCount ?? 0;
      row.inSla += d.withinReplySla ?? 0;
      row.missed += d.slaBreached ?? 0;
      m.set(d.date, row);
    }
    const rows = days.map((day) => m.get(day));
    return {
      total: rows.map((r) => r?.total ?? 0),
      open: rows.map((r) => r?.open ?? 0),
      first: rows.map((r) => (r?.fC ? r.fT / r.fC : 0)),
      resolution: rows.map((r) => (r?.rC ? r.rT / r.rC : 0)),
      sla: rows.map((r) => (r?.fC ? (r.inSla / r.fC) * 100 : 0)),
      missed: rows.map((r) => r?.missed ?? 0),
    };
  }, [docs, days]);

  const openIn = (sum: typeof summary) => (sum ? OPEN_STATUSES.reduce((a, st) => a + (sum.totals.byStatus[st] ?? 0), 0) : 0);
  const pct = (cur: number | null | undefined, prev: number | null | undefined) => (cur === null || cur === undefined || !prev ? null : ((cur - prev) / prev) * 100);
  const kpiCards = summary ? (
    <div className={s.kpiGrid} data-count={staff ? 6 : 4}>
      <KpiCard icon={Inbox} tone="accent" label={t('dashboard.total')} value={formatNumber(total, locale)} spark={daily.total} delta={pct(total, prevSummary?.totals.total)} better={null} />
      <KpiCard
        icon={CircleDot}
        tone="us"
        label={t('dashboard.openNow')}
        value={openNow === null ? '…' : formatNumber(openNow, locale)}
        spark={daily.open}
        delta={pct(openIn(summary), openIn(prevSummary))}
        better="down"
      />
      <KpiCard icon={Reply} tone="shipper" label={t('dashboard.avgFirst')} value={ms(summary.avgFirstResponseMs)} spark={daily.first} delta={pct(summary.avgFirstResponseMs, prevSummary?.avgFirstResponseMs)} better="down" />
      {staff ? (
        <>
          <KpiCard
            icon={ShieldCheck}
            tone="resolved"
            label={t('dashboard.withinSla')}
            value={summary.withinSlaPct === null ? '—' : `${formatNumber(Math.round(summary.withinSlaPct), locale)}%`}
            spark={daily.sla}
            delta={pct(summary.withinSlaPct, prevSummary?.withinSlaPct)}
            better="up"
          />
          <KpiCard
            icon={ShieldAlert}
            tone="overdue"
            label={t('dashboard.missedSla')}
            value={formatNumber(summary.totals.slaBreached, locale)}
            spark={daily.missed}
            delta={pct(summary.totals.slaBreached, prevSummary?.totals.slaBreached)}
            better="down"
          />
        </>
      ) : null}
      <KpiCard icon={CheckCircle2} tone="resolved" label={t('dashboard.avgResolution')} value={ms(summary.avgResolutionMs)} spark={daily.resolution} delta={pct(summary.avgResolutionMs, prevSummary?.avgResolutionMs)} better="down" />
    </div>
  ) : null;

  const attention = (
    <section className={`${s.panel} ${s.attention}`} aria-labelledby="attention-h">
      <div className={s.panelHead}>
        <div>
          <h2 id="attention-h">
            {staff ? t('dashboard.attentionStaff') : t('dashboard.attention')}
            {needs.length ? <span className={`${s.countPill} num`}>{needs.length}</span> : null}
          </h2>
          {staff && needs.length ? <p className={s.note}>{t('dashboard.attentionHint')}</p> : null}
        </div>
        {needs.length ? (
          <Link href={inboxHref('mine')} className={`${ui.btn} ${ui.ghost} ${ui.small}`}>
            {t('dashboard.viewAll')} <ChevronEnd size={16} aria-hidden />
          </Link>
        ) : null}
      </div>
      {needsFeed.loading && !needs.length ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <Skeleton height={56} />
          <Skeleton height={56} />
        </div>
      ) : needs.length === 0 ? (
        <EmptyState
          scene="calm"
          title={staff ? t('dashboard.attentionEmptyStaff') : t('dashboard.attentionEmpty')}
          body={staff ? t('dashboard.attentionEmptyStaffBody') : t('dashboard.attentionEmptyBody')}
        />
      ) : (
        <ul className={s.queue}>
          {needs.slice(0, staff ? 7 : 5).map((tk) => {
            const late = isReplyClockStatus(tk.status) && !!tk.replyDueAt && tk.replyDueAt <= now;
            return (
              <li key={tk.id}>
                <Link href={inboxHref(undefined, tk.id)} className={s.queueItem} data-late={staff && late ? '' : undefined}>
                  <span className={s.queueMain}>
                    <span className={s.queueTop}>
                      <TagChip pt={data.problemTypes.find((p) => p.id === tk.problemTypeId)} size="sm" />
                      {staff && !shipperId ? <span className={s.queueShipper}>{data.shipperName(tk.shipperId)}</span> : null}
                    </span>
                    <span className="waybill">{tk.waybill}</span>
                    {tk.lastReplyPreview || tk.note ? (
                      <span className={s.queueNote} dir="auto">
                        {tk.lastReplyPreview || tk.note}
                      </span>
                    ) : null}
                  </span>
                  <span className={s.queueSide}>
                    {staff && isReplyClockStatus(tk.status) ? <SlaChip dueAt={tk.replyDueAt} now={now} /> : <StatusBadge status={tk.status} viewerIsShipper={!staff} size="small" />}
                    <Journey status={tk.status} viewerIsShipper={!staff} overdue={staff && late} />
                  </span>
                  <ChevronEnd size={18} className={s.queueChevron} aria-hidden />
                </Link>
              </li>
            );
          })}
          {needs.length > (staff ? 7 : 5) ? (
            <li className={s.queueMore}>
              <Link href={inboxHref('mine')}>{t('dashboard.more', { n: needs.length - (staff ? 7 : 5) })}</Link>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );

  const pipeline = summary ? (
    <section className={s.panel} aria-labelledby="pipeline-h">
      <div className={s.panelHead}>
        <div>
          <h2 id="pipeline-h">{staff ? t('dashboard.pipelineStaff') : t('dashboard.pipeline')}</h2>
          <p className={s.note}>{t('dashboard.pipelineHint')}</p>
        </div>
      </div>
      <ol className={s.pipeline}>
        {stops.map(({ key, label, icon: Icon, value, tone, tab }) => (
          <li key={key} data-tone={tone}>
            <Link href={inboxHref(tab)} className={s.stop}>
              <span className={s.stopIcon} aria-hidden>
                <Icon size={18} />
              </span>
              <strong className="num">{formatNumber(value, locale)}</strong>
              <span>{label}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  ) : null;

  const kpiSkeleton = (
    <div className={s.kpiGrid} data-count={staff ? 6 : 4} aria-busy>
      {Array.from({ length: staff ? 6 : 4 }, (_, i) => (
        <div key={i} className={s.kpiCard}>
          <Skeleton width="55%" height={12} />
          <Skeleton width="45%" height={26} />
          <Skeleton width="35%" height={10} />
        </div>
      ))}
    </div>
  );

  const overTimePanel = (
    <section className={`${s.panel} ${s.wide}`}>
      <div className={s.panelHead}>
        <h2>{t('dashboard.overTime')}</h2>
        <div className={ui.segmented} role="group">
          <button type="button" aria-pressed={!asTable} onClick={() => setAsTable(false)}>
            <BarChart3 size={14} aria-hidden /> {t('dashboard.showChart')}
          </button>
          <button type="button" aria-pressed={asTable} onClick={() => setAsTable(true)}>
            <Table2 size={14} aria-hidden /> {t('dashboard.showTable')}
          </button>
        </div>
      </div>
      {asTable ? (
        <div className={s.tableWrap} style={{ maxBlockSize: 360 }}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>{t('dashboard.day')}</th>
                {series.map((se) => (
                  <th key={se.key}>{se.label}</th>
                ))}
                <th>{t('dashboard.totalOn')}</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((d) => perDay[d])
                .map((d) => (
                  <tr key={d}>
                    <td className="num">{fmtDay(d)}</td>
                    {series.map((se) => (
                      <td key={se.key} className="num">
                        {perDay[d]?.[se.key] ?? 0}
                      </td>
                    ))}
                    <td className="num">
                      <strong>{series.reduce((a, se) => a + (perDay[d]?.[se.key] ?? 0), 0)}</strong>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <Legend series={series} />
          <StackedColumns days={days} series={series} values={perDay} formatDay={fmtDay} totalLabel={t('dashboard.totalOn')} />
          <p className={s.note}>{t('dashboard.chartNote')}</p>
        </>
      )}
    </section>
  );

  // Overview analysis: every request type and every status, each as a chart or a table.
  const statusRows = TICKET_STATUSES.map((st) => ({
    key: st,
    label: <StatusBadge status={st} viewerIsShipper={!staff} size="small" />,
    plain: st === 'waiting_shipper' && !staff ? t('status.waiting_you') : t(`status.${st}`),
    value: summary?.totals.byStatus[st] ?? 0,
    color: STATUS_COLOR[st],
  }));
  const analysis = (
    <div className={s.grid}>
      <AnalysisPanel
        title={t('dashboard.byTag')}
        total={total}
        unit={t('dashboard.count')}
        openLabel={t('dashboard.openNow')}
        rows={tagRows.map((r) => ({
          key: r.p.id,
          label: <TagChip pt={r.p} size="sm" />,
          plain: tagName(r.p, locale),
          value: r.count,
          color: tagVar(r.p.colorSlot),
          open: openByTag ? r.open : undefined,
        }))}
        footOpen={openNow ?? undefined}
      />
      <AnalysisPanel title={t('dashboard.byStatus')} total={total} unit={t('dashboard.count')} rows={statusRows} />
    </div>
  );

  /* ---------------- Shipper: light and focused ---------------- */
  if (!staff) {
    return (
      <div className={s.page}>
        {/* The welcome sits in the app header, in place of the product name. */}
        {headerSlot
          ? createPortal(
              <div className={s.headerWelcome}>
                <h1>{t('dashboard.hello', { name: profile?.name?.split(' ')[0] ?? title })}</h1>
                <span>{t('dashboard.shipperIntro')}</span>
              </div>,
              headerSlot,
            )
          : null}
        {toolbar}

        {error ? (
          <ErrorState onRetry={() => setReload((n) => n + 1)} />
        ) : !summary ? (
          kpiSkeleton
        ) : (
          <div className={`${s.stack} ${loading ? s.stale : ''}`}>
            {kpiCards}

            {total === 0 ? (
              <section className={s.panel}>
                <EmptyState scene="chart" title={t('dashboard.noData')} />
              </section>
            ) : (
              <>
                {analysis}
                {overTimePanel}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ---------------- Staff: dense and analytical ---------------- */
  const shipperRows = (summary?.byShipper ?? [])
    .map(({ shipperId: id, counters: c }) => ({
      id,
      name: data.shipperName(id),
      total: c.total,
      open: (c.byStatus.new ?? 0) + (c.byStatus.waiting_us ?? 0) + (c.byStatus.waiting_shipper ?? 0),
      first: c.firstResponseCount ? c.firstResponseTotalMs / c.firstResponseCount : null,
      sla: c.firstResponseCount ? (c.withinReplySla / c.firstResponseCount) * 100 : null,
      breached: c.slaBreached,
    }))
    .sort((a, b) => b.open - a.open || b.total - a.total);

  return (
    <div className={s.page}>
      <header className={s.pageHead}>
        <span className={s.headAvatar} aria-hidden>
          {shipperId ? initials(title) : <Users size={22} />}
        </span>
        <div>
          <h1>{title}</h1>
          <p>{shipperId ? t('dashboard.title') : t('dashboard.subtitle')}</p>
        </div>
        <div className={`${s.headActions} no-print`}>
          <Link href={inboxHref()} className={`${ui.btn} ${ui.small}`}>
            <MessagesSquare size={16} aria-hidden /> {t('nav.requests')}
          </Link>
        </div>
      </header>

      {toolbar}

      {error ? (
        <ErrorState onRetry={() => setReload((n) => n + 1)} />
      ) : !summary ? (
        kpiSkeleton
      ) : (
        <div className={`${s.stack} ${loading ? s.stale : ''}`}>
          {kpiCards}

          <div className={s.gridMain}>
            {attention}
            {pipeline}
          </div>

          {total === 0 ? (
            <section className={s.panel}>
              <EmptyState scene="chart" title={t('dashboard.noData')} />
            </section>
          ) : (
            <>
              {overTimePanel}

              {analysis}

              {!shipperId && shipperRows.length > 1 ? (
                  <section className={`${s.panel} ${s.wide}`}>
                    <div className={s.panelHead}>
                      <h2>{t('dashboard.byShipper')}</h2>
                    </div>
                    <div className={s.tableWrap}>
                      <table className={s.table}>
                        <thead>
                          <tr>
                            <th>{t('dashboard.colShipper')}</th>
                            <th>{t('dashboard.count')}</th>
                            <th>{t('dashboard.colOpen')}</th>
                            <th>{t('dashboard.avgFirst')}</th>
                            <th>{t('dashboard.colSla')}</th>
                            <th>{t('dashboard.missedSla')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shipperRows.map((r) => (
                            <tr key={r.id}>
                              <td>
                                <button type="button" className={s.linkBtn} onClick={() => setShipper(r.id)}>
                                  {r.name}
                                </button>
                              </td>
                              <td className="num">{r.total}</td>
                              <td className="num">{r.open}</td>
                              <td className="num">{ms(r.first)}</td>
                              <td className="num">
                                {r.sla === null ? (
                                  '—'
                                ) : (
                                  <span className={s.cellMeter} data-tone={r.sla < 80 ? 'bad' : 'good'}>
                                    <span className={s.meter} aria-hidden>
                                      <span style={{ inlineSize: `${Math.min(100, r.sla)}%` }} />
                                    </span>
                                    {Math.round(r.sla)}%
                                  </span>
                                )}
                              </td>
                              <td className="num" data-bad={r.breached ? '' : undefined}>
                                {r.breached}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
              ) : null}

              </>
          )}
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardInner />
    </Suspense>
  );
}
