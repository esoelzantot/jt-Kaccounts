export const CAIRO_TZ = 'Africa/Cairo';

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

/** Wall-clock parts of `date` in `timeZone`. */
export function zonedParts(date: Date, timeZone: string = CAIRO_TZ): ZonedParts {
  const out: Record<string, string> = {};
  for (const p of partsFormatter(timeZone).formatToParts(date)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour) % 24,
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WEEKDAYS[out.weekday ?? 'Sun'] ?? 0,
  };
}

/** Minutes the zone is ahead of UTC at `date`. */
export function tzOffsetMinutes(date: Date, timeZone: string = CAIRO_TZ): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - truncated) / 60000);
}

/** Converts a wall-clock time in `timeZone` to the matching UTC instant. */
export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string = CAIRO_TZ,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const off1 = tzOffsetMinutes(new Date(guess), timeZone);
  let t = guess - off1 * 60000;
  const off2 = tzOffsetMinutes(new Date(t), timeZone);
  if (off2 !== off1) t = guess - off2 * 60000;
  return new Date(t);
}

/** yyyy-mm-dd of `date` in `timeZone`. */
export function dateKey(date: Date, timeZone: string = CAIRO_TZ): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Start of the given yyyy-mm-dd in `timeZone`, as a UTC instant. */
export function startOfZonedDay(key: string, timeZone: string = CAIRO_TZ): Date {
  const [y, m, d] = key.split('-').map(Number);
  return zonedToUtc(y ?? 1970, m ?? 1, d ?? 1, 0, 0, timeZone);
}

/** End (exclusive) of the given yyyy-mm-dd in `timeZone`. */
export function endOfZonedDay(key: string, timeZone: string = CAIRO_TZ): Date {
  const [y, m, d] = key.split('-').map(Number);
  const next = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + 1));
  return zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone);
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
}

export function formatDateTime(date: Date | null | undefined, locale: string, withTime = true): string {
  if (!date) return '';
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: CAIRO_TZ,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export function formatTime(date: Date | null | undefined, locale: string): string {
  if (!date) return '';
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: CAIRO_TZ, hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatNumber(n: number, locale: string, digits = 0): string {
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: digits }).format(n);
}
