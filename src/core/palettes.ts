/**
 * Colors of the interface. Each theme (light, dark, black) has its own choice:
 * a ready palette or any color picked by the user.
 *
 * A palette gives only the character: the two colors of the bar, the accent and
 * the color of badges. How light or dark each part is depends on the theme and
 * is corrected until the text can be read, so no choice can make the app
 * unreadable.
 */

export type ThemeLook = 'light' | 'dark' | 'black';

interface Character {
  name: string;
  /** Colors at the two ends of the bar. */
  from: string;
  to: string;
  /** Buttons and selections. */
  accent: string;
  /** Badges and focus: the note that stands out. */
  pop: string;
}

export const PALETTES: Readonly<Record<string, Character>> = {
  // Two or more colors that play against each other.
  aurora: { name: 'Aurora', from: '#0f8b8d', to: '#6a35c9', accent: '#7a3ff2', pop: '#7dffb3' },
  synthwave: { name: 'Synthwave', from: '#4a148c', to: '#d6187f', accent: '#e01e8c', pop: '#35f0ff' },
  sunset: { name: 'Sunset', from: '#7a1f5c', to: '#e2571e', accent: '#e0501b', pop: '#ffd23f' },
  lagoon: { name: 'Lagoon', from: '#0b4f9e', to: '#0fb5ae', accent: '#0a83b8', pop: '#ff8a70' },
  candy: { name: 'Candy', from: '#d13b8c', to: '#7a5cf0', accent: '#d42f86', pop: '#8cf5d2' },
  tokyo: { name: 'Tokyo night', from: '#1b1f5e', to: '#7b1fa2', accent: '#5b5ff0', pop: '#ff5fa8' },
  matcha: { name: 'Matcha', from: '#3f6b22', to: '#8aa83a', accent: '#5c8a1e', pop: '#ffb8c9' },
  cola: { name: 'Cherry cola', from: '#4a0f16', to: '#a3122f', accent: '#c2183c', pop: '#ffcf9e' },
  terracotta: { name: 'Terracotta', from: '#8a3b1e', to: '#6b6a2a', accent: '#b5522b', pop: '#9fe0d0' },
  lemonade: { name: 'Lemonade', from: '#0f7a5a', to: '#a8a814', accent: '#0f8a5f', pop: '#ffe84d' },
  // Quiet ones.
  forest: { name: 'Forest', from: '#17332e', to: '#1f4a42', accent: '#2f7667', pop: '#f4b942' },
  ocean: { name: 'Ocean', from: '#12304f', to: '#1a4a7a', accent: '#2468b0', pop: '#ffc75a' },
  graphite: { name: 'Graphite', from: '#23262b', to: '#33373d', accent: '#5f6b7a', pop: '#d5dbe3' },
};

/** Names used as CSS variables by the interface. The bar colors are overlays. */
export type Palette = Record<
  'ink' | 'muted' | 'bg' | 'card' | 'line' | 'field' | 'accent' | 'on-accent' | 'pop' | 'on-pop'
  | 'nav' | 'nav-end' | 'nav-hover' | 'nav-on' | 'nav-ink' | 'nav-muted',
  string
>;

const HEX = /^#[0-9a-f]{6}$/;
/** WCAG asks for 4.5; the margin covers the rounding of the colors. */
const READABLE = 4.6;

/** Reads a saved choice: the key of a palette or a color. */
export function readPalette(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const clean = value.toLowerCase();
  return Object.hasOwn(PALETTES, clean) || HEX.test(clean) ? clean : fallback;
}

const channels = (hex: string): [number, number, number] =>
  [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];
const join = (values: readonly number[]): string =>
  `#${values.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`;

/** Color seen when a translucent one (`#rrggbbaa`) lies over a solid one. */
export function over(top: string, back: string): string {
  const alpha = top.length === 9 ? Number.parseInt(top.slice(7), 16) / 255 : 1;
  const base = channels(back);
  return join(channels(top).map((value, index) => value * alpha + base[index]! * (1 - alpha)));
}

/** Color between two others, as in the middle of a gradient. */
export const middle = (one: string, two: string): string => {
  const end = channels(two);
  return join(channels(one).map((value, index) => (value + end[index]!) / 2));
};

