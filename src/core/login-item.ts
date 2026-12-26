/** Text of the file that starts the app at login on Linux. */

export function autostartEntry(program: string): string {
  // A new line would add another command to the file.
  if (/[\r\n]/.test(program)) throw new Error('Unusable path');
  // Quoted twice: as a word of a command, then as a value of this kind of file.
  const word = program.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%');
  return `[Desktop Entry]\nType=Application\nName=WebAppDesk\nExec="${word}"\nTerminal=false\n`;
}
