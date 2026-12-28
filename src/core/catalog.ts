/** Ready-made services. Any other site can be added by hand. */

export interface CatalogEntry {
  name: string;
  code: string;
  category: 'AI assistants' | 'Chat' | 'Mail and work' | 'Notes and files' | 'Media and reading';
  startUrl: string;
  keep: string[];
  auth: string[];
  /** It receives messages, so putting it to sleep has a cost for the user. */
  messages: boolean;
  /** What the user should know before adding it. */
  note?: string;
}

const GOOGLE = ['accounts.google.com/*', 'accounts.youtube.com/*'];
const APPLE = ['appleid.apple.com/*', 'idmsa.apple.com/*', 'account.apple.com/*'];
const INFOMANIAK = ['login.infomaniak.com/*'];
const MICROSOFT = ['login.microsoftonline.com/*', 'login.live.com/*', 'login.microsoft.com/*', '*.login.microsoft.com/*'];

/** Microsoft moves its users from one of these to another. */
const COPILOT = ['copilot.com/*', 'www.copilot.com/*', 'copilot.microsoft.com/*', 'copilot.cloud.microsoft/*', 'm365.cloud.microsoft/*'];

const entry = (
  category: CatalogEntry['category'], code: string, name: string,
  startUrl: string, keep: string[], auth: string[] = [], more: { messages?: boolean; note?: string } = {},
): CatalogEntry => ({ category, code, name, startUrl, keep, auth, messages: category === 'Chat', ...more });
const MESSAGES = { messages: true };

