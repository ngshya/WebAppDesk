/** Decides what happens to a notification. */
import { matchesText } from './filter.js';
import { unreadFromTitle } from './links.js';
import type { NotificationReason, Service, Settings, Workspace } from './model.js';
import { isInsideHours } from './schedule.js';

export interface NotificationFacts {
  title: string;
  body: string;
  service: Pick<Service, 'id' | 'notify' | 'scheduleId' | 'muted'>;
  /** Workspace of the service, for its hours. */
  workspace?: Pick<Workspace, 'scheduleId'>;
  settings: Settings;
  privacy: boolean;
  locked: boolean;
  now: Date;
}

export interface NotificationDecision {
  show: boolean;
  silent: boolean;
  highlight: boolean;
  /** Show only which service it is, not who writes or what. */
  hideText: boolean;
  /** Show the title, that is almost always who writes, but not the text. */
  hideBody: boolean;
  reason: NotificationReason;
}

const insideHours = ({ service, workspace, settings, now }: NotificationFacts): boolean =>
  isInsideHours([service.scheduleId, workspace?.scheduleId ?? null], settings.schedules, now);

/** Tells whether do not disturb is on. */
export const isQuiet = ({ quietUntil }: Settings, now: number): boolean => quietUntil === 0 || (quietUntil !== null && now < quietUntil);

/** Order of importance: Privacy mode, do not disturb, the service, the filter, the hours. */
export function decideNotification(facts: NotificationFacts): NotificationDecision {
  const { service, settings, locked } = facts;
  const drop = (reason: NotificationReason): NotificationDecision =>
    ({ show: false, silent: true, highlight: false, hideText: false, hideBody: false, reason });
  if (facts.privacy) return drop('privacy');
  if (isQuiet(settings, facts.now.getTime())) return drop('quiet');
  if (!service.notify) return drop('service');

  let silent = settings.muted || service.muted;
  let highlight = false;
  let anytime = false;
  const text = `${facts.title}\n${facts.body}`;
  const rules = settings.filter.rules.filter((rule) => rule.serviceIds.length === 0 || rule.serviceIds.includes(service.id));
  // Without text or without rules for this service there is nothing to judge:
  // better one notification too many than an important one lost.
  if (settings.filter.enabled && rules.length > 0 && text.trim()) {
    const matches = rules.filter((rule) => matchesText(text, rule.text));
    if (matches.length === 0) {
      if (settings.filter.otherwise === 'hide') return drop('filter');
      silent = true;
    }
    highlight = matches.some((rule) => rule.action === 'highlight');
    anytime = matches.some((rule) => rule.anytime);
  }
  if (!anytime && !insideHours(facts)) return drop('hours');
  return { show: true, silent, highlight, hideText: locked, hideBody: settings.hideMessages, reason: 'shown' };
}

/**
 * Tells whether a notification that the app cannot read may be shown.
 *
 * Background workers of a site show notifications without passing through the
 * page. They are allowed only when nothing had to be checked or hidden.
 */
export function allowsUnread(facts: Omit<NotificationFacts, 'title' | 'body'>): boolean {
  if (facts.privacy || facts.locked || isQuiet(facts.settings, facts.now.getTime()) || facts.settings.filter.enabled || facts.settings.hideMessages || !facts.service.notify) return false;
  return !facts.settings.muted && !facts.service.muted && insideHours({ ...facts, title: '', body: '' });
}

/**
 * Unread messages of a page.
 *
 * @param badge Number that the site asked to show on the icon of the app, or
 *   null when it never did. Telegram and others give it only here.
 */
export function unreadOf(badge: number | null, title: string): number {
  return badge ?? unreadFromTitle(title);
}
