/**
 * Seeds a demo dataset with the Admin SDK. Run locally:
 *   npm run seed            (adds/updates demo data)
 *   npm run seed -- --reset (first deletes tickets, stats, notifications, delegations)
 *
 * Demo sign-in passwords come from SEED_PASSWORD (see .env.example). With
 * NEXT_PUBLIC_DEMO_MODE=true the login page can also switch roles without one.
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import type { ProblemType, Role, TicketStatus } from '../src/types';
import { DEFAULT_CHANNEL_PREFS, DEFAULT_SETTINGS } from '../src/lib/defaults';
import { computeWarnAt } from '../src/lib/sla';
import { deltaToUpdate, mergeDeltas, statsKey, type StatsDelta } from '../src/lib/stats';
import { dateKey } from '../src/lib/time';

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
if (!process.env.FIRESTORE_EMULATOR_HOST && !process.env.SEED_PASSWORD) {
  console.error('Set SEED_PASSWORD in .env.local before seeding a real project.');
  process.exit(1);
}
if (process.env.FIRESTORE_EMULATOR_HOST) {
  initializeApp({ projectId: projectId || 'demo-shipper-desk' });
} else {
  if (!projectId || !clientEmail || !privateKey) {
    console.error('Missing FIREBASE_ADMIN_* variables. Copy .env.example to .env.local and fill it in.');
    process.exit(1);
  }
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
}
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
const auth = getAuth();

const PASSWORD = process.env.SEED_PASSWORD || 'ShipperDesk#2026';
if (PASSWORD.length < 8) {
  console.error('SEED_PASSWORD is shorter than 8 characters. If it contains #, wrap it in double quotes in the .env file.');
  process.exit(1);
}
const PASSWORDS_ONLY = process.argv.includes('--passwords-only');
const NOW = new Date();
const MIN = 60_000;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN);
const REPLY_SLA = DEFAULT_SETTINGS.replySlaMinutes;

// Deterministic randomness so every seed looks the same.
let seed = 20261201;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const waybill = () => (rand() < 0.7 ? `JT${Math.floor(5_000_000_000 + rand() * 999_999_999)}` : `JEG${String(Math.floor(rand() * 1e12)).padStart(12, '0')}`);

// ---------------------------------------------------------------- reference data
const USERS: { uid: string; name: string; email: string; role: Role; shipperId: string | null; phone?: string }[] = [
  { uid: 'demo-admin', name: 'منى عبد الله', email: 'supervisor@demo.shipperdesk.test', role: 'admin', shipperId: null },
  { uid: 'demo-kaccount-1', name: 'أحمد سمير', email: 'ahmed.k@demo.shipperdesk.test', role: 'kaccount', shipperId: null, phone: '+201000000001' },
  { uid: 'demo-kaccount-2', name: 'ياسمين عادل', email: 'yasmine.k@demo.shipperdesk.test', role: 'kaccount', shipperId: null, phone: '+201000000002' },
  { uid: 'demo-shipper-1', name: 'نايل مارت - العمليات', email: 'ops@nilemart.demo.shipperdesk.test', role: 'shipper', shipperId: 'nile-mart' },
  { uid: 'demo-shipper-2', name: 'كايرو فاشون هب', email: 'cs@cairofashion.demo.shipperdesk.test', role: 'shipper', shipperId: 'cairo-fashion' },
  { uid: 'demo-shipper-3', name: 'دلتا إلكترونيكس', email: 'support@delta.demo.shipperdesk.test', role: 'shipper', shipperId: 'delta-electronics' },
  { uid: 'demo-shipper-4', name: 'إسكندرية هوم', email: 'hello@alexhome.demo.shipperdesk.test', role: 'shipper', shipperId: 'alex-home' },
];

const SHIPPERS = [
  { id: 'nile-mart', name: 'Nile Mart', primaryKAccountUid: 'demo-kaccount-1' },
  { id: 'cairo-fashion', name: 'Cairo Fashion Hub', primaryKAccountUid: 'demo-kaccount-1' },
  { id: 'delta-electronics', name: 'Delta Electronics', primaryKAccountUid: 'demo-kaccount-2' },
  { id: 'alex-home', name: 'Alex Home Goods', primaryKAccountUid: 'demo-kaccount-2' },
];

const PROBLEM_TYPES: ProblemType[] = [
  {
    id: 'return_wrong_cod',
    nameAr: 'إرجاع شحنة خاطئة (تم تحصيل COD)',
    nameEn: 'Return wrong shipment (COD Collected)',
    resolutionSlaMinutes: 3 * 1440,
    extraFields: [{ key: 'amount', labelAr: 'المبلغ المحصل', labelEn: 'Collected amount', type: 'number', required: true }],
    isUrgent: false,
    active: true,
    order: 1, colorSlot: 1,
  },
  { id: 'fake_update', nameAr: 'تحديث وهمي', nameEn: 'Fake Update', resolutionSlaMinutes: 1440, extraFields: [], isUrgent: false, active: true, order: 2, colorSlot: 2 },
  { id: 'courier_attitude', nameAr: 'سوء تعامل المندوب', nameEn: 'Courier Bad Attitude', resolutionSlaMinutes: 2 * 1440, extraFields: [], isUrgent: false, active: true, order: 3, colorSlot: 3 },
  {
    id: 'compensation',
    nameAr: 'طلب تعويض',
    nameEn: 'Compensation',
    resolutionSlaMinutes: 3 * 1440,
    extraFields: [
      { key: 'amount', labelAr: 'قيمة التعويض', labelEn: 'Claim amount', type: 'number', required: true },
      { key: 'reason', labelAr: 'السبب', labelEn: 'Reason', type: 'text', required: false },
    ],
    isUrgent: false,
    active: true,
    order: 4, colorSlot: 4,
  },
  { id: 'urgent_delivery', nameAr: 'توصيل عاجل', nameEn: 'Urgent delivery', resolutionSlaMinutes: 120, extraFields: [], isUrgent: true, active: true, order: 5, colorSlot: 5 },
  { id: 'address_change', nameAr: 'تعديل عنوان', nameEn: 'Address change', resolutionSlaMinutes: 1440, extraFields: [], isUrgent: false, active: true, order: 6, colorSlot: 6 },
];
const PT = Object.fromEntries(PROBLEM_TYPES.map((p) => [p.id, p]));
const userName = (uid: string) => USERS.find((u) => u.uid === uid)?.name ?? uid;
const shipperUser = (shipperId: string) => USERS.find((u) => u.shipperId === shipperId)!;
const kFor = (shipperId: string) => SHIPPERS.find((s) => s.id === shipperId)!.primaryKAccountUid;

const SAMPLE_IMAGES = [
  { url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', publicId: 'sample' },
  { url: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg', publicId: 'sample-2' },
];

// ---------------------------------------------------------------- ticket builder
interface Msg {
  at: Date;
  by: 'shipper' | 'staff' | 'note' | 'system';
  text?: string;
  uid?: string;
  images?: { url: string; publicId: string }[];
  kind?: 'created' | 'follow_up';
  onBehalfOf?: string;
}

interface Spec {
  shipperId: string;
  problemTypeId: string;
  createdAgo: number;
  note?: string;
  status: TicketStatus;
  extra?: Record<string, string | number>;
  /** Minutes after creation when staff first replied. */
  replyAfter?: number;
  replyText?: string;
  replyBy?: string;
  /** Shipper follow-up X minutes ago (restarts the reply clock). */
  followUpAgo?: number;
  followUpText?: string;
  resolvedAfter?: number;
  closedAfter?: number;
  reminderIn?: number;
  images?: boolean;
  internalNote?: string;
  reopened?: boolean;
  /** Overdue but the cron hasn't flagged it yet (demo: watch it fire). */
  freshBreach?: boolean;
  duplicateOf?: boolean;
}

