'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { Download, Printer } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, Skeleton, ui } from '@/components/ui';
import { formatMinutes } from '@/components/sla/SlaChip';
import { clientDb } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { isAdmin } from '@/lib/permissions';
import { aggregateStats, type ReportSummary } from '@/lib/stats';
import { addDaysToKey, dateKey, formatDateTime, formatNumber } from '@/lib/time';
import { TICKET_STATUSES, type StatsDoc } from '@/types';
import styles from './reports.module.css';

function monthRange(offset: number): { from: string; to: string } {
  const today = dateKey(new Date());
  const [y, m] = today.split('-').map(Number);
  const start = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1 + offset, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { from: fmt(start), to: offset === 0 ? today : fmt(end) };
}

function Bars({ rows, total }: { rows: { label: string; value: number }[]; total?: number }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={styles.bars}>
      {rows.map((r) => (
        <li key={r.label}>
          <span className={styles.barLabel}>{r.label}</span>
          <span className={styles.barTrack}>
            <span className={styles.barFill} style={{ inlineSize: `${(r.value / max) * 100}%` }} />
          </span>
          <span className={`${styles.barValue} num`}>
            {r.value}
            {total ? <small> · {Math.round((r.value / total) * 100)}%</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const [range, setRange] = useState(() => ({ from: addDaysToKey(dateKey(new Date()), -29), to: dateKey(new Date()) }));
  const [shipperId, setShipperId] = useState('');
  const [docs, setDocs] = useState<StatsDoc[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!isAdmin(claims.role)) return; // admin only (AppShell redirects everyone else)
    let cancelled = false;
    setDocs(null);
    setError(false);
    const constraints = [where('date', '>=', range.from), where('date', '<=', range.to), ...(shipperId ? [where('shipperId', '==', shipperId)] : [])];
    // Reads one small summary doc per shipper per day, never the tickets themselves.
    getDocs(query(collection(clientDb(), 'stats'), ...constraints))
      .then((snap) => !cancelled && setDocs(snap.docs.map((d) => fromDoc<StatsDoc>(d))))
      .catch((err) => {
        console.error('[reports]', err);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [range, shipperId, claims.role, reload]);

  const summary: ReportSummary | null = useMemo(() => {
    if (!docs) return null;
    const primary = Object.fromEntries(data.shippers.map((s) => [s.id, s.primaryKAccountUid]));
    return aggregateStats(docs, primary);
  }, [docs, data.shippers]);

  if (!isAdmin(claims.role)) return <EmptyState scene="error" title={t('errors.forbidden')} />;

  const ms = (v: number | null) => (v === null ? '—' : formatMinutes(v / 60000, t));

  function exportCsv() {
    if (!summary) return;
    const lines: string[][] = [
      [t('reports.from'), range.from, t('reports.to'), range.to],
      [],
      [t('reports.perShipper'), t('reports.total'), t('reports.urgent'), t('reports.overdue'), t('reports.withinSla'), t('reports.avgFirstResponse'), t('reports.reopened')],
      ...summary.byShipper.map(({ shipperId: id, counters: c }) => [
        data.shipperName(id),
        String(c.total),
        String(c.urgent),
        String(c.slaBreached),
        c.firstResponseCount ? `${Math.round((c.withinReplySla / c.firstResponseCount) * 100)}%` : '',
        c.firstResponseCount ? String(Math.round(c.firstResponseTotalMs / c.firstResponseCount / 60000)) : '',
        String(c.reopened),
      ]),
      [],
      [t('reports.byProblem'), t('reports.total')],
      ...Object.entries(summary.totals.byProblemType).map(([id, n]) => [data.problemName(id), String(n)]),
      [],
      [t('reports.byStatus'), t('reports.total')],
      ...TICKET_STATUSES.map((s) => [t(`status.${s}`), String(summary.totals.byStatus[s] ?? 0)]),
    ];
    const csv = lines.map((row) => row.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')).join('\r\n');
    // BOM so Excel opens Arabic text correctly.
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shipper-desk-report_${shipperId || 'all'}_${range.from}_${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const presets = [
    { key: 'last30', label: t('reports.last30'), value: { from: addDaysToKey(dateKey(new Date()), -29), to: dateKey(new Date()) } },
    { key: 'thisMonth', label: t('reports.thisMonth'), value: monthRange(0) },
    { key: 'lastMonth', label: t('reports.lastMonth'), value: monthRange(-1) },
    { key: 'last7', label: t('reports.last7'), value: { from: addDaysToKey(dateKey(new Date()), -6), to: dateKey(new Date()) } },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1>{t('reports.title')}</h1>
        <div className={`${styles.headActions} no-print`}>
          <Button onClick={exportCsv} disabled={!summary?.totals.total}>
            <Download size={18} aria-hidden /> {t('reports.exportCsv')}
          </Button>
          <Button onClick={() => window.print()} disabled={!summary}>
            <Printer size={18} aria-hidden /> {t('reports.print')}
          </Button>
        </div>
      </div>

      <div className={styles.printHead}>
        <strong>
          {t('app.name')} · {shipperId ? data.shipperName(shipperId) : t('reports.allShippers')}
        </strong>
        <span className="num">{t('reports.period', { from: range.from, to: range.to })}</span>
        <span className="num">{t('reports.printedOn', { date: formatDateTime(new Date(), locale) })}</span>
      </div>

      <section className={`${ui.card} ${styles.controls} no-print`}>
        <div className={ui.segmented} role="group">
          {presets.map((p) => (
            <button key={p.key} type="button" aria-pressed={p.value.from === range.from && p.value.to === range.to} onClick={() => setRange(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
        <label className={styles.inline}>
          {t('reports.from')}
          <input type="date" className={ui.input} value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
        </label>
        <label className={styles.inline}>
          {t('reports.to')}
          <input type="date" className={ui.input} value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
        </label>
        <select className={ui.select} aria-label={t('reports.shipper')} value={shipperId} onChange={(e) => setShipperId(e.target.value)}>
          <option value="">{t('reports.allShippers')}</option>
          {data.shippers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </section>

      {error ? (
        <ErrorState onRetry={() => setReload((n) => n + 1)} />
      ) : !summary ? (
        <div className={styles.kpis}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`${ui.card} ${styles.kpi}`}>
              <Skeleton width="60%" height={12} />
              <Skeleton width="40%" height={26} />
            </div>
          ))}
        </div>
      ) : summary.totals.total === 0 ? (
        <section className={ui.card}>
          <EmptyState scene="chart" title={t('empty.reports')} />
        </section>
      ) : (
        <>
          <div className={styles.kpis}>
            <Kpi label={t('reports.total')} value={formatNumber(summary.totals.total, locale)} sub={`${t('reports.urgent')}: ${summary.totals.urgent}`} />
            <Kpi label={t('reports.avgFirstResponse')} value={ms(summary.avgFirstResponseMs)} />
            <Kpi
              label={t('reports.withinSla')}
              value={summary.withinSlaPct === null ? '—' : `${formatNumber(summary.withinSlaPct, locale)}%`}
              tone={summary.withinSlaPct !== null && summary.withinSlaPct < 80 ? 'bad' : 'good'}
            />
            <Kpi label={t('reports.overdue')} value={formatNumber(summary.totals.slaBreached, locale)} tone={summary.totals.slaBreached ? 'bad' : undefined} />
            <Kpi label={t('reports.avgResolution')} value={ms(summary.avgResolutionMs)} />
            <Kpi label={t('reports.reopened')} value={formatNumber(summary.totals.reopened, locale)} />
          </div>

          <div className={styles.grid}>
            <section className={`${ui.card} ${styles.panel}`}>
              <h2>{t('reports.topProblems')}</h2>
              <ol className={styles.top}>
                {summary.topProblems.map((p, i) => (
                  <li key={p.problemTypeId}>
                    <span className={`${styles.rank} num`}>{i + 1}</span>
                    <span>{data.problemName(p.problemTypeId)}</span>
                    <strong className="num">{p.count}</strong>
                  </li>
                ))}
              </ol>
            </section>
            <section className={`${ui.card} ${styles.panel}`}>
              <h2>{t('reports.byStatus')}</h2>
              <Bars total={summary.totals.total} rows={TICKET_STATUSES.map((s) => ({ label: t(`status.${s}`), value: summary.totals.byStatus[s] ?? 0 }))} />
            </section>
            <section className={`${ui.card} ${styles.panel}`}>
              <h2>{t('reports.byProblem')}</h2>
              <Bars
                total={summary.totals.total}
                rows={Object.entries(summary.totals.byProblemType)
                  .filter(([, n]) => n > 0)
                  .sort((a, b) => b[1] - a[1])
                  .map(([id, n]) => ({ label: data.problemName(id), value: n }))}
              />
            </section>
            <section className={`${ui.card} ${styles.panel}`}>
              <h2>{t('reports.daily')}</h2>
              <div className={styles.daily} role="img" aria-label={t('reports.daily')}>
                {summary.byDay.map((d) => {
                  const max = Math.max(1, ...summary.byDay.map((x) => x.total));
                  return (
                    <span key={d.date} className={styles.day} title={`${d.date}: ${d.total}`}>
                      <span className={styles.dayBar} style={{ blockSize: `${(d.total / max) * 100}%` }} />
                    </span>
                  );
                })}
              </div>
            </section>
          </div>

          <section className={`${ui.card} ${styles.panel}`}>
            <h2>{t('reports.perShipper')}</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t('reports.shipper')}</th>
                    <th>{t('reports.total')}</th>
                    <th>{t('reports.urgent')}</th>
                    <th>{t('reports.overdue')}</th>
                    <th>{t('reports.withinSla')}</th>
                    <th>{t('reports.avgFirstResponse')}</th>
                    <th>{t('reports.reopened')}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byShipper.map(({ shipperId: id, counters: c }) => (
                    <tr key={id}>
                      <td>{data.shipperName(id)}</td>
                      <td className="num">{c.total}</td>
                      <td className="num">{c.urgent}</td>
                      <td className="num">{c.slaBreached}</td>
                      <td className="num">{c.firstResponseCount ? `${Math.round((c.withinReplySla / c.firstResponseCount) * 100)}%` : '—'}</td>
                      <td>{c.firstResponseCount ? formatMinutes(c.firstResponseTotalMs / c.firstResponseCount / 60000, t) : '—'}</td>
                      <td className="num">{c.reopened}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {!shipperId ? (
            <section className={`${ui.card} ${styles.panel}`}>
              <h2>{t('reports.perKAccount')}</h2>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>K Account</th>
                      <th>{t('reports.requests')}</th>
                      <th>{t('reports.open')}</th>
                      <th>{t('reports.replies')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byKAccount.map((k) => (
                      <tr key={k.uid}>
                        <td>{data.userName(k.uid) || k.uid}</td>
                        <td className="num">{k.total}</td>
                        <td className="num">{k.open}</td>
                        <td className="num">{k.replies}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          <p className={`${styles.note} no-print`}>{t('reports.quotaNote')}</p>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`${ui.card} ${styles.kpi} ${tone ? styles[tone] : ''}`}>
      <span className={styles.kpiLabel}>{label}</span>
      <strong className={`${styles.kpiValue} num`}>{value}</strong>
      {sub ? <span className={styles.kpiSub}>{sub}</span> : null}
    </div>
  );
}
