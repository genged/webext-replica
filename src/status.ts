/**
 * Behavior status, generated from SPEC.md by tools/gen-status.ts.
 *   verified    — a recording from a named Chrome version backs it
 *   unverified       — implemented from docs or assumption, not yet verified
 *   unsupported — not implemented
 */
import { behaviors, chromeVersion } from './generated/status.js';

export type BehaviorStatus = 'verified' | 'unverified' | 'unsupported';

export interface BehaviorInfo {
  status: BehaviorStatus;
  cases: string[];
}

export function statusOf(behavior: string): BehaviorStatus | undefined {
  return (behaviors as unknown as Record<string, BehaviorInfo>)[behavior]?.status;
}

export function allBehaviors(): Record<string, BehaviorInfo> {
  return behaviors as unknown as Record<string, BehaviorInfo>;
}

export { chromeVersion };
