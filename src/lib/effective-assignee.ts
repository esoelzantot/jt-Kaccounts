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
}

export interface EffectiveAssignee {
  /** Who should act on the shipper's requests right now. */
  uid: string | null;
  /** Set when `uid` is covering for the primary K account. */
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

export function getEffectiveAssignee(
  shipper: ShipperLike | null | undefined,
  delegations: readonly DelegationLike[],
  now: Date,
): EffectiveAssignee {
  if (!shipper || !shipper.primaryKAccountUid) return { uid: null, onBehalfOfUid: null, delegationId: null };
  const primary = shipper.primaryKAccountUid;
  const d = activeDelegationFrom(primary, delegations, now);
  if (!d) return { uid: primary, onBehalfOfUid: null, delegationId: null };
  return { uid: d.toUid, onBehalfOfUid: primary, delegationId: d.id };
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
): string[] {
  const primaries = new Set(handledPrimaryUids(uid, delegations, now));
  return shippers.filter((s) => primaries.has(s.primaryKAccountUid)).map((s) => s.id);
}
