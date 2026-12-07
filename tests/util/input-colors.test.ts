import { afterEach, describe, expect, it, vi } from 'vitest';
import * as colors from '../../src/svg/colors.js';
import { ColorContext } from '../../src/svg/color-context.js';
import { resolveStyle } from '../../src/svg/theme.js';
import { palette } from '../../src/svg/palette.js';
import { render } from '../../src/index.js';
import { metricsMeasurer } from '../../src/text/measurer.js';

afterEach(() => vi.restoreAllMocks());

describe('Mermaid-input color boundary', () => {
  it.each([
    ['sequence boxes and rects', 'sequenceDiagram\n box rgb(34, 56, 0) Group\n participant A\n participant B\n end\n rect rgb(191, 223, 255)\n A->>B: x\n end', 'rgb(191, 223, 255)'],
    ['C4 element styles', 'C4Context\n System(a, "A")\n UpdateElementStyle(a, $fontColor="red", $bgColor="grey", $borderColor="blue")', 'grey'],
    ['quadrant point styles', 'quadrantChart\n A: [0.5, 0.5] color: #123456', '#123456'],
    ['Sankey node and link configuration', '---\nconfig:\n  sankey:\n    nodeColors:\n      a: "#123456"\n    linkColor: "#abcdef"\n---\nsankey-beta\na,b,1', '#123456'],
  ])('routes %s through the shared boundary', (_name, source, expected) => {
    const input = vi.spyOn(colors, 'inputColor');
    render(source, {measurer:metricsMeasurer, now:1768478400000});
    expect(input).toHaveBeenCalledWith(expected, expect.any(ColorContext));
  });
  it('preserves accepted strings without validation, normalization or escaping', () => {
    for (const value of ['Red', '#abc', 'rgb(1, 2, 3)', 'var(--pele-accent)', 'color-mix(in srgb,red,blue)',
      'none', 'currentColor', 'transparent', 'inherit', 'not-a-color', ' red ', 'red&blue']) {
      expect(colors.inputColor(value)).toBe(value);
    }
  });

  it('receives accepted fill/stroke/text colors but not other style properties', () => {
    const input = vi.spyOn(colors, 'inputColor');
    const style = resolveStyle([
      'fill: Red !important', 'stroke:var(--pele-line)', 'color:currentColor',
      'opacity:0.5', 'fill-opacity:0.25', 'stroke-width:2px', 'font-family:Test Sans',
      'font-size:12px', 'font-weight:bold', 'rx:4', 'unknown:red',
    ]);
    expect(input.mock.calls.map(([value]) => [value])).toEqual([['Red'], ['var(--pele-line)'], ['currentColor']]);
    expect(style.shape).toBe(' style="fill:Red;stroke:var(--pele-line);opacity:0.5;fill-opacity:0.25;stroke-width:2px;rx:4;"');
    expect(style.line).toBe(' style="stroke:var(--pele-line);opacity:0.5;stroke-width:2px;rx:4;"');
    expect(style.text).toBe(' style="fill:currentColor;opacity:0.5;font-family:Test Sans;font-size:12px;font-weight:bold;"');
    expect(style.stroke).toBe('var(--pele-line)');
  });

  it('keeps the existing style filters, paint keywords, duplicates and escaping', () => {
    const input = vi.spyOn(colors, 'inputColor');
    const style = resolveStyle([
      'fill:url(#x)', 'stroke:expression(x)', 'color:javascript:x',
      'fill:', 'fill:red;stroke:blue', 'fill:red\\u0000',
      'fill:none', 'fill:not-a-color', 'stroke:inherit', 'color:red&blue',
    ]);
    expect(input.mock.calls.map(([value]) => [value])).toEqual([['none'], ['not-a-color'], ['inherit'], ['red&blue']]);
    expect(style.shape).toBe(' style="fill:not-a-color;stroke:inherit;"');
    expect(style.text).toBe(' style="fill:red&amp;blue;"');
  });

  it('receives palette values after their existing, stricter acceptance checks', () => {
    const input = vi.spyOn(colors, 'inputColor');
    const result = palette('pie', {themeVariables:{
      pie1:' Red ', pie2:'var(--pele-accent)', pie3:'url(https://example.com/x)',
      pie4:'var(--page-private)', pie5:'not-a-color', pie6:'currentColor',
    }});
    expect(input.mock.calls.map(([value]) => [value])).toEqual([['Red'], ['var(--pele-accent)'], ['currentColor']]);
    expect(result.style).toBe(';--pele-series-1:Red;--pele-series-2:var(--pele-accent);--pele-series-6:currentColor');
  });
});
