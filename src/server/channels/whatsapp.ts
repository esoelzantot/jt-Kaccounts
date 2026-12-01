import 'server-only';
import type { NotificationChannel } from './types';

/**
 * WhatsApp Cloud API adapter, STUBBED for the MVP: it builds the real request
 * payload and logs it. To go live: approve templates in Meta Business Manager,
 * set WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_TOKEN, and POST the payload to
 * https://graph.facebook.com/v21.0/{phone-number-id}/messages.
 */
export const whatsappChannel: NotificationChannel = {
  id: 'whatsapp',
  isConfigured: () => true,
  async send(recipient, message) {
    if (!recipient.phone) return;
    const payload = {
      messaging_product: 'whatsapp',
      to: recipient.phone,
      type: 'template',
      template: {
        name: `shipper_desk_${message.type}`,
        language: { code: recipient.locale === 'ar' ? 'ar' : 'en' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: message.params.waybill ?? '' },
              { type: 'text', text: message.body.slice(0, 200) },
            ],
          },
        ],
      },
    };
    console.info('[whatsapp:stub] would send', JSON.stringify(payload));
  },
};
