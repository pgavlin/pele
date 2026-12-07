import { ColorContext } from './color-context.js';
import { themeColor, colorVariables, inputColor } from './colors.js';
export { seriesColor } from './colors.js';
import { RE_INVALID_XML, esc } from './builder.js';

// Private aliases set once on the root element, so each use is short and the public
// --pele-* tokens keep their fallbacks. The text color is set as well: an icon is drawn in
// currentColor, which would otherwise be whatever color the page gives the diagram's container.
export function rootStyle(colorContext: ColorContext = new ColorContext()) {
  return colorContext.memo('svg/theme.ts:ROOT_STYLE', () => (colorVariables(colorContext) + ';color:' + themeColor('foreground', colorContext)));
}

export const FONT_MONO = 'var(--_fm)';
export const RADIUS = 'var(--pele-radius,4px)';

// Use CSS for rx variables to support older browsers. Put the default first so
// diagram styles can override it.
export const ROUNDED = ' style="rx:var(--_r)"';

const RE_FILL = /[";]fill:/;

// Expects a shape style from resolveStyle().
export const setsFill = (shape: string): boolean => RE_FILL.test(shape);

export function rounded(attrs: string): string {
  const at = attrs.indexOf(' style="');
  return at < 0 ? attrs + ROUNDED : `${attrs.slice(0, at + 8)}rx:var(--_r);${attrs.slice(at + 8)}`;
}
// The color of what a diagram marks as critical. It is not one of the series colors, as a theme
// may put those in any order.
export function criticalColor(colorContext: ColorContext = new ColorContext()) {
  return colorContext.memo('svg/theme.ts:CRITICAL', () => (themeColor('critical', colorContext)));
}

// A list of font names, quoted or not, and nothing that could end the declaration it is put in.
const FAMILY = String.raw`(?:"[^"'\\\n<>{}();:@]*"|'[^"'\\\n<>{}();:@]*'|[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*)`;
const RE_FAMILIES = new RegExp(String.raw`^\s*${FAMILY}(?:\s*,\s*${FAMILY})*\s*$`, 'u');

function families(list: string | undefined, generic: string): string {
  return list && RE_FAMILIES.test(list) ? list : generic;
}

// The fonts the labels were measured in are the ones they are drawn in, unless the page names
// others. The rest of what text inherits is pinned, as none of it was measured.
export function fontStyle(size: number, family: string | undefined, mono: string | undefined): string {
  return (
    `;--_fm:var(--pele-font-mono,${families(mono, 'monospace')});font:${size}px sans-serif;` +
    'letter-spacing:normal;word-spacing:normal;text-transform:none;direction:ltr;' +
    `font-family:var(--pele-font,${families(family, 'sans-serif')})`
  );
}

const SHAPE_PROPS = new Set([
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'rx',
  'ry',
]);

const TEXT_PROPS = new Set([
  'color',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'text-decoration',
  'letter-spacing',
  'word-spacing',
  'opacity',
]);

const RE_UNSAFE = /url\s*\(|expression\s*\(|javascript:|[<>{};\\]|@import|image-set|\/\*/i;

export interface ResolvedStyle {
  shape: string;
  line: string;
  text: string;
  stroke: string | undefined;
  bold: boolean;
  italic: boolean;
  fontSize: number | undefined;
}

const NONE: ResolvedStyle = {
  shape: '',
  line: '',
  text: '',
  stroke: undefined,
  bold: false,
  italic: false,
  fontSize: undefined,
};

// Splits Mermaid style declarations into what applies to a shape and what applies to its text.
export function resolveStyle(declarations: string[], colorContext: ColorContext = new ColorContext()): ResolvedStyle {
  if (declarations.length === 0) return NONE;
  const shape = new Map<string, string>();
  const text = new Map<string, string>();
  for (const decl of declarations) {
    const at = decl.indexOf(':');
    if (at <= 0) continue;
    const prop = decl.slice(0, at).trim().toLowerCase();
    const value = decl
      .slice(at + 1)
      .replace(/!important/gi, '')
      .trim();
    if (value === '' || RE_UNSAFE.test(value) || RE_INVALID_XML.test(value)) continue;
    if (SHAPE_PROPS.has(prop)) shape.set(prop, !colorContext.concreteValues && (prop === 'fill' || prop === 'stroke') ? inputColor(value,colorContext) : value);
    if (TEXT_PROPS.has(prop)) text.set(prop === 'color' ? 'fill' : prop, !colorContext.concreteValues && prop === 'color' ? inputColor(value,colorContext) : value);
  }
  if (shape.size === 0 && text.size === 0) return NONE;
  // Resolve only winning declarations; a superseded expression has no paint semantics.
  if (colorContext.concreteValues) {
    for (const prop of ['fill','stroke']) {
      const value = shape.get(prop);
      if (value !== undefined) shape.set(prop,inputColor(value,colorContext));
    }
    const textColor = text.get('fill');
    if (textColor !== undefined) text.set('fill',inputColor(textColor,colorContext));
  }
  let shapeCss = '';
  let lineCss = '';
  for (const [prop, value] of shape) {
    shapeCss += `${prop}:${value};`;
    if (prop !== 'fill' && prop !== 'fill-opacity') lineCss += `${prop}:${value};`;
  }
  let textCss = '';
  for (const [prop, value] of text) textCss += `${prop}:${value};`;
  const weight = text.get('font-weight');
  const size = text.get('font-size');
  const px = size && /^[\d.]+(px)?$/.test(size) ? parseFloat(size) : undefined;
  return {
    shape: shapeCss ? ` style="${esc(shapeCss)}"` : '',
    line: lineCss ? ` style="${esc(lineCss)}"` : '',
    text: textCss ? ` style="${esc(textCss)}"` : '',
    stroke: shape.get('stroke'),
    bold: weight === 'bold' || weight === 'bolder' || Number(weight) >= 600,
    italic: text.get('font-style') === 'italic',
    fontSize: px !== undefined && px > 0 && px <= 200 ? px : undefined,
  };
}

const RE_CLASS = /[^\w-]+/g;

export function classNames(raw: string): string {
  const cleaned = raw.replace(RE_CLASS, ' ').trim();
  return cleaned === '' ? '' : ' ' + cleaned;
}
