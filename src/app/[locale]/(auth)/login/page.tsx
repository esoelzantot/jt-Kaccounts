'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { Briefcase, ShieldCheck, Store } from 'lucide-react';
import { clientAuth } from '@/lib/firebase';
import { demoSignIn } from '@/lib/demo-client';
import { isDemoMode } from '@/lib/demo';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, ui } from '@/components/ui';
import { Logo, Mascot } from '@/components/shell/Logo';
import type { Role } from '@/types';
import styles from './login.module.css';

const DEMO_ROLES: { role: Role; icon: typeof Store }[] = [
  { role: 'shipper', icon: Store },
  { role: 'kaccount', icon: Briefcase },
  { role: 'admin', icon: ShieldCheck },
];

export default function LoginPage() {
  const { t, locale } = useI18n();
  const { status } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'signedIn') router.replace(`/${locale}/requests`);
    if (status === 'noRole') setError(t('auth.noRole'));
  }, [status, router, locale, t]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy('form');
    setError(null);
    try {
      await signInWithEmailAndPassword(clientAuth(), email.trim(), password);
    } catch {
      setError(t('auth.invalid'));
    } finally {
      setBusy(null);
    }
  }

  async function onDemo(role: Role) {
    setBusy(role);
    setError(null);
    try {
      await demoSignIn(role);
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(null);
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
            <Button type="submit" variant="primary" disabled={!!busy}>
              {busy === 'form' ? t('auth.signingIn') : t('auth.signIn')}
            </Button>
          </form>
        )}

        {isDemoMode() && status !== 'unconfigured' ? (
          <div className={styles.demo}>
            <span className={styles.muted}>{t('auth.demo')}</span>
            <div className={styles.demoGrid}>
              {DEMO_ROLES.map(({ role, icon: Icon }) => (
                <Button key={role} onClick={() => onDemo(role)} disabled={!!busy}>
                  <Icon size={18} aria-hidden />
                  {busy === role ? '…' : t(`roles.${role}`)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </section>
      <a className={styles.lang} href={`/${locale === 'ar' ? 'en' : 'ar'}/login`}>
        {t('nav.language')}
      </a>
    </main>
  );
}
