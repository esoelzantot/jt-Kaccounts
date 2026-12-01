// Generates firestore.indexes.json. Run: node scripts/build-indexes.mjs
// Kept as a script because the table supports several filter combinations.
import { writeFileSync } from 'node:fs';

const idx = (collectionGroup, fields, queryScope = 'COLLECTION') => ({
  collectionGroup,
  queryScope,
  fields: fields.map(([fieldPath, order = 'ASCENDING']) => ({ fieldPath, order })),
});

const subsets = (items) =>
  items.reduce((acc, item) => acc.concat(acc.map((s) => [...s, item])), [[]]).filter((s) => s.length > 0);

const indexes = [];
const tableEq = ['shipperId', 'status', 'problemTypeId'];

// Requests table, ordered by date (both directions), any mix of equality filters.
for (const eq of subsets(tableEq)) {
  for (const order of ['DESCENDING', 'ASCENDING']) {
    indexes.push(idx('tickets', [...eq.map((f) => [f]), ['createdAt', order]]));
  }
}
// Overdue tab: status in [...] + replyDueAt < now, ordered by replyDueAt.
for (const eq of [['status'], ['shipperId', 'status'], ['status', 'problemTypeId'], ['shipperId', 'status', 'problemTypeId']]) {
  indexes.push(idx('tickets', [...eq.map((f) => [f]), ['replyDueAt']]));
}
// Waybill prefix search scoped to a shipper.
indexes.push(idx('tickets', [['shipperId'], ['waybill']]));
// Duplicate check.
indexes.push(idx('tickets', [['shipperId'], ['waybill'], ['status']]));
// Cron: SLA breach, 70% warning, reminders, auto-close.
indexes.push(idx('tickets', [['breachNotified'], ['status'], ['replyDueAt']]));
indexes.push(idx('tickets', [['warnNotified'], ['status'], ['replyWarnAt']]));
indexes.push(idx('tickets', [['reminderNotified'], ['reminderAt']]));
indexes.push(idx('tickets', [['status'], ['resolvedAt']]));
// Timeline for shippers.
indexes.push(idx('events', [['shipperId'], ['createdAt']]));
// Notifications bell.
indexes.push(idx('notifications', [['toUid'], ['createdAt', 'DESCENDING']]));
indexes.push(idx('notifications', [['toUid'], ['read']]));
// Reports.
indexes.push(idx('stats', [['shipperId'], ['date']]));
// Delegations.
indexes.push(idx('delegations', [['toUid'], ['endAt']]));
indexes.push(idx('delegations', [['fromUid'], ['endAt']]));

writeFileSync(
  new URL('../firestore.indexes.json', import.meta.url),
  JSON.stringify({ indexes, fieldOverrides: [] }, null, 2) + '\n',
);
console.log(`Wrote ${indexes.length} composite indexes.`);
