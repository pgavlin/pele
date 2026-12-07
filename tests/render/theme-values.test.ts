import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { render, parse, PeleError, type ThemeValues } from '../../src/index.js';
import { metricsMeasurer, Style } from '../../src/text/measurer.js';
import { parseColorLiteral } from '../../src/svg/color-literals.js';

const options = {now:1768478400000, measurer:metricsMeasurer};
const series = ['white', 'black', 'red', 'blue', '#abc', '#12345678', 'rgb(0 20 30)', 'hsl(60 100% 50%)'] as const;

describe('host concrete color literals', () => {
  it.each([
    ['#abc', [170/255,187/255,204/255,1]],
    ['#abcd', [170/255,187/255,204/255,221/255]],
    ['#12345678', [18/255,52/255,86/255,120/255]],
    ['rebeccapurple', [102/255,51/255,153/255,1]],
    ['PapayaWhip', [1,239/255,213/255,1]],
    ['transparent', [0,0,0,0]],
    ['rgb(255, 0, 128)', [1,0,128/255,1]],
    ['rgba(100% 0% 50% / 25%)', [1,0,0.5,0.25]],
    ['hsl(-.5turn 100% 50% / 50%)', [0,1,1,0.5]],
    ['hsla(120deg, 100%, 50%, .8)', [0,1,0,0.8]],
    ['rgb(-1 300 0)', [0,1,0,1]],
  ])('parses %s without browser APIs', (value, expected) => {
    const color = parseColorLiteral(value as string)!;
    expect(color).toHaveLength(4);
    (expected as number[]).forEach((n, i) => expect(color[i]).toBeCloseTo(n, 12));
  });

  it.each(['', 'none', 'currentColor', 'inherit', 'initial', 'unset', 'revert', 'var(--pele-bg)',
    'color-mix(in srgb,red,blue)', 'light-dark(white,black)', 'url(#x)', '#12', '#12345',
    'rgb(none 0 0)', 'rgb(1%,2,3)', 'rgb(1,2,3 / .5)', 'rgb(1 2)', 'rgb(1 2 3 /)',
    'rgb(NaN 0 0)', 'rgb(1e999 0 0)', 'hsl(0 1 1)', 'hsl(1foo 100% 50%)', 'red;stroke:blue'])('rejects %s', value => {
    expect(parseColorLiteral(value)).toBeUndefined();
  });
});

describe('host theme resolution in CSS-dependent output', () => {
  it('emits supplied tokens in stable order without painting a canvas', () => {
    const themeValues: ThemeValues = {
      radius:0, headingWeight:'normal', boldWeight:'normal', titleWeight:'bold',
      foregroundOnDark:'ivory', critical:'#123456', background:' rgba(0,0,0,.5) ',
      foreground:'black', foregroundOnLight:'#111', accent:'red', series,
    };
    const a = render('flowchart LR\n A --> B', {...options, themeValues});
    const b = render('flowchart LR\n A --> B', {...options, themeValues:{...themeValues}});
    expect(a).toEqual(b);
    expect(a.svg).toContain(';--pele-bg:rgba(0,0,0,.5);--pele-fg:black;--pele-accent:red;--pele-critical:#123456;--pele-fg-on-light:#111;--pele-fg-on-dark:ivory;--pele-radius:0px;--pele-title-weight:bold;--pele-heading-weight:normal;--pele-bold-weight:normal');
    expect(a.svg).not.toMatch(/<rect[^>]*width="100%"|pele-canvas/);
    const plain = render('info', options);
    const themed = render('info', {...options, themeValues:{background:'red'}});
    expect(themed.svg.match(/<rect/g)?.length ?? 0).toBe(plain.svg.match(/<rect/g)?.length ?? 0);
  });

  it('uses host series ahead of Mermaid theme variables and recalculates label contrast', () => {
    const source = '---\nconfig:\n  themeVariables:\n    pie1: black\n    pie2: white\n---\npie\n "A":1\n "B":1';
    const a = render(source, {...options, themeValues:{series}});
    expect(a.svg).toContain('--pele-series-1:white;--pele-series-2:black');
    expect(a.svg).not.toContain('--pele-series-1:black');
    expect(a.svg).toMatch(/fill="var\(--pele-fg-on-light,#1f1f1f\)"/);
    expect(a.svg).toMatch(/fill="var\(--pele-fg-on-dark,#fff\)"/);
    const b = render(source, options);
    expect(b.svg).toContain('--pele-series-1:black;--pele-series-2:white');
    expect(render(source, {...options, themeValues:{accent:'red'}}).svg).toContain('--pele-series-1:black;--pele-series-2:white');
  });

  it('retains explicit Mermaid styles ahead of host theme defaults', () => {
    const source = 'flowchart LR\n A --> B\n style A fill:navy,color:yellow';
    const {svg} = render(source, {...options, themeValues:{surface:'red',foreground:'blue'}});
    expect(svg).toContain('fill:navy;');
    expect(svg).toContain('fill:yellow;');
  });

  it.each([
    null, [], {accent:'currentColor'}, {background:'var(--pele-bg)'}, {muted:3},
    {series:['red']}, {series:Array(8)}, {series:[...series.slice(0,7),'url(#x)']},
    {radius:-1}, {radius:NaN}, {radius:Infinity}, {radius:'4px'},
    {titleWeight:700}, {headingWeight:'bolder'}, {boldWeight:null}, {typo:'red'},
  ])('rejects invalid host input even if unused: %j', themeValues => {
    try {render('info', {...options, themeValues:themeValues as ThemeValues}); expect.fail('expected options error');}
    catch(error) {
      expect(error).toBeInstanceOf(PeleError);
      expect((error as PeleError).code).toBe('invalid-options');
      expect((error as PeleError).type).toBe('info');
    }
  });

  it('keeps omitted and empty themes byte-identical', () => {
    const source = 'pie title Test\n "A":1';
    expect(render(source, {...options, themeValues:{}})).toEqual(render(source, options));
    expect(render(source, {...options, themeValues:{accent:undefined,series:undefined}})).toEqual(render(source, options));
  });
});

