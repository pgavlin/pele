import type { DiagramType } from '../detect.js';
import type { Config } from '../preprocess.js';
import type { RenderOptions, ThemeValues } from '../types.js';
import { validateThemeValues, COLOR_TOKENS, WEIGHT_TOKENS } from './theme-values.js';
import { defaultMeasurer, Style } from '../text/measurer.js';
import { palette, type Palette } from './palette.js';
import { cssColor, cssColorVariables, cssSeriesColor, cssMixSrgb, type ColorSlot } from './colors.js';

import { TITLE_WEIGHT, HEADING_WEIGHT, EXPLICIT_BOLD_WEIGHT, INHERITED_NORMAL_WEIGHT, WEIGHT_FLAGS } from '../text/weight-role.js';

// All state belongs to one synchronous compilation, never to the active JS runtime.
export class ColorContext {
  readonly themeValues: Readonly<ThemeValues> | undefined;
  readonly concreteValues: boolean;
  private readonly values = new Map<string, unknown>();

  constructor(
    options: Pick<RenderOptions, 'themeValues' | 'concreteValues'> = {},
    private readonly type?: DiagramType,
    private readonly config: Config = {},
  ) {
    this.themeValues = validateThemeValues(options.themeValues);
    this.concreteValues = options.concreteValues ?? false;
  }

  // Concrete emission is separate; these methods retain the CSS expression vocabulary.
  themeColor(slot: ColorSlot): string { return cssColor(slot); }
  inputColor(value: string): string { return value; }
  colorVariables(): string { return cssColorVariables(); }
  seriesColor(index: number): string { return cssSeriesColor(index); }
  mixSrgb(first: string, second: string, percent: number): string { return cssMixSrgb(first, second, percent); }

  hostStyle(): string {
    const theme = this.themeValues;
    if (!theme) return '';
    let style = '';
    for (const key of Object.keys(COLOR_TOKENS) as (keyof typeof COLOR_TOKENS)[]) {
      if (theme[key] !== undefined) style += `;--pele-${COLOR_TOKENS[key]}:${theme[key]}`;
    }
    if (theme.radius !== undefined) style += `;--pele-radius:${theme.radius}px`;
    for (const key of Object.keys(WEIGHT_TOKENS) as (keyof typeof WEIGHT_TOKENS)[]) {
      if (theme[key] !== undefined) style += `;--pele-${WEIGHT_TOKENS[key]}:${theme[key]}`;
    }
    return style;
  }

  private get hasWeights(): boolean {
    return this.themeValues?.titleWeight !== undefined || this.themeValues?.headingWeight !== undefined || this.themeValues?.boldWeight !== undefined;
  }

  weightStyle(role: 'title' | 'heading'): number {
    if (!this.hasWeights) return Style.Bold;
    const marker = role === 'title' ? TITLE_WEIGHT : HEADING_WEIGHT;
    return marker | (this.themeValues?.[role === 'title' ? 'titleWeight' : 'headingWeight'] === 'normal' ? INHERITED_NORMAL_WEIGHT : Style.Bold);
  }

  styledWeight(style: number, text: string): number {
    if (!this.hasWeights) return style;
    const weight = /[";]font-weight:([^;"]*)/.exec(text)?.[1];
    if (weight === undefined) return style;
    return weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
      ? (style & ~INHERITED_NORMAL_WEIGHT) | Style.Bold | EXPLICIT_BOLD_WEIGHT
      : (style & ~Style.Bold) | INHERITED_NORMAL_WEIGHT;
  }

  measureOptions(options: RenderOptions): RenderOptions {
    if (!this.hasWeights) return options;
    const measurer = options.measurer ?? defaultMeasurer(options.fontFamily, options.fontFamilyMono);
    const theme = this.themeValues!;
    return {...options, measurer:{width(text, size, style) {
      const weight = style & EXPLICIT_BOLD_WEIGHT ? 'bold'
        : style & INHERITED_NORMAL_WEIGHT ? style & Style.Bold ? theme.boldWeight ?? 'bold' : 'normal'
        : style & TITLE_WEIGHT ? theme.titleWeight : style & HEADING_WEIGHT ? theme.headingWeight
        : style & Style.Bold ? theme.boldWeight : undefined;
      style &= ~WEIGHT_FLAGS;
      if (weight === 'normal') style &= ~Style.Bold;
      else if (weight === 'bold') style |= Style.Bold;
      return measurer.width(text, size, style);
    }}};
  }

  get palette(): Palette {
    return this.memo('palette', () => this.type === undefined
      ? {style:'', inks:[]}
      : palette(this.type, this.config, this));
  }

  // Memoized tables/contrast results cannot capture another compilation's colors.
  memo<T>(key: string, create: () => T): T {
    if (!this.values.has(key)) this.values.set(key, create());
    return this.values.get(key) as T;
  }
}

export function createColorContext(type: DiagramType, config: Config, options: RenderOptions): ColorContext {
  return new ColorContext(options, type, config);
}
