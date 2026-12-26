/** Turns the proxy choice of a workspace into the settings of its session. */
import type { ProxySettings } from './model.js';

/** The part of Electron's proxy settings used here. */
export interface ProxyConfig {
  mode: 'system' | 'direct' | 'fixed_servers' | 'pac_script';
  proxyRules?: string;
  proxyBypassRules?: string;
  pacScript?: string;
}

const FIXED = /^(?:(https?|socks4|socks5):\/\/)?([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]):(\d{1,5})$/;
const BYPASS = /^[A-Za-z0-9.*:/_-]+$/;

/** @returns The settings, or null when something is written wrong. */
export function toProxyConfig(proxy: ProxySettings): ProxyConfig | null {
  switch (proxy.mode) {
    case 'system':
    case 'direct':
      return { mode: proxy.mode };
    case 'pac': {
      const address = proxy.address.trim();
      return URL.canParse(address) && /^https?:$/.test(new URL(address).protocol) ? { mode: 'pac_script', pacScript: address } : null;
    }
    case 'fixed': {
      const match = FIXED.exec(proxy.address.trim());
      if (!match || Number(match[3]) < 1 || Number(match[3]) > 65_535) return null;
      const bypass = proxy.bypass.split(/[,;\s]+/).filter(Boolean);
      if (!bypass.every((item) => BYPASS.test(item))) return null;
      return {
        mode: 'fixed_servers',
        proxyRules: `${match[1] ?? 'http'}://${match[2]}:${match[3]}`,
        proxyBypassRules: ['<local>', ...bypass].join(';'),
      };
    }
  }
}
