/** Asks the password for a proxy or a site. */
import { t } from '../core/i18n.js';
import { desk, state } from './context.js';
import { openDialog } from './dialogs.js';
import { find } from './dom.js';

const loginForm = find<HTMLFormElement>('#login-form');
const loginDialog = find<HTMLDialogElement>('#login-dialog');
let loginId: number | null = null;

export function drawLogin(): void {
  const { login } = state;
  if (state.locked || state.privacy) return;
  if (loginDialog.open && login?.id !== loginId) {
    // The page that asked is closed: there is nothing left to answer.
    loginDialog.dataset.answered = 'yes';
    loginDialog.close();
  }
  if (!login || loginId === login.id) return;
  // The user is doing something else: ask when it is finished.
  if (document.querySelector('dialog[open]')) return;
  loginId = login.id;
  loginForm.reset();
  find('#login-title').textContent = login.isProxy ? t('The proxy asks for a password') : t('This site asks for a password');
  find('#login-text').textContent = login.host;
  openDialog('#login-dialog');
}
loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const id = loginId;
  if (id !== null) void desk.answerLogin(id, String(data.get('user')), String(data.get('password')));
  loginForm.reset();
  loginDialog.dataset.answered = 'yes';
  loginDialog.close();
});
loginDialog.addEventListener('close', () => {
  // Covered by Privacy mode or by the lock: the question comes back later.
  if (!loginDialog.dataset.answered && loginId !== null) {
    if (state.locked || state.privacy) loginId = null;
    else void desk.answerLogin(loginId, null, '');
  }
  delete loginDialog.dataset.answered;
});
