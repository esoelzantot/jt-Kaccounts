export const ROLES = ['shipper', 'kaccount', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type StaffRole = Exclude<Role, 'shipper'>;

export const TICKET_STATUSES = ['new', 'waiting_us', 'waiting_shipper', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export interface ChannelPrefs {
  inApp: boolean;
  push: boolean;
  email: boolean;
  whatsapp: boolean;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: Role;
  shipperId: string | null;
  phone: string | null;
  locale: Locale;
  channelPrefs: ChannelPrefs;
  disabled: boolean;
  createdAt: Date;
}

export interface DeviceToken {
  id: string;
  fcmToken: string;
  platform: string;
  updatedAt: Date;
}

export interface Shipper {
  id: string;
  name: string;
  primaryKAccountUid: string;
  /** Denormalized so shippers can see who handles them (they can't read staff profiles). */
  primaryKAccountName?: string;
  // Customer management fields (admin "Customers" tab). All optional so older docs stay valid.
  /** Customer code as typed (display). Unique case-insensitively via shipperCodes/{codeLower}. */
  code?: string;
  /** trim().toLowerCase() of `code`; the uniqueness key. */
  codeLower?: string;
  /** Sub (backup) agent, shown as the effective agent when the main one is unavailable. */
  backupKAccountUid?: string | null;
  backupKAccountName?: string;
  /**
   * Denormalized name of whoever handles the customer now (main agent, or the sub agent while the main one
   * is unavailable), so shippers, who cannot read staff profiles, see the right person. Server-maintained.
   */
  handlerName?: string | null;
  /** True when `handlerName` is the sub agent standing in. */
  handlerIsBackup?: boolean;
  /** Soft delete. Missing means active. */
  active?: boolean;
  updatedAt?: Date;
  createdAt: Date;
}

export interface Delegation {
  id: string;
  fromUid: string;
  toUid: string;
  startAt: Date;
  endAt: Date;
  createdAt: Date;
  createdByUid: string;
}

export interface ExtraField {
  key: string;
  labelAr: string;
  labelEn: string;
  type: 'text' | 'number';
  required: boolean;
}

export interface ProblemType {
  id: string;
  nameAr: string;
  nameEn: string;
  resolutionSlaMinutes: number;
  extraFields: ExtraField[];
  isUrgent: boolean;
  active: boolean;
  order: number;
  /** Tag colour: categorical slot 1-8 (fixed per tag, never by rank). */
  colorSlot: number;
}

export interface BusinessHours {
  timezone: string;
  /** 0 = Sunday ... 6 = Saturday */
  days: number[];
  /** "HH:MM", local to `timezone` */
  start: string;
  end: string;
}

export interface GlobalSettings {
  replySlaMinutes: number;
  businessHours: BusinessHours | null;
  autoCloseDays: number;
  waybillRegex: string;
}

/**
 * A ticket image. Two storages, both kept readable:
 * - 'b2' (current): private Backblaze B2 object; `publicId` is the object key, there is no stored `url`
 *   (the app asks /api/images/urls for short-lived links).
 * - 'cloudinary' (older images; `provider` missing): public `url` + Cloudinary `publicId`.
 */
export interface TicketImage {
  provider?: 'cloudinary' | 'b2';
  url?: string;
  publicId: string;
  width?: number;
  height?: number;
}

export type ExtraValues = Record<string, string | number>;

export interface Ticket {
  id: string;
  waybill: string;
  problemTypeId: string;
  isUrgent: boolean;
  note: string;
  extra: ExtraValues;
  images: TicketImage[];
  status: TicketStatus;
  shipperId: string;
  createdByUid: string;
  reminderAt: Date | null;
  replyClockStartAt: Date | null;
  replyDueAt: Date | null;
  replyWarnAt: Date | null;
  resolutionDueAt: Date | null;
  firstRespondedAt: Date | null;
  breachNotified: boolean;
  warnNotified: boolean;
  reminderNotified: boolean;
  lastReplyPreview: string;
  lastReplyAt: Date | null;
  lastReplyByName: string;
  /** K account replies on this request (the thread). */
  replyCount: number;
  /** All messages in the thread, both sides. */
  messageCount: number;
  lastActivityAt: Date;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  closedAt: Date | null;
  duplicateOfTicketId: string | null;
  reopenCount: number;
  /** stats/{statsKey} doc this ticket's counters belong to (creation day + shipper). */
  statsKey: string;
}

export const EVENT_TYPES = [
  'shipper_message',
  'staff_reply',
  'status_change',
  'reminder_set',
  'sla_breached',
  'delegate_change',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface TicketEvent {
  id: string;
  type: EventType;
  /** Denormalized so security rules can scope shipper reads without get(). */
  shipperId: string;
  authorUid: string;
  authorName: string;
  handledByUid?: string | null;
  onBehalfOfUid?: string | null;
  onBehalfOfName?: string | null;
  text?: string | null;
  images: TicketImage[];
  from?: TicketStatus | null;
  to?: TicketStatus | null;
  meta?: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

export interface InternalNote {
  id: string;
  authorUid: string;
  authorName: string;
  text: string;
  images: TicketImage[];
  createdAt: Date;
}

export const NOTIFICATION_TYPES = [
  'ticket_created',
  'staff_reply',
  'shipper_reply',
  'status_changed',
  'sla_warning',
  'sla_breached',
  'reminder_due',
  'delegate_assigned',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface AppNotification {
  id: string;
  toUid: string;
  type: NotificationType;
  ticketId: string | null;
  params: Record<string, string>;
  read: boolean;
  createdAt: Date;
}

export interface StatsCounters {
  total: number;
  urgent: number;
  byProblemType: Record<string, number>;
  /** Current status of tickets created that day (moved on every transition). */
  byStatus: Partial<Record<TicketStatus, number>>;
  firstResponseTotalMs: number;
  firstResponseCount: number;
  withinReplySla: number;
  resolutionTotalMs: number;
  resolutionCount: number;
  slaBreached: number;
  reopened: number;
  repliesByStaff: Record<string, number>;
}

export interface StatsDoc extends StatsCounters {
  id: string;
  /** yyyy-mm-dd in Africa/Cairo */
  date: string;
  shipperId: string;
}

export interface ClaimsInfo {
  role: Role;
  shipperId: string | null;
}
