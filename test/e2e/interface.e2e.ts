/** Bar, windows, split view, Home, colors and languages. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { type Locator } from 'playwright-core';
import { addSite, answerDialogs, app, call, folder, inPage, listen, login, open, pause, placeOfPage, setTitle, site, state, tile, ui, until, urls } from './support.js';

test('a custom service is added from the dialog, also twice, and the two pages are apart', async () => {
  const fill = async (name: string, workspace: string, path: string) => {
    await ui.getByRole('button', { name: 'Add service' }).click();
    await ui.getByRole('button', { name: 'Another site' }).click();
    await ui.getByRole('dialog').getByLabel('Name').fill(name);
    await ui.getByLabel('Start address').fill(`${login}${path}`);
    await ui.locator('[name=workspaceId]').selectOption({ label: workspace });
    assert.equal(await ui.locator('[name=keep]').inputValue(), `${new URL(login).host}/*`);
    await ui.getByRole('button', { name: 'Add', exact: true }).click();
  };
  await fill('Forum', 'Work', '/home');
  await open('Forum');
  await fill('Forum two', 'Work', '/topic');
  await open('Forum two');
  await inPage(`${login}/topic`, `localStorage.shared = 'yes'; 1`);
  assert.equal(await inPage(`${login}/home`, 'localStorage.shared'), 'yes', 'one sign-in for both');
  // Side by side, each with its own page.
  const { config } = await state();
  const [first, second] = ['Forum', 'Forum two'].map((name) => config.services.find((item) => item.name === name)!.id) as [string, string];
  await call('openBeside', first);
  const value = await until(state, (item) => item.config.split !== null, 'split view');
  assert.deepEqual([value.status[first]?.url, value.status[second]?.url], [`${login}/home`, `${login}/topic`]);
  await call('closeSplit');
  // Removing one leaves the other, with its sign-in.
  await answerDialogs(0);
  await call('removeService', second);
  assert.equal(await inPage(`${login}/home`, 'localStorage.shared'), 'yes');
});

test('services are chosen from the list, for both workspaces in one go', async () => {
  await ui.getByRole('button', { name: 'Add service' }).click();
  const dialog = ui.locator('#pick-dialog');
  await dialog.getByLabel('Workspace').selectOption({ label: 'Work' });
  await dialog.getByRole('button', { name: 'WhatsApp' }).click();
  await dialog.getByLabel('Search').fill('kee');
  await dialog.getByRole('button', { name: 'Google Keep' }).click();
  await dialog.getByLabel('Workspace').selectOption({ label: 'Personal' });
  await dialog.getByLabel('Search').fill('');
  await dialog.getByRole('button', { name: 'WhatsApp' }).click();
  await dialog.getByRole('button', { name: 'Add 3' }).click();
  const value = await until(state, (item) => item.config.services.some((service) => service.name === 'Google Keep'), 'added');
  const added = value.config.services.filter((item) => item.code === 'WA' || item.code === 'KE');
  assert.deepEqual(added.map((item) => item.name).sort(), ['Google Keep', 'WhatsApp', 'WhatsApp Personal']);
  // Nothing is contacted until the user opens them.
  assert.ok(added.every((item) => value.status[item.id]?.opened === false));
  // The list is drawn once, when it opens: the interface must know the new ones by then.
  await tile('Google Keep').waitFor();
  await ui.getByRole('button', { name: 'Add service' }).click();
  await dialog.getByLabel('Workspace').selectOption({ label: 'Work' });
  assert.equal(await dialog.getByRole('button', { name: 'WhatsApp' }).isDisabled(), true, 'one page per account');
  await dialog.getByRole('button', { name: 'Google Keep' }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await until(state, (item) => item.config.services.some((service) => service.name === 'Google Keep 2'), 'a second one');
});

test('text typed by the user is never run as code', async () => {
  await ui.getByRole('button', { name: 'Settings' }).click();
  await ui.getByRole('tab', { name: 'Workspaces' }).click();
  await ui.getByLabel('Name of the new workspace').fill('<img src=x onerror=alert(1)>');
  await ui.getByRole('button', { name: 'Add workspace' }).click();
  await ui.locator('#settings-dialog [data-close]').click();
  await ui.getByText('<img src=x onerror=alert(1)>', { exact: true }).waitFor();
  assert.equal(await ui.locator('nav img').count(), 0);
});

test('a service moves to its own window and back without reloading', async () => {
  await open('Site personal');
  await inPage(site, 'window.kept = 1');
  await call('detach', 'sp');
  await ui.getByRole('heading', { name: 'Site personal is in its own window' }).waitFor();
  assert.equal(await inPage(site, 'window.kept'), 1);
  await ui.getByRole('button', { name: 'Bring back here' }).click();
  await until(state, (value) => value.status.sp?.detached === false, 'back');
  assert.equal(await inPage(site, 'window.kept'), 1);
});

test('icons: of the site, initials, or an image of the user', async () => {
  await open('Site personal');
  // Pages with unread messages often draw a number on their icon.
  assert.equal((await state()).status.sp?.icon, null);
  setTitle('Site');
  await call('reload');
  const value = await until(state, (item) => Boolean(item.status.sp?.icon), 'icon of the site');
  const color = await ui.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const context = new OffscreenCanvas(64, 64).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [image.width, ...context.getImageData(32, 32, 1, 1).data];
  }, value.status.sp!.icon!);
  assert.deepEqual(color, [64, 255, 0, 0, 255]);
  await tile('Site personal').locator('img').waitFor();
  await call('updateService', 'sp', { icon: 'initials' });
  await tile('Site personal').getByText('SP').waitFor();
  const path = join(folder, 'mine.png');
  writeFileSync(path, readFileSync(join(folder, 'icons', 'sp.site.png')));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as unknown as typeof dialog.showOpenDialog; }, path);
  assert.deepEqual(await call('chooseIcon', 'sp'), { ok: true });
  assert.match((await state()).status.sp?.icon ?? '', /\/own\?/);
  setTitle('(4) Site');
  await call('reload');
  await until(state, (item) => item.status.sp?.unread === 4 && !item.status.sp.loading, 'loaded again');
});

test('workspaces are reordered by dragging their names', async () => {
  const order = async () => (await state()).config.workspaces.map((item) => item.name);
  const [first, second] = await order();
  const title = (name: string) => ui.locator(`nav h2 button[title="${name}"]`);
  await title(second!).dragTo(title(first!));
  await until(order, (value) => value[0] === second, 'moved');
  await call('moveWorkspace', (await state()).config.workspaces[0]!.id, null);
  await until(order, (value) => value.at(-1) === second, 'moved back to the end');
});

test('the bar of the window has room to move it, and the page is under it', async () => {
  await open('Site work');
  assert.equal((await placeOfPage())?.y, 40);
  const drag = (selector: string) => ui.locator(selector).evaluate((item) => getComputedStyle(item).getPropertyValue('app-region'));
  // On the left, as wide as the list of the services.
  const space = (await ui.locator('#drag').boundingBox())!;
  assert.deepEqual([space.x, space.y, space.width, space.height], [0, 0, 236, 40]);
  assert.equal(await drag('header'), 'drag');
  // The rest can still be clicked.
  for (const id of ['#app-menu', '#home', '#address', '#more', '#certificate']) assert.equal(await drag(id), 'no-drag', id);
  // On a Mac the system draws its buttons in the empty space, and has the menu at the top of the screen.
  if (process.platform === 'darwin') return;
  // The buttons of the window, drawn by the system, are not over ours.
  const [free, more] = await ui.evaluate(() => {
    const { windowControlsOverlay } = navigator as unknown as { windowControlsOverlay: { getTitlebarAreaRect(): DOMRect } };
    return [windowControlsOverlay.getTitlebarAreaRect().right, Math.max(...[...document.querySelectorAll('header button')].map((item) => item.getBoundingClientRect().right))];
  });
  assert.ok(more! <= free!, `${more} is beyond ${free}`);
  // The menu of the app has no other place here.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; (globalThis as unknown as { shown: string[] }).shown = this.items.map((item) => item.label); };
  });
  await ui.getByRole('button', { name: 'Menu', exact: true }).click();
  await until(() => app.evaluate(() => (globalThis as unknown as { shown?: string[] }).shown ?? []), (labels) => labels.includes('Service'), 'menu');
});

test('the address is always there, unless the settings hide it', async () => {
  const address = ui.locator('#address');
  await open('Site work');
  assert.equal(await address.isVisible(), true);
  // It has the color of the bar that it is in.
  assert.equal(await ui.locator('#place').evaluate((item) => getComputedStyle(item).backgroundColor), 'rgba(0, 0, 0, 0)');
  // Measured from the sides of the window: a Mac can change its size by itself.
  const margins = async () => {
    const [page, [width, height]] = [await placeOfPage(), await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize())];
    return page ? [page.x, page.y, width! - page.x - page.width, height! - page.y - page.height] : null;
  };
  await until(margins, (now) => String(now) === '236,40,0,0', 'the page fills its place');
  await ui.locator('#settings').click();
  await ui.getByRole('tab', { name: 'General' }).click();
  await ui.getByRole('checkbox', { name: /^Show the address/ }).uncheck();
  await ui.locator('#settings-dialog [data-close]').click();
  await address.waitFor({ state: 'hidden' });
  await until(margins, (now) => String(now) === '236,40,0,0', 'the page does not move');
  // The name stays, and so does a problem with the connection.
  assert.equal(await ui.locator('#title').isVisible(), true);
  assert.equal(await ui.getByRole('button', { name: /not encrypted/i }).isVisible(), true);
  // The shortcut shows it for a moment, without changing the choice.
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((item) => item.getURL().includes('index.html'))!.send('command', { name: 'address' }));
  await address.waitFor();
  await address.evaluate((item) => item.blur());
  await address.waitFor({ state: 'hidden' });
  assert.equal((await state()).config.settings.addressBar, false);
  await call('updateSettings', { addressBar: true });
  await address.waitFor();
});

test('split view: two services side by side, and a click makes one the active', async () => {
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible())
    .map((view) => view.getBounds()).sort((a, b) => a.x - b.x));
  // A small screen makes the window smaller than asked.
  const full = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize()[0]!);
  await open('Site work');
  await call('openBeside', 'sp');
  const [left, right] = await until(visible, (list) => list.length === 2 && list[0]!.x === 236 && list[1]!.x + list[1]!.width === full, 'two pages');
  assert.ok(left!.x + left!.width < right!.x && Math.abs(left!.width - right!.width) < 3, JSON.stringify([left, right]));
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.activeServiceId], ['sw', 'sp']);
  // A click in the other page.
  await app.evaluate(({ session, webContents }, address) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL().startsWith(address) && item.session === session.fromPartition('persist:workspace-w'))!;
    for (const type of ['mouseDown', 'mouseUp'] as const) contents.sendInputEvent({ type, x: 50, y: 300, button: 'left', clickCount: 1 });
  }, site);
  await until(state, (value) => value.config.activeServiceId === 'sw', 'active after a click');
  // The line between them.
  const box = (await ui.locator('#divider').boundingBox())!;
  await ui.mouse.move(box.x + 4, 300);
  await ui.mouse.down();
  await ui.mouse.move(box.x + 104, 300, { steps: 4 });
  await ui.mouse.up();
  await until(visible, (list) => list.length === 2 && list[0]!.width > left!.width + 80, 'wider');
  // Both are in use: neither goes to sleep.
  await call('hibernateOthers');
  assert.ok((await state()).status.sw?.opened && (await state()).status.sp?.opened);
  // Another service takes the place of the active one.
  await call('select', 'bad');
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.split?.right], ['bad', 'sp']);
  await call('select', 'sp');
  // From the menu of the service: the side is chosen at once, and the two can be swapped.
  const choose = async (label: string) => {
    await app.evaluate(({ Menu }, wanted) => {
      const popup = Menu.prototype.popup;
      Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === wanted)!.click(); };
    }, label);
    await call('serviceMenu', 'sp');
  };
  await choose('Open on the left');
  assert.deepEqual([(await state()).config.split?.left, (await state()).config.split?.right], ['sp', 'bad'], 'swapped');
  await choose('Close split view');
  await until(visible, (list) => list.length === 1 && list[0]!.x === 236, 'one page');
  assert.equal((await state()).config.activeServiceId, 'sp');
});

test('Home: what to read, favorites also in pairs, and no page in sight', async () => {
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.filter((view) => view.getVisible()).length);
  const home = ui.getByRole('region', { name: 'Home' });
  await open('Site personal');
  await inPage(site, 'navigator.setAppBadge(3)');
  await until(state, (value) => Object.values(value.status).some((item) => item.unread === 3), 'unread');
  // A pair is kept from the menu of one of the two.
  await open('Site personal');
  await call('openBeside', 'bad');
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function run(this: Electron.Menu) { Menu.prototype.popup = popup; this.items.find((item) => item.label === 'Keep this pair on Home')!.click(); };
  });
  await call('serviceMenu', 'sp');
  await ui.getByRole('button', { name: 'Home', exact: true }).click();
  await home.waitFor();
  await until(visible, (count) => count === 0, 'no page');
  // The bar of the window stays, with nothing about a service in it.
  await ui.locator('#title').waitFor({ state: 'hidden' });
  assert.equal(await ui.locator('header button:visible').count(), process.platform === 'darwin' ? 0 : 1);
  assert.equal((await state()).status.sp?.opened, true, 'the services go on');
  // Never who or what.
  await inPage(site, `new Notification('Anna Secret', { body: 'private words' }); 1`);
  await until(state, (value) => value.notifications[0]?.title === 'Anna Secret', 'notification');
  assert.doesNotMatch(await home.innerText(), /Anna|private/);
  await home.getByRole('button', { name: 'Add a favorite' }).click();
  await ui.locator('#switch-text').fill('site work');
  await ui.keyboard.press('Enter');
  await home.getByRole('button', { name: 'Site work', exact: true }).waitFor();
  await home.getByRole('button', { name: 'Site personal and Broken certificate' }).click();
  await until(state, (value) => value.config.split?.left === 'sp' && value.config.split.right === 'bad', 'pair');
  assert.equal((await state()).config.favorites.length, 2);
  await call('goHome');
  await home.getByRole('button', { name: /unread/ }).first().click();
  await until(state, (value) => value.config.activeServiceId !== null && value.config.split === null, 'opened from the list');
  await call('select', 'sp');
  await home.waitFor({ state: 'hidden' });
});

test('the address can be read and copied, not changed', async () => {
  await open('Site work');
  const field = ui.getByLabel('Address', { exact: true });
  // The interface is told of a change a moment later.
  await until(() => field.inputValue(), (value) => value.startsWith(site), 'address');
  assert.equal(await field.evaluate((input: HTMLInputElement) => input.readOnly), true);
  await ui.getByRole('button', { name: 'Copy address' }).click();
  await until(() => app.evaluate(({ clipboard }) => clipboard.readText()), (text) => text.startsWith(site), 'copied');
});

test('a click is not lost when the bar changes under the finger', async () => {
  const badge = (count: number) => inPage(site, `navigator.setAppBadge(${count})`);
  const press = async (target: Locator, during: () => Promise<unknown>) => {
    // Drawn again in this moment it has no place.
    const box = (await until(() => target.boundingBox(), (value) => value !== null, 'its place'))!;
    await ui.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ui.mouse.down();
    await during();
    await pause(200);
    await ui.mouse.up();
  };
  await open('Site personal');
  await open('Site work');
  await press(tile('Site personal'), () => badge(41));
  await until(state, (value) => value.config.activeServiceId === 'sp', 'opened');
  // What changed meanwhile is drawn after the click.
  await until(() => ui.locator('#groups .unread').allTextContents(), (list) => list.includes('41'), 'the count');
});

test('states are icons, visible also in the narrow bar', async () => {
  await open('Site work');
  await until(state, ({ status }) => status.sw?.unread === 4, 'unread');
  await open('Site personal');
  await call('hibernate', 'sw');
  await call('updateService', 'sw', { muted: true });
  await call('updateSettings', { bar: { position: 'left', size: 68 } });
  await ui.locator('body[data-compact]').waitFor();
  assert.equal(await tile('Site work').locator('.i-mute').isVisible(), true);
  // Asleep with something to read: the count turns gray, in place of the icon.
  assert.equal(await tile('Site work').locator('.unread.asleep').isVisible(), true);
  assert.equal(await tile('Site work').locator('.i-sleep').count(), 0);
  assert.match(await tile('Site work').getAttribute('title') ?? '', /asleep, muted/);
  await call('updateService', 'sw', { muted: false });
  await call('updateSettings', { bar: { position: 'left', size: 236 } });

  // With nothing to read there is the icon, and awake the count has its color.
  setTitle('Site');
  await open('Site work');
  await until(state, (value) => value.status.sw?.unread === 0, 'nothing to read');
  await open('Site personal');
  await call('hibernate', 'sw');
  await tile('Site work').locator('.i-sleep').waitFor();
  assert.equal(await tile('Site personal').locator('.unread:not(.asleep)').count(), 1);
});

test('quick switch opens a service from the keyboard', async () => {
  // Over a page it is a dialog. On Home it is the field of Home.
  await open('Site work');
  await ui.getByRole('button', { name: 'Switch to' }).click();
  await ui.getByRole('combobox', { name: 'Service or workspace' }).fill('site pers');
  await ui.keyboard.press('Enter');
  await until(state, (value) => value.config.activeServiceId === 'sp', 'switched');
  await pause(300);
  assert.equal(await ui.locator('dialog[open]').count(), 0);
});

test('theme reaches the pages, and dark colors can be forced', async () => {
  await open('Site personal');
  const dark = () => inPage(site, `matchMedia('(prefers-color-scheme: dark)').matches`);
  await call('updateSettings', { theme: 'black' });
  await until(dark, (value) => value === true, 'dark page');
  await until(() => ui.evaluate(() => getComputedStyle(document.body).backgroundColor), (value) => value === 'rgb(0, 0, 0)', 'black app');
  await call('updateSettings', { palettes: { light: 'forest', dark: 'forest', black: '#aa3366' } });
  await until(() => ui.evaluate(() => document.documentElement.style.getPropertyValue('--accent')), (value) => value !== '' && value !== '#7fd0ba', 'color of the user');
  await call('updateService', 'sp', { forceDark: true });
  const inverted = () => inPage(site, `getComputedStyle(document.documentElement).filter`);
  await until(inverted, (value) => String(value).includes('invert'), 'forced dark');
  await call('updateSettings', { theme: 'light' });
  await until(inverted, (value) => value === 'none', 'back to light');
  assert.equal(await dark(), false);
});

test('the theme is chosen beside its colors', async () => {
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = ui.locator('#settings-dialog');
  await dialog.getByRole('tab', { name: 'Colors' }).click();
  await dialog.getByLabel('Theme', { exact: true }).selectOption({ label: 'Dark' });
  await until(state, (value) => value.config.settings.theme === 'dark', 'dark');
  await dialog.getByLabel('Theme', { exact: true }).selectOption({ label: 'Light' });
  await dialog.getByRole('tab', { name: 'General' }).click();
  assert.equal(await dialog.getByLabel('Theme', { exact: true }).count(), 0);
  await dialog.locator('[data-close]').click();
});

test('the bar moves to the top and to the right, and pages follow', async () => {
  await open('Site work');
  const place = placeOfPage;
  await call('updateSettings', { bar: { position: 'top', size: 236 } });
  await until(place, (bounds) => bounds?.x === 0 && bounds.y === 92, 'top');
  await call('updateSettings', { bar: { position: 'right', size: 80 } });
  await until(place, (bounds) => bounds?.x === 0 && bounds.y === 40, 'right');
  await ui.locator('body[data-bar=right][data-compact]').waitFor();
  // Dragging the edge changes the width.
  const box = (await ui.locator('#edge').boundingBox())!;
  await ui.mouse.move(box.x + 3, 300);
  await ui.mouse.down();
  await ui.mouse.move((box.x - 117), 300, { steps: 4 });
  await ui.mouse.up();
  await until(state, (value) => value.config.settings.bar.size === 197, 'dragged');
});

test('the language changes at once, in the interface and in the menus, and names stay', async () => {
  await ui.locator('#settings').click();
  await ui.getByRole('combobox', { name: 'Language' }).selectOption('it');
  await ui.getByRole('heading', { name: 'Impostazioni' }).waitFor();
  assert.equal(await ui.getByRole('combobox', { name: 'Lingua' }).inputValue(), 'it');
  assert.ok(await ui.getByRole('tab', { name: 'Memoria e batteria' }).isVisible());
  assert.equal(await ui.locator('html').getAttribute('lang'), 'it');
  assert.equal(await ui.locator('#reload').getAttribute('title'), 'Ricarica');
  assert.ok(await ui.locator('nav').getByText('Site work', { exact: true }).count() > 0, 'a name of the user is not translated');
  const labels = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map((item) => item.label));
  assert.ok((await labels()).includes('Servizio'));
  await ui.locator('#settings-dialog [data-close]').click();

  // A form must work in every language, not only be shown in it.
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((item) => item.getURL().includes('index.html'))!.send('command', { name: 'edit', serviceId: 'sw' }));
  await ui.locator('#service-form [name=name]').fill('Sito');
  await ui.getByRole('button', { name: 'Salva', exact: true }).click();
  await until(state, (value) => value.config.services.some((item) => item.id === 'sw' && item.name === 'Sito'), 'saved in Italian');
  await call('updateService', 'sw', { name: 'Site work' });
  await ui.locator('#settings').click();

  await ui.getByRole('combobox', { name: 'Lingua' }).selectOption('en');
  await ui.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  assert.equal(await ui.locator('#reload').getAttribute('title'), 'Reload');
  assert.ok((await labels()).includes('Service'));
  await ui.locator('#settings-dialog [data-close]').click();
});

/** Two assistants: one has a text box that comes late, the other a box as those of rich editors. The third asks to sign in. */
function assistants(): { asked: string[]; server: Server } {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    if (request.url === '/asked') return void request.on('data', (part) => asked.push(String(part))).on('end', () => response.end());
    response.setHeader('content-type', 'text/html');
    const send = `(event, text) => { if (event.key !== 'Enter') return; event.preventDefault(); navigator.sendBeacon('/asked', location.pathname + ' ' + text); }`;
    if (request.url === '/one') return void response.end(`<title>One</title><script>setTimeout(() => { const box = document.createElement('textarea'); box.onkeydown = (event) => (${send})(event, box.value); document.body.append(box); }, 700);</script>`);
    if (request.url === '/two') return void response.end(`<title>Two</title><input type="search"><div id="box" contenteditable="true" style="width:300px;height:60px"></div><script>const box = document.getElementById('box'); box.onkeydown = (event) => (${send})(event, box.innerText);</script>`);
    if (request.url === '/warning') return void response.end('<title>Warning</title><textarea></textarea><div role="dialog" aria-modal="true">Take care</div>');
    // As the editors of real sites: the hint is an element, and the box is drawn anew after a while. The page never ends loading.
    if (request.url === '/slow') {
      return void response.write(`<title>Slow</title><div id="place"></div><script>const send = ${send};
        const put = () => { place.innerHTML = '<div contenteditable="true" style="width:300px;height:60px"><p data-placeholder="How can I help?">How can I help?</p></div>'; const box = place.firstChild;
          box.addEventListener('beforeinput', (event) => { event.preventDefault(); box.textContent = (box.querySelector('p') ? '' : box.textContent) + (event.data ?? ''); }); box.onkeydown = (event) => send(event, box.innerText); };
        put(); setInterval(() => { if (document.activeElement === document.body) return; if (!window.again) { window.again = true; setTimeout(put, 900); } }, 50);</script>`);
    }
    if (request.url === '/draft') return void response.end('<title>Draft</title><textarea>not finished</textarea>');
    response.writeHead(404).end();
  });
  return { asked, server };
}

