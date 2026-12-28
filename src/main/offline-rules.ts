/** What the user wants to read offline: changes, questions and checks. The copies are in `offline.ts`. */
import { dialog, type BrowserWindow } from 'electron';
import { t } from '../core/i18n.js';
import type { Result } from '../core/model.js';
import { isPageToSave, pageKey, readOfflineRule, type OfflinePreview, type OfflineRule } from '../core/offline.js';
import type { Offline } from './offline.js';

interface Host {
  rules: () => readonly OfflineRule[];
  save: (rules: OfflineRule[]) => void;
  hasService: (serviceId: string) => boolean;
  /** The app can be locked, by the time that passes, while a question is open. */
  isLocked: () => boolean;
}

export class OfflineRules {
  constructor(private readonly window: BrowserWindow, private readonly copies: Offline, private readonly host: Host) {}

  change(ruleId: string, change: (rule: OfflineRule) => OfflineRule): void {
    this.host.save(this.host.rules().map((rule) => (rule.id === ruleId ? change(rule) : rule)));
  }

  find(ruleId: string): OfflineRule | undefined {
    return this.host.rules().find((rule) => rule.id === ruleId);
  }

  /** The sign-in of a service that exists, or none at all. */
  #mayOpen(rule: OfflineRule): boolean {
    return rule.serviceId === '' || this.host.hasService(rule.serviceId);
  }

  /** Adds a rule, or changes the one with the same id. */
  add(value: unknown): Result {
    const rule = readOfflineRule(value);
    if (!rule || !this.#mayOpen(rule)) return { ok: false, error: t('Check the name and the address of the first page.') };
    const offline = this.host.rules();
    if (offline.some((item) => item.id === rule.id)) this.change(rule.id, (old) => ({ ...rule, serviceId: old.serviceId, extra: old.extra }));
    else if (offline.length >= 100) return { ok: false, error: t('There are too many. Remove one first.') };
    else this.host.save([...offline, rule]);
    void this.copies.refresh();
    return { ok: true };
  }

  async remove(ruleId: string): Promise<void> {
    const rule = this.host.rules().find((item) => item.id === ruleId);
    if (!rule) return;
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'question', message: t('Remove {name} from offline reading?', { name: rule.name }), detail: t('Its copies are deleted, also the pages that you keep.'),
      buttons: [t('Remove'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response !== 0 || this.host.isLocked()) return;
    this.host.save(this.host.rules().filter((item) => item.id !== ruleId));
    await this.copies.forget(ruleId);
  }

  async empty(): Promise<void> {
    const { response } = await dialog.showMessageBox(this.window, {
      type: 'warning', message: t('Delete all the offline copies?'),
      detail: [t('The choices stay: the copies come back with the next update.'), this.copies.hasPinned && t('Also the pages that you keep are deleted.')].filter(Boolean).join(' '),
      buttons: [t('Delete'), t('Cancel')], defaultId: 1, cancelId: 1,
    });
    if (response === 0 && !this.host.isLocked()) await this.copies.empty();
  }

  async preview(value: unknown): Promise<OfflinePreview> {
    const rule = readOfflineRule(value);
    if (!rule || !this.#mayOpen(rule)) return { error: t('Check the name and the address of the first page.'), links: 0, pictures: [] };
    return this.copies.preview(rule);
  }

  /** A page that is not in the copy: it is saved with the next update. */
  ask(ruleId: unknown, url: unknown): void {
    if (typeof ruleId !== 'string' || typeof url !== 'string') return;
    this.change(ruleId, (rule) => !isPageToSave(url, rule.url) ? rule : readOfflineRule({ ...rule, extra: [...rule.extra.filter((item) => pageKey(item) !== pageKey(url)), url].slice(-50) }) ?? rule);
  }
}
