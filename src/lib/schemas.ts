import { z } from 'zod';
import { ROLES, TICKET_STATUSES } from '@/types';

export const MAX_IMAGES = 3;
export const MAX_TEXT = 2000;

const dims = {
  width: z.number().int().positive().max(20000).optional(),
  height: z.number().int().positive().max(20000).optional(),
};

/** New images: a private B2 object key (checked against the uploader and shipper on the server). */
const b2ImageSchema = z.object({ provider: z.literal('b2'), publicId: z.string().min(1).max(300), ...dims });
/** Older images: a public Cloudinary URL (still accepted so in-flight clients keep working). */
const cloudinaryImageSchema = z.object({ provider: z.literal('cloudinary').optional(), url: z.url().max(500), publicId: z.string().min(1).max(200), ...dims });

export const imageSchema = z.union([b2ImageSchema, cloudinaryImageSchema]);

const waybill = z.string().trim().min(3).max(40);
const extra = z.record(z.string().max(40), z.union([z.string().max(200), z.number()])).default({});

export const createTicketSchema = z.object({
  waybill,
  problemTypeId: z.string().min(1).max(60),
  note: z.string().trim().max(MAX_TEXT).default(''),
  images: z.array(imageSchema).max(MAX_IMAGES).default([]),
  extra,
  shipperId: z.string().min(1).max(60).optional(),
  /** Skip the duplicate check and create anyway. */
  force: z.boolean().default(false),
  /** Add the note/images as a follow-up on this open ticket instead of creating one. */
  followUpOfTicketId: z.string().min(1).max(60).optional(),
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const bulkCreateSchema = z.object({
  waybills: z.array(waybill).min(1).max(50),
  problemTypeId: z.string().min(1).max(60),
  note: z.string().trim().max(MAX_TEXT).default(''),
  extra,
  shipperId: z.string().min(1).max(60).optional(),
  duplicateMode: z.enum(['skip', 'create']).default('skip'),
});
export type BulkCreateInput = z.infer<typeof bulkCreateSchema>;

export const duplicateCheckSchema = z.object({
  waybills: z.array(waybill).min(1).max(50),
  shipperId: z.string().min(1).max(60).optional(),
});

export const replySchema = z
  .object({
    text: z.string().trim().max(MAX_TEXT).default(''),
    images: z.array(imageSchema).max(MAX_IMAGES).default([]),
    mode: z.enum(['reply', 'internal']).default('reply'),
    status: z.enum(TICKET_STATUSES).optional(),
  })
  .refine((v) => v.text.length > 0 || v.images.length > 0, { message: 'empty', path: ['text'] });
export type ReplyInput = z.infer<typeof replySchema>;

export const statusSchema = z.object({
  to: z.enum(TICKET_STATUSES),
  note: z.string().trim().max(500).optional(),
});

export const reminderSchema = z.object({
  reminderAt: z.iso.datetime({ offset: true }).nullable(),
});

export const delegationSchema = z
  .object({
    fromUid: z.string().min(1).max(128),
    toUid: z.string().min(1).max(128),
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .refine((v) => new Date(v.endAt) > new Date(v.startAt), { message: 'end_before_start', path: ['endAt'] })
  .refine((v) => v.fromUid !== v.toUid, { message: 'same_user', path: ['toUid'] });

/** Image keys to get short-lived view links for (one ticket's timeline at a time). */
export const imageUrlsSchema = z.object({ keys: z.array(z.string().min(1).max(300)).min(1).max(60) });

/** Ask for signed upload links: one entry per (already compressed) file; the size cap is checked server-side. */
export const uploadRequestSchema = z.object({
  files: z
    .array(
      z.object({
        type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        size: z.number().int().positive(),
        w: z.number().int().positive().max(20000).optional(),
        h: z.number().int().positive().max(20000).optional(),
      }),
    )
    .min(1)
    .max(MAX_IMAGES),
  ticketId: z.string().min(1).max(60).optional(),
  shipperId: z.string().min(1).max(128).optional(),
  internal: z.boolean().optional(),
});

export const signUploadSchema = z.object({
  count: z.number().int().min(1).max(MAX_IMAGES),
  ticketId: z.string().min(1).max(60).optional(),
});

export const channelPrefsSchema = z.object({
  inApp: z.boolean(),
  push: z.boolean(),
  email: z.boolean(),
  whatsapp: z.boolean(),
});

export const prefsSchema = z.object({
  channelPrefs: channelPrefsSchema.optional(),
  locale: z.enum(['ar', 'en']).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
});

export const deviceSchema = z.object({
  fcmToken: z.string().min(10).max(4096),
  platform: z.string().max(100).default('web'),
});

export const markReadSchema = z.object({
  ids: z.array(z.string().min(1).max(60)).max(50).optional(),
  all: z.boolean().optional(),
});

const businessHoursSchema = z.object({
  timezone: z.string().min(1).max(60),
  days: z.array(z.number().int().min(0).max(6)).max(7),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
});

export const settingsSchema = z.object({
  replySlaMinutes: z.number().int().min(1).max(24 * 60),
  businessHours: businessHoursSchema.nullable(),
  autoCloseDays: z.number().int().min(1).max(60),
  waybillRegex: z.string().max(200),
});

export const extraFieldSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/),
  labelAr: z.string().trim().min(1).max(60),
  labelEn: z.string().trim().min(1).max(60),
  type: z.enum(['text', 'number']),
  required: z.boolean(),
});

export const problemTypeSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{2,40}$/).optional(),
  nameAr: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().min(1).max(80),
  resolutionSlaMinutes: z.number().int().min(1).max(60 * 24 * 60),
  extraFields: z.array(extraFieldSchema).max(5),
  isUrgent: z.boolean(),
  active: z.boolean(),
  order: z.number().int().min(0).max(1000),
  colorSlot: z.number().int().min(1).max(8).default(1),
});

