/** Defaults and checks of the general settings. */
import { isLanguage } from './i18n.js';
import { BAR_MAX, BAR_MIN } from './layout.js';
import { defaultOfflineSettings, readOfflineSettings } from './offline.js';
import type { DayHours, Rule, Schedule, Settings } from './model.js';
import { readPalette } from './palettes.js';
import { isId, isRecord, isText, readBoolean, readChoice, readList, readMinutes, readNumber } from './read.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function defaultSettings(): Settings {
  return {
    language: 'system',
    theme: 'system',
    palettes: { light: 'forest', dark: 'forest', black: 'graphite' },
    bar: { position: 'left', size: 236 },
    addressBar: true,
    keepRunning: true,
    trayIcon: true,
    globalShortcut: true,
    muted: false,
    // An example ready to be assigned. No service uses it by default.
    schedules: [{
      id: 'office-hours', name: 'Office hours',
      days: Array.from({ length: 7 }, (_, day): DayHours => ({ on: day < 5, from: '08:30', to: '18:30' })),
    }],
    filter: { enabled: false, otherwise: 'hide', rules: [] },
    lockAfter: 0,
    sleepChatsAfter: 0,
    hibernateAfter: 15,
    restAfter: 5,
    checkEvery: 30,
    blurLastView: false,
    spellcheck: { enabled: false, languages: [] },
    askDownload: false,
    hideMessages: false,
    ask: { left: null, right: null, send: true },
    startWith: 'home',
    quietUntil: null,
    networkOff: false,
    memoryLimit: 1536,
    graceAfter: 10,
    offline: defaultOfflineSettings(),
    power: { mode: 'auto', sleepChatsAfter: 15, sleepOthersAfter: 5, checkEvery: 30, lowLevel: 20, lowSleepChatsAfter: 5, lowSleepOthersAfter: 5, lowCheckEvery: 60 },
  };
}

function readSchedule(value: unknown): Schedule | null {
  if (!isRecord(value) || !isId(value.id) || !isText(value.name, 60)) return null;
  if (!Array.isArray(value.days) || value.days.length !== 7) return null;
  const days = value.days.map((day: unknown): DayHours | null =>
    isRecord(day) && typeof day.on === 'boolean' && TIME.test(String(day.from)) && TIME.test(String(day.to))
      ? { on: day.on, from: String(day.from), to: String(day.to) } : null);
  return days.every((day) => day !== null) ? { id: value.id, name: value.name, days } : null;
}

function readRule(value: unknown): Rule | null {
  if (!isRecord(value) || !isId(value.id) || !isText(value.text, 200)) return null;
  return {
    id: value.id, text: value.text,
    action: readChoice(value.action, ['pass', 'highlight'], 'pass'),
    serviceIds: readList(value.serviceIds, (id) => (isId(id) ? id : null), 200),
    anytime: readBoolean(value.anytime, false),
  };
}

/** Reads the settings. What is missing or wrong takes its default, alone. */
export function parseSettings(value: unknown): Settings {
  const base = defaultSettings();
  if (!isRecord(value)) return base;
  const bar = isRecord(value.bar) ? value.bar : {};
  const filter = isRecord(value.filter) ? value.filter : {};
  const spellcheck = isRecord(value.spellcheck) ? value.spellcheck : {};
  const ask = isRecord(value.ask) ? value.ask : {};
  const power = isRecord(value.power) ? value.power : {};
  const palettes = isRecord(value.palettes) ? value.palettes : {};
  return {
    language: isLanguage(value.language) ? value.language : base.language,
    theme: readChoice(value.theme, ['system', 'light', 'dark', 'black'], base.theme),
    palettes: {
      light: readPalette(palettes.light, base.palettes.light),
      dark: readPalette(palettes.dark, base.palettes.dark),
      black: readPalette(palettes.black, base.palettes.black),
    },
    bar: {
      position: readChoice(bar.position, ['left', 'right', 'top'], base.bar.position),
      size: readNumber(bar.size, BAR_MIN, BAR_MAX, base.bar.size),
    },
    // Up to 0.9.1 the toolbar could be always visible.
    // Up to 0.9.2 it was `showAddress`, off unless a button was pressed: that is not a choice to keep.
    addressBar: readBoolean(value.addressBar, base.addressBar),
    keepRunning: readBoolean(value.keepRunning, base.keepRunning),
    trayIcon: readBoolean(value.trayIcon, base.trayIcon),
    globalShortcut: readBoolean(value.globalShortcut, base.globalShortcut),
    muted: readBoolean(value.muted, base.muted),
    // An empty list is a choice of the user; only a missing one gets the example.
    schedules: Array.isArray(value.schedules) ? readList(value.schedules, readSchedule, 50) : base.schedules,
    filter: {
      enabled: readBoolean(filter.enabled, false),
      otherwise: readChoice(filter.otherwise, ['hide', 'silent'], 'hide'),
      rules: readList(filter.rules, readRule, 200),
    },
    lockAfter: readMinutes(value.lockAfter, base.lockAfter),
    sleepChatsAfter: readMinutes(value.sleepChatsAfter, base.sleepChatsAfter),
    restAfter: readMinutes(value.restAfter, base.restAfter),
    hibernateAfter: readMinutes(value.hibernateAfter, base.hibernateAfter),
    checkEvery: readMinutes(value.checkEvery, base.checkEvery),
    blurLastView: readBoolean(value.blurLastView, base.blurLastView),
    spellcheck: {
      enabled: readBoolean(spellcheck.enabled, false),
      languages: readList(spellcheck.languages, (code) => (typeof code === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(code) ? code : null), 10),
    },
    askDownload: readBoolean(value.askDownload, base.askDownload),
    hideMessages: readBoolean(value.hideMessages, base.hideMessages),
    ask: { left: isId(ask.left) ? ask.left : null, right: isId(ask.right) ? ask.right : null, send: readBoolean(ask.send, base.ask.send) },
    startWith: readChoice(value.startWith, ['home', 'last'], base.startWith),
    quietUntil: typeof value.quietUntil === 'number' && value.quietUntil >= 0 ? value.quietUntil : null,
    networkOff: readBoolean(value.networkOff, base.networkOff),
    // Below 512 MB not even one service would stay open.
    memoryLimit: value.memoryLimit === 0 ? 0 : readNumber(value.memoryLimit, 512, 1_000_000, base.memoryLimit),
    graceAfter: readNumber(value.graceAfter, 5, 120, base.graceAfter),
    offline: readOfflineSettings(value.offline),
    power: {
      mode: readChoice(power.mode, ['auto', 'always', 'never'], base.power.mode),
      sleepChatsAfter: readMinutes(power.sleepChatsAfter, base.power.sleepChatsAfter),
      sleepOthersAfter: readMinutes(power.sleepOthersAfter, base.power.sleepOthersAfter),
      lowSleepChatsAfter: readMinutes(power.lowSleepChatsAfter, base.power.lowSleepChatsAfter),
      lowSleepOthersAfter: readMinutes(power.lowSleepOthersAfter, base.power.lowSleepOthersAfter),
      checkEvery: readMinutes(power.checkEvery, base.power.checkEvery),
      lowLevel: readNumber(power.lowLevel, 0, 50, base.power.lowLevel),
      lowCheckEvery: readMinutes(power.lowCheckEvery, base.power.lowCheckEvery),
    },
  };
}
