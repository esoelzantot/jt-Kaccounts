import 'server-only';
import type { NotificationChannel, OutgoingMessage } from './types';

const FROM = () => process.env.EMAIL_FROM || 'Shipper Desk <onboarding@resend.dev>';

function html(message: OutgoingMessage, rtl: boolean): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html><html dir="${rtl ? 'rtl' : 'ltr'}"><body style="font-family:Arial,sans-serif;background:#f5f5f7;padding:24px">
<div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;padding:24px;border:1px solid #e7e7ec">
<h2 style="margin:0 0 8px;color:#ec1c24">${esc(message.title)}</h2>
<p style="color:#3b3330;line-height:1.6">${esc(message.body)}</p>
<a href="${esc(message.link)}" style="display:inline-block;margin-top:12px;background:#ec1c24;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">${rtl ? 'فتح الطلب' : 'Open request'}</a>
</div></body></html>`;
}

async function sendResend(to: string, subject: string, body: string): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: FROM(), to: [to], subject, html: body }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

async function sendSmtp(to: string, subject: string, body: string): Promise<void> {
  const nodemailer = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await transport.sendMail({ from: FROM(), to, subject, html: body });
}

/** Resend (preferred) or SMTP via nodemailer. */
export const emailChannel: NotificationChannel = {
  id: 'email',
  isConfigured: () => !!process.env.RESEND_API_KEY || !!process.env.SMTP_HOST,
  async send(recipient, message) {
    if (!recipient.email) return;
    const body = html(message, recipient.locale === 'ar');
    if (process.env.RESEND_API_KEY) await sendResend(recipient.email, message.title, body);
    else await sendSmtp(recipient.email, message.title, body);
  },
};
