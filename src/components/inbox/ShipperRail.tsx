'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, TriangleAlert, Users } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import type { GroupBadge } from '@/hooks/useFeed';
import s from './inbox.module.css';

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** WhatsApp-style chat list: one "group" per shipper, sorted by who needs us now. */
export function ShipperRail({
  current,
  onSelect,
  badges,
  myOnly,
  showAllRow,
}: {
  current: string;
  onSelect: (id: string) => void;
  badges: Map<string, GroupBadge>;
  myOnly: boolean;
  /** The combined "all shippers" row (admins). K accounts pick one of their shippers. */
  showAllRow: boolean;
}) {
  const { t } = useI18n();
  const data = useData();
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const mine = new Set(data.myShipperIds ?? []);
    return data.shippers
      .filter((sh) => !myOnly || mine.has(sh.id))
      .filter((sh) => !q.trim() || sh.name.toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => {
        const ba = badges.get(a.id);
        const bb = badges.get(b.id);
        return (bb?.overdue ?? 0) - (ba?.overdue ?? 0) || (bb?.needs ?? 0) - (ba?.needs ?? 0) || (bb?.latest ?? 0) - (ba?.latest ?? 0) || a.name.localeCompare(b.name);
      });
  }, [data.shippers, data.myShipperIds, myOnly, q, badges]);

  // Without an "all" row, wide screens open the shipper that needs us most (phones start on this list).
  const first = list[0]?.id;
  useEffect(() => {
    if (showAllRow || current !== 'all' || !first) return;
    if (window.matchMedia('(min-width: 768px) and (min-height: 501px)').matches) onSelect(first);
  }, [showAllRow, current, first, onSelect]);

  const total = list.reduce(
    (acc, sh) => {
      const b = badges.get(sh.id);
      return {
        needs: acc.needs + (b?.needs ?? 0),
        overdue: acc.overdue + (b?.overdue ?? 0),
      };
    },
    { needs: 0, overdue: 0 },
  );

  const row = (id: string, name: string, sub: string, b: { needs: number; overdue: number } | undefined, all = false) => (
    <li key={id} data-late={b?.overdue ? '' : undefined}>
      <button type="button" className={s.group} aria-current={current === id} aria-label={`${name} · ${sub}`} onClick={() => onSelect(id)}>
        <span className={`${s.avatar} ${all ? s.avatarAll : ''}`} aria-hidden>
          {all ? <Users size={20} /> : initials(name)}
        </span>
        <span className={s.groupText}>
          <span className={s.groupName}>{name}</span>
          <span className={s.groupSub}>{sub}</span>
        </span>
        {/* One counter per group: how many need us. It turns "late" (icon + danger colour) when any is overdue. */}
        <span className={s.badges}>
          {b?.needs || b?.overdue ? (
            <span
              className={`${s.badge} ${b.overdue ? s.badgeLate : ''} num`}
              title={[b.needs ? t('inbox.needsAction', { n: b.needs }) : '', b.overdue ? t('inbox.overdueN', { n: b.overdue }) : ''].filter(Boolean).join(' · ')}
            >
              {b.overdue ? <TriangleAlert size={11} strokeWidth={2.5} aria-hidden /> : null}
              {Math.max(b.needs, b.overdue)}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );

  return (
    <aside className={`${s.pane} ${s.rail}`} aria-label={t('inbox.groups')}>
      <div className={s.railHead}>
        <span className={s.railTitle}>{t('inbox.groups')}</span>
        <label className={s.railSearch}>
          <Search size={16} aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('inbox.searchGroups')} aria-label={t('inbox.searchGroups')} />
        </label>
      </div>
      <ul className={s.groups}>
        {showAllRow ? row('all', t('inbox.allShippers'), total.needs ? t('inbox.needsAction', { n: total.needs }) : t('inbox.allClear'), total, true) : null}
        {list.map((sh) => {
          const b = badges.get(sh.id);
          // Main agent, or the sub agent (marked) while the main one is unavailable.
          const h = data.handlerOf(sh);
          const handled = h.name ? t(h.viaBackup ? 'inbox.handledByBackup' : 'inbox.handledBy', { name: h.name }) : '';
          return row(sh.id, sh.name, b?.overdue ? t('inbox.overdueN', { n: b.overdue }) : b?.needs ? t('inbox.needsAction', { n: b.needs }) : handled, b);
        })}
        {!data.shippers.length ? (
          <li className={s.groupSub} style={{ padding: 16 }}>
            {t('inbox.groupsEmpty')}
          </li>
        ) : null}
      </ul>
    </aside>
  );
}
