/** Energy saver: when it is on and what it changes. */
import type { PowerSettings, Service, Settings } from './model.js';

export interface PowerState {
  onBattery: boolean;
  /** Charge from 0 to 100, or null when the system does not say it. */
  level: number | null;
}

/** `low` is saving with little charge left: then everything sleeps. */
export type Saving = 'normal' | 'saving' | 'low';

/** Points above the limit needed to leave `low`, so that it does not swing. */
const MARGIN = 5;
/**
 * Minutes before sleep for services without messages, and for all when low.
 * Shorter than this, a chat would sleep between a message and its answer.
 */
const QUIET_SLEEP = 5;
const LOW_SLEEP = 5;

/**
 * Joins the two sources of the power state.
 *
 * Electron knows whether the computer runs on battery, but not the charge. The
 * browser knows the charge, but when it has no information it answers
 * "charging, 100%", exactly like a full laptop that is plugged in.
 *
 * @param onBattery Answer of Electron.
 * @param browser Answer of the browser, with a level from 0 to 1.
 */
export function readPower(platform: string, onBattery: boolean, browser: { charging: boolean; level: number } | null): PowerState {
  // Only on Linux the browser can correct Electron. On a Mac "not charging" can
  // also mean plugged in, with the charge held at 80% to spare the battery.
  const battery = onBattery || (platform === 'linux' && browser?.charging === false);
  if (!browser || !(browser.level >= 0 && browser.level <= 1)) return { onBattery: battery, level: null };
  const knowsNothing = battery && browser.charging && browser.level === 1;
  return { onBattery: battery, level: knowsNothing ? null : Math.round(browser.level * 100) };
}

/** Decides how much to save. `present` is the last answer, needed for the margin. */
export function savingFor(settings: PowerSettings, { onBattery, level }: PowerState, present: Saving): Saving {
  if (settings.mode === 'never') return 'normal';
  if (!onBattery) return settings.mode === 'always' ? 'saving' : 'normal';
  // Without a level nobody can say that it is low.
  if (settings.lowLevel === 0 || level === null) return 'saving';
  return level <= settings.lowLevel + (present === 'low' ? MARGIN : 0) ? 'low' : 'saving';
}

/** Minutes before a service sleeps and between two checks. 0 is never. */
export function sleepTimes(service: Service, settings: Settings, saving: Saving): { hibernateAfter: number; checkEvery: number } {
  const hibernateAfter = service.hibernateAfter ?? settings.hibernateAfter;
  const checkEvery = service.checkEvery ?? settings.checkEvery;
  if (saving === 'normal') return { hibernateAfter, checkEvery };

  const { power } = settings;
  const low = saving === 'low';
  const limit = low ? power.lowCheckEvery : power.checkEvery;
  // Never more often than chosen for the service, and "never" stays "never".
  const spared = checkEvery === 0 || limit === 0 ? 0 : Math.max(service.checkEvery ?? 0, limit);
  const shorter = (minutes: number): number => (hibernateAfter > 0 ? Math.min(hibernateAfter, minutes) : minutes);
  if (low) return { hibernateAfter: shorter(LOW_SLEEP), checkEvery: spared };
  // Awake by its own choice: a chat, or a service that the user wants open.
  if (service.awakeOnBattery) return { hibernateAfter: 0, checkEvery: spared };
  return { hibernateAfter: service.hibernateAfter === 0 ? power.sleepChatsAfter : shorter(QUIET_SLEEP), checkEvery: spared };
}
