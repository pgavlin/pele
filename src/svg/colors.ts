import { num } from './number.js';
import { ColorContext } from './color-context.js';

export const COLOR_SLOTS = {
  background: ['bg', 'bg', '#fff'],
  foreground: ['fg', 'fg', '#1f1f1f'],
  muted: ['m', 'muted', '#6e6e6e'],
  line: ['l', 'line', '#1f1f1f'],
  surface: ['s', 'surface', '#f3f3f3'],
  surfaceAlt: ['a', 'surface-alt', '#e6e6e6'],
  border: ['b', 'border', '#8a8a8a'],
  accent: ['c', 'accent', '#5b7bd5'],
} as const;

export type ColorSlot = keyof typeof COLOR_SLOTS | 'critical' | 'foregroundOnLight' | 'foregroundOnDark';

// Generated operations delegate to the per-compilation emission context.
export function themeColor(slot: ColorSlot, colors = new ColorContext()): string { return colors.themeColor(slot); }
export function cssColor(slot: ColorSlot): string {
  switch (slot) {
    case 'critical': return 'var(--pele-critical,#e45756)';
    case 'foregroundOnLight': return 'var(--pele-fg-on-light,#1f1f1f)';
    case 'foregroundOnDark': return 'var(--pele-fg-on-dark,#fff)';
    default: return `var(--_${COLOR_SLOTS[slot][0]})`;
  }
}

// Already accepted Mermaid-input values, including paint keywords and expressions.
// This boundary neither validates nor normalizes them in the CSS-dependent path.
export function inputColor(value: string, colors = new ColorContext()): string {
  return colors.inputColor(value);
}

export function colorVariables(colors = new ColorContext()): string { return colors.colorVariables(); }
export function cssColorVariables(): string {
  return Object.values(COLOR_SLOTS).map(([alias, name, fallback]) => `--_${alias}:var(--pele-${name},${fallback})`).join(';');
}

export const DEFAULT_SERIES = ['#4c78a8', '#f58518', '#54a24b', '#e45756', '#72b7b2', '#eeca3b', '#b279a2', '#9d755d'];

export function seriesColor(index: number, colors = new ColorContext()): string { return colors.seriesColor(index); }
export function cssSeriesColor(index: number): string {
  const k = ((index % 8) + 8) % 8;
  return `var(--pele-series-${k + 1},${DEFAULT_SERIES[k]})`;
}

// Percentage of the first color, with the existing coordinate-number serialization.
export function mixSrgb(first: string, second: string, percent: number, colors = new ColorContext()): string { return colors.mixSrgb(first, second, percent); }
export function cssMixSrgb(first: string, second: string, percent: number): string {
  return `color-mix(in srgb,${first} ${num(percent)}%,${second})`;
}
