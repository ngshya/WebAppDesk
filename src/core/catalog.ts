/** Ready-made services. Any other site can be added by hand. */

export interface CatalogEntry {
  name: string;
  code: string;
  category: 'AI assistants' | 'Chat' | 'Mail and work';
  startUrl: string;
  keep: string[];
  auth: string[];
}

const GOOGLE = ['accounts.google.com/*', 'accounts.youtube.com/*'];
const APPLE = ['appleid.apple.com/*'];
const MICROSOFT = ['login.microsoftonline.com/*', 'login.live.com/*', 'login.microsoft.com/*', '*.login.microsoft.com/*'];

const entry = (
  category: CatalogEntry['category'], code: string, name: string,
  startUrl: string, keep: string[], auth: string[] = [],
): CatalogEntry => ({ category, code, name, startUrl, keep, auth });

export const CATALOG: readonly CatalogEntry[] = [
  entry('AI assistants', 'CL', 'Claude', 'https://claude.ai/new', ['claude.ai/*'], [...GOOGLE, ...APPLE]),
  entry('AI assistants', 'GE', 'Gemini', 'https://gemini.google.com/app', ['gemini.google.com/*'], GOOGLE),
  entry('AI assistants', 'CG', 'ChatGPT', 'https://chatgpt.com/', ['chatgpt.com/*'], ['auth.openai.com/*', ...GOOGLE, ...APPLE, ...MICROSOFT]),
  entry('AI assistants', 'PE', 'Perplexity', 'https://www.perplexity.ai/', ['www.perplexity.ai/*'], [...GOOGLE, ...APPLE]),
  entry('Chat', 'WA', 'WhatsApp', 'https://web.whatsapp.com/', ['web.whatsapp.com/*']),
  entry('Chat', 'TG', 'Telegram', 'https://web.telegram.org/', ['web.telegram.org/*']),
  entry('Chat', 'SL', 'Slack', 'https://app.slack.com/client', ['*.slack.com/*', 'slack.com/*'], [...GOOGLE, ...APPLE]),
  entry('Chat', 'TE', 'Teams', 'https://teams.microsoft.com/v2/', ['teams.microsoft.com/*', 'teams.cloud.microsoft/*', 'teams.live.com/*'], MICROSOFT),
  entry('Chat', 'DI', 'Discord', 'https://discord.com/app', ['discord.com/*']),
  entry('Chat', 'ME', 'Messenger', 'https://www.messenger.com/', ['www.messenger.com/*'], ['www.facebook.com/login*']),
  entry('Mail and work', 'GM', 'Gmail', 'https://mail.google.com/', ['mail.google.com/*'], GOOGLE),
  entry('Mail and work', 'OU', 'Outlook', 'https://outlook.office.com/mail/', ['outlook.office.com/*', 'outlook.office365.com/*', 'outlook.live.com/*', 'outlook.cloud.microsoft/*'], MICROSOFT),
  entry('Mail and work', 'CA', 'Google Calendar', 'https://calendar.google.com/', ['calendar.google.com/*'], GOOGLE),
  entry('Mail and work', 'NO', 'Notion', 'https://www.notion.so/', ['*.notion.so/*', 'app.notion.com/*'], [...GOOGLE, ...APPLE, ...MICROSOFT]),
  entry('Mail and work', 'GH', 'GitHub', 'https://github.com/', ['github.com/*'], [...GOOGLE, ...APPLE]),
  entry('Mail and work', 'LI', 'LinkedIn', 'https://www.linkedin.com/', ['www.linkedin.com/*'], [...GOOGLE, ...APPLE, ...MICROSOFT]),
];