test('a question from Home goes to two services side by side, once', { timeout: 60_000 }, async () => {
  const { asked, server } = assistants();
  const base = `http://localhost:${await listen(server)}`;
  const add = (name: string, path: string) => addSite(name, `${base}/${path}`, { quiet: true });
  const [left, right, draft, warning] = [await add('One', 'one'), await add('Two', 'two'), await add('Draft', 'draft'), await add('Warning', 'warning')];
  await call('updateSettings', { ask: { left, right, send: true } });
  await call('goHome');
  const ask = async (question: string): Promise<void> => {
    // On Home the list opens under the field, with no dialog.
    await ui.getByRole('combobox', { name: 'Open a service or ask a question' }).click();
    await ui.getByRole('option', { name: 'Site personal' }).waitFor();
    assert.equal(await ui.locator('dialog[open]').count(), 0);
    await ui.keyboard.type(question);
    await ui.getByRole('option', { name: /^Ask One/ }).waitFor();
    await ui.keyboard.press('Enter');
  };
  await ask('What is "2 + 2"?');
  await until(async () => [...asked].sort(), (list) => list.length === 2, 'both asked');
  assert.deepEqual([...asked].sort(), ['/one What is "2 + 2"?', '/two What is "2 + 2"?']);
  // In pages of their own: nothing changed for the services.
  const { search, config } = await state();
  assert.deepEqual([search?.isShown, search?.pages.map((page) => page.name)], [true, ['One', 'Two']]);
  assert.deepEqual([config.split, config.activeServiceId], [null, null]);
  assert.equal(await ui.locator('#notice').isVisible(), false);

  // Without sending: the text waits in the page. What the user had begun is never mixed with it.
  asked.length = 0;
  await call('updateSettings', { ask: { left, right: draft, send: false } });
  await call('goHome');
  await ask('Second question');
  // The page of the first question is closed for the new one: it can go away while it is read.
  await until(() => inPage(`${base}/one`, 'document.querySelector("textarea")?.value ?? ""').catch(() => ''), (text) => text === 'Second question', 'written');
  await until(() => ui.locator('#notice').textContent(), (text) => text === 'There is already a text in Draft. The question is copied: paste it there.', 'told', 30_000);
  assert.equal(await inPage(`${base}/draft`, 'document.querySelector("textarea").value'), 'not finished');
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'Second question');
  assert.deepEqual(asked, []);

  // The button of the bar asks from any page. The name of a service is a question too, there.
  asked.length = 0;
  await call('updateSettings', { ask: { left, right, send: true } });
  await open('Site work');
  await ui.getByRole('button', { name: 'Ask', exact: true }).click();
  await ui.getByPlaceholder('Ask One and Two').fill('Site');
  assert.equal(await ui.locator('#switch-list').getByRole('option').count(), 1);
  await ui.keyboard.press('Enter');
  await until(async () => [...asked].sort(), (list) => list.length === 2, 'asked from the bar');
  assert.deepEqual([...asked].sort(), ['/one Site', '/two Site']);
  await call('setNetworkOff', true);
  await ui.locator('#ask').waitFor({ state: 'hidden' });
  await answerDialogs(0);
  await call('setNetworkOff', false);
  await ui.locator('#ask').waitFor();

  // Nor is anything written under a warning of the site.
  await call('updateSettings', { ask: { left: warning, right: warning, send: true } });
  // It goes on waiting when the test ends, and the app closes.
  call('ask', 'Third question').catch(() => undefined);
  await until(() => urls(), (list) => list.some((url) => url.endsWith('/warning')), 'opened');
  await pause(2_500);
  assert.equal(await inPage(`${base}/warning`, 'document.querySelector("textarea").value'), '');
});

