import type { NotificationType, UserProfile } from '@/types';

export type ChannelId = 'inApp' | 'push' | 'email' | 'whatsapp';

export interface OutgoingMessage {
  type: NotificationType;
  ticketId: string | null;
  params: Record<string, string>;
  /** Rendered in the recipient's locale. */
  title: string;
  body: string;
  /** Absolute link into the app. */
  link: string;
}

/**
 * One delivery mechanism. Implementations must not throw for "not configured";
 * they report it through isConfigured() so the dispatcher can skip them.
 */
export interface NotificationChannel {
  id: ChannelId;
  isConfigured(): boolean;
  send(recipient: UserProfile, message: OutgoingMessage): Promise<void>;
}
