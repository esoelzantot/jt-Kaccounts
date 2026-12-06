/**
 * Pure helpers for the admin Customers / Agents tabs (shared by client and server).
 * "Customer" = a doc in `shippers`; "agent" = a staff user (K account, or an admin) assigned to it.
 */
import type { Role } from '@/types';

export interface AgentLike {
  uid: string;
  role: Role;
  disabled?: boolean;
}

export interface CustomerLike {
  primaryKAccountUid: string;
  backupKAccountUid?: string | null;
  active?: boolean;
}

/** An agent can take customers when the account exists, is staff, and is not disabled. */
export function isAgentAvailable(agent: AgentLike | undefined | null): boolean {
  return !!agent && !agent.disabled && (agent.role === 'kaccount' || agent.role === 'admin');
}

export interface EffectiveAgent {
  /** Who handles the customer now: the main agent, else the sub agent, else nobody. */
  uid: string | null;
  /** True when the sub agent stands in because the main one is unavailable ("بديل"). */
  viaBackup: boolean;
  /** Main agent is not set, deleted, disabled or no longer staff. */
  mainUnavailable: boolean;
}

/** Main agent when available; otherwise the sub agent when available; otherwise none. */
export function effectiveAgent(customer: CustomerLike, agents: ReadonlyMap<string, AgentLike>): EffectiveAgent {
  const mainOk = !!customer.primaryKAccountUid && isAgentAvailable(agents.get(customer.primaryKAccountUid));
  if (mainOk) return { uid: customer.primaryKAccountUid, viaBackup: false, mainUnavailable: false };
  const backup = customer.backupKAccountUid ?? null;
  if (backup && isAgentAvailable(agents.get(backup))) return { uid: backup, viaBackup: true, mainUnavailable: true };
  return { uid: null, viaBackup: false, mainUnavailable: true };
}

export const isCustomerActive = (c: { active?: boolean }): boolean => c.active !== false;

/** How many customers list `uid` as main / sub agent. */
export function agentLoad(uid: string, customers: readonly CustomerLike[]): { main: number; backup: number } {
  let main = 0;
  let backup = 0;
  for (const c of customers) {
    if (c.primaryKAccountUid === uid) main++;
    if (c.backupKAccountUid === uid) backup++;
  }
  return { main, backup };
}
