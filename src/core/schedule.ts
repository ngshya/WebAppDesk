/** Hours in which notifications are allowed. */
import type { Schedule } from './model.js';

/**
 * Tells whether a moment is inside the hours, in the local time of the computer.
 *
 * Times are compared as `HH:MM` text, which sorts like time does.
 */
export function isOpen(schedule: Schedule, moment: Date): boolean {
  const time = `${String(moment.getHours()).padStart(2, '0')}:${String(moment.getMinutes()).padStart(2, '0')}`;
  // JavaScript starts the week on Sunday, the settings on Monday.
  const index = (moment.getDay() + 6) % 7;
  const today = schedule.days[index];
  const yesterday = schedule.days[(index + 6) % 7];

  if (today?.on) {
    if (today.from === today.to) return true; // All day.
    if (today.from < today.to ? time >= today.from && time < today.to : time >= today.from) return true;
  }
  // The night of yesterday can still be going on.
  return Boolean(yesterday?.on && yesterday.to < yesterday.from && time < yesterday.to);
}

/** Tells whether a moment is inside all the chosen hours. Null and deleted ones mean "always". */
export function isInsideHours(ids: ReadonlyArray<string | null>, schedules: readonly Schedule[], moment: Date): boolean {
  return ids.every((id) => {
    const schedule = schedules.find((item) => item.id === id);
    return !schedule || isOpen(schedule, moment);
  });
}

/** @returns The end of the hours in progress as `HH:MM`, or null outside them and when they last all day. */
export function openUntil(schedule: Schedule, moment: Date): string | null {
  if (!isOpen(schedule, moment)) return null;
  const time = `${String(moment.getHours()).padStart(2, '0')}:${String(moment.getMinutes()).padStart(2, '0')}`;
  const index = (moment.getDay() + 6) % 7;
  const today = schedule.days[index];
  // Early in the morning the hours can be those that began yesterday.
  if (today?.on && time >= today.from) return today.from === today.to ? null : today.to;
  if (today?.on && today.from === today.to) return null;
  return schedule.days[(index + 6) % 7]?.to ?? null;
}
