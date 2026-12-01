import { describe, expect, it } from 'vitest';
import { parseBulk, safeRegex, splitWaybills } from '../bulk-parse';
import { findOpenDuplicates } from '../duplicates';
import { getEffectiveAssignee, shippersHandledBy } from '../effective-assignee';
import { canTransition, statusAfterReply } from '../permissions';
import { aggregateStats, deltaForCreate, deltaForStatusChange, deltaToUpdate, mergeDeltas } from '../stats';
import { planTransition } from '../transitions';
import { validateExtraFields } from '../problem-fields';

describe('bulk parse', () => {
  it('splits on mixed separators, trims and uppercases', () => {
    expect(splitWaybills(' jt5001234567, JEG000587696708\tJT5001234568\n\nJT5001234569 ، jt1 ')).toEqual([
      'JT5001234567',
      'JEG000587696708',
      'JT5001234568',
      'JT5001234569',
      'JT1',
    ]);
  });

  it('dedupes, flags format and limits', () => {
    const re = safeRegex('^(JT\\d{10}|JEG\\d{12})$');
    const r = parseBulk('JT5001234567\nJT5001234567\nBAD1\nJEG000587696708', re, 2);
    expect(r.rows.map((x) => [x.waybill, x.formatOk, x.occurrences])).toEqual([
      ['JT5001234567', true, 2],
      ['BAD1', false, 1],
    ]);
    expect(r.repeated).toEqual(['JT5001234567']);
    expect(r.overLimit).toBe(true);
    expect(r.dropped).toEqual(['JEG000587696708']);
  });

  it('treats an invalid regex as "no validation"', () => {
    expect(safeRegex('([')).toBeNull();
  });
});

describe('duplicates', () => {
  const base = { shipperId: 's1', createdAt: new Date('2026-11-01') };
  it('matches open tickets of the same shipper only', () => {
    const res = findOpenDuplicates(['jt1'], 's1', [
      { ...base, id: 'a', waybill: 'JT1', status: 'waiting_us' },
      { ...base, id: 'b', waybill: 'JT1', status: 'resolved' },
      { ...base, id: 'c', waybill: 'JT1', status: 'new', shipperId: 's2' },
    ]);
    expect(res.map((r) => r.ticketId)).toEqual(['a']);
  });
});

describe('effective assignee', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const dl = (id: string, fromUid: string, toUid: string, start: string, end: string, created = start) => ({
    id,
    fromUid,
    toUid,
    startAt: new Date(start),
    endAt: new Date(end),
    createdAt: new Date(created),
  });
  const shipper = { id: 's1', primaryKAccountUid: 'k1' };

  it('returns the primary without delegations', () => {
    expect(getEffectiveAssignee(shipper, [], now)).toEqual({ uid: 'k1', onBehalfOfUid: null, delegationId: null });
  });
  it('routes to an active delegate', () => {
    const r = getEffectiveAssignee(shipper, [dl('d1', 'k1', 'k2', '2026-11-30', '2026-12-05')], now);
    expect(r).toEqual({ uid: 'k2', onBehalfOfUid: 'k1', delegationId: 'd1' });
  });
  it('ignores expired and future delegations', () => {
    const r = getEffectiveAssignee(
      shipper,
      [dl('d1', 'k1', 'k2', '2026-11-01', '2026-11-05'), dl('d2', 'k1', 'k3', '2026-12-02', '2026-12-05')],
      now,
    );
    expect(r.uid).toBe('k1');
  });
  it('includes delegated shippers in "my shippers"', () => {
    const shippers = [shipper, { id: 's2', primaryKAccountUid: 'k2' }, { id: 's3', primaryKAccountUid: 'k3' }];
    const ids = shippersHandledBy('k2', shippers, [dl('d1', 'k1', 'k2', '2026-11-30', '2026-12-05')], now);
    expect(ids.sort()).toEqual(['s1', 's2']);
  });
});

describe('permissions', () => {
  it('lets shippers only confirm or reopen resolved requests', () => {
    expect(canTransition('shipper', 'resolved', 'closed')).toBe(true);
    expect(canTransition('shipper', 'resolved', 'waiting_us')).toBe(true);
    expect(canTransition('shipper', 'waiting_us', 'resolved')).toBe(false);
  });
  it('moves the turn on replies', () => {
    expect(statusAfterReply('kaccount', 'waiting_us')).toBe('waiting_shipper');
    expect(statusAfterReply('kaccount', 'waiting_us', 'resolved')).toBe('resolved');
    expect(statusAfterReply('shipper', 'waiting_shipper')).toBe('waiting_us');
  });
});

