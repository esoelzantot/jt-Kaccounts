import { describe, expect, it } from 'vitest';
import { toLatinDigits } from '../digits';
import { normalizeWaybill } from '../bulk-parse';
import { validateExtraFields } from '../problem-fields';

describe('Arabic digits', () => {
  it('maps Arabic-Indic and Persian digits and separators', () => {
    expect(toLatinDigits('١٢٣٫٥')).toBe('123.5');
    expect(toLatinDigits('۴۵۶')).toBe('456');
    expect(toLatinDigits('١٬٠٠٠')).toBe('1,000');
  });

  it('normalizes waybills typed on an Arabic keyboard', () => {
    expect(normalizeWaybill(' jeg ٠٠٠٥٨٣ ')).toBe('JEG000583');
  });

  it('accepts Arabic numerals in number fields', () => {
    const fields = [{ key: 'amount', labelAr: 'القيمة', labelEn: 'Amount', type: 'number' as const, required: true }];
    expect(validateExtraFields(fields, { amount: '١٠٠' })).toEqual({ ok: true, values: { amount: 100 } });
    expect(validateExtraFields(fields, { amount: 'abc' }).ok).toBe(false);
    expect(validateExtraFields(fields, { amount: ',' }).ok).toBe(false);
  });
});
