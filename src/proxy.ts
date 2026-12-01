import { NextResponse, type NextRequest } from 'next/server';

const LOCALES = ['ar', 'en'];
const DEFAULT = 'ar';

/** Locale routing: every page lives under /ar or /en (Arabic default). */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split('/')[1] ?? '';
  if (LOCALES.includes(first)) return NextResponse.next();

  const cookie = request.cookies.get('locale')?.value;
  const locale = cookie && LOCALES.includes(cookie) ? cookie : DEFAULT;
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '/requests' : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Skip API routes, Next internals and any static file (anything with an extension, e.g. /brand/*.png).
  matcher: ['/((?!api|_next|.*\\..*).*)'],
};