test('on Home a service is opened from the list under the field', async () => {
  await call('goHome');
  const field = ui.getByRole('combobox', { name: /^Open a service/ });
  const options = ui.locator('#home-list').getByRole('option');
  await field.click();
  await until(() => options.count(), (count) => count === 3, 'all the services');
  // Looking elsewhere closes the list and keeps the words, Esc forgets them.
  await field.fill('site');
  await ui.locator('#greeting').click();
  await until(() => options.count(), (count) => count === 0, 'closed');
  assert.equal(await field.inputValue(), 'site');
  await field.click();
  await until(() => options.count(), (count) => count === 2, 'the same words');
  await ui.keyboard.press('Escape');
  assert.deepEqual([await options.count(), await field.inputValue()], [0, '']);
  // The shortcut goes there too, and a click chooses.
  await app.evaluate(({ Menu }) => { for (const item of Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? [])) if (item.accelerator === 'CmdOrCtrl+K') item.click(); });
  await until(() => options.count(), (count) => count === 3, 'opened by the shortcut');
  assert.equal(await ui.locator('dialog[open]').count(), 0);
  await options.filter({ hasText: 'Site personal' }).click();
  await until(state, (value) => value.config.activeServiceId === 'sp', 'opened');
  await call('goHome');
  assert.equal(await field.inputValue(), '');
});

