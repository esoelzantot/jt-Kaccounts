'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { collection, getCountFromServer, getDocs, limit, orderBy, query, where, type QueryConstraint } from 'firebase/firestore';
import { BarChart3, Download, MessagesSquare, Printer, Table2, Users } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, Skeleton, StatusBadge, ui } from '@/components/ui';
import { formatMinutes } from '@/components/sla/SlaChip';
import { TagChip } from '@/components/inbox/TagChip';
import { initials } from '@/components/inbox/ShipperRail';
import { HBars, Legend, StackedColumns, type StackSeries } from '@/components/dashboard/charts';
import { clientDb } from '@/lib/firebase';
import { fromDoc, toTicket } from '@/lib/client-convert';
import { OPEN_STATUSES } from '@/lib/duplicates';
import { isStaff } from '@/lib/permissions';
import { aggregateStats } from '@/lib/stats';
import { tagName, tagVar } from '@/lib/tags';
import { addDaysToKey, dateKey, formatDateTime, formatNumber } from '@/lib/time';
import { TICKET_STATUSES, type StatsDoc, type Ticket } from '@/types';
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

function DashboardInner() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const staff = isStaff(claims.role);

  const shipperId = staff ? (params.get('shipper') ?? '') : (claims.shipperId ?? '');
  const [preset, setPreset] = useState<Preset | null>('last30');
  const [range, setRange] = useState(() => presetRange('last30'));
  const [docs, setDocs] = useState<StatsDoc[] | null>(null);
  const [openByTag, setOpenByTag] = useState<Record<string, number> | null>(null);
  const [recent, setRecent] = useState<Ticket[] | null>(null);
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
    getDocs(query(collection(clientDb(), 'stats'), ...scoped(), where('date', '>=', range.from), where('date', '<=', range.to)))
      .then((snap) => {
        if (cancelled) return;
        setDocs(snap.docs.map((d) => fromDoc<StatsDoc>(d)));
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

  // "Open now" per tag (count() aggregations) and the latest requests.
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
    getDocs(query(collection(db, 'tickets'), ...scoped(), orderBy('createdAt', 'desc'), limit(8)))
      .then((snap) => !cancelled && setRecent(snap.docs.map(toTicket)))
      .catch(() => !cancelled && setRecent([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipperId, data.ready, data.problemTypes, reload]);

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

  function exportCsv() {
    const rows: string[][] = [
      [title, `${range.from} → ${range.to}`],
      [],
      [t('dashboard.tag'), t('dashboard.count'), t('dashboard.share'), t('dashboard.openNow')],
      ...tagRows.map((r) => [tagName(r.p, locale), String(r.count), total ? `${Math.round((r.count / total) * 100)}%` : '0%', String(r.open)]),
      [],
      [t('dashboard.day'), ...series.map((se) => se.label), t('dashboard.totalOn')],
      ...days.map((d) => [d, ...series.map((se) => String(perDay[d]?.[se.key] ?? 0)), String(series.reduce((a, se) => a + (perDay[d]?.[se.key] ?? 0), 0))]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `dashboard_${shipperId || 'all'}_${range.from}_${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const presets: Preset[] = ['last7', 'last30', 'last90', 'thisMonth', 'lastMonth'];
  const inboxHref = `/${locale}/requests${staff && shipperId ? `?g=${shipperId}` : ''}`;

  return (
    <div className={s.page}>
      <section className={s.hero}>
        <span className={s.heroAvatar} aria-hidden>
          {shipperId ? initials(title) : <Users size={24} />}
        </span>
        <div>
          <h1>{title}</h1>
          <p>{shipperId ? t('dashboard.title') : t('dashboard.subtitle')}</p>
        </div>
        <div className={`${s.heroActions} no-print`}>
          <Link href={inboxHref} className={`${ui.btn} ${ui.small}`}>
            <MessagesSquare size={16} aria-hidden /> {t('nav.requests')}
          </Link>
          <Button size="small" onClick={exportCsv} disabled={!total}>
            <Download size={16} aria-hidden /> {t('dashboard.exportCsv')}
          </Button>
          <Button size="small" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> {t('dashboard.print')}
          </Button>
        </div>
      </section>

      {/* One filter row, scoping everything below. */}
      <div className={`${s.filters} no-print`}>
        {staff ? (
          <select className={ui.select} aria-label={t('dashboard.shipper')} value={shipperId} onChange={(e) => setShipper(e.target.value)}>
            <option value="">{t('dashboard.allShippers')}</option>
            {data.shippers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        ) : null}
        <div className={ui.segmented} role="group">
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
        </div>
        <label className={s.inline}>
          {t('dashboard.from')}
          <input type="date" className={ui.input} value={range.from} max={range.to} onChange={(e) => e.target.value && (setPreset(null), setRange({ ...range, from: e.target.value }))} />
        </label>
        <label className={s.inline}>
          {t('dashboard.to')}
          <input type="date" className={ui.input} value={range.to} min={range.from} onChange={(e) => e.target.value && (setPreset(null), setRange({ ...range, to: e.target.value }))} />
        </label>
      </div>

      {error ? (
        <ErrorState onRetry={() => setReload((n) => n + 1)} />
      ) : !summary ? (
        <div className={s.kpis}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={s.kpi}>
              <Skeleton width="60%" height={12} />
              <Skeleton width="40%" height={28} />
            </div>
          ))}
        </div>
      ) : (
        <div className={loading ? s.stale : undefined} style={{ display: 'grid', gap: 16 }}>
          <div className={s.kpis}>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.total')}</span>
              <strong className={`${s.kpiValue} num`}>{formatNumber(total, locale)}</strong>
              {tagRows[0] ? <span className={s.kpiSub}>{t('dashboard.urgentShare')}: {tagName(tagRows[0].p, locale)}</span> : null}
            </div>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.openNow')}</span>
              <strong className={`${s.kpiValue} num`}>{openNow === null ? '…' : formatNumber(openNow, locale)}</strong>
            </div>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.avgFirst')}</span>
              <strong className={`${s.kpiValue} num`}>{ms(summary.avgFirstResponseMs)}</strong>
            </div>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.withinSla')}</span>
              <strong className={`${s.kpiValue} num`}>{summary.withinSlaPct === null ? '—' : `${formatNumber(summary.withinSlaPct, locale)}%`}</strong>
            </div>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.missedSla')}</span>
              <strong className={`${s.kpiValue} num`}>{formatNumber(summary.totals.slaBreached, locale)}</strong>
            </div>
            <div className={s.kpi}>
              <span className={s.kpiLabel}>{t('dashboard.avgResolution')}</span>
              <strong className={`${s.kpiValue} num`}>{ms(summary.avgResolutionMs)}</strong>
            </div>
          </div>

          {total === 0 ? (
            <section className={s.panel}>
              <EmptyState scene="chart" title={t('dashboard.noData')} />
            </section>
          ) : (
            <>
              <div className={s.grid}>
                <section className={s.panel}>
                  <div className={s.panelHead}>
                    <h2>{t('dashboard.byTag')}</h2>
                  </div>
                  <HBars
                    total={total}
                    unit={t('dashboard.count')}
                    data={tagRows.map((r) => ({ key: r.p.id, label: <TagChip pt={r.p} size="sm" />, plain: tagName(r.p, locale), value: r.count, color: tagVar(r.p.colorSlot) }))}
                  />
                </section>
                <section className={s.panel}>
                  <div className={s.panelHead}>
                    <h2>{t('dashboard.byStatus')}</h2>
                  </div>
                  <HBars
                    total={total}
                    unit={t('dashboard.count')}
                    data={TICKET_STATUSES.map((st) => ({ key: st, label: <StatusBadge status={st} />, plain: t(`status.${st}`), value: summary.totals.byStatus[st] ?? 0, color: 'var(--ink-soft)' }))}
                  />
                </section>
              </div>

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

              <div className={s.grid}>
                <section className={s.panel}>
                  <h2>{t('dashboard.tagTable')}</h2>
                  <div className={s.tableWrap}>
                    <table className={s.table}>
                      <thead>
                        <tr>
                          <th>{t('dashboard.tag')}</th>
                          <th>{t('dashboard.count')}</th>
                          <th>{t('dashboard.share')}</th>
                          <th>{t('dashboard.openNow')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tagRows.map((r) => (
                          <tr key={r.p.id}>
                            <td>
                              <TagChip pt={r.p} size="sm" />
                            </td>
                            <td className="num">{r.count}</td>
                            <td className="num">{total ? `${Math.round((r.count / total) * 100)}%` : '—'}</td>
                            <td className="num">{openByTag ? r.open : '…'}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>{t('dashboard.totalOn')}</td>
                          <td className="num">{total}</td>
                          <td className="num">100%</td>
                          <td className="num">{openNow ?? '…'}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </section>

                <section className={s.panel}>
                  <h2>{t('dashboard.recent')}</h2>
                  {!recent ? (
                    <Skeleton height={120} />
                  ) : (
                    <ul className={s.recent}>
                      {recent.map((tk) => (
                        <li key={tk.id}>
                          <Link href={`/${locale}/requests?${staff ? `g=${tk.shipperId}&` : ''}ticket=${tk.id}`} title={t('dashboard.openAll')}>
                            <TagChip pt={data.problemTypes.find((p) => p.id === tk.problemTypeId)} size="sm" />
                            <span className={s.recentNote} dir="auto">
                              <span className={`${s.recentWaybill} num`}>{tk.waybill}</span> · {tk.note || (staff && !shipperId ? data.shipperName(tk.shipperId) : '')}
                            </span>
                            <StatusBadge status={tk.status} />
                            <span className={`${s.note} num`}>{formatDateTime(tk.createdAt, locale, false)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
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
