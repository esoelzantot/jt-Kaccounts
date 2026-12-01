import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import type { Locale } from '@/types';
import { LOCALES } from '@/types';

export type Messages = typeof en;

// Compile-time check that both dictionaries have the same keys.
const arTyped: Messages = ar;

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

export const DEFAULT_LOCALE: Locale = 'ar';

export function isLocale(v: string | undefined | null): v is Locale {
  return !!v && (LOCALES as readonly string[]).includes(v);
}

export function getMessages(locale: Locale): Messages {
  return locale === 'ar' ? arTyped : en;
}

export function dirOf(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

export type TranslateFn = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function createTranslator(messages: Messages): TranslateFn {
  return (key, vars) => {
    let node: unknown = messages;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    let str = typeof node === 'string' ? node : key;
    if (vars) for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
    return str;
  };
}