test('who gets the question is chosen under it and kept', { timeout: 90_000 }, async () => {
  const { asked, server } = assistants();
  const base = `http://localhost:${await listen(server)}`;
  const ids: Record<string, string> = {};
  for (const [name, path, keep] of [['One', 'one', '/*'], ['Two', 'two', '/*'], ['Slow', 'slow', '/elsewhere/*']]) {
    ids[name!] = await addSite(name!, `${base}/${path}`, { quiet: true, keep: new URL(base).host + keep });
  }
  await call('updateSettings', { ask: { left: ids.One, right: ids.Two, send: true } });
  await ui.getByRole('button', { name: 'Ask', exact: true }).click();
  await ui.locator('#ask-who').getByRole('combobox', { name: 'Left' }).selectOption({ label: 'Slow (Work)' });
  await ui.getByPlaceholder('Ask Slow and Two').fill('Third question');
  await ui.keyboard.press('Enter');
  await until(async () => [...asked].sort(), (list) => list.length === 2, 'asked', 30_000);
  assert.deepEqual([...asked].sort(), ['/slow Third question', '/two Third question']);
  assert.deepEqual((await state()).config.settings.ask, { left: ids.Slow, right: ids.Two, send: true });

  await ui.getByRole('button', { name: 'Close search' }).click();
  await until(state, (value) => value.search === null, 'closed');

  // Only one.
  asked.length = 0;
  await ui.getByRole('button', { name: 'Ask', exact: true }).click();
  await ui.locator('#ask-who').getByRole('combobox', { name: 'Left' }).selectOption({ label: 'One (Work)' });
  await ui.locator('#ask-who').getByRole('combobox', { name: 'Right' }).selectOption({ label: 'Only one service' });
  await ui.getByPlaceholder('Ask One', { exact: true }).fill('Alone');
  await ui.keyboard.press('Enter');
  await until(async () => asked, (list) => list.length === 1, 'asked one');
  assert.deepEqual([asked, (await state()).search?.pages.length], [['/one Alone'], 1]);
});

