import { useEffect, useState } from 'react';
import type { ServiceAction } from '../../utils';

const COPIED_MS = 1500;

/** Small button beside a port: opens its web page, or copies its SSH command. */
export function ServiceActionButton({ action }: { action: ServiceAction }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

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

  return (
    <button
      type="button"
      className="port-action"
      onClick={() => {
        navigator.clipboard.writeText(action.value).then(() => setCopied(true), () => {});
      }}
      aria-label={`Copy ${action.value}`}
      data-tooltip-id="tooltip"
      data-tooltip-content={copied ? 'Copied!' : `Copy "${action.value}"`}
    >
      <i className={copied ? 'fa-solid fa-check' : 'fa-solid fa-terminal'} />
    </button>
  );
}