export const CATALOG: readonly CatalogEntry[] = [
  entry('AI assistants', 'CL', 'Claude', 'https://claude.ai/new', ['claude.ai/*'], [...GOOGLE, ...APPLE]),
  entry('AI assistants', 'GE', 'Gemini', 'https://gemini.google.com/app', ['gemini.google.com/*'], GOOGLE),
  // Its web version. The programs for the computer are something else.
  entry('AI assistants', 'AG', 'Antigravity', 'https://antigravity.google.com/', ['antigravity.google.com/*'], GOOGLE),
  entry('AI assistants', 'CG', 'ChatGPT', 'https://chatgpt.com/', ['chatgpt.com/*'], ['auth.openai.com/*', ...GOOGLE, ...APPLE, ...MICROSOFT]),
  entry('AI assistants', 'PE', 'Perplexity', 'https://www.perplexity.ai/', ['www.perplexity.ai/*'], [...GOOGLE, ...APPLE]),
  entry('AI assistants', 'CO', 'Copilot', 'https://copilot.com/', COPILOT, [...MICROSOFT, ...GOOGLE, ...APPLE]),
  entry('AI assistants', 'CW', 'Copilot for work', 'https://copilot.cloud.microsoft/', COPILOT, MICROSOFT),
  entry('Chat', 'WA', 'WhatsApp', 'https://web.whatsapp.com/', ['web.whatsapp.com/*']),
  entry('Chat', 'TG', 'Telegram', 'https://web.telegram.org/', ['web.telegram.org/*']),
  entry('Chat', 'SL', 'Slack', 'https://app.slack.com/client', ['*.slack.com/*', 'slack.com/*'], [...GOOGLE, ...APPLE]),
  entry('Chat', 'TE', 'Teams', 'https://teams.cloud.microsoft/', ['teams.cloud.microsoft/*', 'teams.microsoft.com/*', 'teams.live.com/*'], MICROSOFT),
  entry('Chat', 'DI', 'Discord', 'https://discord.com/app', ['discord.com/*']),
  entry('Chat', 'ME', 'Messenger', 'https://www.messenger.com/', ['www.messenger.com/*'], ['www.facebook.com/login*']),
  entry('Chat', 'WE', 'WeChat', 'https://web.wechat.com/', ['web.wechat.com/*', 'wx.qq.com/*', '*.wx.qq.com/*'], [], { note: 'WeChat does not allow the web version for every account.' }),
  entry('Chat', 'SM', 'Google Messages', 'https://messages.google.com/web', ['messages.google.com/*'], GOOGLE),
  entry('Mail and work', 'GM', 'Gmail', 'https://mail.google.com/', ['mail.google.com/*'], GOOGLE, MESSAGES),
  entry('Mail and work', 'OU', 'Outlook', 'https://outlook.office.com/mail/', ['outlook.office.com/*', 'outlook.office365.com/*', 'outlook.live.com/*', 'outlook.cloud.microsoft/*'], MICROSOFT, MESSAGES),
  entry('Mail and work', 'CA', 'Google Calendar', 'https://calendar.google.com/', ['calendar.google.com/*'], GOOGLE, MESSAGES),
  entry('Mail and work', 'IM', 'Infomaniak Mail', 'https://mail.infomaniak.com/', ['mail.infomaniak.com/*', 'ksuite.infomaniak.com/*'], INFOMANIAK, MESSAGES),
  entry('Notes and files', 'KD', 'Infomaniak kDrive', 'https://kdrive.infomaniak.com/', ['kdrive.infomaniak.com/*', 'ksuite.infomaniak.com/*'], INFOMANIAK),
  entry('Notes and files', 'IN', 'iCloud Notes', 'https://www.icloud.com/notes', ['www.icloud.com/*'], APPLE),
  entry('Notes and files', 'KE', 'Google Keep', 'https://keep.google.com/', ['keep.google.com/*'], GOOGLE),
  entry('Mail and work', 'NO', 'Notion', 'https://www.notion.so/', ['*.notion.so/*', 'app.notion.com/*'], [...GOOGLE, ...APPLE, ...MICROSOFT]),
  entry('Mail and work', 'GH', 'GitHub', 'https://github.com/', ['github.com/*'], [...GOOGLE, ...APPLE]),
  entry('Mail and work', 'LI', 'LinkedIn', 'https://www.linkedin.com/', ['www.linkedin.com/*'], [...GOOGLE, ...APPLE, ...MICROSOFT], MESSAGES),
  entry('Media and reading', 'MA', 'Google Maps', 'https://www.google.com/maps', ['www.google.com/maps*', 'maps.google.com/*'], GOOGLE),
  entry('Media and reading', 'YT', 'YouTube', 'https://www.youtube.com/', ['www.youtube.com/*', 'youtu.be/*'], GOOGLE),
  entry('Media and reading', 'KI', 'Kindle', 'https://leggi.amazon.it/', ['leggi.amazon.it/*', 'read.amazon.com/*'], ['www.amazon.it/ap/*', 'www.amazon.com/ap/*']),
  entry('Media and reading', 'ML', 'MLOL', 'https://www.medialibrary.it/', ['www.medialibrary.it/*', '*.medialibrary.it/*']),
];

/**
 * Tells whether a site allows only one open page per account.
 *
 * WhatsApp stops the first page when a second one is opened.
 */
export function allowsOnePage(startUrl: string): boolean {
  return URL.canParse(startUrl) && new URL(startUrl).host === 'web.whatsapp.com';
}

/** Finds the ready-made service of a site. */
export function catalogEntryFor(startUrl: string): CatalogEntry | undefined {
  if (!URL.canParse(startUrl)) return undefined;
  const { host } = new URL(startUrl);
  return CATALOG.find((item) => new URL(item.startUrl).host === host);
}

/**
 * Name of a ready-made service that is added again.
 *
 * @param isAgain Whether the site is already in the workspace: then the name
 *   of the workspace would not tell the two apart.
 */
export function freeName(name: string, workspaceName: string, taken: ReadonlySet<string>, isAgain: boolean): string {
  if (!taken.has(name)) return name;
  const withWorkspace = `${name} ${workspaceName}`.slice(0, 60);
  if (!isAgain && !taken.has(withWorkspace)) return withWorkspace;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}
