'use client';

import type { DuplicateMatch } from '@/lib/duplicates';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button } from '@/components/ui';
import { formatDateTime } from '@/lib/time';
import styles from './forms.module.css';

/** Open request exists for this waybill: open it, add a follow-up, or create anyway. */
export function DuplicateWarning({
  match,
  busy,
  onOpen,
  onFollowUp,
  onCreateAnyway,
  onCancel,
}: {
  match: DuplicateMatch;
  busy: boolean;
  onOpen: () => void;
  onFollowUp: () => void;
  onCreateAnyway: () => void;
  onCancel: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <div className={styles.dup} role="alert">
      <h3>{t('dup.title')}</h3>
      <p>
        {t('dup.body', {
          waybill: match.waybill,
          status: t(`status.${match.status}`),
          date: formatDateTime(new Date(match.createdAt), locale),
        })}
      </p>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button onClick={onCreateAnyway} disabled={busy}>
          {t('dup.createAnyway')}
        </Button>
        <Button onClick={onOpen} disabled={busy}>
          {t('dup.open')}
        </Button>
        <Button variant="primary" onClick={onFollowUp} disabled={busy}>
          {t('dup.followUp')}
        </Button>
      </div>
    </div>
  );
}
