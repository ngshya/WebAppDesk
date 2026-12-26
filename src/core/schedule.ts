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
