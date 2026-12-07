import { describe, expect, it } from 'vitest';
import { render, PeleError } from '../../src/index.js';
import { metricsMeasurer } from '../../src/text/measurer.js';
import { ColorContext, createColorContext } from '../../src/svg/color-context.js';
import { parseColorLiteral } from '../../src/svg/color-literals.js';
import { resolveStyle } from '../../src/svg/theme.js';
import { seriesColor } from '../../src/svg/colors.js';
import { seriesInkFill } from '../../src/svg/palette.js';

const options = {now:1768478400000,measurer:metricsMeasurer};
const concrete = () => new ColorContext({concreteValues:true});
function rgba(value: string) { return parseColorLiteral(value)!; }

describe('authored concrete colors through CSSTools', () => {
  it.each([
    ['red',[1,0,0,1]], ['#1234',[17/255,34/255,51/255,68/255]],
    ['hsl(120 100% 50%)',[0,1,0,1]], ['hwb(120 0% 0%)',[0,1,0,1]],
    ['rgb(calc(20 + 30) 0 0)',[50/255,0,0,1]],
    ['rgb(from red r g b / .5)',[1,0,0,.5]],
    ['color-mix(in srgb,red,blue)',[.5,0,.5,1]],
    ['color-mix(in srgb,red 20%,blue 20%)',[.5,0,.5,.4]],
    ['color-mix(in srgb,rgba(255,0,0,.5) 25%,blue)',[1/7,0,6/7,.875]],
    ['color-mix(in srgb,rgb(300 0 0),black)',[.5,0,0,1]],
  ])('evaluates %s without the upstream rounded serializer', (value,expected) => {
    const result = rgba(concrete().inputColor(value));
    expected.forEach((n,i)=>expect(result[i]).toBeCloseTo(n,12));
  });

  it('converts in-gamut colors but refuses silent out-of-gamut clipping', () => {
    const result = rgba(concrete().inputColor('color(display-p3 .5 .5 .5)'));
    result.slice(0,3).forEach(n=>expect(n).toBeCloseTo(.5,10));
    expect(()=>concrete().inputColor('color(display-p3 1 0 0)')).toThrow(/gamut/);
    expect(concrete().inputColor('none')).toBe('none');
  });

  it('distinguishes absent public tokens from defaulted private aliases', () => {
    const context = concrete();
    expect(context.inputColor('var(--pele-accent,red)')).toBe('rgba(255,0,0,1)');
    expect(context.inputColor('var(--_c)')).toBe('rgba(91,123,213,1)');
    expect(context.inputColor('var(--pele-accent,rgba(0,0,255,.25))')).toBe('rgba(0,0,255,0.25)');
    expect(context.inputColor('rgb(var(--pele-accent,1 2 3) / .5)')).toBe('rgba(1,2,3,0.5)');
    const host = new ColorContext({concreteValues:true,themeValues:{accent:'red'}});
    expect(host.inputColor('var(--pele-accent,blue)')).toBe('rgba(255,0,0,1)');
    expect(host.inputColor('var(--pele-accent,light-dark(white,black))')).toBe('rgba(255,0,0,1)');
    expect(()=>host.inputColor('var(--pele-accent,var())')).toThrow(/var/);
    expect(()=>host.inputColor('var(--pele-accent,var(red))')).toThrow(/var/);
  });

  it('resolves forward palette references before computing contrast', () => {
    const context = createColorContext('pie',{themeVariables:{pie1:'var(--pele-series-2)',pie2:'var(--pele-accent,black)'}},{concreteValues:true});
    expect(seriesColor(0,context)).toBe('rgba(0,0,0,1)');
    expect(seriesColor(1,context)).toBe('rgba(0,0,0,1)');
    expect(seriesInkFill(0,context)).toBe(' fill="rgba(255,255,255,1)"');
    expect(context.palette.style).not.toContain('var(');
    expect(context.inputColor('var(--pele-series-3,white)')).toBe('rgba(255,255,255,1)');
    const host = createColorContext('pie',{themeVariables:{pie1:'var(--pele-series-1)'}},{concreteValues:true,themeValues:{series:['white','black','red','green','blue','navy','yellow','transparent']}});
    expect(seriesColor(0,host)).toBe('rgba(255,255,255,1)');
  });

  it.each([
    {pie1:'var(--pele-series-1)'},
    {pie1:'var(--pele-series-2)',pie2:'var(--pele-series-1)'},
    {pie1:'var(--pele-accent,var(--pele-series-1))'},
  ])('reports cycles including dependencies in unused fallbacks: %j', themeVariables => {
    const context = createColorContext('pie',{themeVariables},{concreteValues:true,themeValues:{accent:'red'}});
    expect(()=>seriesColor(0,context)).toThrow(/cycle/);
    expect(()=>seriesColor(0,context)).toThrow(/cycle/);
    expect(concrete().inputColor('red')).toBe('rgba(255,0,0,1)');
  });

  it.each(['currentColor','light-dark(white,black)','inherit','var(--page,red)','var(--pele-font,red)',
    'var(--pele-accent)','var(--pele-accent,)','var(--pele-accent red)','rgb(0 0 0 / var(--pele-accent))',
    'rgb(none 0 0)','red,blue','rgb(1 2 3','/*/','rgb(1 2 3))'])('reports unsupported/unresolved input: %s', value => {
    try {concrete().inputColor(value);expect.fail('expected failure');}
    catch(error) {expect(error).toBeInstanceOf(PeleError);expect((error as PeleError).code).toBe('semantic');}
  });

  it('only evaluates winning accepted declarations, retaining old filters', () => {
    const style = resolveStyle(['fill:currentColor','fill:red','stroke:url(#x)','color:var(--pele-accent,blue)'],concrete());
    expect(style.shape).toBe(' style="fill:rgba(255,0,0,1);"');
    expect(style.text).toBe(' style="fill:rgba(0,0,255,1);"');
  });

  it('renders authored styles and palettes with family-tagged errors', () => {
    const source = 'pie\n "A":1\n "B":1';
    const config = {themeVariables:{pie1:'color-mix(in srgb,var(--pele-accent) 50%,blue)',pie2:'white'}};
    const settings = {...options,config,concreteValues:true,themeValues:{accent:'red'}};
    const result = render(source,settings);
    expect(result.svg).toContain('--pele-series-1:rgba(127.5,0,127.5,1)');
    expect(render(source,settings)).toEqual(result);
    const error = () => render(source,{...options,concreteValues:true,config:{themeVariables:{pie1:'light-dark(white,black)'}}});
    try {error();expect.fail('expected failure');}
    catch(error) {expect(error).toBeInstanceOf(PeleError);expect((error as PeleError).type).toBe('pie');}
    const flow = render('classDiagram\n class A\n style A fill:var(--pele-accent)',{...options,concreteValues:true,themeValues:{accent:'red'}});
    expect(flow.svg).toContain('fill:rgba(255,0,0,1);');
  });

  it('preserves CSS-dependent expressions byte-for-byte and remains isolated during nesting', () => {
    const source = 'pie title Outer\n "A":1';
    const config = {themeVariables:{pie1:'var(--pele-accent,black)'}};
    const base = {...options,config};
    const before = render(source,base);
    expect(before.svg).toContain('--pele-series-1:var(--pele-accent,black)');
    let nested = false;
    const settings = {...base,concreteValues:true,themeValues:{accent:'red'}};
    const expected = render(source,settings);
    const actual = render(source,{...settings,measurer:{width(text,size,style) {
      if (!nested) {
        nested = true;
        render(source,{...base,concreteValues:true,themeValues:{accent:'blue'}});
        expect(()=>concrete().inputColor('currentColor')).toThrow();
      }
      return metricsMeasurer.width(text,size,style);
    }}});
    expect(actual).toEqual(expected);
    expect(render(source,base)).toEqual(before);
    expect(render(source,{...base,concreteValues:false})).toEqual(before);
  });
});
