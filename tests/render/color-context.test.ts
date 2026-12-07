import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse, render, type RenderOptions } from '../../src/index.js';
import * as contexts from '../../src/svg/color-context.js';
import { ColorContext } from '../../src/svg/color-context.js';
import type { ColorSlot } from '../../src/svg/colors.js';
import * as expressions from '../../src/svg/colors.js';
import { metricsMeasurer } from '../../src/text/measurer.js';

const options = {measurer:metricsMeasurer, now:1768478400000};
const source = 'flowchart LR\n subgraph g[Group]\n A[Hello] --> B[World]\n end\n style A fill:white\n style B fill:black';

// Test-only expressions make a lost context observable without implementing theme resolution.
class TracedColors extends ColorContext {
  private readonly label = this.themeValues?.accent?.replace('#', '') ?? 'default';
  override themeColor(slot: ColorSlot): string { return `var(--trace-${this.label}-${slot})`; }
  override seriesColor(index: number): string { return `var(--trace-${this.label}-series-${index})`; }
}
function trace() {
  return vi.spyOn(contexts, 'createColorContext').mockImplementation((type, config, options) => new TracedColors(options, type, config));
}
function themed(accent: string): RenderOptions { return {...options, themeValues:{accent}}; }
afterEach(() => vi.restoreAllMocks());

describe('per-compilation color context', () => {
  it('creates independent option snapshots without changing legacy output', () => {
    const original = contexts.createColorContext;
    const seen: ColorContext[] = [];
    vi.spyOn(contexts, 'createColorContext').mockImplementation((type, config, options) => {
      const colors = original(type, config, options);
      seen.push(colors);
      return colors;
    });
    const theme = {accent:'#123456'};
    const a = render(source, {...options, themeValues:theme, concreteValues:true});
    theme.accent = '#abcdef';
    const b = render(source, {...options, themeValues:theme, concreteValues:false});
    expect(a.svg).not.toContain('--pele-');
    expect(seen[0].themeColor('accent')).toBe('rgba(18,52,86,1)');
    expect(b.svg).toContain('--pele-accent:#abcdef');
    expect([a.width, a.height]).toEqual([b.width, b.height]);
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen[0].themeValues?.accent).toBe('#123456');
    expect(seen[1].themeValues?.accent).toBe('#abcdef');
    expect(seen[0].concreteValues).toBe(true);
    expect(seen[1].concreteValues).toBe(false);
  });

  it('passes the context through every family and shared emitter', () => {
    const factory = trace();
    const helpers = [
      vi.spyOn(expressions, 'themeColor'), vi.spyOn(expressions, 'inputColor'),
      vi.spyOn(expressions, 'colorVariables'), vi.spyOn(expressions, 'seriesColor'),
      vi.spyOn(expressions, 'mixSrgb'),
    ];
    const families = new Set<string>();
    for (const file of readdirSync('tests/corpus').filter(file => file.endsWith('-docs.json'))) {
      const sources = JSON.parse(readFileSync(`tests/corpus/${file}`, 'utf8')) as string[];
      for (const source of sources) for (const maxWidth of [undefined, 320]) {
        const starts = helpers.map(helper => helper.mock.calls.length);
        const result = render(source, {...themed('#123456'), maxWidth});
        const context = factory.mock.results.at(-1)!.value;
        for (let i = 0; i < helpers.length; i++) {
          expect(helpers[i].mock.calls.slice(starts[i]).every(args => args.at(-1) === context), file + ': helper context').toBe(true);
        }
        expect(result.svg, file).toContain('--trace-123456-foreground');
        expect(result.svg, file).not.toMatch(/var\(--_(?:bg|fg|m|l|s|a|b|c)\)/);
        expect(result.svg, file).not.toMatch(/var\(--pele-(?:series-\d|fg-on-light|fg-on-dark|critical)[,)]/);
        families.add(result.type);
      }
    }
    expect(families.size).toBe(33);
  });

  it('does not reuse color-dependent attributes or contrast results between compiles', () => {
    trace();
    const model = parse(source);
    const a = render(model, themed('#123456'));
    const b = render(model, themed('#abcdef'));
    expect(a.svg).toContain('--trace-123456-foregroundOnLight');
    expect(b.svg).toContain('--trace-abcdef-foregroundOnLight');
    expect(b.svg).not.toContain('--trace-123456');
    expect(render(model, themed('#123456'))).toEqual(a);
  });

  it('preserves the outer context when a measurement callback renders another diagram', () => {
    trace();
    const expected = render(source, themed('#123456'));
    let nested = false;
    const outer = render(source, {...themed('#123456'), measurer:{width(text, size, style) {
      if (!nested) {
        nested = true;
        const inner = render(source, themed('#abcdef'));
        expect(inner.svg).toContain('--trace-abcdef');
        expect(inner.svg).not.toContain('--trace-123456');
      }
      return metricsMeasurer.width(text, size, style);
    }}});
    expect(nested).toBe(true);
    expect(outer).toEqual(expected);
  });

  it('keeps configured palettes local across nested renders and callback failures', () => {
    const pie = 'pie\n "A": 1\n "B": 2';
    const a = {...options, config:{themeVariables:{pie1:'#123456'}}};
    const b = {...options, config:{themeVariables:{pie1:'#abcdef'}}};
    const expected = render(pie, a);
    let nested = false;
    expect(render(pie, {...a, measurer:{width(text, size, style) {
      if (!nested) {nested = true; expect(render(pie, b).svg).toContain('#abcdef');}
      return metricsMeasurer.width(text, size, style);
    }}})).toEqual(expected);
    expect(() => render(pie, {...b, measurer:{width() {throw new Error('host failure');}}})).toThrow('host failure');
    expect(render(pie, a)).toEqual(expected);
  });
});
