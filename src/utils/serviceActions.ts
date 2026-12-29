/**
 * What a user can do with an open port: open it in the browser, or copy a
 * command that connects to it.
 */

import type { DeviceResult } from '../types';

export interface ServiceAction {
  port: number;
  /** Service name as identified by the backend, e.g. "HTTPS". */
  service: string;
  kind: 'web' | 'ssh';
  /** URL to open for `web`, command to copy for `ssh`. */
  value: string;
}

/** Backend service names that answer with a page (or JSON) in a browser. */
const WEB_SERVICES = new Set([
  'HTTP', 'HTTPS', 'REST API', 'HomeAssistant', 'Plex', 'Elasticsearch',
]);

/** Used only when the service wasn't identified (service scan off or no match). */
const FALLBACK_SCHEMES: Record<number, 'http' | 'https'> = {
  80: 'http', 8080: 'http', 443: 'https', 8443: 'https',
};

const DEFAULT_PORTS = { http: 80, https: 443 } as const;

function isIPv6(ip: string): boolean {
  return ip.includes(':');
}

/** Link-local IPv6 needs an interface zone, which browsers don't accept. */
function isLinkLocalIPv6(ip: string): boolean {
  return /^fe[89ab]/i.test(ip) && isIPv6(ip);
}

/** An address of the device that works in a URL or command, preferring its main one. */
function reachableAddress(device: DeviceResult): string | null {
  const candidates = [
    device.ip,
    ...(device.ipv4_addresses ?? []),
    ...(device.ipv6_addresses ?? []),
  ];
  return candidates.find((ip) => ip && !isLinkLocalIPv6(ip)) ?? null;
}

function schemeFor(service: string | null, port: number, isTls: boolean): 'http' | 'https' | null {
  if (service && WEB_SERVICES.has(service)) {
    return isTls || service === 'HTTPS' ? 'https' : 'http';
  }
  return service ? null : FALLBACK_SCHEMES[port] ?? null;
}

/** Actions for every open port that has one, in port order. */
export function getServiceActions(device: DeviceResult): ServiceAction[] {
  const host = reachableAddress(device);
  if (!host) return [];

  const serviceByPort = new Map<number, string>();
  for (const [name, ports] of Object.entries(device.services ?? {})) {
    if (name === 'Unknown') continue;
    for (const port of ports) serviceByPort.set(port, name);
  }
  const tlsPorts = new Set(
    (device.service_info ?? []).filter((info) => info.is_tls).map((info) => info.port),
  );

  const actions: ServiceAction[] = [];
  for (const port of [...(device.ports ?? [])].sort((a, b) => a - b)) {
    const service = serviceByPort.get(port) ?? null;

    if (service === 'SSH') {
      const flag = port === 22 ? '' : `-p ${port} `;
      actions.push({ port, service, kind: 'ssh', value: `ssh ${flag}${host}` });
      continue;
    }

    const scheme = schemeFor(service, port, tlsPorts.has(port));
    if (scheme) {
      const urlHost = isIPv6(host) ? `[${host}]` : host;
      const suffix = port === DEFAULT_PORTS[scheme] ? '' : `:${port}`;
      actions.push({
        port,
        service: service ?? scheme.toUpperCase(),
        kind: 'web',
        value: `${scheme}://${urlHost}${suffix}`,
      });
    }
  }
  return actions;
}

/** Open a scanned device's page without giving it access to this window. */
export function openWebService(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}
