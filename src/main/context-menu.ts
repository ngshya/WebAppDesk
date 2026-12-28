/** Right-click menu of the pages. Electron has none of its own. */
import { clipboard, Menu, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { t } from '../core/i18n.js';

export function addContextMenu(contents: WebContents, openExternal: (url: string) => void): void {
  contents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    const separate = (): void => { if (items.length > 0) items.push({ type: 'separator' }); };

    if (params.misspelledWord) {
      items.push(...params.dictionarySuggestions.slice(0, 6).map((word): MenuItemConstructorOptions =>
        ({ label: word, click: () => contents.replaceMisspelling(word) })));
      items.push({ label: t('Add to dictionary'), click: () => { contents.session.addWordToSpellCheckerDictionary(params.misspelledWord); } });
    }
    if (/^https?:/.test(params.linkURL)) {
      separate();
      items.push(
        { label: t('Open link in browser'), click: () => openExternal(params.linkURL) },
        { label: t('Copy link'), click: () => void clipboard.writeText(params.linkURL) },
      );
    }
    if (params.mediaType === 'image' && params.hasImageContents) {
      separate();
      items.push(
        { label: t('Copy image'), click: () => contents.copyImageAt(params.x, params.y) },
        { label: t('Save image'), click: () => contents.downloadURL(params.srcURL) },
      );
    }
    if (params.isEditable) {
      separate();
      items.push(
        { role: 'undo', label: t('Undo') }, { role: 'redo', label: t('Redo') }, { type: 'separator' },
        { role: 'cut', label: t('Cut'), enabled: params.editFlags.canCut }, { role: 'copy', label: t('Copy'), enabled: params.editFlags.canCopy },
        { role: 'paste', label: t('Paste'), enabled: params.editFlags.canPaste }, { role: 'selectAll', label: t('Select all') },
      );
    } else if (params.selectionText.trim()) {
      separate();
      items.push({ role: 'copy', label: t('Copy') });
    }
    if (items.length > 0) Menu.buildFromTemplate(items).popup();
  });
}
