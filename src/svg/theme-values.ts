import { PeleError } from '../errors.js';
import type { ThemeValues } from '../types.js';
import { parseColorLiteral } from './color-literals.js';

export const COLOR_TOKENS = {
  background:'bg', foreground:'fg', muted:'muted', line:'line', border:'border',
  surface:'surface', surfaceAlt:'surface-alt', accent:'accent', critical:'critical',
  foregroundOnLight:'fg-on-light', foregroundOnDark:'fg-on-dark',
} as const;
export const WEIGHT_TOKENS = {titleWeight:'title-weight', headingWeight:'heading-weight', boldWeight:'bold-weight'} as const;

function invalid(field: string): never {
  throw new PeleError(`Invalid themeValues.${field}.`, 'invalid-options');
}

export function validateThemeValues(value: unknown): Readonly<ThemeValues> | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid('object');
  const entries = Object.entries(value);
  const out: Record<string, unknown> = {};
  for (const [key, item] of entries) {
    if (!Object.prototype.hasOwnProperty.call(COLOR_TOKENS, key) && !Object.prototype.hasOwnProperty.call(WEIGHT_TOKENS, key) && key !== 'series' && key !== 'radius') invalid(key);
    if (item === undefined) continue;
    if (Object.prototype.hasOwnProperty.call(COLOR_TOKENS, key)) {
      if (typeof item !== 'string' || !parseColorLiteral(item)) invalid(key);
      out[key] = item.trim();
    } else if (Object.prototype.hasOwnProperty.call(WEIGHT_TOKENS, key)) {
      if (item !== 'normal' && item !== 'bold') invalid(key);
      out[key] = item;
    } else if (key === 'radius') {
      if (typeof item !== 'number' || !Number.isFinite(item) || item < 0) invalid(key);
      out[key] = item;
    } else {
      if (!Array.isArray(item) || item.length !== 8) invalid(key);
      out.series = Object.freeze(Array.from(item, (color, i) => {
        if (typeof color !== 'string' || !parseColorLiteral(color)) invalid('series[' + i + ']');
        return color.trim();
      }));
    }
  }
  return Object.freeze(out) as Readonly<ThemeValues>;
}
