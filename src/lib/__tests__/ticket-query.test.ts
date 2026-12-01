import { describe, expect, it } from 'vitest';
import { buildQueryPlan, EMPTY_FILTERS } from '../ticket-query';

const staff = { role: 'kaccount' as const, shipperId: null, myShipperIds: ['s1', 's2'], myShippersOnly: true };

describe('buildQueryPlan', () => {
  it('scopes shippers to their own id', () => {
    const p = buildQueryPlan('mine', EMPTY_FILTERS, { role: 'shipper', shipperId: 'sx', myShipperIds: null, myShippersOnly: false });
    expect(p.shipperChunks).toEqual([['sx']]);
    expect(p.statuses).toEqual(['waiting_shipper']);
  });

  it('uses "my shippers" for staff and chunks within 30 disjunctions', () => {
    const many = Array.from({ length: 40 }, (_, i) => `s${i}`);
    const p = buildQueryPlan('mine', EMPTY_FILTERS, { ...staff, myShipperIds: many });
    expect(p.statuses).toEqual(['new', 'waiting_us']);
    expect(p.shipperChunks.map((c) => c?.length)).toEqual([15, 15, 10]);
  });

  it('is empty when the status filter contradicts the tab', () => {
    expect(buildQueryPlan('resolved', { ...EMPTY_FILTERS, status: 'new' }, staff).empty).toBe(true);
  });

  it('orders the overdue tab by reply deadline', () => {
    const p = buildQueryPlan('overdue', { ...EMPTY_FILTERS, from: '2026-11-01' }, staff);
    expect(p.orderField).toBe('replyDueAt');
    expect(p.createdFrom).toBeNull();
  });

  it('switches to waybill prefix search', () => {
    const p = buildQueryPlan('resolved', { ...EMPTY_FILTERS, waybill: ' jt500 ' }, { ...staff, myShippersOnly: false });
    expect(p.waybillPrefix).toBe('JT500');
    expect(p.statuses).toBeNull();
    expect(p.shipperChunks).toEqual([null]);
  });
});
