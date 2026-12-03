'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, BarChart3, BellRing, CheckCircle2, Hourglass, Inbox, LayoutList, MessagesSquare, Search, TriangleAlert, Users } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { EmptyState, ErrorState, IconButton, Kbd, Skeleton, ui } from '@/components/ui';
import { ShipperRail, initials } from '@/components/inbox/ShipperRail';
import { Mascot } from '@/components/shell/Logo';
import { Feed } from '@/components/inbox/Feed';
import { Composer } from '@/components/inbox/Composer';
import { TagFilter } from '@/components/inbox/TagFilter';
import { TicketThread } from '@/components/drawer/TicketDrawer';
import { useFeed, useGroupBadges } from '@/hooks/useFeed';
import { useTabCounts } from '@/hooks/useTickets';
import { useNow } from '@/hooks/useNow';
import { useSlaWatcher } from '@/hooks/useSlaWatcher';
import { isStaff } from '@/lib/permissions';
import { buildQueryPlan, EMPTY_FILTERS, visibleTabs, type QueryPlan, type TabKey } from '@/lib/ticket-query';
import type { MessageKey } from '@/i18n';
import { RequestsScreen } from './RequestsScreen';
import s from '@/components/inbox/inbox.module.css';

const PAGE = 40;

// Status tabs carry an icon too, so the filter never relies on colour.
const TAB_ICON: Record<TabKey, typeof Inbox> = {
  all: Inbox,
  mine: BellRing,
  waiting: Hourglass,
  overdue: TriangleAlert,
  resolved: CheckCircle2,
};

