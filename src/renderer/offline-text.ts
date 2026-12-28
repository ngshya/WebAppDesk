/** Words for the offline copies: dates, space and how far an update is. */
import { locale, t } from '../core/i18n.js';
import type { AppState } from '../core/model.js';
import type { EditionInfo, OfflineRule } from '../core/offline.js';
import { state } from './context.js';

/** Newest edition of the rules of a service, or null. */
export function newestCopy(state: AppState, serviceId: string): { ruleId: string; edition: EditionInfo } | null {
  const all = state.config.offline.filter((rule) => rule.serviceId === serviceId)
    .flatMap((rule) => (state.offline.editions[rule.id] ?? []).map((edition) => ({ ruleId: rule.id, edition })));
  return all.sort((a, b) => b.edition.at - a.edition.at)[0] ?? null;
}

/** Day and time of a copy. */
export const whenSaved = (at: number): string => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const space = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);

const SVG = 'http://www.w3.org/2000/svg';
export const shape = (name: string, values: Record<string, string | number>): SVGElement => {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(value));
  return element;
};

/** What a rule is doing now, or when it was updated. */
export function statusOf(rule: OfflineRule): string {
  const { run, problems, late, editions } = state.offline;
  if (run?.ruleId === rule.id) {
    const { done, total, minutesLeft: count } = run;
    const size = run.bytes > 0 && space(run.bytes);
    if (run.waiting) return [t('{done} of {total} pages. It goes on when you do not use the app.', { done, total }), size].filter(Boolean).join(' | ');
    if (done === 0) return t('Opening the first page');
    if (!run.isSure) return [t('Saving: {done} pages of at least {total}', { done, total }), size].filter(Boolean).join(' | ');
    const left = count === null || done >= total ? null : count <= 1 ? t('about a minute left') : t('about {count} minutes left', { count });
    return [t('Saving: {done} of {total} pages', { done, total }), size, left].filter(Boolean).join(' | ');
  }
  const [newest] = editions[rule.id] ?? [];
  const facts = [newest?.pages === 1 ? t('1 page, saved on {date}', { date: whenSaved(newest.at) }) : newest ? t('{count} pages, saved on {date}', { count: newest.pages, date: whenSaved(newest.at) }) : t('No copy yet'),
    rule.extra.length > 0 && t('{count} pages asked for the next update', { count: rule.extra.length }),
    late.includes(rule.id) && t('The update waits until you do not use the app.'), problems[rule.id]];
  return facts.filter(Boolean).join(' | ');
}

/** Which pages the total is made of, level by level. */
export function levelsOf(rule: OfflineRule): string {
  const { run } = state.offline;
  if (run?.ruleId !== rule.id || run.levels.length < 2) return '';
  return [t('First page'), ...run.levels.slice(1).map(({ done, total, isSure }, index) => {
    const level = index + 1;
    if (isSure) return t('Level {level}: {done} of {total}', { level, done, total });
    return total === 0 ? t('Level {level}: not known yet', { level }) : t('Level {level}: {done} of at least {total}', { level, done, total });
  })].join(' | ');
}
