/**
 * Sleep of the services: which one sleeps and when, how it is looked at while
 * it sleeps, and how it comes back. The rules are in `core/idle.ts`,
 * `core/power.ts` and `core/memory.ts`; here they are applied to the pages.
 */
import type { BrowserWindow } from 'electron';
import { checkForecast, idleAction, shouldCheck, sleepForecast, type CheckFacts, type IdleFacts } from '../core/idle.js';
import { t } from '../core/i18n.js';
import { attributeMemory, chooseToSleep } from '../core/memory.js';
import type { Config, Forecast, MemoryReport, Service } from '../core/model.js';
import { sleepTimes } from '../core/power.js';
import { isInsideHours } from '../core/schedule.js';
import { within } from '../core/wait.js';
import type { Energy } from './energy.js';
import type { Notices } from './notices.js';
import type { ServiceView } from './service-view.js';
import { measureProcesses, usesGpu } from './usage.js';
import type { WorkspaceSession } from './workspace-session.js';

/** Time given to a sleeping service to receive its news, once it is loaded. */
const NEWS_MS = 15_000;
/** How long a service got ready in advance waits for the click. */
const PREPARE_MS = 15_000;

/** What this part needs of the desk, which owns the pages and the settings. */
interface Host {
  readonly window: BrowserWindow;
  readonly views: ReadonlyMap<string, ServiceView>;
  readonly energy: Energy;
  readonly notices: Notices;
  config: () => Config;
  /** Workspaces outside their hours. */
  resting: () => readonly string[];
  isCovered: () => boolean;
  /** The user has cut the network: nothing may be opened. */
  isNetworkOff: () => boolean;
  isOnScreen: (serviceId: string) => boolean;
  /** In a window of its own. */
  isApart: (serviceId: string) => boolean;
  /** Nothing is above the pages on the screen. */
  isInSight: () => boolean;
  session: (workspaceId: string) => WorkspaceSession;
  open: (service: Service, isOutOfSight?: boolean) => ServiceView;
  close: (serviceId: string) => void;
  attach: (serviceId: string) => void;
  select: (serviceId: string) => void;
  onChange: () => void;
}

interface LastView { image: string | null; url: string; length: number }

export class Sleeper {
  /** Sleeping services, with the time of their last check and their unread count. */
  readonly asleep = new Map<string, { at: number; unread: number }>();
  /** Service opened out of sight for a moment. One at a time. */
  checking: string | null = null;
  /** It is only getting ready for a click, not looking for news. */
  isPreparing = false;
  memory: MemoryReport | null = null;
  /** Last picture and address of each service. In memory only, never on disk. */
  readonly lastViews = new Map<string, LastView>();
  /** Services with "Always awake" that are closed only because of the app: they must open again. */
  readonly #owed: Set<string>;
  /** Services used before the restart: each opens once, then sleeps as usual. */
  readonly #toStart: Set<string>;
  /** Services on the screen, asleep because the window was hidden: they wake up with it. */
  readonly #asleepWithWindow = new Set<string>();
  #limitTimer: NodeJS.Timeout | undefined;

  constructor(private readonly host: Host) {
    const used = host.config().services.filter((service) => service.used);
    // Services used before the restart are asleep until their turn to open.
    for (const { id } of used) this.asleep.set(id, { at: 0, unread: 0 });
    this.#toStart = new Set(this.asleep.keys());
    this.#owed = new Set(used.filter((service) => service.awakeOnBattery).map((service) => service.id));
  }

