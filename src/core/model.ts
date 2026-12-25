/** Data model shared by the main process, the interface and the tests. */

/** An isolated group of services: same cookies, sign-ins and cache. */
export interface Workspace {
  readonly id: string;
  name: string;
  /** Color shown in the side bar, as `#RRGGBB`. */
  color: string;
}

/** One web app inside one workspace. */
export interface Service {
  readonly id: string;
  name: string;
  /** Two or three letters shown on the tile. */
  code: string;
  workspaceId: string;
  /** Page opened first, and by "Back to start". */
  startUrl: string;
  /** Links that stay inside the window, e.g. `claude.ai/*`. */
  keep: string[];
  /** Sign-in pages that also stay inside, e.g. `accounts.google.com/*`. */
  auth: string[];
}

/** Everything saved on disk. It never holds cookies, passwords or messages. */
export interface Config {
  version: 1;
  workspaces: Workspace[];
  services: Service[];
  activeServiceId: string | null;
  /** Last size of the window, or null for the default one. */
  window: { width: number; height: number } | null;
}

/**
 * Outcome of the certificate check for one site.
 *
 * - `public`: issued by an authority that browsers trust by default.
 * - `local`: trusted only because its authority was added to this computer.
 *   This is how company proxies and antivirus programs read traffic.
 * - `invalid`: refused, the page is not shown.
 * - `none`: plain http, nothing is encrypted.
 * - `unknown`: not checked yet.
 */
export type CertificateVerdict = 'public' | 'local' | 'invalid' | 'none' | 'unknown';

/** Certificate details of the page that is open now. */
export interface CertificateInfo {
  verdict: CertificateVerdict;
  host: string;
  subject: string;
  issuer: string;
  /** Certificate names from the site up to the root authority. */
  chain: string[];
  /** Times in milliseconds since 1970. */
  validFrom: number;
  validTo: number;
  fingerprint: string;
  /** When the check was made, in milliseconds since 1970. */
  checkedAt: number;
}

/** Live status of a service. Never saved. */
export interface ServiceStatus {
  opened: boolean;
  loading: boolean;
  unread: number;
  url: string;
  error: string | null;
  certificate: CertificateInfo | null;
  /** Other sites contacted by the same workspace whose certificate is not public. */
  otherLocalHosts: string[];
}

/** What the interface receives every time something changes. */
export interface AppState {
  config: Config;
  status: Record<string, ServiceStatus>;
}

/** Fields the user fills in to add a service. */
export interface NewService {
  name: string;
  code: string;
  workspaceId: string;
  startUrl: string;
  keep: string[];
  auth: string[];
}

/** Result of an action that the user can get wrong. */
export type Result = { ok: true } | { ok: false; error: string };

/** Functions offered to the interface by the preload script. */
export interface DeskApi {
  getState(): Promise<AppState>;
  onState(listener: (state: AppState) => void): void;
  select(serviceId: string): Promise<void>;
  home(): Promise<void>;
  reload(): Promise<void>;
  openInBrowser(): Promise<void>;
  setPanelOpen(open: boolean): Promise<void>;
  addService(service: NewService): Promise<Result>;
  removeService(serviceId: string): Promise<boolean>;
  addWorkspace(name: string, color: string): Promise<Result>;
  /** Puts a service before another one, or last when `beforeId` is null. */
  moveService(serviceId: string, beforeId: string | null): Promise<void>;
  /** Makes a new connection to the open site and reads its certificate. */
  checkCertificate(): Promise<Result>;
}
