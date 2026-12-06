import { describe, expect, it } from 'vitest';
import { agentLoad, effectiveAgent, type AgentLike } from '../customers';
import { getEffectiveAssignee, shippersHandledBy } from '../effective-assignee';
import { canOpenPath } from '../permissions';
import { customerCodeKey, customerSchema, CUSTOMER_CODE_RE } from '../schemas';

const agents = new Map<string, AgentLike>([
  ['k1', { uid: 'k1', role: 'kaccount' }],
  ['k2', { uid: 'k2', role: 'kaccount' }],
  ['off', { uid: 'off', role: 'kaccount', disabled: true }],
  ['shipperUser', { uid: 'shipperUser', role: 'shipper' }],
]);

describe('effectiveAgent', () => {
  it('uses the main agent when available', () => {
    expect(effectiveAgent({ primaryKAccountUid: 'k1', backupKAccountUid: 'k2' }, agents)).toEqual({ uid: 'k1', viaBackup: false, mainUnavailable: false });
  });
  it('falls back to the sub agent when the main one is disabled, missing or not staff', () => {
    for (const main of ['off', 'deleted', 'shipperUser', '']) {
      expect(effectiveAgent({ primaryKAccountUid: main, backupKAccountUid: 'k2' }, agents)).toEqual({ uid: 'k2', viaBackup: true, mainUnavailable: true });
    }
  });
  it('reports no agent when neither is available', () => {
    expect(effectiveAgent({ primaryKAccountUid: 'off', backupKAccountUid: 'off' }, agents).uid).toBeNull();
    expect(effectiveAgent({ primaryKAccountUid: 'off' }, agents).uid).toBeNull();
  });
  it('counts main and sub loads', () => {
    const list = [
      { primaryKAccountUid: 'k1', backupKAccountUid: 'k2' },
      { primaryKAccountUid: 'k1' },
      { primaryKAccountUid: 'k2', backupKAccountUid: 'k1' },
    ];
    expect(agentLoad('k1', list)).toEqual({ main: 2, backup: 1 });
  });
});

describe('customer schema', () => {
  const base = { name: 'Nile Mart', code: ' NM-01 ', primaryKAccountUid: 'k1', backupKAccountUid: null, active: true };
  it('trims the code and keys it case-insensitively', () => {
    const parsed = customerSchema.parse(base);
    expect(parsed.code).toBe('NM-01');
    expect(customerCodeKey('  Nm-01 ')).toBe(customerCodeKey('NM-01'));
  });
  it('rejects the same main and sub agent, and bad codes', () => {
    expect(customerSchema.safeParse({ ...base, backupKAccountUid: 'k1' }).success).toBe(false);
    expect(CUSTOMER_CODE_RE.test('a/b')).toBe(false);
    expect(CUSTOMER_CODE_RE.test('-x')).toBe(false);
  });
});

describe('canOpenPath', () => {
  it('keeps Coverage and Reports admin only', () => {
    for (const p of ['/cover', '/reports', '/reports/x']) {
      expect(canOpenPath('kaccount', p)).toBe(false);
      expect(canOpenPath('shipper', p)).toBe(false);
      expect(canOpenPath('admin', p)).toBe(true);
    }
    expect(canOpenPath('kaccount', '/requests')).toBe(true);
    expect(canOpenPath('kaccount', '/reportsX')).toBe(true);
  });
});

describe('routing with a sub agent', () => {
  const now = new Date('2026-12-03T10:00:00Z');
  const dl = (id: string, fromUid: string, toUid: string) => ({
    id, fromUid, toUid, startAt: new Date('2026-12-01'), endAt: new Date('2026-12-05'), createdAt: new Date('2026-12-01'),
  });
  const customer = { id: 'c1', primaryKAccountUid: 'off', backupKAccountUid: 'k2' };

  it('routes to the sub agent, on behalf of the main, while the main is unavailable', () => {
    expect(getEffectiveAssignee(customer, [], now, agents)).toEqual({ uid: 'k2', onBehalfOfUid: 'off', delegationId: null });
  });
  it("follows the sub agent's own coverage", () => {
    expect(getEffectiveAssignee(customer, [dl('d1', 'k2', 'k1')], now, agents)).toEqual({ uid: 'k1', onBehalfOfUid: 'off', delegationId: 'd1' });
  });
  it('keeps the main agent (and its coverage) when it is available', () => {
    const c = { id: 'c2', primaryKAccountUid: 'k1', backupKAccountUid: 'k2' };
    expect(getEffectiveAssignee(c, [], now, agents).uid).toBe('k1');
    expect(getEffectiveAssignee(c, [dl('d2', 'k1', 'k2')], now, agents)).toEqual({ uid: 'k2', onBehalfOfUid: 'k1', delegationId: 'd2' });
  });
  it('falls back to the old behaviour when the sub agent is unavailable too, or agents are unknown', () => {
    expect(getEffectiveAssignee({ ...customer, backupKAccountUid: 'off' }, [], now, agents).uid).toBe('off');
    expect(getEffectiveAssignee(customer, [], now).uid).toBe('off');
  });
  it("puts the customer in the sub agent's inbox, not the main's", () => {
    const list = [customer, { id: 'c3', primaryKAccountUid: 'k2' }];
    expect(shippersHandledBy('k2', list, [], now, agents).sort()).toEqual(['c1', 'c3']);
    expect(shippersHandledBy('off', list, [], now, agents)).toEqual([]);
  });
});
