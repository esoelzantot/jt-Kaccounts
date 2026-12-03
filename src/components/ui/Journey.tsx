'use client';

import { Check } from 'lucide-react';
import type { TicketStatus } from '@/types';
import { useI18n } from '@/components/providers/I18nProvider';
import type { MessageKey } from '@/i18n';
import { formatDateTime } from '@/lib/time';
import s from './journey.module.css';

/**
 * "Shipment journey": a request moves along a tracking line like a parcel.
 * Four stops: sent -> in review -> someone's turn -> resolved.
 * The current stop pulses when it is the viewer's turn to act.
 */
const STOPS = ['sent', 'review', 'turn', 'done'] as const;
type Stop = (typeof STOPS)[number];

export function journeyIndex(status: TicketStatus): number {
  switch (status) {
    case 'new':
      return 0;
    case 'waiting_us':
      return 1;
    case 'waiting_shipper':
      return 2;
    default:
      return 3;
  }
}

function stopLabel(stop: Stop, status: TicketStatus, viewerIsShipper: boolean): MessageKey {
  if (stop === 'turn') return viewerIsShipper ? 'journey.you' : 'journey.shipper';
  if (stop === 'done') return status === 'closed' ? 'journey.closed' : 'journey.done';
  return `journey.${stop}`;
}

export interface JourneyProps {
  status: TicketStatus;
  viewerIsShipper: boolean;
  /** mini: a compact line for cards; full: labelled stops for the thread header. */
  size?: 'mini' | 'full';
  overdue?: boolean;
  createdAt?: Date | null;
  doneAt?: Date | null;
}

export function Journey({ status, viewerIsShipper, size = 'mini', overdue, createdAt, doneAt }: JourneyProps) {
  const { t, locale } = useI18n();
  const at = journeyIndex(status);
  // Whose move is it? The pulse marks "this needs the viewer".
  const viewerTurn = viewerIsShipper ? status === 'waiting_shipper' : status === 'new' || status === 'waiting_us';
  const current = t(stopLabel(STOPS[at]!, status, viewerIsShipper));

  return (
    <ol
      className={`${s.journey} ${size === 'full' ? s.full : s.mini}`}
      data-overdue={overdue ? '' : undefined}
      data-done={at === 3 ? '' : undefined}
      aria-label={`${t('journey.label')}. ${t('journey.now', { stage: current })}`}
      style={{ ['--progress' as string]: at / 3 }}
    >
      {STOPS.map((stop, i) => {
        const state = i < at ? 'past' : i === at ? 'current' : 'next';
        const time = size === 'full' ? (i === 0 ? createdAt : i === 3 && at === 3 ? doneAt : null) : null;
        return (
          <li key={stop} className={s.stop} data-state={state} data-pulse={state === 'current' && viewerTurn && at < 3 ? '' : undefined} aria-current={state === 'current' ? 'step' : undefined}>
            <span className={s.dot} aria-hidden>
              {state === 'past' || (state === 'current' && at === 3) ? <Check size={size === 'full' ? 12 : 9} strokeWidth={3} /> : null}
            </span>
            {size === 'full' ? (
              <span className={s.text}>
                <span className={s.label}>{t(stopLabel(stop, status, viewerIsShipper))}</span>
                {time ? <span className={`${s.time} num`}>{formatDateTime(time, locale)}</span> : null}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
