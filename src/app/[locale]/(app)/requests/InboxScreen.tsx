'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, BarChart3, LayoutList, MessagesSquare, Search, Users } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { EmptyState, ErrorState, IconButton, Scene, Skeleton, ui } from '@/components/ui';
import { ShipperRail, initials } from '@/components/inbox/ShipperRail';
import { Mascot } from '@/components/shell/Logo';
import { Feed } from '@/components/inbox/Feed';
import { Composer } from '@/components/inbox/Composer';
import { TicketThread } from '@/components/drawer/TicketDrawer';
import { useFeed, useGroupBadges } from '@/hooks/useFeed';
import { useTabCounts } from '@/hooks/useTickets';
import { useNow } from '@/hooks/useNow';
import { useSlaWatcher } from '@/hooks/useSlaWatcher';
import { isStaff } from '@/lib/permissions';
import { tagSoftVar, tagVar } from '@/lib/tags';
import { buildQueryPlan, EMPTY_FILTERS, visibleTabs, type QueryPlan, type TabKey } from '@/lib/ticket-query';
import type { MessageKey } from '@/i18n';
import { RequestsScreen } from './RequestsScreen';
import s from '@/components/inbox/inbox.module.css';

const PAGE = 40;

function statusLabel(tab: TabKey, staff: boolean): MessageKey {
  if (tab === 'waiting') return staff ? 'tabs.waitingShipper' : 'tabs.waitingUs';
  return `tabs.${tab}` as MessageKey;
}

