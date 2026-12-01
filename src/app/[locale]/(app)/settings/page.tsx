'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSession } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { EmptyState } from '@/components/ui';
import { isAdmin } from '@/lib/permissions';
import type { MessageKey } from '@/i18n';
import { GeneralSettings } from './GeneralSettings';
import { ProblemTypesSettings } from './ProblemTypesSettings';
import { ShippersSettings } from './ShippersSettings';
import { UsersSettings } from './UsersSettings';
import styles from './settings.module.css';

const TABS: { key: string; label: MessageKey }[] = [
  { key: 'general', label: 'settings.general' },
  { key: 'problem-types', label: 'settings.problemTypes' },
  { key: 'shippers', label: 'settings.shippers' },
  { key: 'users', label: 'settings.users' },
];

function SettingsInner() {
  const { t, locale } = useI18n();
  const { claims } = useSession();
  const params = useSearchParams();
  const tab = TABS.some((x) => x.key === params.get('tab')) ? params.get('tab')! : 'general';

  if (!isAdmin(claims.role)) return <EmptyState scene="error" title={t('errors.forbidden')} />;

  return (
    <div className={styles.page}>
      <h1>{t('settings.title')}</h1>
      <nav className={styles.tabs}>
        {TABS.map((x) => (
          <Link key={x.key} href={`/${locale}/settings?tab=${x.key}`} aria-current={tab === x.key ? 'page' : undefined} scroll={false}>
            {t(x.label)}
          </Link>
        ))}
      </nav>
      {tab === 'general' ? <GeneralSettings /> : null}
      {tab === 'problem-types' ? <ProblemTypesSettings /> : null}
      {tab === 'shippers' ? <ShippersSettings /> : null}
      {tab === 'users' ? <UsersSettings /> : null}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsInner />
    </Suspense>
  );
}
