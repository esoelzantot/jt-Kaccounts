import { isAgentAvailable, type AgentLike } from './customers';

export interface DelegationLike {
  id: string;
  fromUid: string;
  toUid: string;
  startAt: Date;
  endAt: Date;
  createdAt: Date;
}

export interface ShipperLike {
  id: string;
  primaryKAccountUid: string;
  /** Sub (backup) agent: takes the customer's requests while the main agent is unavailable. */
  backupKAccountUid?: string | null;
}

export interface EffectiveAssignee {
  /** Who should act on the shipper's requests right now. */
  uid: string | null;
  /** Set when `uid` is covering for the primary K account (a delegate, or the sub agent). */
  onBehalfOfUid: string | null;
  delegationId: string | null;
}

export function isDelegationActive(d: DelegationLike, now: Date): boolean {
  return d.startAt.getTime() <= now.getTime() && now.getTime() < d.endAt.getTime();
}

/** Most recently created active delegation away from `uid`, if any. */
export function activeDelegationFrom(uid: string, delegations: readonly DelegationLike[], now: Date): DelegationLike | null {
  const active = delegations
    .filter((d) => d.fromUid === uid && d.toUid !== uid && isDelegationActive(d, now))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return active[0] ?? null;
}

/** Who handles `primaryUid`'s work now: the primary, or their winning active delegate. */
function viaDelegation(primaryUid: string, delegations: readonly DelegationLike[], now: Date): EffectiveAssignee {
  const d = activeDelegationFrom(primaryUid, delegations, now);
  if (!d) return { uid: primaryUid, onBehalfOfUid: null, delegationId: null };
  return { uid: d.toUid, onBehalfOfUid: primaryUid, delegationId: d.id };
}

/**
 * Sub agent stands in when the main agent is unavailable (missing, disabled, not staff) and the sub is
 * available. Needs `agents`; without it (or without a sub agent) routing is main + delegations as before.
 */
function backupStandsIn(shipper: ShipperLike, agents?: ReadonlyMap<string, AgentLike>): string | null {
  const backup = shipper.backupKAccountUid;
  if (!agents || !backup || backup === shipper.primaryKAccountUid) return null;
  if (isAgentAvailable(agents.get(shipper.primaryKAccountUid))) return null;
  return isAgentAvailable(agents.get(backup)) ? backup : null;
}

/**
 * Who should act on a shipper's requests right now:
 * 1. main agent available -> main, or the main's active delegate (coverage);
 * 2. main unavailable and sub agent available -> sub (or the sub's active delegate), on behalf of the main;
 * 3. otherwise -> main + delegations, unchanged from before (the admin sees a warning in Customers).
 */
export function getEffectiveAssignee(
  shipper: ShipperLike | null | undefined,
  delegations: readonly DelegationLike[],
  now: Date,
  agents?: ReadonlyMap<string, AgentLike>,
): EffectiveAssignee {
  if (!shipper || !shipper.primaryKAccountUid) return { uid: null, onBehalfOfUid: null, delegationId: null };
  const primary = shipper.primaryKAccountUid;
  const backup = backupStandsIn(shipper, agents);
  if (!backup) return viaDelegation(primary, delegations, now);
  const r = viaDelegation(backup, delegations, now);
  return { uid: r.uid, onBehalfOfUid: primary, delegationId: r.delegationId };
}

/** UIDs whose shippers `uid` currently handles: themself plus anyone actively delegating to them. */
export function handledPrimaryUids(uid: string, delegations: readonly DelegationLike[], now: Date): string[] {
  const out = new Set<string>([uid]);
  for (const d of delegations) {
    if (d.toUid === uid && isDelegationActive(d, now)) {
      // Only count it when it is the winning delegation for that primary.
      const winner = activeDelegationFrom(d.fromUid, delegations, now);
      if (winner?.id === d.id) out.add(d.fromUid);
    }
  }
  return [...out];
}

export function shippersHandledBy(
  uid: string,
  shippers: readonly ShipperLike[],
  delegations: readonly DelegationLike[],
  now: Date,
  agents?: ReadonlyMap<string, AgentLike>,
): string[] {
  const handled = new Set(handledPrimaryUids(uid, delegations, now));
  // A customer belongs to whoever its routing agent is: the sub agent when it stands in, else the main.
  return shippers.filter((s) => handled.has(backupStandsIn(s, agents) ?? s.primaryKAccountUid)).map((s) => s.id);
}
