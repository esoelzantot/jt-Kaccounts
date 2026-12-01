'use client';

import { useState } from 'react';
import { ClipboardList, FileText } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useData } from '@/components/providers/DataProvider';
import { Skeleton, ui } from '@/components/ui';
import { SingleRequestForm } from '@/components/forms/SingleRequestForm';
import { BulkPasteForm } from '@/components/forms/BulkPasteForm';
import styles from '@/components/forms/forms.module.css';

export default function NewRequestPage() {
  const { t } = useI18n();
  const data = useData();
  const [mode, setMode] = useState<'single' | 'bulk'>('single');

  return (
    <div className={styles.page}>
      <h1>{t('form.newTitle')}</h1>
      <div className={ui.segmented} role="group" style={{ justifySelf: 'start' }}>
        <button type="button" aria-pressed={mode === 'single'} onClick={() => setMode('single')}>
          <FileText size={16} aria-hidden /> {t('form.single')}
        </button>
        <button type="button" aria-pressed={mode === 'bulk'} onClick={() => setMode('bulk')}>
          <ClipboardList size={16} aria-hidden /> {t('form.bulk')}
        </button>
      </div>
      <section className={`${ui.card} ${ui.cardPad}`}>
        {!data.ready ? (
          <div style={{ display: 'grid', gap: 12 }}>
            <Skeleton height={44} />
            <Skeleton height={44} />
            <Skeleton height={96} />
          </div>
        ) : mode === 'single' ? (
          <SingleRequestForm />
        ) : (
          <BulkPasteForm />
        )}
      </section>
    </div>
  );
}
