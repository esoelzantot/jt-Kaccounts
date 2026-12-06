'use client';

import { useCallback, useState } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errorMessage';

/** Calls an admin endpoint with toast feedback (`okMessage` overrides the default "saved" toast). */
export function useSave() {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = useCallback(
    async <T,>(path: string, body: unknown, method = 'POST', okMessage?: string): Promise<T | null> => {
      setBusy(true);
      try {
        const res = await api<T>(path, { method, body });
        toast(okMessage ?? t('settings.saved'));
        return res;
      } catch (err) {
        toast(errorMessage(t, err), 'error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [t, toast],
  );
  return { busy, save };
}
