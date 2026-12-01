import { ApiError } from './api';
import type { MessageKey, TranslateFn } from '@/i18n';

/**
 * Turns any thrown error into a message the user can act on.
 * Known API codes get their own sentence; anything else keeps the generic text
 * but shows the code, so a screenshot is enough to tell what failed.
 */
export function errorMessage(t: TranslateFn, err: unknown): string {
  if (err instanceof ApiError) {
    const key = `errors.${err.code}` as MessageKey;
    const known = t(key);
    if (known !== key) return known;
    return `${t('errors.generic')} (${err.code || err.status})`;
  }
  // Errors thrown before the request left the browser (sign-in expired, image compression…).
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code.startsWith('auth/')) return t('errors.invalid_token');
  if (typeof console !== 'undefined') console.error(err);
  return t('errors.generic');
}
