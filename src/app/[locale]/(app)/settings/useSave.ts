'use client';

import { useCallback, useState } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { api, ApiError } from '@/lib/api';
import type { MessageKey } from '@/i18n';

/** Calls an admin endpoint with toast feedback. */
export function useSave() {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = useCallback(
    async <T,>(path: string, body: unknown, method = 'POST'): Promise<T | null> => {
      setBusy(true);
      try {
        const res = await api<T>(path, { method, body });
        toast(t('settings.saved'));
        return res;
      } catch (err) {
        const key = (err instanceof ApiError ? `errors.${err.code}` : 'errors.generic') as MessageKey;
        const msg = t(key) !== key ? t(key) : err instanceof ApiError && err.message ? err.message : t('errors.generic');
        toast(msg, 'error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [t, toast],
  );
  return { busy, save };
}
