'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createTranslator, dirOf, getMessages, type TranslateFn } from '@/i18n';
import type { Locale } from '@/types';

interface I18nValue {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  t: TranslateFn;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo<I18nValue>(
    () => ({ locale, dir: dirOf(locale), t: createTranslator(getMessages(locale)) }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