/** Each tab wears the colour of the status pill it lists (role-aware: "mine" means a different status for each side). */
function tabTone(tab: TabKey, staff: boolean): string {
  if (tab === 'mine') return staff ? 'us' : 'shipper';
  if (tab === 'waiting') return staff ? 'shipper' : 'us';
  return tab;
}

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

  // K accounts only ever see their own shippers; admins see everyone.
  const myOnly = claims.role === 'kaccount';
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
    () => ({
      role: claims.role,
      shipperId: claims.shipperId,
      myShipperIds: data.myShipperIds,
      myShippersOnly: staff && group === 'all' && myOnly,
    }),
    [claims.role, claims.shipperId, data.myShipperIds, staff, group, myOnly],
  );
  const filters = useMemo(
    () => ({
      ...EMPTY_FILTERS,
      shipperId: staff && group !== 'all' ? group : '',
      problemTypeId: tag,
      waybill,
    }),
    [staff, group, tag, waybill],
  );
  const ready = data.ready && (!scope.myShippersOnly || !!scope.myShipperIds);
  const plan = useMemo<QueryPlan | null>(() => (ready ? buildQueryPlan(tab, filters, scope, 'desc') : null), [ready, tab, filters, scope]);
  const viewKey = JSON.stringify([group, tag, tab, waybill, myOnly]);

  useEffect(() => setSize(PAGE), [viewKey]);

  const feed = useFeed(view === 'feed' ? plan : null, size);
  const tickets = useMemo(() => (plan?.overdue ? feed.tickets.filter((tk) => tk.replyDueAt && tk.replyDueAt <= now) : feed.tickets), [plan?.overdue, feed.tickets, now]);
  useSlaWatcher(feed.tickets, staff);

  // Tag counts (for the current status) and status counts (for the current tag): count() only.
  const searching = waybill.trim().length >= 3;
  const tagPlans = useMemo(() => {
    if (!ready || searching) return {};
    const out: Record<string, QueryPlan> = {
      '': buildQueryPlan(tab, { ...filters, problemTypeId: '' }, scope),
    };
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
        : t('inbox.handledBy', {
            name: data.userName(shipper.primaryKAccountUid),
          })
      : t('inbox.groups')
    : data.shippers[0]
      ? t('inbox.handledBy', {
          name: data.shippers[0].primaryKAccountName || data.userName(data.shippers[0].primaryKAccountUid) || '—',
        })
      : '';
  const dashHref = `/${locale}/dashboard${staff && shipper ? `?shipper=${shipper.id}` : ''}`;

  const searchRef = useRef<HTMLInputElement>(null);
  const searchRefCompact = useRef<HTMLInputElement>(null);

  // Power-user shortcuts (outside text fields): / search, J/K next/previous request, R reply, Esc close.
  useEffect(() => {
    if (view !== 'feed') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) {
        if (e.key === 'Escape') el.blur();
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        (searchRef.current?.offsetParent ? searchRef.current : searchRefCompact.current)?.focus();
      } else if (e.key === 'Escape' && ticketId) {
        setParams({ ticket: null });
      } else if ((e.key === 'j' || e.key === 'k') && tickets.length) {
        e.preventDefault();
        // The feed is oldest -> newest (newest at the bottom), like a chat.
        const i = tickets.findIndex((tk) => tk.id === ticketId);
        const next = i === -1 ? tickets.length - 1 : Math.max(0, Math.min(tickets.length - 1, i + (e.key === 'j' ? 1 : -1)));
        const id = tickets[next]!.id;
        openTicket(id);
        document.querySelector(`[data-ticket="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (e.key === 'r' && ticketId) {
        e.preventDefault();
        document.querySelector<HTMLTextAreaElement>('[data-reply-input]')?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [view, ticketId, tickets, openTicket, setParams]);

  // Shipper: the title and search live in the app header (portal), so the inbox keeps one compact filter row.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setHeaderSlot(document.getElementById('sd-header-slot')), []);

  const searchBox = (compact: boolean) => (
    <label className={`${s.searchMini} ${compact ? s.onlyCompact : s.hideCompact}`} style={compact ? { inlineSize: '100%' } : undefined}>
      <Search size={15} aria-hidden />
      <input
        ref={compact ? searchRefCompact : searchRef}
        type="search"
        dir="ltr"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('filters.search')}
        aria-label={t('filters.search')}
      />
      {staff && !compact ? <Kbd>/</Kbd> : null}
    </label>
  );

  // The title and search live in the app header (portal), in place of the product name, so the inbox stays uncluttered.
  const topTitle = (
    <div className={s.topTitle} data-phone-hidden={mobile === 'rail' ? '' : undefined}>
      {staff ? (
        <IconButton label={t('inbox.back')} className={s.onlyCompact} onClick={() => setParams({ g: null, ticket: null })}>
          <BackIcon size={20} />
        </IconButton>
      ) : null}
      <span className={`${s.avatar} ${staff && group === 'all' ? s.avatarAll : ''}`} aria-hidden>
        {staff && group === 'all' ? <Users size={18} /> : initials(title)}
      </span>
      <div className={s.feedTitle}>
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </div>
      {searchBox(false)}
      {staff ? (
        <div className={s.headActions}>
          <Link href={dashHref} className={`${ui.iconBtn}`} aria-label={t('inbox.dashboard')} title={t('inbox.dashboard')}>
            <BarChart3 size={20} />
          </Link>
          <IconButton label={t('inbox.viewTable')} onClick={() => setParams({ view: 'table', ticket: null })} className={s.hideCompact}>
            <LayoutList size={20} />
          </IconButton>
        </div>
      ) : null}
    </div>
  );

  const header = (
    <div className={s.feedHead}>
      {searchBox(true)}

      {/* One row: status tabs (whose turn is it) + the tag filter behind an icon. */}
      <div className={s.filterRow}>
        <div
          className={`${s.chipsRow} ${s.statusTabs}`}
          role="tablist"
          aria-label={t('inbox.statusLabel')}
          onKeyDown={(e) => {
            // Arrow keys move between tabs (mirrored in RTL); Home/End jump to the ends.
            const i = tabs.indexOf(tab);
            const fwd = locale === 'ar' ? 'ArrowLeft' : 'ArrowRight';
            const back = locale === 'ar' ? 'ArrowRight' : 'ArrowLeft';
            const next = e.key === fwd ? i + 1 : e.key === back ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
            if (next === null) return;
            e.preventDefault();
            const k = tabs[(next + tabs.length) % tabs.length]!;
            setParams({ st: k === 'all' ? null : k });
            e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${k}"]`)?.focus();
          }}
        >
          {tabs.map((k) => {
            const Icon = TAB_ICON[k];
            const n = statusCounts[k];
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                tabIndex={tab === k ? 0 : -1}
                className={`${s.filterChip} ${s.statusChip}`}
                data-tab={k}
                data-tone={tabTone(k, staff)}
                onClick={() => setParams({ st: k === 'all' ? null : k })}
              >
                <Icon size={14} aria-hidden />
                {t(statusLabel(k, staff))}
                {n !== undefined ? <span className={`${s.chipCount} num`}>{n}</span> : null}
              </button>
            );
          })}
        </div>
        <TagFilter tags={activeTags} value={tag} counts={tagCounts} onChange={(id) => setParams({ tag: id || null })} />
      </div>
    </div>
  );

  if (view === 'table') {
    return (
      <div
        style={{
          blockSize: '100%',
          overflowY: 'auto',
          padding: 'clamp(16px, 3vw, 28px) var(--gutter)',
        }}
      >
        <div
          style={{
            maxInlineSize: 1360,
            marginInline: 'auto',
            display: 'grid',
            gap: 12,
          }}
        >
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
      {headerSlot ? createPortal(topTitle, headerSlot) : null}
      {staff ? <ShipperRail current={group} onSelect={(id) => setParams({ g: id, ticket: null })} badges={badges} myOnly={myOnly} showAllRow={!myOnly} /> : null}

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
            <Mascot height={150} className={s.threadMascot} />
            <h3>{t('inbox.selectThread')}</h3>
            <p>{t('inbox.selectThreadBody')}</p>
            {staff ? (
              <dl className={s.shortcuts} aria-label={t('inbox.shortcuts')}>
                <div>
                  <dt>
                    <Kbd>J</Kbd> <Kbd>K</Kbd>
                  </dt>
                  <dd>{t('inbox.kbNav')}</dd>
                </div>
                <div>
                  <dt>
                    <Kbd>R</Kbd>
                  </dt>
                  <dd>{t('inbox.kbReply')}</dd>
                </div>
                <div>
                  <dt>
                    <Kbd>/</Kbd>
                  </dt>
                  <dd>{t('inbox.kbSearch')}</dd>
                </div>
                <div>
                  <dt>
                    <Kbd>Esc</Kbd>
                  </dt>
                  <dd>{t('inbox.kbClose')}</dd>
                </div>
              </dl>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