interface Built {
  ref: DocumentReference;
  doc: Record<string, unknown>;
  events: Record<string, unknown>[];
  notes: Record<string, unknown>[];
  delta: StatsDelta;
  key: string;
}

const DEFAULT_NOTES: Record<string, string> = {
  return_wrong_cod: 'الشحنة اتسلمت لعميل غلط واتحصل المبلغ، محتاجين إرجاع وعكس التحصيل.',
  fake_update: 'التتبع بيقول "تمت محاولة التوصيل" والعميل كان موجود طول اليوم.',
  courier_attitude: 'العميل اشتكى من أسلوب المندوب.',
  compensation: 'الشحنة وصلت تالفة، مرفق صور التلف.',
  urgent_delivery: 'أوردر عاجل محتاج يوصل النهارده.',
  address_change: 'العميل محتاج يعدل العنوان قبل خروج الشحنة.',
};

function build(spec: Spec, id?: string): Built {
  const s = { ...spec, note: spec.note ?? DEFAULT_NOTES[spec.problemTypeId] ?? '' };
  const pt = PT[s.problemTypeId]!;
  const createdAt = ago(s.createdAgo);
  const k = s.replyBy ?? kFor(s.shipperId);
  const shipperUid = shipperUser(s.shipperId).uid;
  const events: Record<string, unknown>[] = [];
  const notes: Record<string, unknown>[] = [];
  const ev = (e: Record<string, unknown>) =>
    events.push({ shipperId: s.shipperId, images: [], handledByUid: null, onBehalfOfUid: null, onBehalfOfName: null, text: null, from: null, to: null, meta: {}, ...e });

  const images = s.images ? SAMPLE_IMAGES : [];
  ev({ type: 'shipper_message', authorUid: shipperUid, authorName: userName(shipperUid), text: s.note, images, meta: { kind: 'created' }, createdAt });

  let status: TicketStatus = 'new';
  let lastReplyPreview = '';
  let lastReplyAt: Date | null = null;
  let firstRespondedAt: Date | null = null;
  let clockStart: Date | null = createdAt;
  let resolvedAt: Date | null = null;
  let closedAt: Date | null = null;
  const replies: Record<string, number> = {};
  const delegatedFrom = k !== kFor(s.shipperId) ? kFor(s.shipperId) : null;

  const statusEv = (from: TicketStatus, to: TicketStatus, at: Date, by: string, meta: Record<string, unknown> = {}) => {
    ev({ type: 'status_change', authorUid: by, authorName: by === 'system' ? 'System' : userName(by), from, to, meta, createdAt: at });
    status = to;
  };

  if (s.replyAfter !== undefined) {
    const at = new Date(createdAt.getTime() + s.replyAfter * MIN);
    firstRespondedAt = at;
    clockStart = null;
    lastReplyPreview = (s.replyText ?? '').slice(0, 140);
    lastReplyAt = at;
    replies[k] = (replies[k] ?? 0) + 1;
    ev({
      type: 'staff_reply',
      authorUid: k,
      authorName: userName(k),
      handledByUid: k,
      onBehalfOfUid: delegatedFrom,
      onBehalfOfName: delegatedFrom ? userName(delegatedFrom) : null,
      text: s.replyText,
      createdAt: at,
    });
    statusEv('new', 'waiting_shipper', new Date(at.getTime() + 1), k, { auto: true });
  }
  if (s.followUpAgo !== undefined) {
    const at = ago(s.followUpAgo);
    ev({ type: 'shipper_message', authorUid: shipperUid, authorName: userName(shipperUid), text: s.followUpText, createdAt: at });
    statusEv(status, 'waiting_us', new Date(at.getTime() + 1), shipperUid, { auto: true });
    clockStart = at;
  }
  if (s.resolvedAfter !== undefined) {
    resolvedAt = new Date(createdAt.getTime() + s.resolvedAfter * MIN);
    statusEv(status, 'resolved', resolvedAt, k);
    clockStart = null;
  }
  if (s.reopened && resolvedAt) {
    const at = new Date(resolvedAt.getTime() + 30 * MIN);
    statusEv('resolved', 'waiting_us', at, shipperUid, { reopened: true });
    ev({ type: 'shipper_message', authorUid: shipperUid, authorName: userName(shipperUid), text: 'المشكلة رجعت تاني، المندوب ما وصلش.', createdAt: at });
    clockStart = at;
    resolvedAt = null;
  }
  if (s.closedAfter !== undefined && resolvedAt) {
    closedAt = new Date(createdAt.getTime() + s.closedAfter * MIN);
    statusEv('resolved', 'closed', closedAt, shipperUid);
  }
  if (s.status === 'new' && status !== 'new') throw new Error('bad spec');
  status = s.status === 'new' ? 'new' : status;

  const clockRunning = status === 'new' || status === 'waiting_us';
  const replyDueAt = clockRunning && clockStart ? new Date(clockStart.getTime() + REPLY_SLA * MIN) : null;
  const breached = !!replyDueAt && replyDueAt < NOW && !s.freshBreach;
  if (breached) ev({ type: 'sla_breached', authorUid: 'system', authorName: 'System', meta: { dueAt: replyDueAt!.toISOString() }, createdAt: replyDueAt });
  // Historic breach: first reply came after the SLA.
  const lateFirstReply = s.replyAfter !== undefined && s.replyAfter > REPLY_SLA;
  if (lateFirstReply) {
    ev({ type: 'sla_breached', authorUid: 'system', authorName: 'System', meta: {}, createdAt: new Date(createdAt.getTime() + REPLY_SLA * MIN) });
  }

  if (s.reminderIn !== undefined) {
    const at = new Date(NOW.getTime() + s.reminderIn * MIN);
    ev({ type: 'reminder_set', authorUid: k, authorName: userName(k), meta: { at: at.toISOString() }, createdAt: ago(Math.max(1, s.createdAgo / 2)) });
  }
  if (s.internalNote) {
    notes.push({ authorUid: k, authorName: userName(k), text: s.internalNote, images: [], createdAt: new Date(createdAt.getTime() + 2 * MIN) });
  }

  const key = statsKey(dateKey(createdAt), s.shipperId);
  const delta = mergeDeltas(
    { total: 1, urgent: pt.isUrgent ? 1 : 0, byProblemType: { [pt.id]: 1 }, byStatus: { [status]: 1 } },
    firstRespondedAt
      ? {
          firstResponseTotalMs: firstRespondedAt.getTime() - createdAt.getTime(),
          firstResponseCount: 1,
          withinReplySla: lateFirstReply ? 0 : 1,
        }
      : {},
    s.resolvedAfter !== undefined ? { resolutionTotalMs: s.resolvedAfter * MIN, resolutionCount: 1 } : {},
    breached || lateFirstReply ? { slaBreached: (breached ? 1 : 0) + (lateFirstReply ? 1 : 0) } : {},
    s.reopened ? { reopened: 1 } : {},
    { repliesByStaff: replies },
  );

  const ref = id ? db.doc(`tickets/${id}`) : db.collection('tickets').doc();
  const lastActivity = [...events].map((e) => e.createdAt as Date).sort((a, b) => b.getTime() - a.getTime())[0]!;
  const doc = {
    waybill: waybill(),
    problemTypeId: pt.id,
    isUrgent: pt.isUrgent,
    note: s.note,
    extra: s.extra ?? {},
    images,
    status,
    shipperId: s.shipperId,
    createdByUid: shipperUid,
    reminderAt: s.reminderIn !== undefined ? new Date(NOW.getTime() + s.reminderIn * MIN) : null,
    replyClockStartAt: clockRunning ? clockStart : null,
    replyDueAt,
    replyWarnAt: replyDueAt && clockStart ? computeWarnAt(clockStart, replyDueAt) : null,
    resolutionDueAt: new Date(createdAt.getTime() + pt.resolutionSlaMinutes * MIN),
    firstRespondedAt,
    breachNotified: breached,
    warnNotified: breached,
    reminderNotified: s.reminderIn !== undefined && s.reminderIn < -5,
    lastReplyPreview,
    lastReplyAt,
    lastReplyByName: lastReplyAt ? userName(k) : '',
    replyCount: Object.values(replies).reduce((a, b) => a + b, 0),
    messageCount: events.filter((e) => e.type === 'shipper_message' || e.type === 'staff_reply').length,
    lastActivityAt: lastActivity,
    createdAt,
    updatedAt: lastActivity,
    resolvedAt,
    closedAt,
    duplicateOfTicketId: null as string | null,
    reopenCount: s.reopened ? 1 : 0,
    statsKey: key,
  };
  return { ref, doc, events, notes, delta, key };
}

