'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, FilePlus2, SlidersHorizontal } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, EmptyState, ErrorState, IconButton, Sheet, ui } from '@/components/ui';
import { RequestsTable, TableSkeleton } from '@/components/table/RequestsTable';
import { CardsSkeleton, RequestCards } from '@/components/cards/RequestCards';
import { FilterFields, WaybillSearch } from '@/components/filters/Filters';
import { TicketDrawer } from '@/components/drawer/TicketDrawer';
import { useTabCounts, useTicketsPage } from '@/hooks/useTickets';
import { useNow } from '@/hooks/useNow';
import { COMPACT_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { useSlaWatcher } from '@/hooks/useSlaWatcher';
import { isStaff } from '@/lib/permissions';
import { PAGE_SIZES, DEFAULT_PAGE_SIZE } from '@/lib/defaults';
import { buildQueryPlan, EMPTY_FILTERS, hasActiveFilters, TAB_KEYS, visibleTabs, type QueryPlan, type TabKey, type TicketFilters } from '@/lib/ticket-query';
import type { MessageKey } from '@/i18n';
import styles from './requests.module.css';

const PAGE_SIZE_KEY = 'shipperdesk:pageSize';

function tabLabel(tab: TabKey, staff: boolean): MessageKey {
  if (tab === 'waiting') return staff ? 'tabs.waitingShipper' : 'tabs.waitingUs';
  return `tabs.${tab}` as MessageKey;
}

export function RequestsScreen() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const data = useData();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const staff = isStaff(claims.role);
  const compact = useMediaQuery(COMPACT_QUERY);
  const now = useNow(10_000);

  const tabs = visibleTabs(claims.role);
  const rawTab = params.get('tab') as TabKey | null;
  const tab: TabKey = rawTab && tabs.includes(rawTab) ? rawTab : 'all';
  const ticketId = params.get('ticket');

  const [filters, setFilters] = useState<TicketFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  // On by default for K accounts; supervisors usually own no shippers and want everything.
  const [myShippersOnly, setMyShippersOnly] = useState(claims.role === 'kaccount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<TicketFilters>(EMPTY_FILTERS);

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(PAGE_SIZE_KEY));
      if ((PAGE_SIZES as readonly number[]).includes(v)) setPageSize(v);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Debounce the waybill search box.
  useEffect(() => {
    const id = window.setTimeout(() => setFilters((f) => (f.waybill === search ? f : { ...f, waybill: search })), 400);
    return () => window.clearTimeout(id);
  }, [search]);

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(params.toString());
      if (value) next.set(key, value);
      else next.delete(key);
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const scope = useMemo(
    () => ({ role: claims.role, shipperId: claims.shipperId, myShipperIds: data.myShipperIds, myShippersOnly: staff && myShippersOnly }),
    [claims.role, claims.shipperId, data.myShipperIds, staff, myShippersOnly],
  );
  const ready = data.ready && (!scope.myShippersOnly || !!scope.myShipperIds);
  const plan = useMemo<QueryPlan | null>(() => (ready ? buildQueryPlan(tab, filters, scope, sortDir) : null), [ready, tab, filters, scope, sortDir]);

  const countPlans = useMemo(() => {
    if (!ready || filters.waybill.trim().length >= 3) return {};
    const out: Partial<Record<TabKey, QueryPlan>> = {};
    for (const k of TAB_KEYS) if (tabs.includes(k)) out[k] = buildQueryPlan(k, filters, scope, 'desc');
    return out;
  }, [ready, filters, scope, tabs]);
  const counts = useTabCounts(countPlans);

  const page = useTicketsPage(plan, pageSize);
  const rows = useMemo(
    () => (plan?.overdue ? page.tickets.filter((tk) => tk.replyDueAt && tk.replyDueAt <= now) : page.tickets),
    [plan?.overdue, page.tickets, now],
  );
  const hasNext = plan?.overdue ? page.hasNext && rows.length === page.tickets.length : page.hasNext;
  useSlaWatcher(page.tickets, staff);

  const total = counts[tab];
  const from = rows.length ? page.pageIndex * pageSize + 1 : 0;
  const to = page.pageIndex * pageSize + rows.length;
  const filtered = hasActiveFilters(filters);
  const activeFilterCount = Object.entries(filters).filter(([k, v]) => k !== 'waybill' && v !== '').length;

  const openTicket = useCallback((id: string) => setParam('ticket', id), [setParam]);
  const toggleDateSort = useCallback(() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc')), []);

  const body = (() => {
    if (page.error) return <ErrorState message={page.error.message.includes('index') ? t('errors.missingIndex') : undefined} onRetry={() => router.refresh()} />;
    if (!plan || page.loading) return compact ? <CardsSkeleton /> : <TableSkeleton />;
    if (!rows.length) {
      if (filtered) return <EmptyState scene="search" title={t('empty.filteredTitle')} body={t('empty.filteredBody')} />;
      if (tab === 'overdue') return <EmptyState scene="calm" title={t('empty.overdueTitle')} body={t('empty.overdueBody')} />;
      return (
        <EmptyState
          scene="inbox"
          title={t('empty.requestsTitle')}
          body={t('empty.requestsBody')}
          action={
            <Link href={`/${locale}/requests/new`} className={`${ui.btn} ${ui.primary}`}>
              <FilePlus2 size={18} aria-hidden /> {t('nav.newRequest')}
            </Link>
          }
        />
      );
    }
    return compact ? (
      <RequestCards tickets={rows} now={now} staff={staff} onView={openTicket} />
    ) : (
      <RequestsTable
        tickets={rows}
        offset={page.pageIndex * pageSize}
        now={now}
        staff={staff}
        sortDir={sortDir}
        dateSortable={plan.orderField === 'createdAt'}
        onToggleDateSort={toggleDateSort}
        onView={openTicket}
      />
    );
  })();

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <h1>{t('nav.requests')}</h1>
        <Link href={`/${locale}/requests/new`} className={`${ui.btn} ${ui.primary} ${styles.newBtn}`}>
          <FilePlus2 size={18} aria-hidden /> {t('nav.newRequest')}
        </Link>
      </div>

      <div className={styles.tabs} role="tablist" aria-label={t('filters.title')}>
        {tabs.map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            className={`${styles.tab} ${k === 'overdue' && (counts.overdue ?? 0) > 0 ? styles.tabAlert : ''}`}
            onClick={() => setParam('tab', k === 'all' ? null : k)}
          >
            {t(tabLabel(k, staff))}
            {counts[k] !== undefined ? <span className={`${styles.count} num`}>{counts[k]}</span> : null}
          </button>
        ))}
      </div>

      <section className={`${ui.card} ${styles.card}`}>
        <div className={styles.toolbar}>
          <WaybillSearch value={search} onChange={setSearch} />
          {compact ? (
            <Button
              onClick={() => {
                setDraft(filters);
                setSheetOpen(true);
              }}
            >
              <SlidersHorizontal size={18} aria-hidden />
              {t('filters.title')}
              {activeFilterCount ? <span className={`${styles.count} num`}>{activeFilterCount}</span> : null}
            </Button>
          ) : (
            <div className={styles.filterRow}>
              <FilterFields value={filters} onChange={setFilters} staff={staff} myShippersOnly={myShippersOnly} onMyShippersOnly={setMyShippersOnly} />
              {filtered ? (
                <Button variant="ghost" size="small" onClick={() => { setFilters(EMPTY_FILTERS); setSearch(''); }}>
                  {t('filters.clear')}
                </Button>
              ) : null}
            </div>
          )}
        </div>

        <div className={styles.body}>{body}</div>

        <footer className={styles.footer}>
          <label className={styles.pageSize}>
            <span>{t('table.rowsPerPage')}</span>
            <select
              className={ui.select}
              value={pageSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPageSize(v);
                try {
                  localStorage.setItem(PAGE_SIZE_KEY, String(v));
                } catch {
                  /* ignore */
                }
              }}
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <span className={`${styles.range} num`}>
            {t('table.range', { from, to, total: total !== undefined ? Math.max(total, to) : '…' })}
          </span>
          <div className={styles.pager}>
            <IconButton label={t('table.prev')} onClick={page.prev} disabled={!page.hasPrev}>
              {locale === 'ar' ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
            </IconButton>
            <IconButton label={t('table.next')} onClick={page.next} disabled={!hasNext}>
              {locale === 'ar' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
            </IconButton>
          </div>
        </footer>
      </section>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        variant="bottom"
        title={<h2>{t('filters.title')}</h2>}
        footer={
          <div className={styles.sheetFooter}>
            <Button variant="ghost" onClick={() => setDraft(EMPTY_FILTERS)}>
              {t('filters.clear')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setFilters({ ...draft, waybill: filters.waybill });
                setSheetOpen(false);
              }}
            >
              {t('filters.apply')}
            </Button>
          </div>
        }
      >
        <div className={styles.sheetFields}>
          <FilterFields value={draft} onChange={setDraft} staff={staff} myShippersOnly={myShippersOnly} onMyShippersOnly={setMyShippersOnly} />
        </div>
      </Sheet>

      <TicketDrawer ticketId={ticketId} onClose={() => setParam('ticket', null)} onOpenTicket={openTicket} />
    </div>
  );
}
