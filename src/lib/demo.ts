import type { Role } from '@/types';

/** Seeded accounts the demo role switcher signs into (see scripts/seed.ts). */
export const DEMO_UIDS: Record<Role, string> = {
  shipper: 'demo-shipper-1',
  kaccount: 'demo-kaccount-1',
  admin: 'demo-admin',
};

export const isDemoMode = (): boolean => process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