// ---------------------------------------------------------------- current tickets
const CURRENT: Spec[] = [
  // Overdue, flagged by cron already
  { shipperId: 'nile-mart', problemTypeId: 'fake_update', createdAgo: 42, status: 'new', note: 'السيستم بيقول "العميل رفض الاستلام" والعميل بيأكد إن محدش كلمه.', internalNote: 'كلمت مشرف الفرع، هيراجع تسجيل المكالمات.' },
  { shipperId: 'delta-electronics', problemTypeId: 'urgent_delivery', createdAgo: 25, status: 'new', note: 'شحنة لابتوب لازم توصل النهارده قبل 6 مساءً، العميل مسافر.', images: true },
  // Overdue, not flagged yet: the open staff tab will trigger the breach live
  { shipperId: 'cairo-fashion', problemTypeId: 'courier_attitude', createdAgo: 11, status: 'new', freshBreach: true, note: 'المندوب اتكلم بأسلوب غير لائق مع العميلة ورفض يستنى دقيقتين.' },
  // Inside SLA
  { shipperId: 'alex-home', problemTypeId: 'address_change', createdAgo: 4, status: 'new', note: 'العميل غير العنوان لـ سموحة بدل ميامي، الرقم زي ما هو.' },
  { shipperId: 'nile-mart', problemTypeId: 'return_wrong_cod', createdAgo: 8, status: 'new', extra: { amount: 1850 }, note: 'اتسلم للعميل منتج غلط واتحصل الفلوس. محتاجين نرجع الشحنة ونعكس التحصيل.' },
  // Waiting on us after a shipper follow-up
  { shipperId: 'cairo-fashion', problemTypeId: 'compensation', createdAgo: 60 * 26, status: 'waiting_us', replyAfter: 7, replyText: 'تم فتح طلب التعويض، محتاجين صورة الفاتورة.', followUpAgo: 6, followUpText: 'تم رفع الفاتورة، ياريت تأكيد الموعد.', extra: { amount: 2400, reason: 'تلف أثناء النقل' }, images: true, internalNote: 'القيمة أكبر من 2000 → يحتاج موافقة المشرف.' },
  { shipperId: 'delta-electronics', problemTypeId: 'fake_update', createdAgo: 60 * 5, status: 'waiting_us', replyAfter: 6, replyText: 'تم التصعيد للفرع.', followUpAgo: 14, followUpText: 'لسه نفس الحالة على التتبع.', replyBy: 'demo-kaccount-1' },
  // Waiting on shipper
  { shipperId: 'nile-mart', problemTypeId: 'address_change', createdAgo: 60 * 3, status: 'waiting_shipper', replyAfter: 4, replyText: 'من فضلك ابعت رقم موبايل بديل للعميل لأن الرقم الحالي مقفول.', reminderIn: -20 },
  { shipperId: 'alex-home', problemTypeId: 'courier_attitude', createdAgo: 60 * 20, status: 'waiting_shipper', replyAfter: 9, replyText: 'تم التحقيق مع المندوب وتم إيقافه. هل تحبوا نعيد التوصيل بمندوب آخر؟', reminderIn: 60 * 18, replyBy: 'demo-kaccount-1' },
  { shipperId: 'cairo-fashion', problemTypeId: 'return_wrong_cod', createdAgo: 60 * 30, status: 'waiting_shipper', replyAfter: 14, replyText: 'محتاجين صورة بوليصة الإرجاع علشان نعكس الـ COD.', extra: { amount: 960 }, reminderIn: 90 },
  // Resolved (awaiting shipper confirmation)
  { shipperId: 'nile-mart', problemTypeId: 'fake_update', createdAgo: 60 * 28, status: 'resolved', replyAfter: 5, replyText: 'تم تصحيح الحالة وإعادة جدولة التوصيل لبكرة.', resolvedAfter: 60 * 4 },
  { shipperId: 'delta-electronics', problemTypeId: 'compensation', createdAgo: 60 * 50, status: 'resolved', replyAfter: 8, replyText: 'تمت الموافقة على التعويض وهيتضاف للفاتورة القادمة.', resolvedAfter: 60 * 30, extra: { amount: 3100 } },
  // Reopened by shipper, waiting on us
  { shipperId: 'alex-home', problemTypeId: 'urgent_delivery', createdAgo: 60 * 7, status: 'waiting_us', replyAfter: 3, replyText: 'تم التنسيق مع الفرع، التوصيل خلال ساعتين.', resolvedAfter: 60 * 2, reopened: true },
  // Closed
  { shipperId: 'cairo-fashion', problemTypeId: 'address_change', createdAgo: 60 * 72, status: 'closed', replyAfter: 6, replyText: 'تم تعديل العنوان.', resolvedAfter: 45, closedAfter: 60 * 5 },
  { shipperId: 'nile-mart', problemTypeId: 'courier_attitude', createdAgo: 60 * 96, status: 'closed', replyAfter: 18, replyText: 'تم إنذار المندوب وتغيير خط السير.', resolvedAfter: 60 * 20, closedAfter: 60 * 22 },
  { shipperId: 'delta-electronics', problemTypeId: 'return_wrong_cod', createdAgo: 60 * 120, status: 'closed', replyAfter: 9, replyText: 'تم إرجاع الشحنة وعكس التحصيل.', resolvedAfter: 60 * 40, closedAfter: 60 * 41, extra: { amount: 1250 } },
];

