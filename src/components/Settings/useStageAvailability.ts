/**
 * Hooks over the stage-availability store (`tools.stage_availability`).
 *
 * `useStageAvailability(subnet)` refreshes the subnet's availability on a
 * 300 ms debounce (same cadence as the header's subnet test) and returns the
 * cached result, or `null` while loading / when the backend can't say. A null
 * result means "treat every stage as available" — never block on it.
 */

import { useEffect } from 'react';
import { useConnectionStore, useStageAvailabilityStore } from '../../store';
import type { StageAvailabilityMap } from '../../store';
import type { StageAvailability, StageType } from '../../types';

const DEBOUNCE_MS = 300;

export function useStageAvailability(subnet: string | undefined | null): StageAvailabilityMap | null {
  const key = (subnet ?? '').trim();
  const connected = useConnectionStore((s) => s.connectionStatus === 'connected');
  const fetchAvailability = useStageAvailabilityStore((s) => s.fetchAvailability);
  const result = useStageAvailabilityStore((s) => (key ? s.bySubnet[key] : undefined));

  useEffect(() => {
    if (!key || !connected) return;
    const timer = setTimeout(() => { void fetchAvailability(key); }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [key, connected, fetchAvailability]);

  return result ?? null;
}

/**
 * The entry for one stage type, but only when it is known to be unavailable.
 * Unknown / available → undefined, so callers can simply `if (blocked)`.
 */
export function unavailableEntry(
  map: StageAvailabilityMap | null,
  type: StageType,
): StageAvailability | undefined {
  const entry = map?.[type];
  return entry && !entry.available ? entry : undefined;
}

/** Human-readable reason, with a fallback for a null `reason`. */
export function unavailableReason(entry: StageAvailability): string {
  return entry.reason || 'Not available for this subnet';
}

/** Reason a stage type can't run, or undefined if it can (or we don't know). */
export function blockedReasonFor(
  map: StageAvailabilityMap | null,
  type: StageType | undefined,
): string | undefined {
  if (!type) return undefined;
  const blocked = unavailableEntry(map, type);
  return blocked ? unavailableReason(blocked) : undefined;
}

/** Last-known beta flag for a stage type (subnet-independent). */
export function useStageBeta(type: StageType): boolean {
  return useStageAvailabilityStore((s) => !!s.betaByType[type]);
}
