'use client';

import { useEffect, useRef, useState } from 'react';
import { AlarmClock, ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, Copy, FileText, Hash, Info, Lock, MessageSquare, RotateCcw, SendHorizontal, Store, Timer, X, XCircle } from 'lucide-react';
import { useSession } from '@/components/providers/AuthProvider';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useToast } from '@/components/providers/ToastProvider';
import { Button, EmptyState, IconButton, Journey, Sheet, Skeleton, StatusBadge, ui } from '@/components/ui';
import { SlaChip } from '@/components/sla/SlaChip';
import { ImagePicker, type PickedImage } from '@/components/forms/ImagePicker';
import { TagChip } from '@/components/inbox/TagChip';
import { useTicketDetail } from '@/hooks/useTicketDetail';
import { useNow } from '@/hooks/useNow';
import { COMPACT_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { announceTicketsChanged, api } from '@/lib/api';
import { imageStorage } from '@/lib/image-storage';
import { canTransition, isStaff } from '@/lib/permissions';
import { isReplyClockStatus } from '@/lib/sla';
import { formatDateTime, formatNumber } from '@/lib/time';
import { TICKET_STATUSES, type TicketStatus } from '@/types';
import { PendingBubble, Timeline, type PendingMessage } from './Timeline';
import styles from './drawer.module.css';
import { errorMessage } from '@/lib/errorMessage';

function toLocalInput(d: Date | null): string {
  if (!d) return '';
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

/**
 * One request = one thread: the request, every reply on it, status changes,
 * quick actions and a reply box. Used by the inbox panel and the table drawer.
 */
export function TicketThread({ ticketId, onClose, closeAs = 'x' }: { ticketId: string; onClose: () => void; closeAs?: 'x' | 'back' }) {
  const { t, locale } = useI18n();
  const { claims, user } = useSession();
  const data = useData();
  const toast = useToast();
  const now = useNow(10_000);
  const { ticket, timeline, status } = useTicketDetail(ticketId, claims);
  const staff = isStaff(claims.role);
  const bodyRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<'reply' | 'internal'>('reply');
  const [text, setText] = useState('');
  const [images, setImages] = useState<PickedImage[]>([]);
  const [statusAfter, setStatusAfter] = useState<TicketStatus | ''>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [reminder, setReminder] = useState<string | null>(null);
  const [showReminder, setShowReminder] = useState(false);
  // Optimistic messages: shown at once, removed when the server copy lands in the timeline.
  const [pending, setPending] = useState<(PendingMessage & { base: number; saved?: boolean; payload: { files: File[]; mode: 'reply' | 'internal'; status: TicketStatus | '' } })[]>([]);

  useEffect(() => {
    setText('');
    setImages([]);
    setStatusAfter('');
    setShowDetails(false);
    setShowReminder(false);
    setReminder(null);
    setPending([]);
  }, [ticketId]);

  // Drop optimistic copies once the real messages have arrived.
  useEffect(() => {
    setPending((list) => (list.some((p) => p.saved && timeline.length > p.base) ? list.filter((p) => !(p.saved && timeline.length > p.base)) : list));
  }, [timeline.length]);

  // Keep the newest message in view, like a chat.
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [timeline.length, ticketId, pending.length]);

  const errorText = (err: unknown) => errorMessage(t, err);

  async function deliver(key: string, text: string, files: File[], sendMode: 'reply' | 'internal', status: TicketStatus | '') {
    if (!ticket) return;
    try {
      const uploaded = await imageStorage.upload(files, { ticketId: ticket.id, internal: sendMode === 'internal' });
      await api(`/api/tickets/${ticket.id}/reply`, {
        body: { text, images: uploaded, mode: sendMode, ...(staff && sendMode === 'reply' && status ? { status } : {}) },
      });
      // Saved: wait for the live timeline to show it (base marks the length before it).
      setPending((list) => list.map((p) => (p.key === key ? { ...p, saved: true } : p)));
      announceTicketsChanged();
    } catch (err) {
      setPending((list) => list.map((p) => (p.key === key ? { ...p, state: 'failed' } : p)));
      toast(errorText(err), 'error');
    }
  }

  function send() {
    if (!ticket || (!text.trim() && !images.length)) return;
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const msg = {
      key,
      text: text.trim(),
      previews: images.map((i) => i.url),
      internal: mode === 'internal',
      state: 'sending' as const,
      base: timeline.length,
      payload: { files: images.map((i) => i.file), mode, status: statusAfter },
    };
    // Optimistic: clear the box and show the message right away.
    setPending((list) => [...list, msg]);
    setText('');
    setImages([]);
    setStatusAfter('');
    const box = document.querySelector<HTMLTextAreaElement>('[data-reply-input]');
    if (box) box.style.blockSize = '';
    void deliver(key, msg.text, msg.payload.files, msg.payload.mode, msg.payload.status);
  }

  function retry(key: string) {
    const p = pending.find((x) => x.key === key);
    if (!p) return;
    setPending((list) => list.map((x) => (x.key === key ? { ...x, state: 'sending', base: timeline.length } : x)));
    void deliver(key, p.text, p.payload.files, p.payload.mode, p.payload.status);
  }

  function discard(key: string) {
    setPending((list) => list.filter((x) => x.key !== key));
  }

  async function changeStatus(to: TicketStatus) {
    if (!ticket) return;
    setBusy(to);
    try {
      await api(`/api/tickets/${ticket.id}/status`, { body: { to } });
      announceTicketsChanged();
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function saveReminder(value: string | null) {
    if (!ticket) return;
    setBusy('reminder');
    try {
      await api(`/api/tickets/${ticket.id}/reminder`, { body: { reminderAt: value ? new Date(value).toISOString() : null } });
      setReminder(null);
      setShowReminder(false);
      toast(t('drawer.reminderSaved'));
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  const pt = ticket ? data.problemTypes.find((p) => p.id === ticket.problemTypeId) : undefined;
  const shipper = ticket ? data.shippers.find((s) => s.id === ticket.shipperId) : undefined;
  const BackIcon = locale === 'ar' ? ArrowRight : ArrowLeft;
  const canCompose = !!ticket && (staff || ticket.status !== 'closed');

  if (status === 'missing') {
    return (
      <div className={styles.thread}>
        <header className={styles.head}>
          <IconButton label={t('drawer.closeDrawer')} onClick={onClose}>
            {closeAs === 'back' ? <BackIcon size={20} /> : <X size={20} />}
          </IconButton>
        </header>
        <EmptyState scene="search" title={t('drawer.notFound')} />
      </div>
    );
  }

  return (
    <div className={styles.thread}>
      <header className={styles.head}>
        <IconButton label={closeAs === 'back' ? t('inbox.back') : t('drawer.closeDrawer')} onClick={onClose}>
          {closeAs === 'back' ? <BackIcon size={20} /> : <X size={20} />}
        </IconButton>
        {ticket ? (
          <div className={styles.headMain}>
            <div className={styles.headTop}>
              <span className={`${styles.waybill} num`}>{ticket.waybill}</span>
              <button
                type="button"
                className={styles.copy}
                aria-label={t('inbox.copy')}
                onClick={() => void navigator.clipboard?.writeText(ticket.waybill).then(() => toast(t('inbox.copied')))}
              >
                <Copy size={14} />
              </button>
            </div>
            <div className={styles.headTags}>
              <TagChip pt={pt} size="sm" />
              <StatusBadge status={ticket.status} viewerIsShipper={!staff} size="small" />
              {staff && isReplyClockStatus(ticket.status) ? <SlaChip dueAt={ticket.replyDueAt} now={now} /> : null}
            </div>
          </div>
        ) : (
          <Skeleton width={180} height={18} />
        )}
        <IconButton label={showDetails ? t('inbox.hideDetails') : t('inbox.details')} aria-pressed={showDetails} onClick={() => setShowDetails((v) => !v)}>
          <Info size={20} />
        </IconButton>
      </header>

      {ticket ? (
        <div className={styles.journeyBar}>
          <Journey
            status={ticket.status}
            viewerIsShipper={!staff}
            size="full"
            overdue={staff && isReplyClockStatus(ticket.status) && !!ticket.replyDueAt && ticket.replyDueAt <= now}
          />
        </div>
      ) : null}

      {ticket && showDetails ? (
        <section className={styles.details} aria-label={t('inbox.details')}>
          {/* Each fact is a small tile: icon chip, label, value. */}
          <dl className={styles.facts}>
            {staff ? (
              <div className={styles.fact}>
                <span className={styles.factIcon} aria-hidden>
                  <Store size={15} />
                </span>
                <dt>{t('drawer.shipper')}</dt>
                <dd>{data.shipperName(ticket.shipperId)}</dd>
              </div>
            ) : null}
            <div className={styles.fact}>
              <span className={styles.factIcon} aria-hidden>
                <CalendarDays size={15} />
              </span>
              <dt>{t('drawer.createdAt')}</dt>
              <dd className="num">{formatDateTime(ticket.createdAt, locale)}</dd>
            </div>
            {ticket.status !== 'resolved' && ticket.status !== 'closed' && ticket.resolutionDueAt ? (
              <div className={styles.fact}>
                <span className={styles.factIcon} aria-hidden>
                  <Timer size={15} />
                </span>
                <dt>{t('sla.resolution')}</dt>
                <dd>
                  <SlaChip dueAt={ticket.resolutionDueAt} now={now} />
                </dd>
              </div>
            ) : null}
            {pt?.extraFields.map((f) =>
              ticket.extra[f.key] !== undefined ? (
                <div key={f.key} className={styles.fact} data-kind={f.type}>
                  <span className={styles.factIcon} aria-hidden>
                    {f.type === 'number' ? <Hash size={15} /> : <FileText size={15} />}
                  </span>
                  <dt>{locale === 'ar' ? f.labelAr : f.labelEn}</dt>
                  <dd className={f.type === 'number' ? 'num' : undefined} dir="auto">
                    {f.type === 'number' && Number.isFinite(Number(ticket.extra[f.key])) ? formatNumber(Number(ticket.extra[f.key]), locale) : String(ticket.extra[f.key])}
                  </dd>
                </div>
              ) : null,
            )}
            {staff && ticket.reminderAt ? (
              <div className={styles.fact}>
                <span className={styles.factIcon} aria-hidden>
                  <AlarmClock size={15} />
                </span>
                <dt>{t('drawer.reminder')}</dt>
                <dd className="num">{formatDateTime(ticket.reminderAt, locale)}</dd>
              </div>
            ) : null}
          </dl>
          {ticket.duplicateOfTicketId || ticket.reopenCount ? (
            <div className={styles.flags}>
              {ticket.duplicateOfTicketId ? (
                <span className={styles.flag}>
                  <Copy size={13} aria-hidden /> {t('drawer.duplicateOf')}
                </span>
              ) : null}
              {ticket.reopenCount ? (
                <span className={styles.flag}>
                  <RotateCcw size={13} aria-hidden /> {t('drawer.reopened', { n: ticket.reopenCount })}
                </span>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className={styles.body} ref={bodyRef}>
        {ticket ? (
          <Timeline items={timeline} viewerIsStaff={staff}>
            {pending
              .filter((p) => !p.saved || timeline.length <= p.base)
              .map((p) => (
                <PendingBubble key={p.key} msg={p} staff={staff} onRetry={() => retry(p.key)} onDiscard={() => discard(p.key)} />
              ))}
          </Timeline>
        ) : (
          <div className={styles.loading}>
            <Skeleton height={56} width="70%" />
            <Skeleton height={44} width="55%" style={{ justifySelf: 'end' }} />
          </div>
        )}
      </div>

      {ticket ? (
        <footer className={styles.foot}>
          {/* Quick actions: one tap, no forms. */}
          <div className={styles.quick} aria-label={t('inbox.quickActions')}>
            {staff ? (
              <>
                {canTransition(claims.role, ticket.status, 'resolved') ? (
                  <button type="button" className={`${styles.qa} ${styles.qaGood}`} disabled={!!busy} onClick={() => void changeStatus('resolved')}>
                    <CheckCircle2 size={15} aria-hidden /> {t('drawer.markResolved')}
                  </button>
                ) : null}
                {(ticket.status === 'resolved' || ticket.status === 'closed') && canTransition(claims.role, ticket.status, 'waiting_us') ? (
                  <button type="button" className={styles.qa} disabled={!!busy} onClick={() => void changeStatus('waiting_us')}>
                    <RotateCcw size={15} aria-hidden /> {t('drawer.reopen')}
                  </button>
                ) : null}
                {canTransition(claims.role, ticket.status, 'closed') ? (
                  <button type="button" className={styles.qa} disabled={!!busy} onClick={() => void changeStatus('closed')}>
                    <XCircle size={15} aria-hidden /> {t('drawer.close')}
                  </button>
                ) : null}
                <button type="button" className={styles.qa} aria-expanded={showReminder} onClick={() => setShowReminder((v) => !v)}>
                  <AlarmClock size={15} aria-hidden /> {t('drawer.reminder')}
                  {ticket.reminderAt ? <span className={`${styles.qaMeta} num`}>{formatDateTime(ticket.reminderAt, locale)}</span> : null}
                </button>
              </>
            ) : ticket.status === 'resolved' ? (
              <>
                <span className={styles.prompt}>{t('drawer.resolvedPrompt')}</span>
                <button type="button" className={`${styles.qa} ${styles.qaGood}`} disabled={!!busy} onClick={() => void changeStatus('closed')}>
                  <CheckCircle2 size={15} aria-hidden /> {t('drawer.confirmClose')}
                </button>
                <button type="button" className={styles.qa} disabled={!!busy} onClick={() => void changeStatus('waiting_us')}>
                  <RotateCcw size={15} aria-hidden /> {t('drawer.reopen')}
                </button>
              </>
            ) : null}
          </div>

          {staff && showReminder ? (
            <div className={styles.reminder}>
              <input
                type="datetime-local"
                className={ui.input}
                aria-label={t('inbox.reminderPh')}
                value={reminder ?? toLocalInput(ticket.reminderAt)}
                onChange={(e) => setReminder(e.target.value)}
              />
              <Button size="small" variant="primary" onClick={() => void saveReminder(reminder ?? toLocalInput(ticket.reminderAt))} disabled={busy === 'reminder' || !(reminder ?? ticket.reminderAt)}>
                {t('drawer.setReminder')}
              </Button>
              {ticket.reminderAt ? (
                <Button size="small" variant="ghost" onClick={() => void saveReminder(null)} disabled={busy === 'reminder'}>
                  {t('drawer.clearReminder')}
                </Button>
              ) : null}
            </div>
          ) : null}

          {canCompose ? (
            <div className={`${styles.composer} ${mode === 'internal' ? styles.composerInternal : ''}`}>
              {staff ? (
                <div className={styles.modeRow}>
                  <div className={ui.segmented} role="group">
                    <button type="button" aria-pressed={mode === 'reply'} onClick={() => setMode('reply')}>
                      <MessageSquare size={14} aria-hidden /> {t('drawer.replyToShipper')}
                    </button>
                    <button type="button" aria-pressed={mode === 'internal'} className={ui.segmentedInternal} onClick={() => setMode('internal')}>
                      <Lock size={14} aria-hidden /> {t('drawer.internalNote')}
                    </button>
                  </div>
                  {mode === 'reply' ? (
                    <select className={`${ui.select} ${styles.statusAfter}`} aria-label={t('drawer.statusAfter')} value={statusAfter} onChange={(e) => setStatusAfter(e.target.value as TicketStatus | '')}>
                      <option value="">{t('drawer.auto')}</option>
                      {TICKET_STATUSES.filter((s) => s !== 'new' && s !== 'waiting_shipper').map((s) => (
                        <option key={s} value={s}>
                          {t(`status.${s}`)}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ) : null}
              <div className={styles.inputRow}>
                <ImagePicker value={images} onChange={setImages} compact />
                <textarea
                  data-reply-input
                  className={styles.input}
                  rows={1}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    e.target.style.blockSize = 'auto';
                    e.target.style.blockSize = `${Math.min(160, e.target.scrollHeight + 2)}px`;
                  }}
                  placeholder={staff ? (mode === 'internal' ? t('drawer.internalPlaceholder') : t('drawer.placeholder')) : t('drawer.shipperPlaceholder')}
                  aria-label={t('drawer.placeholder')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <button type="button" className={styles.send} aria-label={t('drawer.send')} onClick={() => send()} disabled={!text.trim() && !images.length}>
                  <SendHorizontal size={19} />
                </button>
              </div>
            </div>
          ) : (
            <p className={styles.closedNote}>{t('drawer.closedNote')}</p>
          )}
        </footer>
      ) : null}
    </div>
  );
}

/** Table view: the same thread in a side drawer / bottom sheet. */
export function TicketDrawer({ ticketId, onClose }: { ticketId: string | null; onClose: () => void; onOpenTicket?: (id: string) => void }) {
  const compact = useMediaQuery(COMPACT_QUERY);
  return (
    <Sheet open={!!ticketId} onClose={onClose} variant={compact ? 'bottom' : 'side'} bare>
      {ticketId ? <TicketThread ticketId={ticketId} onClose={onClose} /> : null}
    </Sheet>
  );
}
