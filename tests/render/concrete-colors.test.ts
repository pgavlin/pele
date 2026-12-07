import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { parse, render } from '../../src/index.js';
import { metricsMeasurer } from '../../src/text/measurer.js';
import { ColorContext, createColorContext } from '../../src/svg/color-context.js';
import { COLOR_SLOTS, DEFAULT_SERIES, themeColor, seriesColor, mixSrgb, inputColor, cssMixSrgb } from '../../src/svg/colors.js';
import { parseColorLiteral, rgbaCss } from '../../src/svg/color-literals.js';
import { seriesInkFill } from '../../src/svg/palette.js';
import { drawShape } from '../../src/svg/shapes.js';
import { layoutLabel } from '../../src/text/label.js';
import { struckTitle } from '../../src/svg/cluster.js';

const options = {now:1768478400000, measurer:metricsMeasurer};
const concrete = new ColorContext({concreteValues:true});
const series = ['white', 'black', '#f008', 'navy', 'red', 'green', 'hsl(60 100% 50%)', 'transparent'] as const;
const generatedExpression = /var\(--_(?:bg|fg|m|l|s|a|b|c)\)|var\(--pele-(?:series-\d+|critical|fg-on-light|fg-on-dark)(?:,|\))|color-mix\(/;

function colorEqual(actual: string, expected: readonly number[]) {
  const parsed = parseColorLiteral(actual)!;
  expect(parsed).toHaveLength(4);
  expected.forEach((n,i) => expect(parsed[i]).toBeCloseTo(n,12));
}

describe('generated concrete colors', () => {
  it('resolves every default slot and all eight series slots', () => {
    for (const slot of Object.keys(COLOR_SLOTS) as (keyof typeof COLOR_SLOTS)[]) {
      expect(themeColor(slot,concrete)).toBe(rgbaCss(parseColorLiteral(COLOR_SLOTS[slot][2])!));
    }
    expect(themeColor('critical',concrete)).toBe('rgba(228,87,86,1)');
    expect(themeColor('foregroundOnLight',concrete)).toBe('rgba(31,31,31,1)');
    expect(themeColor('foregroundOnDark',concrete)).toBe('rgba(255,255,255,1)');
    for (let i=-16;i<24;i++) expect(seriesColor(i,concrete)).toBe(rgbaCss(parseColorLiteral(DEFAULT_SERIES[((i%8)+8)%8])!));
  });

  it('uses host literals without flattening alpha or adding a canvas', () => {
    const colors = new ColorContext({concreteValues:true,themeValues:{background:'transparent',surface:'rgba(100% 0% 0% / .25)',accent:'#1234',critical:'rebeccapurple',foregroundOnLight:'ivory',foregroundOnDark:'#0008',series}});
    expect(themeColor('background',colors)).toBe('rgba(0,0,0,0)');
    expect(themeColor('surface',colors)).toBe('rgba(255,0,0,0.25)');
    colorEqual(themeColor('accent',colors),[17/255,34/255,51/255,68/255]);
    expect(themeColor('critical',colors)).toBe('rgba(102,51,153,1)');
    expect(themeColor('foregroundOnLight',colors)).toBe('rgba(255,255,240,1)');
    colorEqual(themeColor('foregroundOnDark',colors),[0,0,0,136/255]);
    expect(seriesColor(0,colors)).toBe('rgba(255,255,255,1)');
    expect(seriesColor(9,colors)).toBe('rgba(0,0,0,1)');
    const source = 'info';
    const a = render(source,options), b = render(source,{...options,concreteValues:true,themeValues:{background:'red'}});
    expect(b.svg.match(/<rect/g)?.length ?? 0).toBe(a.svg.match(/<rect/g)?.length ?? 0);
  });

  it('selects configured palettes, source fallback and family-specific cycling', () => {
    const pie = createColorContext('pie',{themeVariables:{pie1:'white',pie2:'black',pie3:'not-a-color'}},{concreteValues:true});
    expect(seriesColor(0,pie)).toBe('rgba(255,255,255,1)');
    expect(seriesColor(1,pie)).toBe('rgba(0,0,0,1)');
    expect(seriesColor(2,pie)).toBe(rgbaCss(parseColorLiteral(DEFAULT_SERIES[2])!));
    expect(seriesInkFill(0,pie)).toBe(' fill="rgba(31,31,31,1)"');
    expect(seriesInkFill(1,pie)).toBe(' fill="rgba(255,255,255,1)"');
    const host = createColorContext('pie',{themeVariables:{pie1:'black',pie2:'white'}},{concreteValues:true,themeValues:{series,foregroundOnLight:'red',foregroundOnDark:'blue'}});
    expect(seriesColor(0,host)).toBe('rgba(255,255,255,1)');
    expect(seriesInkFill(0,host)).toBe(' fill="rgba(255,0,0,1)"');
    expect(seriesInkFill(1,host)).toBe(' fill="rgba(0,0,255,1)"');
    const venn = createColorContext('venn',{themeVariables:{venn1:'red',venn2:'blue'}},{concreteValues:true});
    expect(seriesColor(2,venn)).toBe(seriesColor(0,venn));
    expect(seriesColor(7,venn)).toBe(seriesColor(1,venn));
    const mindmap = createColorContext('mindmap',{themeVariables:{cScale0:'black',cScale1:'red'}},{concreteValues:true});
    expect(seriesColor(0,mindmap)).toBe('rgba(255,0,0,1)');
  });

  it('resolves authored colors and retains explicit style precedence', () => {
    expect(inputColor('red',concrete)).toBe('rgba(255,0,0,1)');
    expect(inputColor('none',concrete)).toBe('none');
    expect(() => inputColor('currentColor',concrete)).toThrow();
    const pie = createColorContext('pie',{themeVariables:{pie1:'var(--pele-accent,#abcdef)'}},{concreteValues:true});
    expect(seriesColor(0,pie)).toBe('rgba(171,205,239,1)');
    const {svg} = render('flowchart LR\n A --> B\n style A fill:navy,color:yellow',{...options,concreteValues:true});
    expect(svg).toContain('fill:rgba(0,0,128,1);');
    expect(svg).toContain('fill:rgba(255,255,0,1);');
  });

  it('does not merge stroke roles when distinct roles have the same color', () => {
    const colors = new ColorContext({concreteValues:true,themeValues:{border:'white'}});
    const attrs = ' fill="red" stroke="' + themeColor('border',colors) + '"';
    expect(drawShape('datastore',100,50,attrs,'',colors)).toContain('stroke="none"');
    expect(drawShape('datastore',100,50,attrs,'',colors,false)).toContain('stroke="rgba(255,255,255,1)"');
    const base = 'usecase-beta\nsystemBoundary S\n  Pay\n  Ship\nend\nPay --|> Ship\nstyle S fill:black';
    expect(render(base,{...options,concreteValues:true}).svg).toMatch(/class="pele-marker"[^>]*fill="rgba\(0,0,0,1\)"/);
    const solid = render(base.replace('--|>','-->'),{...options,concreteValues:true});
    expect(solid.svg).toMatch(/class="pele-marker"[^>]*fill="rgba\(255,255,255,1\)"/);
    expect(solid.svg).not.toMatch(/class="pele-marker"[^>]*fill="rgba\(0,0,0,1\)"/);
  });
});

describe('generated sRGB mixing', () => {
  it('interpolates encoded sRGB, not linear-light channels', () => {
    expect(mixSrgb('black','white',50,concrete)).toBe('rgba(127.5,127.5,127.5,1)');
    colorEqual(mixSrgb('red','blue',25,concrete),[.25,0,.75,1]);
    colorEqual(mixSrgb('red','blue',0,concrete),[0,0,1,1]);
    colorEqual(mixSrgb('red','blue',100,concrete),[1,0,0,1]);
  });
  it('premultiplies alpha, handles transparent endpoints, and unpremultiplies', () => {
    colorEqual(mixSrgb('rgba(255,0,0,.5)','blue',25,concrete),[1/7,0,6/7,.875]);
    colorEqual(mixSrgb('red','transparent',50,concrete),[1,0,0,.5]);
    colorEqual(mixSrgb('rgba(255,0,0,0)','rgba(0,0,255,0)',50,concrete),[0,0,0,0]);
    colorEqual(mixSrgb('transparent','blue',0,concrete),[0,0,1,1]);
  });
  it('uses the same percentage rounding as the CSS constructor', () => {
    const percent = 100*(1-.5**8);
    const expression = cssMixSrgb('white','black',percent);
    const emitted = Number(/white ([\d.]+)%/.exec(expression)![1])/100;
    colorEqual(mixSrgb('white','black',percent,concrete),[emitted,emitted,emitted,1]);
    const title = layoutLabel('Nested title',false,metricsMeasurer,16,400);
    const svg = struckTitle(title,0,0,'','title',[{parent:-1},{parent:0}],1,undefined,concrete);
    expect(svg).not.toMatch(/color-mix\(/);
    expect(svg).toContain('pele-cluster-title');
    expect(svg).toContain('stroke="rgba(236.25,236.25,236.25,1)"');
  });
});

describe('concrete color rendering isolation', () => {
  it('keeps every docs family literal for generated colors without changing layout', () => {
    const families = new Set<string>();
    for (const file of readdirSync('tests/corpus').filter(file => file.endsWith('-docs.json'))) {
      const sources: string[] = JSON.parse(readFileSync('tests/corpus/'+file,'utf8'));
      for (const source of sources) {
        const model = parse(source);
        const before = render(model,options);
        const after = render(model,{...options,concreteValues:true});
        families.add(after.type);
        expect([after.width,after.height],source).toEqual([before.width,before.height]);
        if (!/\b(var|color-mix)\s*\(/.test(source)) expect(after.svg,source).not.toMatch(generatedExpression);
        expect(render(model,options)).toEqual(before);
      }
    }
    expect(families.size).toBe(33);
  });

  it('isolates nested CSS/concrete palettes, including a nested validation failure', () => {
    const source = 'pie title Outer\n "Slice":1';
    const settings = {...options,concreteValues:true,themeValues:{foreground:'blue',series}};
    const expected = render(source,settings);
    let nested = false;
    const actual = render(source,{...settings,measurer:{width(text,size,style) {
      if (!nested) {
        nested = true;
        render(source,{...options,themeValues:{foreground:'red',series:['black','white','red','blue','navy','green','transparent','#fff']}});
        expect(() => render('info',{themeValues:{background:'var(--x)'}})).toThrow();
      }
      return metricsMeasurer.width(text,size,style);
    }}});
    expect(nested).toBe(true);
    expect(actual).toEqual(expected);
  });

  it('retains font/weight/radius CSS and literal color aliases for authored styles', () => {
    const {svg} = render('flowchart LR\n A --> B',{...options,concreteValues:true});
    expect(svg).toContain('--_bg:rgba(255,255,255,1)');
    expect(svg).toContain('--_fg:rgba(31,31,31,1)');
    expect(svg).toContain('var(--pele-font,');
    expect(svg).toContain('var(--_r)');
    expect(svg).not.toMatch(generatedExpression);
  });
});
