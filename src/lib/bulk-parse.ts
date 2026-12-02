import { toLatinDigits } from './digits';
export const BULK_MAX = 50;

export function normalizeWaybill(raw: string): string {
  return toLatinDigits(raw).trim().replace(/\s+/g, '').toUpperCase();
}

/** Builds a RegExp from settings; returns null for empty or invalid patterns. */
export function safeRegex(pattern: string | null | undefined): RegExp | null {
  if (!pattern || !pattern.trim()) return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

export function matchesFormat(waybill: string, regex: RegExp | null): boolean {
  return regex ? regex.test(waybill) : true;
}

/** Splits on newlines, commas (Latin/Arabic), semicolons, spaces and tabs. */
export function splitWaybills(text: string): string[] {
  return text
    .split(/[\s,;،]+/u)
    .map(normalizeWaybill)
    .filter((w) => w.length > 0);
}

export interface BulkRow {
  index: number;
  waybill: string;
  formatOk: boolean;
  /** How many times it appeared in the pasted text. */
  occurrences: number;
}

export interface BulkParseResult {
  rows: BulkRow[];
  /** Waybills that appeared more than once (kept once in `rows`). */
  repeated: string[];
  totalTokens: number;
  overLimit: boolean;
  /** Unique waybills beyond the limit, dropped from `rows`. */
  dropped: string[];
}

export function parseBulk(text: string, regex: RegExp | null, max = BULK_MAX): BulkParseResult {
  const tokens = splitWaybills(text);
  const counts = new Map<string, number>();
  for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
  const unique = [...counts.keys()];
  const kept = unique.slice(0, max);
  return {
    rows: kept.map((waybill, index) => ({
      index,
      waybill,
      formatOk: matchesFormat(waybill, regex),
      occurrences: counts.get(waybill) ?? 1,
    })),
    repeated: unique.filter((w) => (counts.get(w) ?? 0) > 1),
    totalTokens: tokens.length,
    overLimit: unique.length > max,
    dropped: unique.slice(max),
  };
}
