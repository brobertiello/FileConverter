import type { LegalGate } from '../core/types';

/**
 * Single switchboard for patent-murky capabilities (handoff §8). Not a licensing matter: the
 * code is free software either way. Flip a gate to `false` and every handler declaring that
 * gate disappears from the UI and from planning, with no handler changes.
 *
 * Not legal advice. Brandon owns the final call on these defaults.
 */
export const LEGAL_GATES: Readonly<Record<LegalGate, boolean>> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': false, // no encoder planned for v1; the gate exists from day one regardless
};

export function isGateOpen(gate: LegalGate | undefined, gates = LEGAL_GATES): boolean {
  return gate === undefined || gates[gate] === true;
}
