import { useEffect, useState } from 'react';
import { copyText } from '../../utils';
import type { ServiceAction } from '../../utils';

const RESULT_MS = 1500;

const COPY_ICONS = {
  idle: 'fa-solid fa-terminal',
  copied: 'fa-solid fa-check',
  failed: 'fa-solid fa-xmark',
};

/** Small button beside a port: opens its web page, or copies its SSH command. */
export function ServiceActionButton({ action }: { action: ServiceAction }) {
  const [result, setResult] = useState<keyof typeof COPY_ICONS>('idle');

  useEffect(() => {
    if (result === 'idle') return;
    const timer = setTimeout(() => setResult('idle'), RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);

  if (action.kind === 'web') {
    return (
      <a
        className="port-action"
        href={action.value}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${action.value}`}
        data-tooltip-id="tooltip"
        data-tooltip-content={`Open ${action.value}`}
      >
        <i className="fa-solid fa-arrow-up-right-from-square" />
      </a>
    );
  }

  const tooltip = {
    idle: `Copy "${action.value}"`,
    copied: 'Copied!',
    failed: `Couldn't copy. Run: ${action.value}`,
  }[result];

  return (
    <button
      type="button"
      className="port-action"
      onClick={async () => {
        setResult(await copyText(action.value) ? 'copied' : 'failed');
      }}
      aria-label={`Copy ${action.value}`}
      data-tooltip-id="tooltip"
      data-tooltip-content={tooltip}
    >
      <i className={COPY_ICONS[result]} />
    </button>
  );
}
