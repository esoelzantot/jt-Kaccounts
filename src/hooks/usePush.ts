'use client';

import { useCallback, useEffect, useState } from 'react';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { clientApp, firebaseConfig } from '@/lib/firebase';
import { api } from '@/lib/api';

export type PushState = 'unsupported' | 'default' | 'denied' | 'granted' | 'registering';

const SW_URL = () => `/firebase-messaging-sw.js?config=${encodeURIComponent(JSON.stringify(firebaseConfig))}`;

/** Registers the messaging service worker (also makes the app installable as a PWA). */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL(), { scope: '/' });
  } catch (err) {
    console.warn('[sw] registration failed', err);
    return null;
  }
}

export function isIos(): boolean {
  return typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandalone(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && !!(navigator as { standalone?: boolean }).standalone));
}

/** FCM web push: asks permission, gets a token with the VAPID key, stores it via /api/me/devices. */
export function usePush(onForeground?: (title: string, body: string) => void) {
  const [state, setState] = useState<PushState>('default');

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const configured = !!firebaseConfig.messagingSenderId && !!process.env.NEXT_PUBLIC_VAPID_KEY;
      if (!configured || !(await isSupported().catch(() => false)) || typeof Notification === 'undefined') {
        setState('unsupported');
        return;
      }
      if (cancelled) return;
      setState(Notification.permission === 'default' ? 'default' : Notification.permission);
      if (onForeground) {
        try {
          unsub = onMessage(getMessaging(clientApp()), (payload) => {
            onForeground(payload.notification?.title ?? '', payload.notification?.body ?? '');
          });
        } catch (err) {
          console.warn('[push] messaging unavailable', err);
          setState('unsupported');
        }
      }
    })();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [onForeground]);

  const enable = useCallback(async () => {
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_KEY;
    if (!vapidKey) {
      console.warn('NEXT_PUBLIC_VAPID_KEY is not set');
      setState('unsupported');
      return;
    }
    setState('registering');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState(permission === 'denied' ? 'denied' : 'default');
      return;
    }
    const registration = await registerServiceWorker();
    if (!registration) {
      setState('unsupported');
      return;
    }
    const token = await getToken(getMessaging(clientApp()), { vapidKey, serviceWorkerRegistration: registration });
    if (token) await api('/api/me/devices', { body: { fcmToken: token, platform: navigator.userAgent.slice(0, 100) } });
    setState('granted');
  }, []);

  return { state, enable };
}
