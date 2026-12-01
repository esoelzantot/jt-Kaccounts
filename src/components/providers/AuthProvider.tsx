'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { clientAuth, clientDb, isFirebaseConfigured } from '@/lib/firebase';
import { fromDoc } from '@/lib/client-convert';
import { DEFAULT_CHANNEL_PREFS } from '@/lib/defaults';
import type { ClaimsInfo, Role, UserProfile } from '@/types';
import { ROLES } from '@/types';

type Status = 'loading' | 'signedOut' | 'signedIn' | 'noRole' | 'unconfigured';

interface AuthValue {
  status: Status;
  user: User | null;
  claims: ClaimsInfo | null;
  profile: UserProfile | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<ClaimsInfo | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured()) {
      setStatus('unconfigured');
      return;
    }
    return onIdTokenChanged(clientAuth(), async (u) => {
      setUser(u);
      if (!u) {
        setClaims(null);
        setStatus('signedOut');
        return;
      }
      const res = await u.getIdTokenResult();
      const role = res.claims.role as Role | undefined;
      if (!role || !ROLES.includes(role)) {
        setClaims(null);
        setStatus('noRole');
        return;
      }
      setClaims({ role, shipperId: typeof res.claims.shipperId === 'string' ? res.claims.shipperId : null });
      setStatus('signedIn');
    });
  }, []);

  // One small listener for the user's own profile (prefs, name).
  useEffect(() => {
    if (!user || status !== 'signedIn') {
      setProfile(null);
      return;
    }
    return onSnapshot(
      doc(clientDb(), 'users', user.uid),
      (snap) => {
        if (!snap.exists()) return setProfile(null);
        const p = fromDoc<UserProfile & { id: string }>(snap);
        setProfile({ ...p, uid: snap.id, channelPrefs: { ...DEFAULT_CHANNEL_PREFS, ...p.channelPrefs } });
      },
      () => setProfile(null),
    );
  }, [user, status]);

  const signOut = useCallback(async () => {
    await fbSignOut(clientAuth());
  }, []);

  const value = useMemo(() => ({ status, user, claims, profile, signOut }), [status, user, claims, profile, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

/** For pages inside the signed-in shell, where claims are guaranteed. */
export function useSession(): { user: User; claims: ClaimsInfo; profile: UserProfile | null } {
  const { user, claims, profile } = useAuth();
  if (!user || !claims) throw new Error('useSession used outside the signed-in shell');
  return { user, claims, profile };
}
