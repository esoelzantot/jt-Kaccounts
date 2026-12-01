import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../firebaseAdmin';
import type { NotificationChannel } from './types';

export const inAppChannel: NotificationChannel = {
  id: 'inApp',
  isConfigured: () => true,
  async send(recipient, message) {
    await adminDb().collection('notifications').add({
      toUid: recipient.uid,
      type: message.type,
      ticketId: message.ticketId,
      params: message.params,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  },
};