  #service(id: string): Service | undefined {
    return this.host.config().services.find((item) => item.id === id);
  }

  forget(serviceId: string): void {
    this.asleep.delete(serviceId);
    this.#owed.delete(serviceId);
    this.lastViews.delete(serviceId);
  }

  /** After signing out everywhere, or with other services. */
  forgetAll(): void {
    this.asleep.clear();
    this.#owed.clear();
    this.#toStart.clear();
    this.lastViews.clear();
  }

  /** A page has been closed, whatever the reason. */
  pageClosed(serviceId: string): void {
    if (this.checking !== serviceId) return;
    this.checking = null;
    this.isPreparing = false;
  }

  stop(): void { clearTimeout(this.#limitTimer); }

  // ---- Going to sleep --------------------------------------------------------

  /**
   * Closes the page and keeps its last view.
   *
   * @param byApp Not asked by the user: a service with "Always awake" opens again
   *   as soon as the reason ends.
   * @param mayStill Asked at the last moment, because a page can take seconds to
   *   answer: the user may have opened it in the meantime.
   */
  async hibernate(serviceId: string, byApp = false, mayStill: () => boolean = () => true): Promise<void> {
    const page = this.host.views.get(serviceId);
    if (!page || this.checking === serviceId) return;
    this.host.attach(serviceId);
    const { url, unread } = page.status;
    if (this.host.isOnScreen(serviceId) && this.host.isInSight()) {
      // A page that does not answer must not stop the others from sleeping.
      await within(1500, this.picture(serviceId, page), undefined);
    }
    // The address is always the latest, even when the picture is older.
    const last = this.lastViews.get(serviceId);
    // Not yet awake, it would leave the length of a loading screen, and the next time that would pass for the page.
    const length = page.status.waking && last ? last.length : await page.textLength();
    this.lastViews.set(serviceId, { image: last?.image ?? null, url, length });
    // Another click may have closed it while the picture was being taken.
    if (this.host.views.get(serviceId) !== page || !mayStill()) return;
    this.host.close(serviceId);
    this.asleep.set(serviceId, { at: Date.now(), unread });
    if (byApp && page.service.awakeOnBattery) this.#owed.add(serviceId);
    else this.#owed.delete(serviceId);
    this.host.onChange();
  }

  /** Puts to sleep at once, without a new picture. The network has been cut: the services come back with it. */
  sleepNow(serviceId: string): void {
    const page = this.host.views.get(serviceId);
    if (!page) return;
    const { url, unread } = page.status;
    const isCheck = this.checking === serviceId;
    const last = this.lastViews.get(serviceId);
    // While it was only being checked, the address and the count from before are the right ones.
    if (!isCheck) this.lastViews.set(serviceId, { image: last?.image ?? null, url, length: last?.length ?? 0 });
    const before = this.asleep.get(serviceId);
    this.host.close(serviceId);
    this.asleep.set(serviceId, isCheck && before ? before : { at: Date.now(), unread });
    if (page.service.awakeOnBattery) this.#owed.add(serviceId);
  }

  /** Puts to sleep all but those on the screen or in a window, those with sound and those with unsent text. */
  async hibernateOthers(): Promise<void> {
    for (const [id, page] of [...this.host.views]) {
      const mayStill = (): boolean => !this.host.isOnScreen(id) && !this.host.isApart(id) && !page.isPlaying && !page.hasWindows;
      if (mayStill() && !await page.hasUnsentText()) await this.hibernate(id, false, mayStill);
    }
  }

  /** A call, some sound, a window of the page, or a page still loading. */
  #isBusy(page: ServiceView): boolean {
    return page.isPlaying || page.hasWindows || page.status.waking || page.status.loading;
  }

  /** What decides whether an open service sleeps or goes back to its start page. */
  #idleFacts(id: string, page: ServiceView): IdleFacts {
    // While saving, a page that nobody can see is not in use, even if it is open.
    const seen = this.host.energy.saving === 'normal' || (this.host.window.isVisible() && !this.host.window.isMinimized());
    const { service } = page;
    const { hibernateAfter } = sleepTimes(service, this.host.config().settings, this.host.energy.saving);
    const resting = this.host.resting().includes(service.workspaceId);
    const { restAfter } = this.host.config().settings;
    return {
      now: Date.now(), lastUse: page.lastUse,
      active: (seen && this.host.isOnScreen(id)) || this.host.isApart(id),
      busy: this.#isBusy(page),
      hibernateAfter: resting && restAfter ? Math.min(hibernateAfter || restAfter, restAfter) : hibernateAfter,
      homeAfter: service.homeAfter,
      atStart: page.status.url === service.startUrl,
    };
  }

  async checkIdle(): Promise<void> {
    for (const [id, page] of [...this.host.views]) {
      if (id === this.checking) continue;
      const facts = this.#idleFacts(id, page);
      if (!facts.active && !facts.busy && facts.now - page.lastUse > 60_000) await page.trim();
      const action = idleAction(facts);
      if (!action || await page.hasUnsentText()) continue;
      // A page can take seconds to answer: the user may have come back to it.
      const mayStill = (): boolean => this.host.views.get(id) === page && idleAction(this.#idleFacts(id, page)) === action;
      if (!mayStill()) continue;
      if (action === 'hibernate') {
        if (this.host.isOnScreen(id)) this.#asleepWithWindow.add(id);
        await this.hibernate(id, true, mayStill);
      }
      else {
        page.home();
        // Some start pages change address by themselves: wait a whole period.
        page.lastUse = Date.now();
      }
    }
  }

  // ---- Opening out of sight ----------------------------------------------------

  /**
   * Opens out of sight, one at a time, the services that must stay awake, and
   * after a restart also the others: once, so their messages arrive.
   */
  async openOwed(): Promise<void> {
    for (const id of new Set([...this.#owed, ...this.#toStart])) {
      if (this.checking || this.host.isNetworkOff() || this.host.window.isDestroyed()) return;
      const service = this.#service(id);
      if (!service?.awakeOnBattery || this.host.views.has(id)) this.#owed.delete(id);
      // Opened by the user, or already checked.
      if (!service || this.host.views.has(id) || this.asleep.get(id)?.at !== 0) this.#toStart.delete(id);
      // With little charge only those always awake: the others wait for the charger.
      if (this.host.energy.saving === 'low' && !this.#owed.has(id)) continue;
      const isStart = this.#toStart.has(id);
      if (!service || (!this.#owed.has(id) && !isStart)) continue;
      if (this.host.resting().includes(service.workspaceId)) continue;
      if (!this.#owed.has(id)) {
        await this.measure();
        const { memoryLimit } = this.host.config().settings;
        // Without room, or without knowing, it only looks for news and closes.
        if (this.host.isCovered() || (memoryLimit > 0 && (this.memory?.totalKb ?? Infinity) > memoryLimit * 1024)) {
          await this.checkNow(id);
          this.#toStart.delete(id);
          continue;
        }
        // The user did something while the memory was measured.
        if (this.checking || this.host.isNetworkOff() || this.host.views.has(id) || !this.#service(id)) continue;
      }
      this.checking = id;
      this.isPreparing = true;
      const page = this.host.open(service, true);
      // A site must believe that it is seen at least once, or it may not start.
      while (this.checking === id && page.status.waking) await new Promise((done) => setTimeout(done, 250));
      // Opened or removed by the user in the meantime.
      if (this.checking !== id || this.host.views.get(id) !== page) continue;
      this.#owed.delete(id);
      this.#toStart.delete(id);
      this.keepOpen(id);
      if (isStart) this.#announceStart(service, page);
    }
  }

  /** Tells what arrived while the app was closed, when the site does not do it itself. */
  #announceStart(service: Service, page: ServiceView): void {
    const before = this.host.notices.lastId;
    setTimeout(() => {
      const { unread } = page.status;
      if (!service.messages || unread === 0 || this.host.views.get(service.id) !== page || this.host.isOnScreen(service.id)) return;
      if (!this.host.notices.hasNewer(before, service.id)) this.host.notices.announce(service, '', t('{count} unread', { count: unread }));
    }, NEWS_MS);
  }

  /** What decides the checks of a sleeping service. */
  #checkFacts(service: Service, lastCheck: number): CheckFacts {
    const { settings } = this.host.config();
    return {
      now: Date.now(), lastCheck, every: sleepTimes(service, settings, this.host.energy.saving).checkEvery, notify: service.notify,
      open: isInsideHours([service.scheduleId, this.host.config().workspaces.find((item) => item.id === service.workspaceId)?.scheduleId ?? null], settings.schedules, new Date()),
    };
  }

  /** Sleeping services whose check is due, first the one that has waited the longest. */
  #dueForCheck(): string[] {
    return [...this.asleep].sort((a, b) => a[1].at - b[1].at).filter(([id, { at }]) => {
      const service = this.#service(id);
      // One that is only being prepared for a click still waits for its check.
      return service && (!this.host.views.has(id) || id === this.checking) && shouldCheck(this.#checkFacts(service, at));
    }).map(([id]) => id);
  }

  /** Looks for news in the sleeping service that has waited the longest. */
  async checkSleeping(): Promise<void> {
    if (this.checking) return;
    const [due] = this.#dueForCheck();
    if (due) await this.checkNow(due);
  }

  /** Tells what happens next to a service, with the same facts that will decide it. */
  async forecast(serviceId: string): Promise<Forecast | null> {
    const service = this.#service(serviceId);
    if (!service || this.host.isCovered() || this.host.isNetworkOff()) return null;
    // The computer may have been plugged in, or unplugged, a moment ago.
    this.host.energy.update();
    const isChecking = this.checking === serviceId;
    const page = this.host.views.get(serviceId);
    if (page && !isChecking) {
      const facts = this.#idleFacts(serviceId, page);
      return sleepForecast({ ...facts, busy: facts.busy || (!facts.active && await page.hasUnsentText()) });
    }
    const asleep = this.asleep.get(serviceId);
    if (!asleep || (isChecking && !this.isPreparing)) return null;
    return checkForecast(this.#checkFacts(service, asleep.at), Math.max(0, this.#dueForCheck().indexOf(serviceId)));
  }

  /** Opens a sleeping service out of sight, reads its news and closes it again. */
  async checkNow(serviceId: string): Promise<void> {
    const service = this.#service(serviceId);
    const asleep = this.asleep.get(serviceId);
    if (this.checking || this.host.isNetworkOff() || !service || !asleep || this.host.views.has(serviceId)) return;
    this.isPreparing = false;
    this.checking = serviceId;
    const before = this.host.notices.lastId;
    const page = this.host.open(service, true);
    this.host.onChange();
    const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
    while (this.checking === serviceId && page.status.waking) await pause(250);
    if (page.status.error === null) for (let waited = 0; waited < NEWS_MS && this.checking === serviceId; waited += 250) await pause(250);
    // The user opened or removed it in the meantime: it is no longer a check.
    if (this.checking !== serviceId || this.host.views.get(serviceId) !== page) return;
    if (page.isPlaying) return this.keepOpen(serviceId);

    // After an error the old count is still the best answer.
    const unread = page.status.error === null ? page.status.unread : asleep.unread;
    this.checking = null;
    this.host.close(serviceId);
    this.asleep.set(serviceId, { at: Date.now(), unread });
    // Many sites do not announce what arrived before they were opened.
    const announced = this.host.notices.hasNewer(before, serviceId);
    if (unread > asleep.unread && !announced) this.host.notices.announce(service, '', t('{count} unread', { count: unread }));
    this.host.onChange();
  }

  /**
   * The pointer rests on a service: a click is likely, so it starts to load.
   * Without a click it goes back to sleep as it was.
   */
  async prepare(serviceId: string): Promise<void> {
    const service = this.#service(serviceId);
    if (!service?.used || this.host.isCovered() || this.host.isNetworkOff() || this.host.views.has(serviceId)) return;
    // This costs nearly nothing, so it is done in any case.
    const own = this.host.session(service.workspaceId);
    // Never before the proxy is set: the connection would go out without it.
    void own.ready.then(() => own.session.preconnect({ url: service.startUrl, numSockets: 2 }), () => undefined);
    if (this.checking || this.host.energy.saving !== 'normal' || !this.asleep.has(serviceId)) return;
    this.checking = serviceId;
    this.isPreparing = true;
    const page = this.host.open(service, true);
    await new Promise((done) => setTimeout(done, PREPARE_MS));
    // Opened by the user, or removed.
    if (this.checking !== serviceId || this.host.views.get(serviceId) !== page) return;
    this.host.close(serviceId);
    this.host.onChange();
  }

  /** Turns a check into a normal opening. */
  keepOpen(serviceId: string): void {
    this.isPreparing = false;
    this.checking = null;
    this.asleep.delete(serviceId);
    this.host.onChange();
  }

  /** Opens again what went to sleep while the window was hidden. */
  wakeWithWindow(): void {
    if (this.host.isNetworkOff()) return;
    const active = this.host.config().activeServiceId;
    for (const id of this.#asleepWithWindow) {
      const service = this.#service(id);
      if (service && id !== active && this.host.isOnScreen(id) && this.asleep.has(id) && !this.host.views.has(id)) this.host.open(service);
    }
    if (active && this.#asleepWithWindow.has(active) && this.asleep.has(active)) this.host.select(active);
    this.#asleepWithWindow.clear();
  }

  // ---- Memory ------------------------------------------------------------------

  /** Puts one service to sleep when the app uses too much memory. */
  async respectLimit(): Promise<void> {
    if (!this.memory) return;
    const { memoryLimit, graceAfter } = this.host.config().settings;
    const pages = await Promise.all([...this.host.views].filter(([id]) => id !== this.checking).map(async ([id, page]) => ({
      id, lastUse: page.lastUse, lastTyped: page.lastTyped, quiet: !page.service.messages,
      isProtected: this.host.isOnScreen(id) || this.host.isApart(id) || page.service.awakeOnBattery
        || this.#isBusy(page) || await page.hasUnsentText(),
    })));
    const chosen = chooseToSleep(pages, { totalKb: this.memory.totalKb, limitKb: memoryLimit * 1024, now: Date.now(), graceMinutes: graceAfter });
    if (!chosen) return;
    // The pages have taken some time to answer: the one chosen may be in use by now.
    const { lastUse } = pages.find((item) => item.id === chosen)!;
    const mayStill = (): boolean => !this.host.isOnScreen(chosen) && this.host.views.get(chosen)?.lastUse === lastUse;
    if (!mayStill()) return;
    await this.hibernate(chosen, true, mayStill);
    // Another one may be needed, but only after measuring what this one freed.
    clearTimeout(this.#limitTimer);
    this.#limitTimer = setTimeout(() => void this.measure().then(() => this.respectLimit()), 25_000);
  }

  async measure(): Promise<void> {
    if (this.host.isCovered()) return;
    const processes = await measureProcesses();
    if (this.host.window.isDestroyed()) return;
    const report = attributeMemory(processes, [...this.host.views].map(([id, page]) => ({ id, pids: page.processIds() })));
    this.memory = { ...report, gpu: usesGpu() };
    this.host.onChange();
  }

  // ---- Last views ----------------------------------------------------------------

  async picture(serviceId: string, page: ServiceView): Promise<void> {
    const image = await page.capture();
    if (image) this.lastViews.set(serviceId, { image, url: page.status.url, length: await page.textLength() });
  }

  lastView(serviceId: string): string | null {
    return this.lastViews.get(serviceId)?.image ?? null;
  }
}
