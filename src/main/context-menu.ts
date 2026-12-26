/** Right-click menu of the pages. Electron has none of its own. */
import { clipboard, Menu, type MenuItemConstructorOptions, type WebContents } from 'electron';

export function addContextMenu(contents: WebContents, openExternal: (url: string) => void): void {
  contents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = [];
    const separate = (): void => { if (items.length > 0) items.push({ type: 'separator' }); };

    if (params.misspelledWord) {
      items.push(...params.dictionarySuggestions.slice(0, 6).map((word): MenuItemConstructorOptions =>
        ({ label: word, click: () => contents.replaceMisspelling(word) })));
      items.push({ label: 'Add to dictionary', click: () => { contents.session.addWordToSpellCheckerDictionary(params.misspelledWord); } });
    }
    if (/^https?:/.test(params.linkURL)) {
      separate();
      items.push(
        { label: 'Open link in browser', click: () => openExternal(params.linkURL) },
        { label: 'Copy link', click: () => clipboard.writeText(params.linkURL) },
      );
    }
    if (params.mediaType === 'image' && params.hasImageContents) {
      separate();
      items.push(
        { label: 'Copy image', click: () => contents.copyImageAt(params.x, params.y) },
        { label: 'Save image', click: () => contents.downloadURL(params.srcURL) },
      );
    }
    if (params.isEditable) {
      separate();
      items.push(
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste }, { role: 'selectAll' },
      );
    } else if (params.selectionText.trim()) {
      separate();
      items.push({ role: 'copy' });
    }
    if (items.length > 0) Menu.buildFromTemplate(items).popup();
  });
}
