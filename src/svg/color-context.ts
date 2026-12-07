import type { DiagramType } from '../detect.js';
import type { Config } from '../preprocess.js';
import type { RenderOptions, ThemeValues, SeriesColors } from '../types.js';
import { palette, type Palette } from './palette.js';
import { cssColor, cssColorVariables, cssSeriesColor, cssMixSrgb, type ColorSlot } from './colors.js';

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
    const theme = options.themeValues;
    this.themeValues = theme === undefined ? undefined : Object.freeze({
      ...theme,
      ...(theme.series === undefined ? {} : {series:Object.freeze([...theme.series]) as SeriesColors}),
    });
    this.concreteValues = options.concreteValues ?? false;
  }

  // These methods still produce the legacy CSS. Resolution is a later checkpoint.
  themeColor(slot: ColorSlot): string { return cssColor(slot); }
  inputColor(value: string): string { return value; }
  colorVariables(): string { return cssColorVariables(); }
  seriesColor(index: number): string { return cssSeriesColor(index); }
  mixSrgb(first: string, second: string, percent: number): string { return cssMixSrgb(first, second, percent); }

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
