import 'server-only';
import { adminDb, adminMessaging } from '../firebaseAdmin';
import type { NotificationChannel } from './types';

const INVALID = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/** Firebase Cloud Messaging web push (free on Spark). */
export const pushChannel: NotificationChannel = {
  id: 'push',
  isConfigured: () => true,
  async send(recipient, message) {
    const devices = await adminDb().collection(`users/${recipient.uid}/devices`).limit(10).get();
    const tokens = devices.docs.map((d) => d.data().fcmToken as string).filter(Boolean);
    if (!tokens.length) return;
    const res = await adminMessaging().sendEachForMulticast({
      tokens,
      notification: { title: message.title, body: message.body },
      data: { type: message.type, ticketId: message.ticketId ?? '', link: message.link },
      webpush: {
        notification: { icon: '/icons/icon-192.png', badge: '/icons/badge-72.png', dir: recipient.locale === 'ar' ? 'rtl' : 'ltr' },
        fcmOptions: { link: message.link },
      },
    });
    // Drop tokens FCM says are dead so we stop paying reads for them.
    const stale = res.responses
      .map((r, i) => (!r.success && r.error && INVALID.has(r.error.code) ? devices.docs[i]?.ref : null))
      .filter((r): r is NonNullable<typeof r> => !!r);
    await Promise.all(stale.map((ref) => ref.delete()));
  },
};
