import type { Locale, NotificationType } from '@/types';

type Template = (p: Record<string, string>) => { title: string; body: string };

/** Shared by the in-app list (client) and push/email/WhatsApp (server). */
const TEMPLATES: Record<Locale, Record<NotificationType, Template>> = {
  ar: {
    ticket_created: (p) => ({
      title: p.count && p.count !== '1' ? `${p.count} طلبات جديدة` : `طلب جديد ${p.waybill ?? ''}`.trim(),
      body: `${p.shipper ?? ''} · ${p.problem ?? ''}`.trim(),
    }),
    staff_reply: (p) => ({ title: `رد جديد على ${p.waybill ?? ''}`, body: p.preview ?? '' }),
    shipper_reply: (p) => ({ title: `متابعة من الشيبر على ${p.waybill ?? ''}`, body: p.preview ?? '' }),
    status_changed: (p) => ({ title: `تحديث حالة ${p.waybill ?? ''}`, body: p.statusLabel ?? '' }),
    sla_warning: (p) => ({ title: `اقترب موعد الرد على ${p.waybill ?? ''}`, body: `مرّ 70% من مهلة الرد` }),
    sla_breached: (p) => ({ title: `تأخر الرد على ${p.waybill ?? ''}`, body: `تجاوز الطلب مهلة الرد (${p.shipper ?? ''})` }),
    reminder_due: (p) => ({ title: `تذكير: ${p.waybill ?? ''}`, body: 'حان موعد المتابعة' }),
    delegate_assigned: (p) => ({ title: 'تم تعيينك كبديل', body: `تغطي طلبات ${p.fromName ?? ''} حتى ${p.until ?? ''}` }),
  },
  en: {
    ticket_created: (p) => ({
      title: p.count && p.count !== '1' ? `${p.count} new requests` : `New request ${p.waybill ?? ''}`.trim(),
      body: `${p.shipper ?? ''} · ${p.problem ?? ''}`.trim(),
    }),
    staff_reply: (p) => ({ title: `New reply on ${p.waybill ?? ''}`, body: p.preview ?? '' }),
    shipper_reply: (p) => ({ title: `Shipper follow-up on ${p.waybill ?? ''}`, body: p.preview ?? '' }),
    status_changed: (p) => ({ title: `Status update for ${p.waybill ?? ''}`, body: p.statusLabel ?? '' }),
    sla_warning: (p) => ({ title: `Reply due soon on ${p.waybill ?? ''}`, body: '70% of the reply time has passed' }),
    sla_breached: (p) => ({ title: `Reply overdue on ${p.waybill ?? ''}`, body: `The reply SLA was missed (${p.shipper ?? ''})` }),
    reminder_due: (p) => ({ title: `Reminder: ${p.waybill ?? ''}`, body: 'Follow-up is due' }),
    delegate_assigned: (p) => ({ title: 'You are covering', body: `You handle ${p.fromName ?? ''}'s requests until ${p.until ?? ''}` }),
  },
};

export const STATUS_LABELS: Record<Locale, Record<string, string>> = {
  ar: { new: 'جديد', waiting_us: 'بانتظارنا', waiting_shipper: 'بانتظار الشيبر', resolved: 'تم الحل', closed: 'مغلق' },
  en: { new: 'New', waiting_us: 'Waiting on us', waiting_shipper: 'Waiting on shipper', resolved: 'Resolved', closed: 'Closed' },
};

/**
 * Params may carry per-locale variants as `key_ar` / `key_en`; the one for
 * `locale` is exposed as `key`. `status` is turned into `statusLabel`.
 */
export function renderNotification(type: NotificationType, locale: Locale, params: Record<string, string>) {
  const resolved: Record<string, string> = { ...params };
  for (const [k, v] of Object.entries(params)) {
    const suffix = `_${locale}`;
    if (k.endsWith(suffix)) resolved[k.slice(0, -suffix.length)] = v;
  }
  if (params.status) resolved.statusLabel = STATUS_LABELS[locale][params.status] ?? params.status;
  const tpl = TEMPLATES[locale][type] ?? TEMPLATES.en[type];
  return tpl(resolved);
}
