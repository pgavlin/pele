import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parse, render } from '../../src/index.js';
import { metricsMeasurer, Style } from '../../src/text/measurer.js';
import { ColorContext } from '../../src/svg/color-context.js';
import { fontMono, fontWeight, rounded, roundedAttrs, resolveStyle } from '../../src/svg/theme.js';
import { labelSvg } from '../../src/svg/builder.js';
import { layoutLabel } from '../../src/text/label.js';

const options = {now:1768478400000,measurer:metricsMeasurer};
const themeValues = {radius:9,titleWeight:'normal',headingWeight:'normal',boldWeight:'normal'} as const;

describe('concrete font, weight and radius emission', () => {
  it('uses numeric radii, preserving zero and precision and authored CSS precedence', () => {
    for (const radius of [0,4,4.123456789,1e-9]) {
      const context = new ColorContext({concreteValues:true,themeValues:{radius}});
      expect(roundedAttrs(context)).toBe(` rx="${radius}"`);
      expect(rounded(' style="rx:8px;fill:red;"',context)).toBe(` style="rx:8px;fill:red;" rx="${radius}"`);
    }
    expect(roundedAttrs(new ColorContext({concreteValues:true}))).toBe(' rx="4"');
    expect(rounded('')).toBe(' style="rx:var(--_r)"');
  });

  it('emits explicit root fonts and escaped monospace families', () => {
    const context = new ColorContext({concreteValues:true,fontFamilyMono:'"Code Font", monospace',themeValues});
    expect(fontMono(context)).toBe('&quot;Code Font&quot;, monospace');
    expect(fontWeight('title',context)).toBe('normal');
    const label = layoutLabel('<code>code</code> **strong**',true,metricsMeasurer,16,400);
    const svg = labelSvg(label,0,0,'',undefined,context);
    expect(svg).toContain('font-family="&quot;Code Font&quot;, monospace"');
    expect(svg).toContain('font-weight="normal"');
    expect(svg).not.toContain('var(');
    const result = render('flowchart LR\n A --> B',{...options,concreteValues:true,fontFamily:'"Body Font", sans-serif'});
    expect(result.svg).toContain('font-family:&quot;Body Font&quot;, sans-serif');
    expect(result.svg).toContain('font-size:16px;font-style:normal;font-weight:normal;');
    expect(result.svg).not.toMatch(/(?:^|;)font:/);
    expect(result.svg).not.toContain('--_');
  });

  it('keeps invalid option font-list fallback behavior', () => {
    const context = new ColorContext({concreteValues:true,fontFamilyMono:'bad;fill:red'});
    expect(fontMono(context)).toBe('monospace');
    expect(render('info',{...options,concreteValues:true,fontFamily:'bad;fill:red'}).svg).toContain('font-family:sans-serif');
  });

  it('resolves authored controlled references without creating dangling root declarations', () => {
    const context = new ColorContext({concreteValues:true,fontFamilyMono:'"Code Font"',themeValues});
    const style = resolveStyle(['font-family:var(--_fm)','font-weight:var(--pele-heading-weight,bold)','rx:var(--_r)','ry:var(--pele-radius)','stroke-width:var(--pele-line,2px)'],context);
    expect(style.text).toContain('font-family:&quot;Code Font&quot;;font-weight:normal;');
    expect(style.shape).toContain('rx:9px;ry:9px;stroke-width:2px;');
    expect(style.bold).toBe(false);
    expect(resolveStyle(['font-family:var(--pele-font,serif)'],context).text).toBe(' style="font-family:serif;"');
    expect(()=>resolveStyle(['font-weight:var(--external)'],context)).toThrow(/Unsupported variable/);
    expect(context.hostStyle()).toBe('');
    expect(context.colorVariables()).toBe('');
  });

  it('preserves authored overrides in a complete class diagram', () => {
    const result = render('classDiagram\n class A\n style A fill:white,font-family:var(--_fm),font-weight:var(--pele-heading-weight),rx:var(--pele-radius)',{
      ...options,concreteValues:true,fontFamilyMono:'"Code Font"',themeValues,
    });
    expect(result.svg).toContain('font-family:&quot;Code Font&quot;;font-weight:normal;');
    expect(result.svg).toContain('rx:9px;');
    expect(result.svg).not.toContain('var(');
  });

  it('measures the weight it emits, including explicit normal headings without a host theme', () => {
    const calls: {text:string,style:number}[] = [];
    const result = render('classDiagram\n class HeadingWord\n style HeadingWord fill:white,font-weight:normal',{
      ...options,concreteValues:true,measurer:{width(text,size,style) {
        expect(style & ~63).toBe(0);
        calls.push({text,style});
        return metricsMeasurer.width(text,size,style);
      }},
    });
    const heading = calls.filter(call=>call.text.includes('HeadingWord'));
    expect(heading.length).toBeGreaterThan(0);
    expect(heading.every(call=>!(call.style & Style.Bold))).toBe(true);
    expect(result.svg).toContain('font-weight:normal;');
    expect(result.svg).not.toContain('var(');
  });

  it('retains tiny treemap corner caps when lowering rx:min()', () => {
    const result = render('treemap-beta\n "Big":500\n "Small":3',{...options,concreteValues:true,themeValues:{radius:9}});
    const radii = [...result.svg.matchAll(/ rx="([\d.e+-]+)"/g)].map(match=>Number(match[1]));
    expect(radii.length).toBeGreaterThan(0);
    expect(radii.some(radius=>radius>0 && radius<4)).toBe(true);
    expect(result.svg).not.toMatch(/var\(|rx:min/);
  });

  it('threads concrete fonts/weights/radii through all families and leaves model reuse isolated', () => {
    const families = new Set<string>();
    const shared = {...options,fontFamily:'"Body Font", serif',fontFamilyMono:'"Code Font", monospace',themeValues};
    for (const file of readdirSync('tests/corpus').filter(name=>name.endsWith('-docs.json'))) {
      const sources: string[] = JSON.parse(readFileSync('tests/corpus/'+file,'utf8'));
      for (const source of sources) {
        const model = parse(source);
        const legacy = render(model,shared);
        const value = render(model,{...shared,concreteValues:true});
        families.add(value.type);
        expect([value.width,value.height],source).toEqual([legacy.width,legacy.height]);
        if (!source.includes('var(')) expect(value.svg,source).not.toMatch(/var\(|--pele-|--_(?:fm|tw|hw|w|r|bg|fg):/);
        expect(value.svg).toContain('font-family:&quot;Body Font&quot;, serif');
        expect(render(model,shared)).toEqual(legacy);
      }
    }
    expect(families.size).toBe(33);
  });

  it('isolates nested font and weight choices and nested errors', () => {
    const source = 'classDiagram\n class Outer';
    const settings = {...options,concreteValues:true,fontFamilyMono:'Outer Mono',themeValues};
    const expected = render(source,settings);
    let nested = false;
    const actual = render(source,{...settings,measurer:{width(text,size,style) {
      if (!nested) {
        nested = true;
        render('flowchart LR\n A["<code>code</code>"]',{...options,concreteValues:true,fontFamilyMono:'Inner Mono',themeValues:{boldWeight:'bold',radius:0}});
        expect(()=>resolveStyle(['font-family:var(--external)'],new ColorContext({concreteValues:true}))).toThrow();
      }
      return metricsMeasurer.width(text,size,style);
    }}});
    expect(nested).toBe(true);
    expect(actual).toEqual(expected);
  });
});
