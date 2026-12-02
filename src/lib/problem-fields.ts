import type { ExtraField, ExtraValues } from '@/types';
import { toLatinDigits } from './digits';

export interface FieldError {
  key: string;
  code: 'required' | 'number';
}

/** Validates and normalizes the extra fields a problem type asks for. */
export function validateExtraFields(
  fields: readonly ExtraField[],
  values: Record<string, unknown>,
): { ok: true; values: ExtraValues } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const out: ExtraValues = {};
  for (const f of fields) {
    const raw = values[f.key];
    const str = raw === undefined || raw === null ? '' : String(raw).trim();
    const num = toLatinDigits(str).replace(/,/g, '');
    if (!str) {
      if (f.required) errors.push({ key: f.key, code: 'required' });
      continue;
    }
    if (f.type === 'number') {
      const n = Number(num);
      if (!num || !Number.isFinite(n)) {
        errors.push({ key: f.key, code: 'number' });
        continue;
      }
      out[f.key] = n;
    } else {
      out[f.key] = str.slice(0, 200);
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, values: out };
}