describe('transitions', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const clock = (n: Date) => ({
    replyClockStartAt: n,
    replyDueAt: new Date(n.getTime() + 600_000),
    replyWarnAt: new Date(n.getTime() + 420_000),
  });
  const ticket = {
    status: 'waiting_us' as const,
    createdAt: new Date('2026-12-01T09:55:00Z'),
    replyClockStartAt: new Date('2026-12-01T09:55:00Z'),
    replyDueAt: new Date('2026-12-01T10:05:00Z'),
    firstRespondedAt: null,
    reopenCount: 0,
  };

  it('stops the clock and records first response on staff reply', () => {
    const p = planTransition(ticket, 'waiting_shipper', now, clock, { staffResponded: true });
    expect(p.patch.replyDueAt).toBeNull();
    expect(p.patch.firstRespondedAt).toEqual(now);
    expect(p.delta.firstResponseCount).toBe(1);
    expect(p.delta.withinReplySla).toBe(1);
    expect(p.delta.firstResponseTotalMs).toBe(300_000);
    expect(p.delta.byStatus).toEqual({ waiting_us: -1, waiting_shipper: 1 });
  });

  it('restarts the clock and counts a reopen', () => {
    const p = planTransition({ ...ticket, status: 'resolved', replyDueAt: null }, 'waiting_us', now, clock);
    expect(p.reopened).toBe(true);
    expect(p.patch.replyDueAt?.toISOString()).toBe('2026-12-01T10:10:00.000Z');
    expect(p.patch.breachNotified).toBe(false);
    expect(p.patch.reopenCount).toBe(1);
    expect(p.delta.reopened).toBe(1);
  });

  it('keeps a running deadline on shipper follow-up', () => {
    const p = planTransition(ticket, 'waiting_us', now, clock);
    expect(p.statusChanged).toBe(false);
    expect(p.patch.replyDueAt).toBeUndefined();
  });
});

describe('stats', () => {
  it('merges and flattens increments', () => {
    const d = mergeDeltas(deltaForCreate({ problemTypeId: 'fake', isUrgent: true }), deltaForStatusChange('new', 'waiting_shipper'));
    expect(d.byStatus).toEqual({ new: 0, waiting_shipper: 1 });
    const upd = deltaToUpdate(d, (n) => `+${n}`);
    expect(upd).toEqual({ total: '+1', urgent: '+1', byProblemType: { fake: '+1' }, byStatus: { waiting_shipper: '+1' } });
  });

  it('aggregates report docs', () => {
    const r = aggregateStats(
      [
        { date: '2026-11-01', shipperId: 's1', total: 3, byProblemType: { a: 2, b: 1 }, byStatus: { resolved: 3 }, firstResponseCount: 2, firstResponseTotalMs: 600_000, withinReplySla: 1 },
        { date: '2026-11-02', shipperId: 's2', total: 1, byProblemType: { a: 1 }, byStatus: { new: 1 }, repliesByStaff: { k1: 4 } },
      ],
      { s1: 'k1', s2: 'k2' },
    );
    expect(r.totals.total).toBe(4);
    expect(r.avgFirstResponseMs).toBe(300_000);
    expect(r.withinSlaPct).toBe(50);
    expect(r.topProblems[0]).toEqual({ problemTypeId: 'a', count: 3 });
    expect(r.byKAccount.find((k) => k.uid === 'k1')).toEqual({ uid: 'k1', total: 3, open: 0, replies: 4 });
    expect(r.byKAccount.find((k) => k.uid === 'k2')?.open).toBe(1);
  });
});

describe('extra fields', () => {
  const fields = [{ key: 'amount', labelAr: 'المبلغ', labelEn: 'Amount', type: 'number' as const, required: true }];
  it('requires and parses numbers', () => {
    expect(validateExtraFields(fields, {})).toEqual({ ok: false, errors: [{ key: 'amount', code: 'required' }] });
    expect(validateExtraFields(fields, { amount: '1,250' })).toEqual({ ok: true, values: { amount: 1250 } });
  });
});
