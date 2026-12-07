import type { DiagramType } from '../detect.js';
import type { Config } from '../preprocess.js';
import type { RenderOptions, ThemeValues } from '../types.js';
import { validateThemeValues, COLOR_TOKENS, WEIGHT_TOKENS } from './theme-values.js';
import { defaultMeasurer, Style } from '../text/measurer.js';
import { palette, paletteColors, type Palette } from './palette.js';
import { cssColor, cssColorVariables, cssSeriesColor, cssMixSrgb, type ColorSlot, COLOR_SLOTS, DEFAULT_SERIES } from './colors.js';
import { parseColorLiteral, rgbaCss } from './color-literals.js';
import { num } from './number.js';
import { tokenizer, parser, colors } from '../../vendor/csstools/index.js';
import { PeleError } from '../errors.js';

import { TITLE_WEIGHT, HEADING_WEIGHT, EXPLICIT_BOLD_WEIGHT, INHERITED_NORMAL_WEIGHT, WEIGHT_FLAGS } from '../text/weight-role.js';

// All state belongs to one synchronous compilation, never to the active JS runtime.
export class ColorContext {
  readonly themeValues: Readonly<ThemeValues> | undefined;
  readonly concreteValues: boolean;
  readonly fontFamilyMono: string | undefined;
  private readonly values = new Map<string, unknown>();

  constructor(
    options: Pick<RenderOptions, 'themeValues' | 'concreteValues' | 'fontFamilyMono'> = {},
    private readonly type?: DiagramType,
    private readonly config: Config = {},
  ) {
    this.themeValues = validateThemeValues(options.themeValues);
    this.concreteValues = options.concreteValues ?? false;
    this.fontFamilyMono = options.fontFamilyMono;
  }

  themeColor(slot: ColorSlot): string {
    if (!this.concreteValues) return cssColor(slot);
    return this.memo('color:' + slot, () => {
      const fallback = slot === 'critical' ? '#e45756'
        : slot === 'foregroundOnLight' ? '#1f1f1f'
        : slot === 'foregroundOnDark' ? '#fff' : COLOR_SLOTS[slot][2];
      return rgbaCss(parseColorLiteral(this.themeValues?.[slot] ?? fallback)!);
    });
  }

  inputColor(value: string): string {
    if (!this.concreteValues) return value;
    if (value.trim().toLowerCase() === 'none') return 'none';
    return this.memo('input:' + value, () => {
      try {
        const expanded = this.expandColors(this.colorNodes(value), []).map(node => node.toString()).join('');
        const onParseError = (error: Error): never => {throw error;};
        const single = parser.parseComponentValue(tokenizer.tokenize({css:expanded.trim()},{onParseError}),{onParseError});
        if (!single) throw new Error('Expected one color');
        let data = colors.color(single);
        // Avoid converting already-sRGB data again: upstream conversion normalizes precision.
        if (data && ![colors.ColorNotation.RGB,colors.ColorNotation.HEX,colors.ColorNotation.sRGB].includes(data.colorNotation)) {
          const node = parser.parseComponentValue(tokenizer.tokenize({
            css:`color-mix(in srgb,${single.toString()} 100%,transparent 0%)`,
          }, {onParseError}), {onParseError});
          data = node ? colors.color(node) : false;
        }
        if (!data || typeof data.alpha !== 'number'
          || ![...data.channels,data.alpha].every(Number.isFinite)) {
          throw new Error('Unsupported or unresolved color');
        }
        // The target is literal sRGB; do not silently gamut-map authored colors.
        if (data.channels.some(n=>n < -1e-12 || n > 1+1e-12)) throw new Error('Color is outside the sRGB output gamut');
        const clamp = (n: number): number => Math.max(0,Math.min(1,n));
        return rgbaCss([clamp(data.channels[0]),clamp(data.channels[1]),clamp(data.channels[2]),clamp(data.alpha)]);
      } catch (error) {
        if (error instanceof PeleError) throw error;
        throw new PeleError('Cannot resolve color "' + value + '": ' + (error instanceof Error ? error.message : String(error)), 'semantic');
      }
    });
  }

  private colorNodes(value: string): parser.ComponentValue[] {
    const onParseError = (error: Error): never => {throw error;};
    const nodes = parser.parseListOfComponentValues(tokenizer.tokenize({css:value},{onParseError}),{onParseError});
    const validate = (parts: parser.ComponentValue[]): void => {
      for (const node of parts) {
        if (parser.isFunctionNode(node) && node.getName().toLowerCase() === 'var') this.variableParts(node);
        if (parser.isFunctionNode(node) || parser.isSimpleBlockNode(node)) validate(node.value);
      }
    };
    validate(nodes);
    return nodes;
  }

  private variableParts(node: parser.FunctionNode): {name:string; fallback:parser.ComponentValue[] | undefined} {
    const comma = node.value.findIndex(part=>parser.isTokenNode(part) && tokenizer.isTokenComma(part.value));
    const head = (comma < 0 ? node.value : node.value.slice(0,comma)).filter(part=>!parser.isWhiteSpaceOrCommentNode(part));
    if (head.length !== 1 || !parser.isTokenNode(head[0]) || !tokenizer.isTokenIdent(head[0].value)) {
      throw new Error('Invalid var() name');
    }
    const name = head[0].value[4].value;
    if (!name.startsWith('--') || name.length < 3) throw new Error('Invalid var() name');
    return {name,fallback:comma < 0 ? undefined : node.value.slice(comma+1)};
  }

