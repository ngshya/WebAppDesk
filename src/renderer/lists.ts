/** What the dialogs list: notifications, downloads, memory and certificate. */
import { mark, t } from '../core/i18n.js';
import type { NotificationReason } from '../core/model.js';
import { explain } from './certificate-text.js';
import { activeService, code, desk, serviceById, services, size, state, time, whenChanged, workspaceOf } from './context.js';
import { button, find, make } from './dom.js';

const REASONS: Record<NotificationReason, string> = {
  shown: mark('Shown'), privacy: mark('Held back by Privacy mode'), quiet: mark('Held back by do not disturb'), service: mark('Off for this service'), filter: mark('Stopped by the filter'), hours: mark('Outside the hours'), system: mark('Refused by the system'),
};

export function drawLists(): void {
  const empty = (text: string): HTMLElement => make('p', 'hint', text);
  find('#refused').hidden = !state.notificationsRefused;
  const unread = services().map((service) => ({ id: service.id, count: state.status[service.id]?.unread ?? 0 })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  whenChanged('unread', [unread, services().map((item) => item.name), unread.map((item) => state.status[item.id]?.icon)], () => {
    find('#unread-list').replaceChildren(...unread.map(({ id, count }) => {
      const service = serviceById(id)!;
      return make('div', 'item', code(service), make('div', 'text', make('strong', '', service.name), make('div', 'hint', workspaceOf(service)?.name ?? '')),
        make('span', 'unread', String(count)), button(t('Open'), () => { find<HTMLDialogElement>('#notifications-dialog').close(); return desk.select(id); }));
    }));
    if (unread.length === 0) find('#unread-list').append(empty(t('Nothing to read. Services closed since the app was opened are not counted.')));
  });
  whenChanged('notifications', state.notifications, () => {
    find('#notifications-list').replaceChildren(...state.notifications.map((item) => {
      const service = serviceById(item.serviceId);
      const row = make('div', `item${item.highlight ? ' star' : ''}`, service ? code(service) : null,
        make('div', 'text', make('strong', '', item.title || service?.name || ''), make('div', '', item.body)),
        make('div', 'side', time(item.at), make('div', '', t(REASONS[item.reason]))));
      if (service) row.append(button(t('Open'), () => { find<HTMLDialogElement>('#notifications-dialog').close(); return desk.select(service.id); }));
      return row;
    }));
    if (state.notifications.length === 0) find('#notifications-list').append(empty(t('None yet.')));
  });
  whenChanged('downloads', state.downloads, () => {
    const words = { running: t('Downloading'), done: t('Done'), failed: t('Failed'), cancelled: t('Cancelled') };
    find('#downloads-list').replaceChildren(...state.downloads.map((item) => make('div', 'item',
      make('div', 'text', make('strong', '', item.name), make('div', 'hint', item.state === 'running' && item.total
        ? t('{percent}% of {size}', { percent: Math.floor((item.received / item.total) * 100), size: size(item.total / 1024) }) : `${words[item.state]}, ${size(item.received / 1024)}`)),
      item.state === 'running' && button(t('Cancel'), () => desk.download(item.id, 'cancel')),
      item.canOpen && button(t('Open'), () => desk.download(item.id, 'open')),
      item.state === 'done' && button(t('Show in folder'), () => desk.download(item.id, 'show')),
      item.state !== 'running' && button(t('Remove from list'), () => desk.download(item.id, 'forget')))));
    if (state.downloads.length === 0) find('#downloads-list').append(empty(t('None yet. Files go to the Downloads folder.')));
  });
  whenChanged('memory', state.memory, () => {
    const { memory } = state;
    if (!memory) return;
    find('#memory-title').textContent = t('Memory {size}, processor {percent}%', { size: size(memory.totalKb), percent: memory.cpu.toFixed(1) });
    find('#memory-list').replaceChildren(
      ...memory.rows.map((row) => make('div', 'item',
        make('div', 'text', row.serviceIds.map((id) => serviceById(id)?.name ?? '').join(', ')), make('div', '', size(row.kb)), make('div', 'side', `${row.cpu.toFixed(1)}%`),
        button(t('Hibernate'), async () => { for (const id of row.serviceIds) await desk.hibernate(id); }))),
      make('div', 'item', make('div', 'text', t('WebAppDesk itself')), make('div', '', size(memory.appKb)), make('div', 'side', `${memory.appCpu.toFixed(1)}%`)));
    find('#memory-gpu').textContent = memory.gpu ? t('Pages are drawn by the graphics card.') : t('The graphics card is not in use: the processor draws the pages and works more.');
  });
}

export function drawCertificate(): void {
  const service = activeService();
  const status = service && state.status[service.id];
  const info = status?.certificate ?? null;
  const { title, text } = explain(info);
  find('#certificate-title').textContent = title;
  find('#certificate-text').textContent = text;

  // Filled only when a certificate has been read.
  const rows: Array<[string, string]> = info?.checkedAt ? [
    [t('Site'), info.host], [t('Issued to'), info.subject], [t('Issued by'), info.issuer],
    [t('Chain'), info.chain.join(' < ')], [t('Valid'), t('{from} to {to}', { from: time(info.validFrom), to: time(info.validTo) })],
    [t('Fingerprint'), info.fingerprint], [t('Checked'), time(info.checkedAt)],
  ] : [];
  find('#certificate-details').replaceChildren(...rows.flatMap(([name, value]) => [make('dt', '', name), make('dd', '', value)]));

  const others = status?.otherLocalHosts ?? [];
  const list = others.slice(0, 20).join(', ');
  const shown = others.length > 20 ? t('{names} and {count} more', { names: list, count: others.length - 20 }) : list;
  find('#certificate-others').textContent = others.length
    ? t('Other addresses contacted by this workspace with a certificate added to this computer: {names}', { names: shown }) : '';
  find<HTMLButtonElement>('#check').hidden = info?.verdict === 'none';
}
