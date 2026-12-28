/** Text of the file that starts the app at login on Linux. */

/**
 * Quoted twice: as a word of a command, then as a value of this kind of file.
 * Each sign is read once, so what replaces it is never replaced again.
 */
const QUOTED: Record<string, string> = { '"': '\\\\"', '`': '\\\\`', $: '\\\\$', '\\': '\\\\\\\\', '%': '%%' };

export function autostartEntry(program: string): string {
  // A new line would add another command to the file.
  if (/[\r\n]/.test(program)) throw new Error('Unusable path');
  const word = program.replace(/["`$\\%]/g, (sign) => QUOTED[sign]!);
  return `[Desktop Entry]\nType=Application\nName=WebAppDesk\nExec="${word}"\nTerminal=false\n`;
}
