/**
 * Theme preference: 'system' follows the OS, otherwise forced light/dark.
 * The resolved theme lives on <html data-theme>, set before first paint by
 * THEME_SCRIPT so there is no flash, and kept in sync by applyTheme().
 */
export type ThemePref = 'system' | 'light' | 'dark';

export const THEME_KEY = 'sd-theme';

/** Inline, render-blocking script for <head>. Keep it tiny and dependency-free. */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_KEY}')||'system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}})();`;

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'system') return pref;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* private mode: still apply for this page */
  }
  document.documentElement.dataset.theme = resolveTheme(pref);
}
