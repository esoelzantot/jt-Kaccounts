'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Sheet } from '@/components/ui';
import { COMPACT_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import styles from './settings.module.css';

/**
 * Editor / confirmation panel for the admin tabs: the shared Sheet (side drawer on desktop,
 * bottom sheet on phones) with a cancel + primary action footer.
 */
export function AdminSheet({
  open,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  disabled,
  formId,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: ReactNode;
  children: ReactNode;
  confirmLabel: ReactNode;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** When set, the primary button submits this form instead of calling onConfirm. */
  formId?: string;
  onConfirm?: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const compact = useMediaQuery(COMPACT_QUERY);
  return (
    <Sheet
      open={open}
      onClose={busy ? () => undefined : onClose}
      variant={compact ? 'bottom' : 'side'}
      title={<h2 className={styles.sheetTitle}>{title}</h2>}
      footer={
        <div className={styles.sheetFooter}>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            type={formId ? 'submit' : 'button'}
            form={formId}
            variant={danger ? 'danger' : 'primary'}
            disabled={busy || disabled}
            onClick={formId ? undefined : onConfirm}
          >
            {busy ? t('common.loading') : confirmLabel}
          </Button>
        </div>
      }
    >
      <div className={styles.sheetContent}>{children}</div>
    </Sheet>
  );
}
