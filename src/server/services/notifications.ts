import 'server-only';
import { after } from 'next/server';
import type { NotificationType } from '@/types';
import { renderNotification } from '@/lib/notification-text';
import { emailChannel } from '../channels/email';
import { inAppChannel } from '../channels/inApp';
import { pushChannel } from '../channels/push';
import type { NotificationChannel } from '../channels/types';
import { whatsappChannel } from '../channels/whatsapp';
import { getUsers } from './reference';

const CHANNELS: NotificationChannel[] = [inAppChannel, pushChannel, emailChannel, whatsappChannel];

/**
 * Runs follow-up work (recipient lookup + notifications) after the response is
 * sent, so a saved mutation answers fast and can never fail because of it.
 * On Vercel, after() keeps the function alive until the task ends.
 * Outside a request (scripts, tests) it simply runs now.
 */
export function inBackground(task: () => Promise<unknown>): void {
  const safe = () =>
    task().catch((err: unknown) => {
      console.error('[background] task failed', err);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}

export interface NotifyInput {
  toUids: (string | null | undefined)[];
  type: NotificationType;
  ticketId?: string | null;
  params?: Record<string, string>;
  /** Do not notify the person who caused the event. */
  exceptUid?: string;
}

function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/**
 * Fans a notification out to every enabled channel of every recipient.
 * Never throws: a failed email must not fail the mutation that triggered it.
 */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const uids = [...new Set(input.toUids.filter((u): u is string => !!u && u !== input.exceptUid))];
    if (!uids.length) return;
    const users = (await getUsers(uids)).filter((u) => !u.disabled);
    const params = input.params ?? {};
    const jobs: Promise<void>[] = [];
    for (const user of users) {
      const { title, body } = renderNotification(input.type, user.locale, params);
      const link = `${appUrl()}/${user.locale}/requests${input.ticketId ? `?ticket=${input.ticketId}` : ''}`;
      const message = { type: input.type, ticketId: input.ticketId ?? null, params, title, body, link };
      for (const ch of CHANNELS) {
        if (!user.channelPrefs[ch.id] || !ch.isConfigured()) continue;
        jobs.push(
          ch.send(user, message).catch((err: unknown) => {
            console.warn(`[notify:${ch.id}] failed for ${user.uid}`, err instanceof Error ? err.message : err);
          }),
        );
      }
    }
    await Promise.all(jobs);
  } catch (err) {
    console.error('[notify] dispatch failed', err);
  }
}
