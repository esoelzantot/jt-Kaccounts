'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { clientAuth } from '@/lib/firebase';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, ui } from '@/components/ui';
import { Logo, Mascot } from '@/components/shell/Logo';
import styles from './login.module.css';

export default function LoginPage() {
  const { t, locale } = useI18n();
  const { status } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Email + password only. The role (and so the landing page) comes from the verified ID token claims
  // that AuthProvider reads after sign-in; nothing on this page can pick or override it.
  useEffect(() => {
    if (status === 'signedIn') router.replace(`/${locale}/requests`);
    if (status === 'noRole') setError(t('auth.noRole'));
  }, [status, router, locale, t]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(clientAuth(), email.trim(), password);
    } catch {
      setError(t('auth.invalid'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={`${ui.card} ${styles.card}`}>
        <div className={styles.brand}>
          <Logo size={34} />
          <div className={styles.brandText}>
            <h1>{t('app.name')}</h1>
            <p className={styles.muted}>{t('app.tagline')}</p>
          </div>
          <Mascot height={120} className={styles.mascot} />
        </div>

        {status === 'unconfigured' ? (
          <p className={styles.alert}>{t('auth.notConfigured')}</p>
        ) : (
          <form onSubmit={onSubmit} className={styles.form}>
            <h2>{t('auth.title')}</h2>
            <p className={styles.muted}>{t('auth.subtitle')}</p>
            <Field label={t('auth.email')} htmlFor="email">
              <input id="email" className={ui.input} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
            </Field>
            <Field label={t('auth.password')} htmlFor="password">
              <input id="password" className={ui.input} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
            </Field>
            {error ? (
              <p className={styles.alert} role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t('auth.signingIn') : t('auth.signIn')}
            </Button>
          </form>
        )}
      </section>
    </main>
  );
}
