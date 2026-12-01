'use client';

import { useSyncExternalStore } from 'react';

/** Phone layout: narrow portrait OR short landscape (landscape mirrors portrait). */
export const COMPACT_QUERY = '(max-width: 767px), (max-height: 500px) and (orientation: landscape)';

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
