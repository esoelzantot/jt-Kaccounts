'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, FilePlus2, LayoutDashboard, Inbox, Languages, LogOut, Settings, SlidersHorizontal, UserRoundCog, Users } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { DataProvider } from '@/components/providers/DataProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { isAdmin, isStaff } from '@/lib/permissions';
import { isDemoMode } from '@/lib/demo';
import { registerServiceWorker, usePush } from '@/hooks/usePush';
import { Button, EmptyState, IconButton, Skeleton } from '@/components/ui';
import type { MessageKey } from '@/i18n';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';
import { DemoSwitcher } from './DemoSwitcher';
import { InstallPrompt } from './InstallPrompt';
import styles from './shell.module.css';

interface NavItem {
  href: string;
  label: MessageKey;
  icon: typeof Inbox;
  show: boolean;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, claims, profile, user, signOut } = useAuth();
  const { t, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Foreground FCM messages become toasts.
  const onForeground = useCallback((title: string, body: string) => toast(body ? `${title} · ${body}` : title), [toast]);
  usePush(onForeground);

  useEffect(() => {
    if (status === 'signedOut') router.replace(`/${locale}/login`);
  }, [status, router, locale]);

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  if (status === 'loading' || status === 'signedOut') {
    return (
      <div className={styles.splash} aria-busy="true">
        <Logo size={40} />
        <Skeleton width={160} height={12} />
      </div>
    );
  }
  if (status === 'unconfigured' || status === 'noRole' || !claims || !user) {
    return (
      <div className={styles.splash}>
        <EmptyState
          scene="error"
          title={status === 'unconfigured' ? t('auth.notConfigured') : t('auth.noRole')}
          action={status === 'noRole' ? <Button onClick={() => void signOut()}>{t('nav.signOut')}</Button> : undefined}
        />
      </div>
    );
  }

  const staff = isStaff(claims.role);
  const nav: NavItem[] = [
    { href: '/requests', label: 'nav.requests', icon: Inbox, show: true },
    { href: '/requests/new', label: 'nav.newRequest', icon: FilePlus2, show: true },
    { href: '/dashboard', label: 'nav.dashboard', icon: LayoutDashboard, show: true },
    { href: '/reports', label: 'nav.reports', icon: BarChart3, show: staff },
    { href: '/cover', label: 'nav.cover', icon: Users, show: staff },
    { href: '/settings', label: 'nav.settings', icon: Settings, show: isAdmin(claims.role) },
  ];
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const switchLocale = () => {
    document.cookie = `locale=${otherLocale};path=/;max-age=31536000`;
    const rest = pathname.replace(/^\/(ar|en)/, '');
    router.push(`/${otherLocale}${rest}${window.location.search}`);
  };
  // The inbox is an app-like full-height screen (like WhatsApp Web); the rest are pages.
  const fullBleed = pathname.replace(/^\/(ar|en)/, '') === '/requests';
  const isActive = (href: string) => {
    const p = pathname.replace(/^\/(ar|en)/, '');
    return href === '/requests' ? p === '/requests' : p.startsWith(href);
  };

  return (
    <DataProvider>
      <div className={`${styles.app} ${fullBleed ? styles.appFull : ''}`}>
        <header className={`${styles.header} no-print`}>
          <Link href={`/${locale}/requests`} className={styles.brand}>
            <Logo size={26} />
            <span className={styles.brandName}>{t('app.name')}</span>
          </Link>
          <nav className={styles.nav} aria-label={t('nav.menu')}>
            {nav
              .filter((n) => n.show)
              .map(({ href, label, icon: Icon }) => (
                <Link key={href} href={`/${locale}${href}`} className={styles.navLink} aria-current={isActive(href) ? 'page' : undefined}>
                  <Icon size={18} aria-hidden />
                  <span>{t(label)}</span>
                </Link>
              ))}
          </nav>
          <div className={styles.actions}>
            {isDemoMode() ? <DemoSwitcher current={claims.role} /> : null}
            <NotificationBell uid={user.uid} />
            <IconButton label={t('nav.language')} onClick={switchLocale}>
              <Languages size={20} />
            </IconButton>
            <div className={styles.menuWrap} ref={menuRef}>
              <button type="button" className={styles.avatar} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
                {(profile?.name ?? user.email ?? '?').slice(0, 1).toUpperCase()}
              </button>
              {menuOpen ? (
                <div className={styles.menu} role="menu">
                  <div className={styles.menuHead}>
                    <strong>{profile?.name ?? user.email}</strong>
                    <span>{t(`roles.${claims.role}`)}</span>
                  </div>
                  <Link role="menuitem" href={`/${locale}/preferences`} className={styles.menuItem} onClick={() => setMenuOpen(false)}>
                    <SlidersHorizontal size={18} aria-hidden /> {t('nav.preferences')}
                  </Link>
                  {isAdmin(claims.role) ? (
                    <Link role="menuitem" href={`/${locale}/settings?tab=users`} className={styles.menuItem} onClick={() => setMenuOpen(false)}>
                      <UserRoundCog size={18} aria-hidden /> {t('settings.users')}
                    </Link>
                  ) : null}
                  <button role="menuitem" type="button" className={styles.menuItem} onClick={() => void signOut()}>
                    <LogOut size={18} aria-hidden /> {t('nav.signOut')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <InstallPrompt />
        <main className={fullBleed ? styles.mainFull : styles.main}>{children}</main>
      </div>
    </DataProvider>
  );
}
