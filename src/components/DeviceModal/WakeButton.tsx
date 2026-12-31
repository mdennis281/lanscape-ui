import { useState } from 'react';
import { getWebSocketService } from '../../services/websocket';

type WakeState = 'idle' | 'sending' | 'sent' | { error: string };

/** Sends a Wake-on-LAN packet to `mac` and reports whether it went out. */
export function WakeButton({ mac }: { mac: string }) {
  const [state, setState] = useState<WakeState>('idle');
  const error = typeof state === 'object' ? state.error : null;

  const wake = async () => {
    setState('sending');
    try {
      const ws = getWebSocketService();
      if (!ws) throw new Error('Not connected to the backend');
      await ws.wakeOnLan(mac);
      setState('sent');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : (err as { error?: string })?.error;
      setState({ error: message || 'Could not send the wake packet' });
    }
  };

  return (
    <span className="device-wake">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={wake}
        disabled={state === 'sending'}
        data-tooltip-id="tooltip"
        data-tooltip-content="Send a Wake-on-LAN packet. The device must support it and have it enabled."
      >
        <i className={state === 'sending' ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-power-off'} />
        Wake
      </button>
      <span className={`device-wake-status ${error ? 'error' : ''}`} role="status">
        {state === 'sent' && 'Wake packet sent'}
        {error}
      </span>
    </span>
  );
}
