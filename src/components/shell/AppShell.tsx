'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BarChart3, LayoutDashboard, LayoutList, Languages, LogOut, MessagesSquare, Plus, Settings, SlidersHorizontal, UserRoundCog, Users } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { DataProvider } from '@/components/providers/DataProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { canOpenPath, isAdmin, isStaff } from '@/lib/permissions';
import { registerServiceWorker, usePush } from '@/hooks/usePush';
import { Button, EmptyState, IconButton, Skeleton, ThemeToggle } from '@/components/ui';
import type { MessageKey } from '@/i18n';
import { Logo } from './Logo';
import { NotificationBell } from './NotificationBell';
import { InstallPrompt } from './InstallPrompt';
import styles from './shell.module.css';

interface NavItem {
  href: string;
  label: MessageKey;
  icon: typeof MessagesSquare;
  show: boolean;
  /** Also shown in the phone tab bar (the rest live in the account menu there). */
  tab: boolean;
  /** The one primary action: drawn as the raised centre button on phones. */
  primary?: boolean;
}

/**
 * Passes the current `?view=` to `render`, so the "requests table" rail item can be marked current.
 * Kept in its own Suspense boundary so reading search params does not opt the whole shell out of static rendering.
 */
function WithView({ render }: { render: (view: string | null) => ReactNode }) {
  const view = useSearchParams().get('view');
  return <>{render(view)}</>;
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

  // Role-gated screens: the role comes only from the verified token claims. A direct URL to a screen the
  // role may not open (e.g. /cover for a K account) goes back to the inbox; the API and rules block the data too.
  const barePath = pathname.replace(/^\/(ar|en)/, '') || '/';
  const allowed = !claims || canOpenPath(claims.role, barePath);
  useEffect(() => {
    if (status === 'signedIn' && !allowed) router.replace(`/${locale}/requests`);
  }, [status, allowed, router, locale]);

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  if (status === 'loading' || status === 'signedOut' || (status === 'signedIn' && !allowed)) {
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
  const nav = (
    [
    { href: '/requests', label: 'nav.requests', icon: MessagesSquare, show: true, tab: true },
    // The table view lost its header icon; it stays one click away here (desktop rail only, as before).
    { href: '/requests?view=table', label: 'nav.requestsTable', icon: LayoutList, show: staff, tab: false },
    { href: '/dashboard', label: 'nav.dashboard', icon: LayoutDashboard, show: true, tab: true },
    { href: '/requests/new', label: 'nav.newRequest', icon: Plus, show: true, tab: true, primary: true },
    // Admin only: hidden for K accounts (and shippers); see ADMIN_ONLY_PATHS.
    { href: '/reports', label: 'nav.reports', icon: BarChart3, show: isAdmin(claims.role), tab: true },
    { href: '/cover', label: 'nav.cover', icon: Users, show: isAdmin(claims.role), tab: true },
    { href: '/settings', label: 'nav.settings', icon: Settings, show: isAdmin(claims.role), tab: false },
    ] satisfies NavItem[] as NavItem[]
  ).filter((n) => n.show);
  // Phone tab bar: the primary action sits in the middle.
  const tabs = nav.filter((n) => n.tab && !n.primary);
  const primaryTab = nav.find((n) => n.primary)!;
  const half = Math.ceil(tabs.length / 2);
  const tabBar = [...tabs.slice(0, half), primaryTab, ...tabs.slice(half)];
  const otherLocale = locale === 'ar' ? 'en' : 'ar';
  const switchLocale = () => {
    document.cookie = `locale=${otherLocale};path=/;max-age=31536000`;
    const rest = pathname.replace(/^\/(ar|en)/, '');
    router.push(`/${otherLocale}${rest}${window.location.search}`);
  };
  // The inbox is an app-like full-height screen (like WhatsApp Web); the rest are pages.
  const fullBleed = pathname.replace(/^\/(ar|en)/, '') === '/requests';
  const isActive = (href: string, view: string | null) => {
    const p = pathname.replace(/^\/(ar|en)/, '');
    if (href === '/requests?view=table') return p === '/requests' && view === 'table';
    return href === '/requests' ? p === '/requests' && view !== 'table' : p.startsWith(href);
  };

  const navLink = ({ href, label, icon: Icon, primary }: NavItem, where: 'rail' | 'tab', view: string | null) => (
    <Link
      key={href}
      href={`/${locale}${href}`}
      className={`${where === 'rail' ? styles.railLink : styles.tabLink} ${primary ? styles.primaryLink : ''}`}
      aria-current={isActive(href, view) ? 'page' : undefined}
    >
      <span className={styles.navIcon}>
        <Icon size={primary && where === 'tab' ? 24 : 20} strokeWidth={primary ? 2.4 : 2} aria-hidden />
      </span>
      <span className={styles.navLabel}>{t(label)}</span>
    </Link>
  );

  return (
    <DataProvider>
      <div className={`${styles.app} ${fullBleed ? styles.appFull : ''}`}>
        {/* Desktop: a slim side rail keeps every screen one click away. */}
        <nav className={`${styles.rail} no-print`} aria-label={t('nav.menu')}>
          <Link href={`/${locale}/requests`} className={styles.railBrand} aria-label={t('app.name')}>
            <Logo size={18} />
          </Link>
          <div className={styles.railNav}>
            <Suspense fallback={nav.map((n) => navLink(n, 'rail', null))}>
              <WithView render={(view) => nav.map((n) => navLink(n, 'rail', view))} />
            </Suspense>
          </div>
        </nav>

        <div className={styles.column}>
        <header className={`${styles.header} no-print`}>
          <Link href={`/${locale}/requests`} className={styles.brand}>
            <span className={styles.brandLogo}>
              <Logo size={22} />
            </span>
            <span className={styles.brandName}>{t('app.name')}</span>
          </Link>
          {/* Screens can put their own title and search here (portal) instead of a second header row. */}
          <div id="sd-header-slot" className={styles.slot} />
          <div className={styles.actions}>
            <NotificationBell uid={user.uid} />
            <IconButton label={t('nav.language')} onClick={switchLocale} className={styles.hidePhone}>
              <Languages size={20} />
            </IconButton>
            <div className={styles.menuWrap} ref={menuRef}>
              <button type="button" className={styles.avatar} aria-haspopup="menu" aria-expanded={menuOpen} aria-label={profile?.name ?? user.email ?? ''} onClick={() => setMenuOpen((o) => !o)}>
                {(profile?.name ?? user.email ?? '?').slice(0, 1).toUpperCase()}
              </button>
              {menuOpen ? (
                <div className={styles.menu} role="menu">
                  <div className={styles.menuHead}>
                    <span className={styles.menuAvatar} aria-hidden>
                      {(profile?.name ?? user.email ?? '?').slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <strong>{profile?.name ?? user.email}</strong>
                      <span>{t(`roles.${claims.role}`)}</span>
                    </div>
                  </div>
                  <div className={styles.menuTheme}>
                    <ThemeToggle />
                  </div>
                  <Link role="menuitem" href={`/${locale}/preferences`} className={styles.menuItem} onClick={() => setMenuOpen(false)}>
                    <SlidersHorizontal size={18} aria-hidden /> {t('nav.preferences')}
                  </Link>
                  {isAdmin(claims.role) ? (
                    <>
                      <Link role="menuitem" href={`/${locale}/settings`} className={`${styles.menuItem} ${styles.onlyPhone}`} onClick={() => setMenuOpen(false)}>
                        <Settings size={18} aria-hidden /> {t('nav.settings')}
                      </Link>
                      <Link role="menuitem" href={`/${locale}/settings?tab=users`} className={styles.menuItem} onClick={() => setMenuOpen(false)}>
                        <UserRoundCog size={18} aria-hidden /> {t('settings.users')}
                      </Link>
                    </>
                  ) : null}
                  <button role="menuitem" type="button" className={`${styles.menuItem} ${styles.onlyPhone}`} onClick={switchLocale}>
                    <Languages size={18} aria-hidden /> {t('nav.language')}
                  </button>
                  <button role="menuitem" type="button" className={`${styles.menuItem} ${styles.menuDanger}`} onClick={() => void signOut()}>
                    <LogOut size={18} aria-hidden /> {t('nav.signOut')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <InstallPrompt />
        <main className={fullBleed ? styles.mainFull : styles.main}>{children}</main>

        {/* Phones: bottom tab bar with the primary action raised in the middle. */}
        <nav className={`${styles.tabBar} no-print`} aria-label={t('nav.menu')}>
          <Suspense fallback={tabBar.map((n) => navLink(n, 'tab', null))}>
            <WithView render={(view) => tabBar.map((n) => navLink(n, 'tab', view))} />
          </Suspense>
        </nav>
        </div>
      </div>
    </DataProvider>
  );
}
