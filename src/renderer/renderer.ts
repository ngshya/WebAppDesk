/**
 * The interface. It draws the state and sends requests; it decides nothing.
 * Text always goes through text nodes, so names and addresses typed by the user
 * or sent by a site can never become code.
 */
import { language, t } from '../core/i18n.js';
import { TITLE_BAR_HEIGHT, TOP_BAR_HEIGHT } from '../core/layout.js';
import type { AppState, Result } from '../core/model.js';
import { PANE_MARK, SPLIT_GAP } from '../core/split.js';
import { drawAddress, drawBar, markSeen } from './bar.js';
import { activeService, desk, icon, isPressing, serviceById, setPressing, setState, state } from './context.js';
import { openDialog } from './dialogs.js';
import { find } from './dom.js';
import { drawCover, drawHome } from './home.js';
import { drawCertificate, drawLists } from './lists.js';
import { drawLogin } from './login-dialog.js';
import { drawMessage, drawSplit, drawToolbar, onScreen, openFind, panes } from './pages.js';
import { browser, offline } from './panels.js';
import { openPicker, openServiceForm } from './service-form.js';
import { drawSearch } from './search.js';
import { drawSettings, showTab } from './settings.js';
import { openSwitch } from './switcher.js';
import { followLanguage } from './texts.js';

/** Draws a state, after reading its language when it is a new one. */
async function receive(next: AppState): Promise<void> {
  setState(next);
  if (next.language !== language()) {
    await followLanguage(next.language);
    // Drawn whole, because its fields have the old words.
    if (find<HTMLDialogElement>('#settings-dialog').open) drawSettings(desk, () => state);
  }
  // Another state may have arrived while the language was read.
  draw(state);
}

function draw(next: AppState): void {
  setState(next);
  drawBar();
  drawToolbar();
  drawSplit();
  drawHome();
  offline.draw();
  browser.draw();
  drawSearch();
  onScreen().forEach((service, index) => drawMessage(panes[index]!, service));
  drawLists();
  drawCertificate();
  drawCover();
  drawLogin();
}

// ---- Buttons ---------------------------------------------------------------

const onClick = (id: string, action: () => unknown): void => find(id).addEventListener('click', () => void action());
onClick('#copy', async () => {
  await desk.copyAddress();
  const button = find('#copy');
  button.replaceChildren('✓');
  button.title = t('Copied');
  setTimeout(() => { button.replaceChildren(icon('copy')); button.title = t('Copy address'); }, 1500);
});
find<HTMLInputElement>('#address').addEventListener('focus', (event) => (event.target as HTMLInputElement).select());
onClick('#home', () => desk.home());
onClick('#reload', () => desk.reload());
onClick('#more', () => { const service = activeService(); return service && desk.serviceMenu(service.id); });
onClick('#split', () => (state.config.split ? desk.closeSplit() : openSwitch('beside')));
onClick('#switch', () => openSwitch());
onClick('#go-home', () => desk.goHome());
onClick('#ask', () => openSwitch('ask'));
onClick('#add-service', openPicker);
onClick('#notifications', () => {
  openDialog('#notifications-dialog');
  markSeen();
});
onClick('#notifications-system', () => desk.openSystemNotifications());
onClick('#notifications-test', async () => {
  const alert = find('#notifications-dialog [role=alert]');
  alert.textContent = '';
  const result = await desk.testNotification();
  alert.textContent = result.ok ? '' : result.error;
});
onClick('#notifications-clear', () => desk.clearNotifications());
onClick('#downloads', () => openDialog('#downloads-dialog'));
onClick('#memory', () => {
  const dialog = openDialog('#memory-dialog');
  // Kept up to date only while somebody is looking.
  void desk.measure();
  const timer = setInterval(() => void desk.measure(), 3000);
  dialog.addEventListener('close', () => clearInterval(timer), { once: true });
});
onClick('#mute', () => desk.updateSettings({ muted: false }));
onClick('#quiet', () => desk.updateSettings({ quietUntil: state.quiet ? null : 0 }));
find('#quiet').addEventListener('contextmenu', () => void desk.quietMenu());
find('#address').addEventListener('blur', () => drawAddress());
onClick('#app-menu', () => desk.appMenu());
const openSettings = (): void => { openDialog('#settings-dialog'); drawSettings(desk, () => state); };
onClick('#settings', openSettings);
onClick('#energy', () => { showTab('Memory and battery'); openSettings(); });
onClick('#privacy', () => desk.setPrivacy(true));
onClick('#show', () => desk.setPrivacy(false));
onClick('#cut', () => desk.setNetworkOff(!state.config.settings.networkOff));
onClick('#network-off', () => desk.setNetworkOff(false));
onClick('#certificate', () => openDialog('#certificate-dialog'));
onClick('#check', async () => {
  const check = find<HTMLButtonElement>('#check');
  const alert = find('[role=alert]', find('#certificate-dialog'));
  check.disabled = true;
  check.textContent = t('Checking');
  const result = await desk.checkCertificate();
  alert.textContent = result.ok ? '' : result.error;
  check.disabled = false;
  check.textContent = t('Check now');
});

