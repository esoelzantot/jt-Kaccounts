'use client';

import { useCallback, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { api } from '@/lib/api';
import type { AppNotification } from '@/types';

/** Realtime listener on the latest 20 notifications only. */
export function useNotifications(uid: string | null) {
  const [items, setItems] = useState<AppNotification[]>([]);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(collection(clientDb(), 'notifications'), where('toUid', '==', uid), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => setItems(snap.docs.map((d) => { const n = fromDoc<AppNotification>(d); return { ...n, params: n.params ?? {} }; })),
      (err) => console.warn('[notifications]', err),
    );
  }, [uid]);

  const markRead = useCallback(async (ids: string[]) => {
    setItems((list) => list.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)));
    await api('/api/notifications/read', { body: { ids } }).catch(() => undefined);
  }, []);

  const markAllRead = useCallback(async () => {
    setItems((list) => list.map((n) => ({ ...n, read: true })));
    await api('/api/notifications/read', { body: { all: true } }).catch(() => undefined);
  }, []);

  const unread = items.filter((n) => !n.read).length;
  return { items, unread, markRead, markAllRead };
}
