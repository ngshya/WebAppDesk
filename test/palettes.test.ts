import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, makePalette, middle, over, PALETTES } from '../src/core/palettes.js';
import { defaultSettings, parseSettings } from '../src/core/settings.js';

test('every palette can be read in every theme, also with a color of the user', () => {
  const hues = Array.from({ length: 36 }, (_, index) => `#${[0, 8, 4].map((offset) => {
    // A full circle of bright colors, as from a color picker.
    const k = (offset + index / 3) % 12;
    return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  }).join('')}`);
  for (const theme of ['light', 'dark', 'black'] as const) {
    for (const choice of [...Object.keys(PALETTES), ...hues, '#ffffff', '#000000', '#808080']) {
      const colors = makePalette(theme, choice);
      const check = (text: string, back: string, where: string): void => {
        const value = contrast(text, back);
        assert.ok(value >= 4.5, `${theme} ${choice} ${where}: ${value.toFixed(2)}`);
      };
      for (const [text, back] of [['ink', 'bg'], ['ink', 'card'], ['muted', 'card'], ['muted', 'bg'], ['on-accent', 'accent'], ['on-pop', 'pop']] as const) {
        check(colors[text], colors[back], `${text} on ${back}`);
      }
      // The bar is a gradient: its ends and its middle, also under the overlays.
      for (const back of [colors.nav, colors['nav-end'], middle(colors.nav, colors['nav-end'])]) {
        check(colors['nav-ink'], over(colors['nav-on'], back), 'selected service');
        check(colors['nav-muted'], back, 'quiet text in the bar');
        check(colors['nav-muted'], over(colors['nav-hover'], back), 'quiet text under the pointer');
      }
    }
  }
  assert.ok(Object.keys(PALETTES).length >= 12);
  assert.equal(makePalette('black', 'ocean').bg, '#000000');
});

test('colors are saved per theme, and wrong ones ignored', () => {
  const read = parseSettings({ palettes: { light: 'ocean', dark: '#AA3366', black: 'url(x)' } });
  assert.deepEqual(read.palettes, { light: 'ocean', dark: '#aa3366', black: defaultSettings().palettes.black });
});
