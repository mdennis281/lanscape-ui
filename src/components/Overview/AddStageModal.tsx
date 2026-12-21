/**
 * AddStageModal — lets users pick a stage type, configure it,
 * and append it to a running or completed scan.
 */

import { useState } from 'react';
import { Modal } from '../Modal';
import { STAGE_REGISTRY, type StageMeta } from '../Settings/stageRegistry';
import { StageConfigPanel } from '../Settings/StageConfigPanel';
import { StageBetaBadge } from '../Settings/StageBadges';
import { blockedReasonFor, useStageAvailability } from '../Settings/useStageAvailability';
import { useScanStore, useUIStore } from '../../store';
import type { StageAvailabilityMap } from '../../store';
import { getWebSocketService } from '../../services';

interface AddStageModalProps {
  isOpen: boolean;
  onClose: () => void;
  scanId?: string;
}

const discovery = STAGE_REGISTRY.filter((s) => s.category === 'discovery');
const scanning = STAGE_REGISTRY.filter((s) => s.category === 'scanning');

export function AddStageModal({ isOpen, onClose, scanId }: AddStageModalProps) {
  const portLists = useScanStore((s) => s.portLists);
  const addStage = useScanStore((s) => s.addStage);
  const [selected, setSelected] = useState<StageMeta | null>(null);
  const [config, setConfig] = useState<Record<string, unknown>>({});

  // Availability is judged against the scan being appended to (its subnet),
  // falling back to the header's subnet when there's no scan yet.
  const scanSubnet = useScanStore((s) =>
    scanId ? s.scanHistory.find((h) => h.scan_id === scanId)?.subnet : undefined,
  );
  const subnetInput = useUIStore((s) => s.subnetInput);
  const availability = useStageAvailability(isOpen ? (scanSubnet || subnetInput) : null);

  // Reset state when modal opens
  const [prevOpen, setPrevOpen] = useState(false);
  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setSelected(null);
      setConfig({});
    }
  }

  const handleSelect = (meta: StageMeta) => {
    setSelected(meta);
    setConfig({ ...meta.defaultConfig });
  };

  const handleAdd = async () => {
    if (!selected) return;
    if (scanId) {
      // Live mode: append to running/completed scan via backend, then mirror into pipelineConfig
      const ws = getWebSocketService();
      if (!ws) return;
      await ws.appendStages(scanId, [{ stage_type: selected.type, config }]);
      addStage({ stage_type: selected.type, config });
    } else {
      // Config mode: add to frontend pipeline config
      addStage({ stage_type: selected.type, config });
    }
    onClose();
  };

  const footer = selected ? (
    <>
      <button className="btn btn-secondary" onClick={() => setSelected(null)}>
        <i className="fa-solid fa-arrow-left" /> Back
      </button>
      <button className="btn btn-primary" onClick={handleAdd}>
        <i className="fa-solid fa-plus" /> Add Stage
      </button>
    </>
  ) : undefined;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Stage" size="medium" footer={footer}>
      {!selected ? (
        <StageTypeGrid onSelect={handleSelect} availability={availability} />
      ) : (
        <StageConfigPanel
          stage={{ stage_type: selected.type, config }}
          onChange={(updated) => setConfig(updated.config)}
          portLists={portLists}
        />
      )}
    </Modal>
  );
}

function StageTypeGrid({
  onSelect,
  availability,
}: {
  onSelect: (meta: StageMeta) => void;
  availability: StageAvailabilityMap | null;
}) {
  const renderOption = (meta: StageMeta) => {
    // Unavailable stages stay visible but inert, with the reason inline, so
    // users learn why rather than wondering where the option went.
    const reason = blockedReasonFor(availability, meta.type);
    const blocked = !!reason;
    return (
      <button
        key={meta.type}
        type="button"
        className={`add-stage-option${blocked ? ' add-stage-option--disabled' : ''}`}
        onClick={() => { if (!blocked) onSelect(meta); }}
        aria-disabled={blocked ? true : undefined}
        data-tooltip-id={reason ? 'tooltip' : undefined}
        data-tooltip-content={reason ? `Unavailable: ${reason}` : undefined}
      >
        <i className={`${meta.icon} add-stage-option-icon`} />
        <div className="add-stage-option-text">
          <span className="add-stage-option-label">
            {meta.label}
            <StageBetaBadge type={meta.type} className="stage-beta-badge--inline" />
          </span>
          <span className="add-stage-option-desc">{meta.description}</span>
          {reason && (
            <span className="add-stage-option-reason">
              <i className="fa-solid fa-ban" /> {reason}
            </span>
          )}
        </div>
        {!blocked && <i className="fa-solid fa-chevron-right add-stage-option-arrow" />}
      </button>
    );
  };

  return (
    <div className="add-stage-grid">
      <div className="add-stage-section">
        <div className="add-stage-section-title">
          <i className="fa-solid fa-magnifying-glass" /> Device Discovery
        </div>
        <p className="add-stage-section-desc">
          Find devices on the network using different protocols
        </p>
        <div className="add-stage-options">
          {discovery.map(renderOption)}
        </div>
      </div>

      <div className="add-stage-section">
        <div className="add-stage-section-title">
          <i className="fa-solid fa-door-open" /> Port Scanning
        </div>
        <p className="add-stage-section-desc">
          Scan discovered hosts for open ports and services
        </p>
        <div className="add-stage-options">
          {scanning.map(renderOption)}
        </div>
      </div>
    </div>
  );
}
