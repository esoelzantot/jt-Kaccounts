'use client';

import { useRef, useState, type ReactNode } from 'react';
import s from './dashboard.module.css';

export interface Tip {
  x: number;
  y: number;
  title: string;
  rows: { key: string; label: string; value: string; color?: string }[];
}

/** One floating tooltip per chart; values lead, labels follow, line keys (not boxes). */
export function useTooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const show = (e: { clientX: number; clientY: number } | DOMRect, t: Omit<Tip, 'x' | 'y'>) => {
    const box = host.current?.getBoundingClientRect();
    if (!box) return;
    const x = 'clientX' in e ? e.clientX : e.left + e.width / 2;
    const y = 'clientY' in e ? e.clientY : e.top;
    // Keep the (centred) tooltip inside the chart's box.
    const half = 90;
    const px = Math.min(Math.max(x - box.left, half), Math.max(half, box.width - half));
    setTip({ ...t, x: px, y: Math.max(y - box.top, 60) });
  };
  const node = tip ? (
    <div className={s.tip} style={{ transform: `translate(${tip.x}px, ${tip.y}px)` }} role="status">
      <div className={s.tipTitle}>{tip.title}</div>
      {tip.rows.map((r) => (
        <div key={r.key} className={s.tipRow}>
          {r.color ? <span className={s.tipKey} style={{ background: r.color }} aria-hidden /> : null}
          <strong className="num">{r.value}</strong>
          <span>{r.label}</span>
        </div>
      ))}
    </div>
  ) : null;
  return { host, show, hide: () => setTip(null), node };
}

export interface BarDatum {
  key: string;
  label: ReactNode;
  plain: string;
  value: number;
  color: string;
}

/** Horizontal bars: one entity per bar, colour = the tag's fixed colour, value + share labelled directly. */
export function HBars({ data, total, unit }: { data: BarDatum[]; total: number; unit: string }) {
  const tip = useTooltip();
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className={s.chartHost} ref={tip.host} onPointerLeave={tip.hide}>
      <ul className={s.hbars}>
        {data.map((d) => {
          const pct = total ? Math.round((d.value / total) * 100) : 0;
          const showTip = (e: { clientX: number; clientY: number } | DOMRect) =>
            tip.show(e, { title: d.plain, rows: [{ key: 'v', label: unit, value: String(d.value), color: d.color }, { key: 'p', label: '%', value: `${pct}%` }] });
          return (
            <li key={d.key}>
              <span className={s.hbarLabel}>{d.label}</span>
              <span
                className={s.hbarTrack}
                tabIndex={0}
                onPointerMove={showTip}
                onFocus={(e) => showTip(e.currentTarget.getBoundingClientRect())}
                onBlur={tip.hide}
                aria-label={`${d.plain}: ${d.value} (${pct}%)`}
              >
                <span className={s.hbarFill} style={{ inlineSize: `${(d.value / max) * 100}%`, minInlineSize: d.value ? 3 : 0, background: d.color }} />
              </span>
              <span className={`${s.hbarValue} num`}>
                {d.value} <small>· {pct}%</small>
              </span>
            </li>
          );
        })}
      </ul>
      {tip.node}
    </div>
  );
}

export interface StackSeries {
  key: string;
  label: string;
  color: string;
}

/**
 * Stacked columns per day. 2px surface gaps between segments, rounded data end,
 * recessive grid, one tooltip per column listing every series.
 */
export function StackedColumns({
  days,
  series,
  values,
  formatDay,
  totalLabel,
}: {
  days: string[];
  series: StackSeries[];
  values: Record<string, Record<string, number>>;
  formatDay: (d: string) => string;
  totalLabel: string;
}) {
  const tip = useTooltip();
  const W = 720;
  const H = 220;
  const padL = 30;
  const padB = 22;
  const padT = 8;
  const innerW = W - padL - 6;
  const innerH = H - padB - padT;
  const totals = days.map((d) => series.reduce((sum, se) => sum + (values[d]?.[se.key] ?? 0), 0));
  const rawMax = Math.max(1, ...totals);
  const step = rawMax <= 5 ? 1 : rawMax <= 10 ? 2 : Math.ceil(rawMax / 4);
  const max = Math.ceil(rawMax / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const band = innerW / Math.max(1, days.length);
  const barW = Math.max(3, Math.min(26, band * 0.68));
  const labelEvery = Math.max(1, Math.ceil(days.length / 8));
  const y = (v: number) => padT + innerH - (v / max) * innerH;

  return (
    <div className={s.chartHost} ref={tip.host} onPointerLeave={tip.hide}>
      <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={totalLabel}>
        {ticks.map((tv) => (
          <g key={tv}>
            <line x1={padL} x2={W - 6} y1={y(tv)} y2={y(tv)} className={tv === 0 ? s.axis : s.gridLine} />
            <text x={padL - 6} y={y(tv) + 4} className={s.tick} textAnchor="end">
              {tv}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const cx = padL + band * i + band / 2;
          let acc = 0;
          const segs = series
            .map((se) => ({ se, v: values[d]?.[se.key] ?? 0 }))
            .filter((x) => x.v > 0);
          const total = totals[i] ?? 0;
          const showTip = (e: { clientX: number; clientY: number } | DOMRect) =>
            tip.show(e, {
              title: formatDay(d),
              rows: [
                { key: '__t', label: totalLabel, value: String(total) },
                ...segs
                  .slice()
                  .reverse()
                  .map(({ se, v }) => ({ key: se.key, label: se.label, value: String(v), color: se.color })),
              ],
            });
          return (
            <g key={d}>
              {segs.map(({ se, v }, j) => {
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                const h = Math.max(0, y0 - y1 - (j < segs.length - 1 ? 2 : 0));
                const isTop = j === segs.length - 1;
                const x = cx - barW / 2;
                if (isTop) {
                  const r = Math.min(4, barW / 2, h);
                  return (
                    <path
                      key={se.key}
                      d={`M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y1 + h} Z`}
                      fill={se.color}
                    />
                  );
                }
                return <rect key={se.key} x={x} y={y1} width={barW} height={h} fill={se.color} />;
              })}
              {i % labelEvery === 0 ? (
                <text x={cx} y={H - 6} className={s.tick} textAnchor="middle">
                  {formatDay(d)}
                </text>
              ) : null}
              <rect
                x={padL + band * i}
                y={padT}
                width={band}
                height={innerH}
                fill="transparent"
                className={s.hit}
                tabIndex={0}
                aria-label={`${formatDay(d)}: ${total}`}
                onPointerMove={showTip}
                onFocus={(e) => showTip(e.currentTarget.getBoundingClientRect())}
                onBlur={tip.hide}
              />
            </g>
          );
        })}
      </svg>
      {tip.node}
    </div>
  );
}

export function Legend({ series }: { series: StackSeries[] }) {
  return (
    <ul className={s.legend}>
      {series.map((se) => (
        <li key={se.key}>
          <span className={s.legendKey} style={{ background: se.color }} aria-hidden />
          {se.label}
        </li>
      ))}
    </ul>
  );
}

/** Tiny trend line for a KPI card. Decorative: the card states the number in text. */
export function Sparkline({ values, color = 'var(--accent)' }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const W = 120;
  const H = 32;
  const max = Math.max(1, ...values);
  const step = W / (values.length - 1);
  const pts = values.map((v, i) => [i * step, H - 2 - (v / max) * (H - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg className={s.spark} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={`${line} L${W},${H} L0,${H} Z`} fill={color} opacity={0.1} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