test('a box drawn again just before Return does not lose the question, nor send it twice', { timeout: 60_000 }, async () => {
  const { asked, server } = assistants();
  const base = `http://localhost:${await listen(server)}`;
  const id = await addSite('Two', `${base}/two`, { quiet: true });
  await call('updateSettings', { ask: { left: id, right: id, send: true } });
  // The first keys wait until the page has put another box in the place of the one with the text.
  await app.evaluate(({ app: electron }) => electron.once('web-contents-created', (_event, contents) => {
    const send = contents.sendInputEvent.bind(contents);
    let drawn: Promise<unknown> | undefined;
    contents.sendInputEvent = (event) => {
      drawn ??= contents.executeJavaScript('{ const old = document.getElementById("box"); const box = old.cloneNode(); box.onkeydown = (event) => { if (event.key === "Enter") { event.preventDefault(); navigator.sendBeacon("/asked", "again " + box.innerText); box.textContent = ""; } }; old.replaceWith(box); } 1');
      void drawn.then(() => send(event));
    };
  }));
  assert.deepEqual(await call('ask', 'Lost?'), { ok: true });
  await until(async () => asked, (list) => list.length > 0, 'asked');
  await pause(1_500);
  assert.deepEqual(asked, ['again Lost?']);
});

test('the answers are in pages apart, with the same sign-in, and closing them leaves all as it was', { timeout: 60_000 }, async () => {
  const { asked, server } = assistants();
  const base = `http://localhost:${await listen(server)}`;
  const id = await addSite('Two', `${base}/two`, { quiet: true });
  await call('updateSettings', { ask: { left: id, right: id, send: true } });
  await open('Two');
  // Something in the page of the service that would be lost if it was used, and a cookie as a sign-in.
  await inPage(`${base}/two`, 'document.cookie = "user=anna"; document.getElementById("box").textContent = "my draft"; window.mine = true; 1');
  await call('openBeside', 'sp');
  await until(state, (value) => value.status.sp?.opened === true && !value.status.sp.loading, 'beside');
  const before = (await state()).config;
  const pages = (await urls()).length;

  void call('ask', 'Where?');
  await until(async () => asked, (list) => list.length === 1, 'asked');
  assert.equal((await urls()).length, pages + 1);
  const all = await app.evaluate(({ webContents }, start) => Promise.all(webContents.getAllWebContents().filter((item) => item.getURL().startsWith(start))
    .map((item) => item.executeJavaScript('[Boolean(window.mine), document.cookie, document.getElementById("box").textContent]'))), `${base}/two`) as Array<[boolean, string, string]>;
  assert.deepEqual(all.sort((a, b) => Number(b[0]) - Number(a[0])), [[true, 'user=anna', 'my draft'], [false, 'user=anna', 'Where?']]);

  assert.deepEqual((await state()).config, before);

  // Looking at a service keeps the answers.
  await tile('Site work').click();
  await until(state, (value) => value.search?.isShown === false && value.config.activeServiceId === 'sw', 'a service in the meantime');
  await tile('Site personal').click();
  await ui.getByRole('button', { name: 'Answers to: Where?' }).click();
  await until(state, (value) => value.search?.isShown === true, 'again');
  await ui.getByRole('button', { name: 'Close search' }).click();
  await until(state, (value) => value.search === null, 'closed');
  assert.equal(await inPage(`${base}/two`, 'document.getElementById("box").textContent'), 'my draft');
  await until(async () => (await urls()).filter((url) => url.startsWith(`${base}/two`)).length, (count) => count === 1, 'the page is gone');

  // The network switch closes them too.
  const last = call('ask', 'Again?');
  await until(async () => asked, (list) => list.length === 2, 'asked again');
  await call('setNetworkOff', true);
  assert.equal((await state()).search, null);
  // It ends quietly, and before the app closes.
  assert.deepEqual(await last, { ok: true });
});

