/**
 * Stage availability — which stage types can run against a subnet, and which
 * are beta. Backed by the `tools.stage_availability` WebSocket action, which
 * runs the same guards the backend uses to skip stages at runtime.
 *
 * Results are cached per subnet. The beta flag doesn't depend on the subnet,
 * so the last value seen for each stage type is also kept (and persisted) so
 * badges can render before any subnet has been checked.
 *
 * Failure policy: if the call fails, or hasn't returned yet, callers get
 * `null` and should treat every stage as available rather than block the user.
 */

import { create } from 'zustand';
import { getWebSocketService } from '../services/websocket';
import type { StageAvailability, StageType } from '../types';

export type StageAvailabilityMap = Partial<Record<StageType, StageAvailability>>;

const BETA_STORAGE_KEY = 'lanscape_stage_beta';

function loadBetaCache(): Partial<Record<StageType, boolean>> {
  try {
    const raw = localStorage.getItem(BETA_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Partial<Record<StageType, boolean>>;
  } catch { /* noop */ }
  return {};
}

function saveBetaCache(beta: Partial<Record<StageType, boolean>>): void {
  try { localStorage.setItem(BETA_STORAGE_KEY, JSON.stringify(beta)); } catch { /* noop */ }
}

interface StageAvailabilityState {
  /** Availability keyed by (trimmed) subnet string. */
  bySubnet: Record<string, StageAvailabilityMap>;
  /** Last-known beta flag per stage type, independent of subnet. */
  betaByType: Partial<Record<StageType, boolean>>;
  /** Fetch (or refresh) availability for a subnet. Never throws. */
  fetchAvailability: (subnet: string) => Promise<void>;
}

/** Subnets with a request in flight — avoids duplicate concurrent calls. */
const inFlight = new Set<string>();

export const useStageAvailabilityStore = create<StageAvailabilityState>((set, get) => ({
  bySubnet: {},
  betaByType: loadBetaCache(),

  fetchAvailability: async (rawSubnet) => {
    const subnet = rawSubnet.trim();
    if (!subnet || inFlight.has(subnet)) return;
    const ws = getWebSocketService();
    if (!ws) return;

    inFlight.add(subnet);
    try {
      const res = await ws.getStageAvailability(subnet);
      const data = res.data as { stages?: StageAvailability[]; error?: string } | undefined;
      if (!res.success || !data || data.error || !Array.isArray(data.stages)) {
        // Older backend (unknown action), bad subnet, or server error. Drop any
        // cached entry so callers fall back to "everything enabled".
        if (get().bySubnet[subnet]) {
          const { [subnet]: _drop, ...rest } = get().bySubnet;
          set({ bySubnet: rest });
        }
        return;
      }

      const map: StageAvailabilityMap = {};
      const beta = { ...get().betaByType };
      for (const entry of data.stages) {
        map[entry.stage_type] = entry;
        beta[entry.stage_type] = !!entry.beta;
      }
      saveBetaCache(beta);
      set((state) => ({
        bySubnet: { ...state.bySubnet, [subnet]: map },
        betaByType: beta,
      }));
    } catch {
      // Disconnected / timed out — leave the cache as-is.
    } finally {
      inFlight.delete(subnet);
    }
  },
}));