const unlockForm = find<HTMLFormElement>('#unlock');
const showUnlock = (result: Result): void => { find('#cover [role=alert]').textContent = result.ok ? '' : result.error; };
unlockForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const input = find<HTMLInputElement>('input', unlockForm);
  const pin = input.value;
  input.value = '';
  void desk.unlock(pin).then(showUnlock);
});
onClick('#touch-id', () => desk.unlockWithTouchId().then(showUnlock));
onClick('#forgot', () => desk.forgotPin());

// ---- Start -----------------------------------------------------------------

// On a Mac the menu is at the top of the screen, and the buttons of the window take its place.
find('#app-menu').hidden = navigator.platform.startsWith('Mac');
document.documentElement.style.setProperty('--toolbar', `${TITLE_BAR_HEIGHT}px`);
document.documentElement.style.setProperty('--gap', `${SPLIT_GAP}px`);
document.documentElement.style.setProperty('--mark', `${PANE_MARK}px`);
document.documentElement.style.setProperty('--topbar', `${TOP_BAR_HEIGHT}px`);
addEventListener('pointerdown', (event) => {
  // Only the left button: a native menu may hide the release of the right one.
  setPressing(event.button === 0 && event.target instanceof Element && event.target.closest('#groups button, #home-page button, dialog .item, dialog [id$=-list]') !== null);
}, { capture: true });
/** The click comes right after the release: what has waited is drawn after it. */
const release = (): void => {
  if (isPressing) setTimeout(() => { setPressing(false); draw(state); }, 0);
};
// A drag cancels the pointer, and a window that loses the focus may never tell of the release.
for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, release, { capture: type !== 'blur' });
desk.onState((next) => void receive(next));
desk.onCommand((command) => {
  // The reader has no search of its own: that of all the copies finds more.
  // Over the answers there is no place for it.
  if (command.name === 'find' && !state.search?.isShown) { if (offline.isReading) offline.openCopies(); else openFind(); }
  if (command.name === 'offline') offline.openForm({ serviceId: command.serviceId, url: command.url, name: command.title });
  if (command.name === 'copies') offline.openCopies();
  if (command.name === 'offline-rule') offline.run(command.ruleId, command.action);
  if (command.name === 'switch') openSwitch();
  if (command.name === 'beside') openSwitch('beside');
  if (command.name === 'address' && activeService()) {
    // At once: a hidden field cannot take the focus.
    document.body.setAttribute('data-address', '');
    find('#address').focus();
  }
  if (command.name === 'settings') openSettings();
  if (command.name === 'edit') openServiceForm(serviceById(command.serviceId) ?? null);
});
await receive(await desk.getState());

// The charge is known only here, by the browser (see core/power.ts).
type Battery = EventTarget & { charging: boolean; level: number };
const { getBattery } = navigator as Navigator & { getBattery?: () => Promise<Battery> };
void getBattery?.call(navigator).then((battery) => {
  const report = (): void => void desk.reportBattery(battery.charging, battery.level);
  battery.addEventListener('chargingchange', report);
  battery.addEventListener('levelchange', report);
  report();
}, () => undefined);
