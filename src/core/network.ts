/** Tells one network from another, without asking anybody. Pure functions, no Electron here. */

/** The part of `os.networkInterfaces()` used here. */
export type Interfaces = Partial<Record<string, ReadonlyArray<{ address: string; family: string; internal: boolean }>>>;

/** First half of an IPv6 address: the network. The other half changes by itself every day. */
function networkOf(address: string): string {
  const [before = '', after] = (address.split('%')[0] ?? '').split('::');
  const [start, end] = [before, after ?? ''].map((part) => part.split(':').filter(Boolean)) as [string[], string[]];
  const zeros = after === undefined ? 0 : 8 - start.length - end.length;
  return [...start, ...Array<string>(Math.max(0, zeros)).fill('0'), ...end].slice(0, 4).join(':');
}

/** @returns A text that changes with the network: another Wi-Fi, a cable, a VPN that connects or ends. */
export function networkKey(interfaces: Interfaces): string {
  return Object.entries(interfaces).flatMap(([name, addresses = []]) => addresses
    // Addresses that begin with fe80 are always there, also without a network.
    .filter(({ address, internal }) => !internal && !address.toLowerCase().startsWith('fe80'))
    .map(({ address, family }) => `${name} ${family === 'IPv6' ? networkOf(address) : address}`)).sort().join(', ');
}
