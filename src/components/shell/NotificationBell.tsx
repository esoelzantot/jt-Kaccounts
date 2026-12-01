'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, BellRing } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotifications } from '@/hooks/useNotifications';
import { isIos, isStandalone, usePush } from '@/hooks/usePush';
import { renderNotification } from '@/lib/notification-text';
import { formatDateTime } from '@/lib/time';
import { Button, EmptyState, IconButton } from '@/components/ui';
import styles from './bell.module.css';

export function NotificationBell({ uid }: { uid: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { items, unread, markRead, markAllRead } = useNotifications(uid);
  const push = usePush();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const label = `${t('notifications.title')}${unread ? ` (${unread})` : ''}`;
  const iosNeedsInstall = isIos() && !isStandalone();

  return (
    <div className={styles.wrap} ref={ref}>
      <IconButton label={label} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {unread ? <BellRing size={20} /> : <Bell size={20} />}
        {unread ? <span className={`${styles.count} num`}>{unread >= 20 ? '20+' : unread}</span> : null}
      </IconButton>
      {open ? (
        <div className={styles.panel} role="dialog" aria-label={t('notifications.title')}>
          <div className={styles.head}>
            <strong>{t('notifications.title')}</strong>
            {unread ? (
              <Button size="small" variant="ghost" onClick={() => void markAllRead()}>
                {t('notifications.markAllRead')}
              </Button>
            ) : null}
          </div>
          <div className={styles.list}>
            {items.length === 0 ? (
              <EmptyState scene="bell" title={t('empty.notifications')} />
            ) : (
              items.map((n) => {
                const r = renderNotification(n.type, locale, n.params);
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`${styles.item} ${n.read ? '' : styles.unread}`}
                    onClick={() => {
                      void markRead([n.id]);
                      setOpen(false);
                      router.push(`/${locale}/requests${n.ticketId ? `?ticket=${n.ticketId}` : ''}`);
                    }}
                  >
                    <span className={styles.title}>{r.title}</span>
                    {r.body ? <span className={styles.body}>{r.body}</span> : null}
                    <span className={`${styles.time} num`}>{formatDateTime(n.createdAt, locale)}</span>
                  </button>
                );
              })
            )}
          </div>
          <div className={styles.foot}>
            {push.state === 'granted' ? (
              <span>{t('notifications.pushEnabled')}</span>
            ) : push.state === 'denied' ? (
              <span>{t('notifications.pushDenied')}</span>
            ) : iosNeedsInstall ? (
              <span>{t('notifications.iosHint')}</span>
            ) : push.state === 'unsupported' ? (
              <span>{t('notifications.pushUnsupported')}</span>
            ) : (
              <Button size="small" onClick={() => void push.enable()} disabled={push.state === 'registering'}>
                {t('notifications.enablePush')}
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
