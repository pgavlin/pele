import { describe, expect, it } from 'vitest';
import { colorVariables, mixSrgb, seriesColor, themeColor, type ColorSlot } from '../../src/svg/colors.js';
import { onDarkColor, onLightColor } from '../../src/svg/ink.js';
import { criticalColor, rootStyle, seriesColor as legacySeriesColor } from '../../src/svg/theme.js';

describe('generated color expressions', () => {
  it('keeps the existing aliases and contrast colors byte-for-byte', () => {
    const expected: Record<ColorSlot, string> = {
      background: 'var(--_bg)',
      foreground: 'var(--_fg)',
      muted: 'var(--_m)',
      line: 'var(--_l)',
      surface: 'var(--_s)',
      surfaceAlt: 'var(--_a)',
      border: 'var(--_b)',
      accent: 'var(--_c)',
      critical: 'var(--pele-critical,#e45756)',
      foregroundOnLight: 'var(--pele-fg-on-light,#1f1f1f)',
      foregroundOnDark: 'var(--pele-fg-on-dark,#fff)',
    };
    for (const slot of Object.keys(expected) as ColorSlot[]) expect(themeColor(slot)).toBe(expected[slot]);
    expect(onLightColor()).toBe(expected.foregroundOnLight);
    expect(onDarkColor()).toBe(expected.foregroundOnDark);
    expect(criticalColor()).toBe(expected.critical);
  });

  it('preserves root declaration order and spelling', () => {
    const declarations =
      '--_bg:var(--pele-bg,#fff);--_fg:var(--pele-fg,#1f1f1f);--_m:var(--pele-muted,#6e6e6e);' +
      '--_l:var(--pele-line,#1f1f1f);--_s:var(--pele-surface,#f3f3f3);--_a:var(--pele-surface-alt,#e6e6e6);' +
      '--_b:var(--pele-border,#8a8a8a);--_c:var(--pele-accent,#5b7bd5)';
    expect(colorVariables()).toBe(declarations);
    expect(rootStyle()).toBe(declarations + ';color:var(--_fg)');
  });

  it('preserves all eight series slots, including negative and wrapped indices', () => {
    const defaults = ['#4c78a8', '#f58518', '#54a24b', '#e45756', '#72b7b2', '#eeca3b', '#b279a2', '#9d755d'];
    for (let i = -17; i <= 17; i++) {
      const slot = ((i % 8) + 8) % 8;
      const expected = `var(--pele-series-${slot + 1},${defaults[slot]})`;
      expect(seriesColor(i)).toBe(expected);
      expect(legacySeriesColor(i)).toBe(expected);
    }
  });

  it('constructs sRGB mix expressions without evaluating or reinterpreting colors', () => {
    expect(mixSrgb(themeColor('surfaceAlt'), themeColor('background'), 34.567))
      .toBe('color-mix(in srgb,var(--_a) 34.57%,var(--_bg))');
    expect(mixSrgb('red', 'transparent', 0)).toBe('color-mix(in srgb,red 0%,transparent)');
    expect(mixSrgb('red', 'transparent', 100)).toBe('color-mix(in srgb,red 100%,transparent)');
  });
});