  private get colorDefinitions(): Map<string,string | undefined> {
    return this.memo('definitions', () => {
      const definitions = new Map<string,string | undefined>();
      for (const key of Object.keys(COLOR_TOKENS) as (keyof typeof COLOR_TOKENS)[]) {
        definitions.set('--pele-' + COLOR_TOKENS[key],this.themeValues?.[key]);
      }
      for (const slot of Object.keys(COLOR_SLOTS) as (keyof typeof COLOR_SLOTS)[]) {
        definitions.set('--_' + COLOR_SLOTS[slot][0],this.themeColor(slot));
      }
      for (let i=0;i<8;i++) definitions.set('--pele-series-' + (i+1),this.rawPalette[i]);
      // CSS variable dependency cycles include references in unused fallbacks too.
      const done = new Set<string>();
      const visit = (name: string, stack: string[]): void => {
        if (stack.includes(name)) throw new Error('Color variable cycle: ' + [...stack,name].join(' -> '));
        if (done.has(name)) return;
        const definition = definitions.get(name);
        if (definition !== undefined) {
          const walk = (nodes: parser.ComponentValue[]): void => {
            for (const node of nodes) {
              if (parser.isFunctionNode(node) && node.getName().toLowerCase() === 'var') {
                const target = this.variableParts(node).name;
                if (definitions.has(target)) visit(target,[...stack,name]);
              }
              if (parser.isFunctionNode(node) || parser.isSimpleBlockNode(node)) walk(node.value);
            }
          };
          walk(this.colorNodes(definition));
        }
        done.add(name);
      };
      for (const name of definitions.keys()) visit(name,[]);
      return definitions;
    });
  }

  resolveValue(value: string, definitions: Map<string,string | undefined>): string {
    try { return this.expandColors(this.colorNodes(value),[],new Map([...this.colorDefinitions,...definitions])).map(node=>node.toString()).join(''); }
    catch (error) { throw new PeleError('Cannot resolve value "' + value + '": ' + (error instanceof Error ? error.message : String(error)), 'semantic'); }
  }

  private expandColors(nodes: parser.ComponentValue[], stack: string[], definitions?: Map<string,string | undefined>): parser.ComponentValue[] {
    const result: parser.ComponentValue[] = [];
    for (const node of nodes) {
      if (parser.isFunctionNode(node) && node.getName().toLowerCase() === 'var') {
        const {name,fallback} = this.variableParts(node);
        const variables = definitions ?? this.colorDefinitions;
        if (!variables.has(name)) throw new Error('Unsupported variable ' + name);
        if (stack.includes(name)) throw new Error('Color variable cycle: ' + [...stack,name].join(' -> '));
        const definition = variables.get(name);
        if (definition === undefined) {
          if (fallback === undefined) throw new Error('Undefined color variable ' + name);
          result.push(...this.expandColors(fallback,stack,definitions));
        } else {
          const expanded = this.memo((definitions ? 'value-variable:' : 'variable:') + name, () => this.expandColors(this.colorNodes(definition),[...stack,name],definitions).map(part=>part.toString()).join(''));
          result.push(...this.colorNodes(expanded));
        }
      } else {
        if (parser.isFunctionNode(node) || parser.isSimpleBlockNode(node)) node.value = this.expandColors(node.value,stack,definitions);
        result.push(node);
      }
    }
    return result;
  }

  get rawPalette(): (string | undefined)[] {
    return this.memo('raw-palette', () => paletteColors(this.type ?? 'info',this.config,this.themeValues?.series));
  }

  colorVariables(): string {
    if (!this.concreteValues) return cssColorVariables();
    return '';
  }

  seriesColor(index: number): string {
    if (!this.concreteValues) return cssSeriesColor(index);
    const k = ((index % 8) + 8) % 8;
    return this.memo('series:' + k, () => {
      const selected = this.palette.colors[k] ?? DEFAULT_SERIES[k];
      const literal = parseColorLiteral(selected);
      return literal ? rgbaCss(literal) : selected;
    });
  }

  mixSrgb(first: string, second: string, percent: number): string {
    if (!this.concreteValues) return cssMixSrgb(first, second, percent);
    // Match the percentage serialized by the existing CSS constructor.
    const weight = Number(num(percent)) / 100;
    const a = parseColorLiteral(first), b = parseColorLiteral(second);
    if (!a || !b || !Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw new Error('Generated sRGB mix requires literal colors and a percentage from 0 to 100');
    }
    // CSS sRGB interpolation uses premultiplied alpha, not linear-light RGB.
    const alpha = a[3] * weight + b[3] * (1 - weight);
    const channel = (i: number): number => alpha === 0 ? 0
      : (a[i] * a[3] * weight + b[i] * b[3] * (1 - weight)) / alpha;
    return rgbaCss([channel(0), channel(1), channel(2), alpha]);
  }

  hostStyle(): string {
    const theme = this.themeValues;
    if (!theme || this.concreteValues) return '';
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
    return this.concreteValues || this.themeValues?.titleWeight !== undefined || this.themeValues?.headingWeight !== undefined || this.themeValues?.boldWeight !== undefined;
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
    const theme = this.themeValues ?? {};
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
    return this.memo('palette', () => palette(this.type ?? 'info', this.config, this));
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
