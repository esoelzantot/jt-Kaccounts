'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase';
import { fromDoc, revive } from '@/lib/client-convert';
import { DEFAULT_SETTINGS } from '@/lib/defaults';
import { effectiveAgent } from '@/lib/customers';
import { shippersHandledBy } from '@/lib/effective-assignee';
import { isStaff } from '@/lib/permissions';
import type { Delegation, GlobalSettings, ProblemType, Shipper, UserProfile } from '@/types';
import { useAuth } from './AuthProvider';
import { useI18n } from './I18nProvider';

interface DataValue {
  ready: boolean;
  error: boolean;
  settings: GlobalSettings;
  problemTypes: ProblemType[];
  shippers: Shipper[];
  staffUsers: UserProfile[];
  /** Staff only: shippers I handle now (own + active delegations to me). */
  myShipperIds: string[] | null;
  delegationsToMe: Delegation[];
  problemName: (id: string) => string;
  shipperName: (id: string) => string;
  userName: (uid: string | null | undefined) => string;
  /** Who handles a shipper now: the main agent, or the sub agent (viaBackup) while the main is unavailable. */
  handlerOf: (shipper: Shipper) => { name: string; viaBackup: boolean };
  reload: () => void;
}

const DataContext = createContext<DataValue | null>(null);

const REFRESH_MS = 5 * 60_000;

/**
 * Reference data, loaded once per session with one-shot reads (no listeners):
 * settings, problem types, shippers, staff names, and delegations to me.
 */
export function DataProvider({ children }: { children: ReactNode }) {
  const { claims, user } = useAuth();
  const { locale } = useI18n();
  const [state, setState] = useState({
    ready: false,
    error: false,
    settings: DEFAULT_SETTINGS,
    problemTypes: [] as ProblemType[],
    shippers: [] as Shipper[],
    staffUsers: [] as UserProfile[],
    delegationsToMe: [] as Delegation[],
  });
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!claims || !user) return;
    let cancelled = false;
    const db = clientDb();
    const staff = isStaff(claims.role);
    (async () => {
      try {
        const [settingsSnap, ptSnap, shippersList, staffList, delegations] = await Promise.all([
          getDoc(doc(db, 'settings', 'global')),
          getDocs(collection(db, 'problemTypes')),
          staff
            ? getDocs(collection(db, 'shippers')).then((s) => s.docs.map((d) => fromDoc<Shipper>(d)))
            : claims.shipperId
              ? getDoc(doc(db, 'shippers', claims.shipperId)).then((s) => (s.exists() ? [fromDoc<Shipper>(s)] : []))
              : Promise.resolve([]),
          staff
            ? getDocs(query(collection(db, 'users'), where('role', 'in', ['kaccount', 'admin']))).then((s) =>
                s.docs.map((d) => ({ ...fromDoc<UserProfile & { id: string }>(d), uid: d.id })),
              )
            : Promise.resolve([]),
          staff
            ? getDocs(query(collection(db, 'delegations'), where('toUid', '==', user.uid), where('endAt', '>', new Date()))).then(
                (s) => s.docs.map((d) => fromDoc<Delegation>(d)),
              )
            : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setState({
          ready: true,
          error: false,
          settings: { ...DEFAULT_SETTINGS, ...revive<Partial<GlobalSettings>>(settingsSnap.data() ?? {}) },
          problemTypes: ptSnap.docs.map((d) => { const p = fromDoc<ProblemType>(d); return { ...p, extraFields: p.extraFields ?? [], colorSlot: p.colorSlot ?? 1 }; }).sort((a, b) => a.order - b.order),
          shippers: shippersList.sort((a, b) => a.name.localeCompare(b.name)),
          staffUsers: staffList,
          delegationsToMe: delegations,
        });
        setNow(new Date());
      } catch (err) {
        console.error('[data] load failed', err);
        if (!cancelled) setState((s) => ({ ...s, ready: true, error: true }));
      }
    })();
    const id = window.setInterval(() => setTick((n) => n + 1), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [claims, user, tick]);

  const value = useMemo<DataValue>(() => {
    const ptMap = new Map(state.problemTypes.map((p) => [p.id, p]));
    const shipperMap = new Map(state.shippers.map((s) => [s.id, s]));
    const userMap = new Map(state.staffUsers.map((u) => [u.uid, u]));
    // The shippers collection is already loaded for the filter dropdown, so
    // "my shippers" (own + delegated) costs no extra reads.
    const staff = !!claims && isStaff(claims.role);
    const myShipperIds =
      staff && user && state.ready ? shippersHandledBy(user.uid, state.shippers, state.delegationsToMe, now, userMap) : null;
    return {
      ...state,
      myShipperIds,
      // Staff compute it live from staff profiles; shippers cannot read those and use the server-kept copy.
      handlerOf: (sh) => {
        if (staff) {
          const eff = effectiveAgent(sh, userMap);
          const uid = eff.uid ?? sh.primaryKAccountUid;
          return { name: userMap.get(uid)?.name ?? '', viaBackup: eff.viaBackup };
        }
        return { name: sh.handlerName ?? sh.primaryKAccountName ?? '', viaBackup: !!sh.handlerName && !!sh.handlerIsBackup };
      },
      problemName: (id) => {
        const p = ptMap.get(id);
        return p ? (locale === 'ar' ? p.nameAr : p.nameEn) : id;
      },
      shipperName: (id) => shipperMap.get(id)?.name ?? id,
      userName: (uid) => (uid ? (userMap.get(uid)?.name ?? '') : ''),
      reload,
    };
  }, [state, claims, user, now, locale, reload]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData outside DataProvider');
  return ctx;
}
