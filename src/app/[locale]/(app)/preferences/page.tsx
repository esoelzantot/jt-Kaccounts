'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, Field, ui } from '@/components/ui';
import { api } from '@/lib/api';
import { DEFAULT_CHANNEL_PREFS } from '@/lib/defaults';
import { isIos, isStandalone, usePush } from '@/hooks/usePush';
import type { ChannelPrefs, Locale } from '@/types';
import styles from '../settings/settings.module.css';
import { errorMessage } from '@/lib/errorMessage';

export default function PreferencesPage() {
  const { t, locale } = useI18n();
  const { profile } = useSession();
  const toast = useToast();
  const router = useRouter();
  const push = usePush();
  const [prefs, setPrefs] = useState<ChannelPrefs>(DEFAULT_CHANNEL_PREFS);
  const [lang, setLang] = useState<Locale>(locale);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setPrefs(profile.channelPrefs);
    setPhone(profile.phone ?? '');
    setLang(profile.locale ?? locale);
  }, [profile, locale]);

  async function save() {
    setBusy(true);
    try {
      await api('/api/me/prefs', { method: 'PATCH', body: { channelPrefs: prefs, locale: lang, phone: phone.trim() || null } });
      toast(t('prefs.saved'));
      if (lang !== locale) {
        document.cookie = `locale=${lang};path=/;max-age=31536000`;
        router.push(`/${lang}/preferences`);
      }
    } catch (err) {
      toast(errorMessage(t, err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const channels: { key: keyof ChannelPrefs; label: string; hint?: string }[] = [
    { key: 'inApp', label: t('prefs.inApp') },
    { key: 'push', label: t('prefs.push') },
    { key: 'email', label: t('prefs.email') },
    { key: 'whatsapp', label: t('prefs.whatsapp'), hint: t('prefs.whatsappStub') },
  ];

  return (
    <div className={styles.page} style={{ maxInlineSize: 720 }}>
      <h1>{t('prefs.title')}</h1>
      <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
        <h2>{t('prefs.channels')}</h2>
        {channels.map((c) => (
          <label key={c.key} className={ui.checkbox}>
            <input type="checkbox" checked={prefs[c.key]} onChange={(e) => setPrefs({ ...prefs, [c.key]: e.target.checked })} />
            <span>
              {c.label} {c.hint ? <small className={styles.muted}>({c.hint})</small> : null}
            </span>
          </label>
        ))}
        <div>
          {push.state === 'granted' ? (
            <span className={styles.muted}>{t('notifications.pushEnabled')}</span>
          ) : push.state === 'denied' ? (
            <span className={styles.muted}>{t('notifications.pushDenied')}</span>
          ) : isIos() && !isStandalone() ? (
            <span className={styles.muted}>{t('notifications.iosHint')}</span>
          ) : push.state === 'unsupported' ? (
            <span className={styles.muted}>{t('notifications.pushUnsupported')}</span>
          ) : (
            <Button size="small" onClick={() => void push.enable()} disabled={push.state === 'registering'}>
              {t('notifications.enablePush')}
            </Button>
          )}
        </div>
        <div className={styles.grid}>
          <Field label={t('prefs.phone')} htmlFor="p-phone">
            <input id="p-phone" className={ui.input} dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label={t('prefs.language')} htmlFor="p-lang">
            <select id="p-lang" className={ui.select} value={lang} onChange={(e) => setLang(e.target.value as Locale)}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </Field>
        </div>
        <div className={styles.actions}>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            {t('common.save')}
          </Button>
        </div>
      </section>
    </div>
  );
}