export function InboxScreen() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const staff = isStaff(claims.role);
  const now = useNow(10_000);

  const groupParam = params.get('g');
  const group = staff ? (groupParam ?? 'all') : (claims.shipperId ?? '');
  const tag = params.get('tag') ?? '';
  const tabs = visibleTabs(claims.role);
  const rawTab = params.get('st') as TabKey | null;
  const tab: TabKey = rawTab && tabs.includes(rawTab) ? rawTab : 'all';
  const ticketId = params.get('ticket');
  const view = staff && params.get('view') === 'table' ? 'table' : 'feed';

  const [myOnly, setMyOnly] = useState(claims.role === 'kaccount');
  const [search, setSearch] = useState('');
  const [waybill, setWaybill] = useState('');
  const [size, setSize] = useState(PAGE);

  useEffect(() => {
    const id = window.setTimeout(() => setWaybill(search), 400);
    return () => window.clearTimeout(id);
  }, [search]);

  const setParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const scope = useMemo(
    () => ({ role: claims.role, shipperId: claims.shipperId, myShipperIds: data.myShipperIds, myShippersOnly: staff && group === 'all' && myOnly }),
    [claims.role, claims.shipperId, data.myShipperIds, staff, group, myOnly],
  );
  const filters = useMemo(
    () => ({ ...EMPTY_FILTERS, shipperId: staff && group !== 'all' ? group : '', problemTypeId: tag, waybill }),
    [staff, group, tag, waybill],
  );
  const ready = data.ready && (!scope.myShippersOnly || !!scope.myShipperIds);
  const plan = useMemo<QueryPlan | null>(() => (ready ? buildQueryPlan(tab, filters, scope, 'desc') : null), [ready, tab, filters, scope]);
  const viewKey = JSON.stringify([group, tag, tab, waybill, myOnly]);

  useEffect(() => setSize(PAGE), [viewKey]);

  const feed = useFeed(view === 'feed' ? plan : null, size);
  const tickets = useMemo(
    () => (plan?.overdue ? feed.tickets.filter((tk) => tk.replyDueAt && tk.replyDueAt <= now) : feed.tickets),
    [plan?.overdue, feed.tickets, now],
  );
  useSlaWatcher(feed.tickets, staff);

  // Tag counts (for the current status) and status counts (for the current tag): count() only.
  const searching = waybill.trim().length >= 3;
  const tagPlans = useMemo(() => {
    if (!ready || searching) return {};
    const out: Record<string, QueryPlan> = { '': buildQueryPlan(tab, { ...filters, problemTypeId: '' }, scope) };
    for (const p of data.problemTypes) out[p.id] = buildQueryPlan(tab, { ...filters, problemTypeId: p.id }, scope);
    return out;
  }, [ready, searching, tab, filters, scope, data.problemTypes]);
  const statusPlans = useMemo(() => {
    if (!ready || searching) return {};
    const out: Partial<Record<TabKey, QueryPlan>> = {};
    for (const k of tabs) out[k] = buildQueryPlan(k, filters, scope);
    return out;
  }, [ready, searching, filters, scope, tabs]);
  const tagCounts = useTabCounts<string>(tagPlans);
  const statusCounts = useTabCounts<TabKey>(statusPlans);

  const badges = useGroupBadges(staff && myOnly ? data.myShipperIds : null, staff && data.ready && (!myOnly || !!data.myShipperIds), now);

  const shipper = group !== 'all' ? data.shippers.find((x) => x.id === group) : undefined;
  const groupBadge = shipper ? badges.get(shipper.id) : undefined;
  const mobile = ticketId ? 'thread' : staff && !groupParam ? 'rail' : 'feed';
  const BackIcon = locale === 'ar' ? ArrowRight : ArrowLeft;
  const openTicket = useCallback((id: string) => setParams({ ticket: id }), [setParams]);
  const activeTags = data.problemTypes.filter((p) => p.active || tagCounts[p.id]);

  const title = staff ? (shipper ? shipper.name : myOnly ? t('inbox.allGroups') : t('inbox.allShippers')) : data.shipperName(claims.shipperId ?? '');
  const subtitle = staff
    ? shipper
      ? groupBadge?.needs
        ? t('inbox.needsAction', { n: groupBadge.needs })
        : t('inbox.handledBy', { name: data.userName(shipper.primaryKAccountUid) })
      : t('inbox.groups')
    : data.shippers[0]
      ? t('inbox.handledBy', { name: data.shippers[0].primaryKAccountName || data.userName(data.shippers[0].primaryKAccountUid) || '—' })
      : '';
  const dashHref = `/${locale}/dashboard${staff && shipper ? `?shipper=${shipper.id}` : ''}`;

  const header = (
    <div className={s.feedHead}>
      <div className={s.feedTitleRow}>
        {staff ? (
          <IconButton label={t('inbox.back')} className={s.onlyCompact} onClick={() => setParams({ g: null, ticket: null })}>
            <BackIcon size={20} />
          </IconButton>
        ) : (
          <span />
        )}
        <span className={`${s.avatar} ${group === 'all' ? s.avatarAll : ''}`} aria-hidden>
          {group === 'all' ? <Users size={20} /> : initials(title)}
        </span>
        <div className={s.feedTitle}>
          <strong>{title}</strong>
          <span>{subtitle}</span>
        </div>
        <div className={s.headActions}>
          <label className={`${s.searchMini} ${s.hideCompact}`}>
            <Search size={15} aria-hidden />
            <input type="search" dir="ltr" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('filters.search')} aria-label={t('filters.search')} />
          </label>
          <Link href={dashHref} className={`${ui.iconBtn}`} aria-label={t('inbox.dashboard')} title={t('inbox.dashboard')}>
            <BarChart3 size={20} />
          </Link>
          {staff ? (
            <IconButton label={t('inbox.viewTable')} onClick={() => setParams({ view: 'table', ticket: null })} className={s.hideCompact}>
              <LayoutList size={20} />
            </IconButton>
          ) : null}
        </div>
      </div>

      <label className={`${s.searchMini} ${s.onlyCompact}`} style={{ inlineSize: '100%' }}>
        <Search size={15} aria-hidden />
        <input type="search" dir="ltr" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('filters.search')} aria-label={t('filters.search')} />
      </label>

      {/* Tag tabs */}
      <div className={`${s.chipsRow} ${s.chipsWrap}`} role="tablist" aria-label={t('inbox.tagsLabel')}>
        <button type="button" role="tab" aria-selected={!tag} aria-pressed={!tag} className={s.filterChip} onClick={() => setParams({ tag: null })}>
          {t('inbox.allTags')}
          {tagCounts[''] !== undefined ? <span className={`${s.chipCount} num`}>{tagCounts['']}</span> : null}
        </button>
        {activeTags.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={tag === p.id}
            aria-pressed={tag === p.id}
            className={s.filterChip}
            style={{ ['--tag' as string]: tagVar(p.colorSlot), ['--tag-soft' as string]: tagSoftVar(p.colorSlot) }}
            onClick={() => setParams({ tag: tag === p.id ? null : p.id })}
          >
            <span className={s.tagDot} aria-hidden />
            {locale === 'ar' ? p.nameAr : p.nameEn}
            {tagCounts[p.id] !== undefined ? <span className={`${s.chipCount} num`}>{tagCounts[p.id]}</span> : null}
          </button>
        ))}
      </div>

      {/* Status: whose turn is it */}
      <div className={`${s.chipsRow} ${s.chipsWrap}`} role="tablist" aria-label={t('inbox.statusLabel')}>
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            aria-pressed={tab === k}
            className={`${s.filterChip} ${s.statusChip}`}
            onClick={() => setParams({ st: k === 'all' ? null : k })}
          >
            {t(statusLabel(k, staff))}
            {statusCounts[k] !== undefined ? <span className={`${s.chipCount} num`} style={k === 'overdue' && statusCounts[k] ? { background: 'var(--danger)', color: '#fff' } : undefined}>{statusCounts[k]}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );

  if (view === 'table') {
    return (
      <div style={{ blockSize: '100%', overflowY: 'auto', padding: 'clamp(16px, 3vw, 28px) var(--gutter)' }}>
        <div style={{ maxInlineSize: 1360, marginInline: 'auto', display: 'grid', gap: 12 }}>
          <div className={ui.segmented} role="group" style={{ justifySelf: 'start' }}>
            <button type="button" aria-pressed={false} onClick={() => setParams({ view: null })}>
              <MessagesSquare size={15} aria-hidden /> {t('inbox.viewFeed')}
            </button>
            <button type="button" aria-pressed>
              <LayoutList size={15} aria-hidden /> {t('inbox.viewTable')}
            </button>
          </div>
          <RequestsScreen />
        </div>
      </div>
    );
  }

  const emptyFeed = feed.loading ? (
    <div style={{ display: 'grid', gap: 10 }}>
      <Skeleton height={110} width="60%" />
      <Skeleton height={90} width="52%" />
    </div>
  ) : tag || tab !== 'all' || searching ? (
    <EmptyState scene="search" title={t('inbox.emptyFiltered')} />
  ) : (
    <EmptyState scene="mascot" title={t('inbox.emptyTitle')} body={t('inbox.emptyBody')} />
  );

  return (
    <div className={`${s.inbox} ${staff ? '' : s.noRail}`} data-mobile={mobile}>
      {staff ? (
        <ShipperRail
          current={group}
          onSelect={(id) => setParams({ g: id, ticket: null })}
          badges={badges}
          myOnly={myOnly}
          onMyOnly={setMyOnly}
          showMyToggle
        />
      ) : null}

      <section className={`${s.pane} ${s.feedPane}`} aria-label={title}>
        {header}
        {feed.error ? (
          <ErrorState message={feed.error.message.includes('index') ? t('errors.missingIndex') : undefined} onRetry={() => router.refresh()} />
        ) : (
          <Feed
            tickets={tickets}
            now={now}
            viewerIsShipper={!staff}
            showShipper={staff && group === 'all'}
            selectedId={ticketId}
            hasMore={feed.hasMore}
            onMore={() => setSize((n) => n + PAGE)}
            onOpen={openTicket}
            empty={emptyFeed}
            scrollKey={viewKey}
          />
        )}
        <Composer shipperId={staff ? (group !== 'all' ? group : null) : claims.shipperId} onCreated={() => undefined} onOpen={openTicket} />
      </section>

      <section className={`${s.pane} ${s.threadPane} ${ticketId ? '' : s.closed}`} aria-label={t('drawer.timeline')}>
        {ticketId ? (
          <TicketThread ticketId={ticketId} onClose={() => setParams({ ticket: null })} closeAs="back" />
        ) : (
          <div className={s.threadEmpty}>
            <Mascot height={170} className={s.threadMascot} />
            <h3>{t('inbox.selectThread')}</h3>
            <p>{t('inbox.selectThreadBody')}</p>
          </div>
        )}
      </section>
    </div>
  );
}