/** Hue in degrees, saturation and lightness from 0 to 1. */
function parts(hex: string): { hue: number; saturation: number; lightness: number } {
  const [red, green, blue] = channels(hex);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const spread = max - min;
  const lightness = (max + min) / 2;
  if (spread === 0) return { hue: 0, saturation: 0, lightness };
  const sector = max === red ? ((green - blue) / spread + 6) % 6 : max === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return { hue: sector * 60, saturation: spread / (1 - Math.abs(2 * lightness - 1)), lightness };
}

function toHex(hue: number, saturation: number, lightness: number): string {
  const reach = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number): number => {
    const step = (offset + hue / 30) % 12;
    return lightness - reach * Math.max(-1, Math.min(step - 3, 9 - step, 1));
  };
  return join([channel(0), channel(8), channel(4)]);
}

/** Contrast between two solid colors as defined by WCAG, from 1 to 21. */
export function contrast(one: string, two: string): number {
  const light = (hex: string): number => {
    const [red, green, blue] = channels(hex).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [low, high] = [light(one), light(two)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** Moves the lightness of a color, step by step, until a condition is met. */
function shift(color: string, step: number, isGood: (color: string) => boolean): string {
  const { hue, saturation, lightness } = parts(color);
  let level = lightness;
  let next = color;
  while (!isGood(next)) {
    const moved = Math.min(1, Math.max(0, level + step));
    // Black or white: there is nowhere else to go.
    if (moved === level) break;
    level = moved;
    next = toHex(hue, saturation, level);
  }
  return next;
}

/** Character of a color of the user: the bar turns a little around it. */
function characterOf(color: string): Character {
  const { hue, saturation } = parts(color);
  return {
    name: '', accent: color, from: toHex(hue, Math.min(saturation, 0.7), 0.24), to: toHex((hue + 35) % 360, Math.min(saturation, 0.7), 0.32),
    pop: toHex((hue + 180) % 360, Math.min(saturation, 0.9), 0.75),
  };
}

export function makePalette(look: ThemeLook, choice: string): Palette {
  const { from, to, accent, pop } = PALETTES[choice] ?? characterOf(HEX.test(choice) ? choice : PALETTES.forest!.accent);
  const light = look === 'light';
  const black = look === 'black';
  const { hue, saturation } = parts(accent);
  // Large areas take only a breath of the accent; a gray choice stays gray.
  const tint = (amount: number, lightness: number): string => toHex(hue, Math.min(saturation, amount), lightness);

  const bg = light ? tint(0.45, 0.955) : black ? '#000000' : tint(0.22, 0.09);
  const card = light ? '#ffffff' : black ? '#000000' : tint(0.2, 0.135);
  const readable = (...backs: string[]) => (color: string): boolean => backs.every((back) => contrast(color, back) >= READABLE);

  // The bar. In the black theme only what is selected has a color.
  const hover = '#ffffff1f';
  const on = black ? `${tint(0.8, 0.55)}59` : '#ffffff33';
  const deep = (color: string): string => {
    if (black) return '#000000';
    // White text must be readable also on the selected service.
    const base = light ? color : shift(color, -0.01, (next) => parts(next).lightness <= 0.2);
    return shift(base, -0.01, (next) => contrast('#ffffff', over(on, next)) >= 5.6);
  };
  const nav = deep(from);
  const end = deep(to);
  const bar = [nav, end, middle(nav, end)];

  const onAccent = light ? '#ffffff' : toHex(hue, Math.min(saturation, 0.6), 0.07);
  return {
    bg, card, nav, 'nav-end': end, 'nav-hover': hover, 'nav-on': on, 'on-accent': onAccent, pop,
    'on-pop': shift(toHex(parts(pop).hue, Math.min(parts(pop).saturation, 0.5), 0.14), -0.01, readable(pop)),
    field: light ? '#ffffff' : black ? tint(0.15, 0.05) : bg,
    line: light ? tint(0.3, 0.86) : tint(0.25, black ? 0.24 : 0.27),
    // The accent is a background for its text and must stand out on the card.
    accent: shift(accent, light ? -0.01 : 0.01, readable(onAccent, card)),
    ink: shift(tint(0.35, light ? 0.13 : 0.93), light ? -0.01 : 0.01, readable(bg, card)),
    muted: shift(tint(0.16, light ? 0.4 : 0.68), light ? -0.01 : 0.01, readable(bg, card)),
    'nav-ink': '#ffffff',
    'nav-muted': shift(toHex(parts(from).hue, 0.3, 0.8), 0.01, readable(...bar, ...bar.map((back) => over(hover, back)))),
  };
}
