/**
 * Arabic and Persian keyboards type ٠١٢… / ۰۱۲…; Firestore matching and
 * Number() need the Latin digits. Also maps the Arabic decimal/thousands marks.
 */
export function toLatinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}