test('Enter that ends a word in Chinese or Japanese does not open or ask anything', async () => {
  await call('goHome');
  const field = ui.getByRole('combobox', { name: /^Open a service/ });
  await field.fill('site');
  await until(() => ui.locator('#home-list').getByRole('option').count(), (count) => count === 2, 'the list');
  // What the browser sends while the characters are still being chosen.
  const press = (key: string) => field.evaluate((input, name) => { input.dispatchEvent(new KeyboardEvent('keydown', { key: name, isComposing: true, bubbles: true, cancelable: true })); }, key);
  await press('Enter');
  await press('Escape');
  await pause(300);
  assert.equal((await state()).config.activeServiceId, null);
  assert.equal(await field.inputValue(), 'site');
  await field.press('Enter');
  await until(state, (value) => value.config.activeServiceId === 'sw', 'a real Enter opens');
});

test('while a question of the app is open, what happens elsewhere is kept, and the lock wins', async () => {
  /** The next question waits until it is answered. */
  const ask = () => app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (() => new Promise((done) => { (globalThis as unknown as { reply: () => void }).reply = () => done({ response: 0, checkboxChecked: false }); })) as unknown as typeof dialog.showMessageBox;
  });
  const reply = () => app.evaluate(() => (globalThis as unknown as { reply: () => void }).reply());
  await call('setPin', '', '2468');
  for (const [action, id] of [['removeService', 'sp'], ['removeWorkspace', 'p']] as const) {
    await ask();
    const answer = call(action, id);
    await pause(200);
    await call('lock');
    await reply();
    await answer;
    await call('unlock', '2468');
    const { config } = await until(state, (value) => !value.locked, 'open again');
    assert.deepEqual([config.workspaces.length, config.services.length], [2, 3], `${action} does nothing behind the lock`);
  }
  await ask();
  const answer = call('removeWorkspace', 'p');
  await pause(200);
  await call('updateService', 'sw', { name: 'Changed meanwhile' });
  await reply();
  assert.deepEqual(await answer, { ok: true });
  const { config } = await until(state, (value) => value.config.workspaces.length === 1, 'removed');
  assert.deepEqual(config.services.map((item) => item.name), ['Changed meanwhile', 'Broken certificate']);
});

test('the settings tell the version of the app and its date, on every tab', async () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const { date } = JSON.parse(readFileSync('dist/src/main/release.json', 'utf8')) as { date: string };
  await ui.getByRole('button', { name: 'Settings', exact: true }).click();
  const text = (await ui.locator('#version').textContent())!;
  assert.ok(text.startsWith(`WebAppDesk ${version} · `), text);
  // Written for people, in their language: the year and the day are there in any case.
  assert.ok(text.includes(date.slice(0, 4)) && text.includes(String(Number(date.slice(8)))), text);
  await ui.getByRole('tab', { name: 'Privacy' }).click();
  assert.ok(await ui.locator('#version').isVisible());
  await call('updateSettings', { language: 'it' });
  await until(() => ui.locator('#version').textContent(), (value) => value !== text, 'the date in Italian');
  if (process.env.WAD_SHOT) await ui.screenshot({ path: process.env.WAD_SHOT });
});
