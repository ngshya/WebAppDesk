/** Looks for words in the text of a notification. */

/** Enough for any notification, and a limit for hostile ones. */
const MAX_TEXT = 4000;
const LETTER = /[\p{L}\p{N}]/u;

/** Small letters without accents, so that "PERCHE" finds "perché". */
const simplify = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const isLetter = (character: string | undefined): boolean => character !== undefined && LETTER.test(character);

/**
 * Tells whether a text contains the words of a rule.
 *
 * Words must be whole, unless a `*` is next to them. The search moves only
 * forward: unlike a regular expression, no text can make it slow.
 */
export function matchesText(text: string, rule: string): boolean {
  const source = simplify(text.slice(0, MAX_TEXT));
  const pattern = simplify(rule).trim();
  const parts = pattern.split('*').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  const openStart = pattern.startsWith('*');
  const openEnd = pattern.endsWith('*');
  let from = 0;
  for (const [index, part] of parts.entries()) {
    // Only the outer edges of the rule must be edges of words.
    const needsStart = index === 0 && !openStart && isLetter(part[0]);
    const needsEnd = index === parts.length - 1 && !openEnd && isLetter(part.at(-1));
    let found = source.indexOf(part, from);
    while (found !== -1
      && ((needsStart && isLetter(source[found - 1])) || (needsEnd && isLetter(source[found + part.length])))) {
      found = source.indexOf(part, found + 1);
    }
    if (found === -1) return false;
    from = found + part.length;
  }
  return true;
}
