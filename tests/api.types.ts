import type { Color, FontWeight, MathMode, RenderOptions, SeriesColors, ThemeValues } from '../src/index.js';
import type {
  Color as CoreColor,
  FontWeight as CoreFontWeight,
  MathMode as CoreMathMode,
  RenderOptions as CoreRenderOptions,
  SeriesColors as CoreSeriesColors,
  ThemeValues as CoreThemeValues,
} from '../src/core.js';

// Existing callers can omit every new field.
export const unchanged: RenderOptions = { fontFamily: 'sans-serif', links: false };
export const theme = {
  background: '#ffffff',
  foreground: '#202020',
  muted: '#606060',
  line: '#505050',
  border: '#808080',
  surface: '#f5f5f5',
  surfaceAlt: '#e8e8e8',
  accent: '#4263eb',
  critical: '#e45756',
  foregroundOnLight: '#202020',
  foregroundOnDark: '#ffffff',
  series: ['red', 'green', 'blue', 'cyan', 'magenta', 'yellow', 'black', 'white'],
  radius: 4,
  titleWeight: 'bold',
  headingWeight: 'bold',
  boldWeight: 'normal',
} as const satisfies ThemeValues;

export const options: RenderOptions = {
  themeValues: theme,
  concreteValues: true,
  mathMode: 'enabled',
  math: () => ({ svg: '<path/>', width: 10, height: 10 }),
};

// Public names are available and compatible through both entry points.
export const core: CoreRenderOptions = options;
export const coreTheme: CoreThemeValues = theme;
export const color: CoreColor = '#ffffff' satisfies Color;
export const weight: CoreFontWeight = 'normal' satisfies FontWeight;
export const modes: readonly CoreMathMode[] = ['disabled', 'enabled'] satisfies readonly MathMode[];
export const series: CoreSeriesColors = theme.series satisfies SeriesColors;

// @ts-expect-error Series slots match Pele's eight existing tokens.
export const shortSeries: SeriesColors = ['red', 'green'];
// @ts-expect-error Arbitrary numeric weights need a richer measurement contract.
export const numericWeight: FontWeight = 500;
// @ts-expect-error Math policy is not a boolean or an arbitrary string.
export const invalidMode: MathMode = 'html-only';
// @ts-expect-error SVG-only policy is deferred, not an accepted mode.
export const svgOnly: MathMode = 'svg';
// @ts-expect-error The old declaration-only mode is no longer accepted.
export const svgOrHtml: CoreMathMode = 'svg-or-html';
// @ts-expect-error Canvas emission is deliberately not part of this API.
export const canvas: RenderOptions = { canvas: 'background' };
