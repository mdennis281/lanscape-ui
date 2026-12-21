/**
 * Small, shared stage annotations: the "Beta" pill and the
 * "won't run on this subnet" warning icon.
 */

import { useStageBeta } from './useStageAvailability';
import type { StageType } from '../../types';

/** Quiet "Beta" pill — renders nothing unless the backend flags the stage as beta. */
export function StageBetaBadge({ type, className }: { type: StageType; className?: string }) {
  const beta = useStageBeta(type);
  if (!beta) return null;
  return (
    <span
      className={`stage-beta-badge${className ? ` ${className}` : ''}`}
      data-tooltip-id="tooltip"
      data-tooltip-content="Beta — this stage is new and may change"
    >
      Beta
    </span>
  );
}

/** Warning icon whose tooltip explains why the stage won't run. */
export function StageUnavailableIcon({ reason, className }: { reason: string; className?: string }) {
  return (
    <i
      className={`fa-solid fa-triangle-exclamation stage-unavailable-icon${className ? ` ${className}` : ''}`}
      data-tooltip-id="tooltip"
      data-tooltip-content={`Will be skipped: ${reason}`}
      aria-label={`Will be skipped: ${reason}`}
      role="img"
    />
  );
}