// ---------------------------------------------------------------- history (last 30 days)
function history(): Spec[] {
  const out: Spec[] = [];
  const notes: Record<string, string[]> = {
    fake_update: ['الحالة اتغيرت لـ "تم المحاولة" من غير اتصال.', 'تحديث "العنوان غير صحيح" والعنوان سليم.'],
    courier_attitude: ['المندوب رفض يطلع الدور.', 'شكوى من أسلوب المندوب.'],
    return_wrong_cod: ['اتسلمت شحنة عميل تاني واتحصلت.', 'منتج مختلف عن الأوردر.'],
    compensation: ['الشحنة وصلت مكسورة.', 'شحنة مفقودة من 10 أيام.'],
    urgent_delivery: ['أوردر عاجل لعميل VIP.', 'لازم يوصل قبل المناسبة.'],
    address_change: ['تعديل رقم العمارة.', 'العميل نقل لعنوان جديد.'],
  };
  for (let day = 30; day >= 2; day--) {
    const n = 1 + Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      const pt = pick(['fake_update', 'fake_update', 'courier_attitude', 'return_wrong_cod', 'compensation', 'urgent_delivery', 'address_change', 'address_change']);
      const replyAfter = rand() < 0.78 ? 2 + Math.floor(rand() * 8) : 11 + Math.floor(rand() * 40);
      const createdAgo = day * 1440 - Math.floor(rand() * 600);
      // Keep every timestamp in the past.
      const resolvedAfter = Math.min(replyAfter + 30 + Math.floor(rand() * 60 * 36), createdAgo - 240);
      const closedAfter = Math.min(resolvedAfter + 60 * (2 + Math.floor(rand() * 60)), createdAgo - 10);
      out.push({
        shipperId: pick(SHIPPERS).id,
        problemTypeId: pt,
        createdAgo,
        status: 'closed',
        note: pick(notes[pt]!),
        replyAfter,
        replyText: 'تم التواصل مع الفرع وجاري الحل.',
        resolvedAfter,
        closedAfter,
        extra: pt === 'return_wrong_cod' || pt === 'compensation' ? { amount: 200 + Math.floor(rand() * 3000) } : undefined,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- write
// --accounts-only: just a supervisor, one K account and one shipper (+ the minimum setup a
// shipper needs), for testing on a real project without demo requests.
const ACCOUNTS_ONLY = process.argv.includes('--accounts-only');
const ACCOUNT_UIDS = new Set(['demo-admin', 'demo-kaccount-1', 'demo-shipper-1']);

async function upsertUsers() {
  for (const u of USERS.filter((x) => !ACCOUNTS_ONLY || ACCOUNT_UIDS.has(x.uid))) {
    try {
      await auth.updateUser(u.uid, { email: u.email, displayName: u.name, password: PASSWORD });
    } catch {
      await auth.createUser({ uid: u.uid, email: u.email, displayName: u.name, password: PASSWORD });
    }
    await auth.setCustomUserClaims(u.uid, { role: u.role, ...(u.shipperId ? { shipperId: u.shipperId } : {}) });
    await db.doc(`users/${u.uid}`).set({
      name: u.name,
      email: u.email,
      role: u.role,
      shipperId: u.shipperId,
      phone: u.phone ?? null,
      locale: 'ar',
      channelPrefs: { ...DEFAULT_CHANNEL_PREFS, whatsapp: !!u.phone },
      disabled: false,
      createdAt: ago(60 * 24 * 40),
    });
  }
}

async function reset() {
  for (const c of ['tickets', 'stats', 'notifications', 'delegations']) {
    await db.recursiveDelete(db.collection(c));
    console.log(`  cleared ${c}`);
  }
}

async function main() {
  if (PASSWORDS_ONLY) {
    // Only reset the demo accounts' passwords; no other data is touched.
    for (const u of USERS) {
      try {
        await auth.updateUser(u.uid, { password: PASSWORD });
        console.log(`  password updated: ${u.email}`);
      } catch {
        /* account not in this project */
      }
    }
    return;
  }
  if (process.argv.includes('--reset')) {
    console.log('Resetting demo collections…');
    await reset();
  }

  console.log('Users, shippers, problem types, settings…');
  await upsertUsers();
  const refBatch = db.batch();
  refBatch.set(db.doc('settings/global'), DEFAULT_SETTINGS);
  for (const s of SHIPPERS.filter((x) => !ACCOUNTS_ONLY || x.id === 'nile-mart')) refBatch.set(db.doc(`shippers/${s.id}`), { name: s.name, primaryKAccountUid: s.primaryKAccountUid, primaryKAccountName: userName(s.primaryKAccountUid), createdAt: ago(60 * 24 * 40) });
  for (const { id, ...p } of PROBLEM_TYPES) refBatch.set(db.doc(`problemTypes/${id}`), p);
  if (ACCOUNTS_ONLY) {
    await refBatch.commit();
    console.log('Done (accounts only). Sign in with SEED_PASSWORD:');
    for (const u of USERS.filter((x) => ACCOUNT_UIDS.has(x.uid))) console.log(`  ${u.role.padEnd(8)} ${u.email}`);
    return;
  }
  // Yasmine (K2) is away: Ahmed (K1) covers her shippers for 3 days.
  refBatch.set(db.doc('delegations/demo-cover'), {
    fromUid: 'demo-kaccount-2',
    toUid: 'demo-kaccount-1',
    startAt: ago(60 * 20),
    endAt: new Date(NOW.getTime() + 2 * 1440 * MIN),
    createdAt: ago(60 * 20),
    createdByUid: 'demo-kaccount-2',
  });
  await refBatch.commit();

  console.log('Tickets…');
  const built = [...history().map((s) => build(s)), ...CURRENT.map((s) => build(s))];
  // One "create anyway" duplicate: same waybill as the first open ticket.
  const firstOpen = built.find((b) => b.doc.status === 'waiting_us')!;
  const dup = build({ shipperId: firstOpen.doc.shipperId as string, problemTypeId: 'compensation', createdAgo: 3, status: 'new', note: 'نفس البوليصة، العميل اتصل تاني.', extra: { amount: 2400 } });
  dup.doc.waybill = firstOpen.doc.waybill;
  dup.doc.duplicateOfTicketId = firstOpen.ref.id;
  built.push(dup);

  const stats = new Map<string, StatsDelta>();
  let writer = db.batch();
  let ops = 0;
  const flush = async () => {
    if (ops) await writer.commit();
    writer = db.batch();
    ops = 0;
  };
  for (const b of built) {
    writer.set(b.ref, b.doc);
    ops++;
    for (const e of b.events) {
      writer.set(b.ref.collection('events').doc(), e);
      ops++;
    }
    for (const n of b.notes) {
      writer.set(b.ref.collection('internalNotes').doc(), n);
      ops++;
    }
    stats.set(b.key, mergeDeltas(stats.get(b.key) ?? {}, b.delta));
    if (ops > 400) await flush();
  }
  await flush();

  console.log('Stats…');
  for (const [key, delta] of stats) {
    const sep = key.indexOf('_');
    writer.set(db.doc(`stats/${key}`), { date: key.slice(0, sep), shipperId: key.slice(sep + 1), ...deltaToUpdate(delta, (n) => n) });
    if (++ops > 400) await flush();
  }
  await flush();

  console.log('Notifications…');
  const open = built.filter((b) => ['new', 'waiting_us'].includes(b.doc.status as string)).slice(-4);
  for (const b of open) {
    await db.collection('notifications').add({
      toUid: 'demo-kaccount-1',
      type: b.doc.breachNotified ? 'sla_breached' : 'ticket_created',
      ticketId: b.ref.id,
      params: { waybill: b.doc.waybill as string, shipper: SHIPPERS.find((s) => s.id === b.doc.shipperId)!.name, problem_ar: PT[b.doc.problemTypeId as string]!.nameAr, problem_en: PT[b.doc.problemTypeId as string]!.nameEn },
      read: false,
      createdAt: b.doc.createdAt,
    });
  }
  const shipperReply = built.find((b) => b.doc.shipperId === 'nile-mart' && b.doc.status === 'waiting_shipper');
  if (shipperReply) {
    await db.collection('notifications').add({
      toUid: 'demo-shipper-1',
      type: 'staff_reply',
      ticketId: shipperReply.ref.id,
      params: { waybill: shipperReply.doc.waybill as string, preview: shipperReply.doc.lastReplyPreview as string },
      read: false,
      createdAt: shipperReply.doc.lastReplyAt,
    });
  }
  await db.collection('notifications').add({
    toUid: 'demo-kaccount-1',
    type: 'delegate_assigned',
    ticketId: null,
    params: { fromName: userName('demo-kaccount-2'), until: dateKey(new Date(NOW.getTime() + 2 * 1440 * MIN)) },
    read: false,
    createdAt: ago(60 * 20),
  });

  console.log(`Done: ${built.length} tickets (${CURRENT.length + 1} current, ${built.length - CURRENT.length - 1} history), ${stats.size} stats docs.`);
  console.log('Demo users:', USERS.map((u) => `${u.role}:${u.email}`).join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