/** Customer code: letters, digits, space, dot, dash, underscore; compared trimmed + lower-case. */
export const CUSTOMER_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;
export const customerCodeKey = (code: string): string => code.trim().toLowerCase();

/** Admin "Customers" tab: create (no id) or update a customer (stored in `shippers`). */
export const customerSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    name: z.string().trim().min(1).max(120),
    code: z.string().trim().regex(CUSTOMER_CODE_RE, 'code_invalid'),
    primaryKAccountUid: z.string().min(1).max(128),
    backupKAccountUid: z.string().min(1).max(128).nullable(),
    active: z.boolean(),
  })
  .refine((v) => v.backupKAccountUid !== v.primaryKAccountUid, { message: 'same_agent', path: ['backupKAccountUid'] });

/**
 * Admin "Agents" tab: deactivate an agent (K account) and optionally move their customers first.
 * mainTo: new main agent for customers where they are main (null = leave as is, the sub agent takes over).
 * backup: what to do where they are the sub agent.
 */
export const deactivateAgentSchema = z.object({
  uid: z.string().min(1).max(128),
  mainTo: z.string().min(1).max(128).nullable(),
  backup: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('keep') }),
    z.object({ mode: z.literal('clear') }),
    z.object({ mode: z.literal('reassign'), to: z.string().min(1).max(128) }),
  ]),
});

export const createUserSchema = z
  .object({
    email: z.email().max(200),
    password: z.string().min(8).max(100),
    name: z.string().trim().min(1).max(100),
    role: z.enum(ROLES),
    shipperId: z.string().min(1).max(60).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
  })
  .refine((v) => v.role !== 'shipper' || !!v.shipperId, { message: 'shipper_required', path: ['shipperId'] });

export const updateUserSchema = z.object({
  uid: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(100).optional(),
  role: z.enum(ROLES).optional(),
  shipperId: z.string().min(1).max(60).nullable().optional(),
  password: z.string().min(8).max(100).optional(),
  disabled: z.boolean().optional(),
  /** Contact number (WhatsApp); null clears it. Optional, so older callers are unaffected. */
  phone: z.string().trim().max(20).nullable().optional(),
});