describe('theme weights and measurement', () => {
  function measured(source: string | ReturnType<typeof parse>, themeValues: ThemeValues) {
    const calls: {text:string, style:number}[] = [];
    const result = render(source, {...options, themeValues, measurer:{width(text, size, style) {
      expect(style & ~63).toBe(0); // Internal role markers never cross the host boundary.
      calls.push({text, style});
      return text.length * size * (style & Style.Bold ? 1 : .5);
    }}});
    return {calls, result};
  }
  function styles(calls: {text:string,style:number}[], word: string) {
    const found = calls.filter(call => call.text.includes(word));
    expect(found.length, word).toBeGreaterThan(0);
    return found.map(call => !!(call.style & Style.Bold));
  }
  it('uses independent title, heading and body-bold weights for actual widths', () => {
    const title = measured('pie title TitleWord\n "A":1', {titleWeight:'normal',boldWeight:'bold'});
    expect(styles(title.calls,'TitleWord')).not.toContain(true);
    const heading = measured('classDiagram\n class HeadingWord', {headingWeight:'normal',boldWeight:'bold'});
    expect(styles(heading.calls,'HeadingWord')).not.toContain(true);
    const c4 = measured('C4Context\n System(a, "HeadingWord")', {headingWeight:'normal',boldWeight:'bold'});
    expect(styles(c4.calls,'HeadingWord')).not.toContain(true);
    const reversed = measured('classDiagram\n class HeadingWord', {headingWeight:'bold',boldWeight:'normal'});
    expect(styles(reversed.calls,'HeadingWord')).not.toContain(false);
    const body = measured('flowchart LR\n A["\`**EmphasisWord**\`"]', {boldWeight:'normal'});
    expect(styles(body.calls,'EmphasisWord')).not.toContain(true);
    const explicit = measured('flowchart LR\n A[ExplicitWord]\n style A font-weight:bold', {boldWeight:'normal'});
    expect(styles(explicit.calls,'ExplicitWord')).not.toContain(false);
    const normal = measured('classDiagram\n class ExplicitWord\n style ExplicitWord fill:white,font-weight:normal', {headingWeight:'bold',boldWeight:'bold'});
    expect(styles(normal.calls,'ExplicitWord')).not.toContain(true);
    expect(title.result.svg).toContain('--pele-title-weight:normal');
  });

  it.each(['normal', 'bold'] as const)('keeps child emphasis below a normal parent measurable as %s', boldWeight => {
    const source = 'flowchart LR\n A["`**ChildWord** PlainWord`"]\n style A fill:white,font-weight:normal';
    const {calls,result} = measured(source, {boldWeight});
    expect(styles(calls,'ChildWord')).toContain(boldWeight === 'bold');
    expect(styles(calls,'PlainWord')).not.toContain(true);
    expect(result.svg).toMatch(/<tspan[^>]*font-weight="var\(--_w\)"[^>]*>ChildWord/);
  });

  it('does not leak weights across repeated compilation of the same model', () => {
    const model = parse('info');
    const a = render(model, {...options,themeValues:{boldWeight:'normal'}});
    render(model, {...options,themeValues:{boldWeight:'bold'}});
    expect(render(model, {...options,themeValues:{boldWeight:'normal'}})).toEqual(a);
  });

  it('keeps all family measurement calls within the public style-bit contract', () => {
    const families = new Set<string>();
    for (const file of readdirSync('tests/corpus').filter(file => file.endsWith('-docs.json'))) {
      const [source] = JSON.parse(readFileSync('tests/corpus/' + file, 'utf8'));
      const model = parse(source);
      const before = render(model, options);
      families.add(measured(model, {titleWeight:'normal',headingWeight:'normal',boldWeight:'normal'}).result.type);
      expect(render(model, options)).toEqual(before);
    }
    expect(families.size).toBe(33);
  });
});
