'use client';

import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { isIos, isStandalone } from '@/hooks/usePush';
import { Button, IconButton } from '@/components/ui';
import styles from './install.module.css';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'shipperdesk:install-dismissed';

/** PWA install banner (Chrome/Edge/Android prompt; iOS gets Share → Add to Home Screen). */
export function InstallPrompt() {
  const { t } = useI18n();
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      /* storage unavailable */
    }
    if (dismissed || isStandalone()) return;
    setHidden(false);
    setIos(isIos());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  if (hidden || (!evt && !ios)) return null;
  return (
    <div className={`${styles.bar} no-print`}>
      <Download size={18} aria-hidden />
      {evt ? (
        <Button
          size="small"
          variant="primary"
          onClick={async () => {
            await evt.prompt();
            dismiss();
          }}
        >
          {t('pwa.install')}
        </Button>
      ) : (
        <span>{t('pwa.iosInstall')}</span>
      )}
      <IconButton label={t('common.close')} onClick={dismiss}>
        <X size={18} />
      </IconButton>
    </div>
  );
}
