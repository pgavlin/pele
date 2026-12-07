import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { parse, render, PeleError, type MathMarkup, type MathMode } from '../../src/index.js';
import { metricsMeasurer } from '../../src/text/measurer.js';
import { flowchart } from '../../src/diagrams/flowchart/index.js';

const options = {now:1768478400000,measurer:metricsMeasurer};
const fixtures = [
  ['flowchart','flowchart LR\n A["$$x$$"] --> B'],
  ['swimlane','swimlane-beta LR\n A["$$x$$"] --> B'],
  ['sequence','sequenceDiagram\n A->>B: $$x$$'],
  ['class','classDiagram\n class A["$$x$$"]'],
  ['er','erDiagram\n p["$$x$$"]\n p ||--o{ q : links'],
  ['state','stateDiagram-v2\n state "$$x$$" as A'],
  ['mindmap','mindmap\n root(("$$x$$"))'],
  ['kanban','kanban\n todo["$$x$$"]\n  t1[Task]'],
  ['block','block-beta\n a["$$x$$"]'],
  ['requirement','requirementDiagram\n requirement r {\n id: "1"\n text: "$$x$$"\n }'],
  ['usecase','usecase-beta\n actor A("$$x$$")\n A --> U'],
] as const;
const svgMath: MathMarkup = {svg:'<path data-math="svg" d="M0 0H20"/>',width:20,height:18};
const htmlMath: MathMarkup = {html:'<span data-math="html">x</span>',width:20,height:18};

describe('mathMode enabled/disabled', () => {
  for (const [family,source] of fixtures) {
    it.each([['svg',svgMath],['html',htmlMath]] as const)(`preserves enabled %s math and disabled text fallback in ${family}`, (_format,markup) => {
      const model = parse(source);
      const math = vi.fn(()=>markup);
      const legacy = render(model,{...options,math});
      expect(math).toHaveBeenCalled();
      expect(legacy.svg).toContain('pele-math');
      expect(render(model,{...options,math,mathMode:'enabled'})).toEqual(legacy);
      const blocked = vi.fn(()=>{throw new Error('disabled resolver called');});
      const disabled = render(model,{...options,math:blocked,mathMode:'disabled'});
      expect(blocked).not.toHaveBeenCalled();
      expect(disabled).toEqual(render(model,options));
      expect(disabled.svg).toContain('$$x$$');
      expect(disabled.svg).not.toContain('pele-math');
      expect(disabled.svg).not.toContain('foreignObject');
      expect(render(model,{...options,math,mathMode:'enabled'})).toEqual(legacy);
    });
  }

  it('withholds the resolver from diagram render options only when disabled', () => {
    const spy = vi.spyOn(flowchart,'render');
    const math = () => svgMath;
    try {
      render(fixtures[0][1],{...options,math,mathMode:'disabled'});
      render(fixtures[0][1],{...options,math,mathMode:'enabled'});
      render(fixtures[0][1],{...options,math});
      expect(spy.mock.calls[0][2].math).toBeUndefined();
      expect(spy.mock.calls[1][2].math).toBe(math);
      expect(spy.mock.calls[2][2].math).toBe(math);
    } finally {spy.mockRestore();}
  });

  it('does not invent a typesetter when enabled without a resolver', () => {
    const source = fixtures[0][1];
    expect(render(source,{...options,mathMode:'enabled'})).toEqual(render(source,options));
  });

  it.each(['svg','svg-or-html','',null,true,false,0,{},[]])('rejects invalid mode %j even in a nonmath family', mathMode => {
    const math = vi.fn(()=>svgMath);
    try {render('info',{...options,math,mathMode:mathMode as MathMode});expect.fail('expected invalid options');}
    catch(error) {
      expect(error).toBeInstanceOf(PeleError);
      expect((error as PeleError).code).toBe('invalid-options');
      expect((error as PeleError).type).toBe('info');
    }
    expect(math).not.toHaveBeenCalled();
  });

  it('does not enable math in unsupported families or diagram titles', () => {
    const math = vi.fn(()=>svgMath);
    render('pie title $$title$$\n "$$label$$":1',{...options,math,mathMode:'enabled'});
    render('---\ntitle: $$title$$\n---\nflowchart LR\n A --> B',{...options,math,mathMode:'enabled'});
    expect(math).not.toHaveBeenCalled();
  });

  it('restores an enabled outer resolver and cache after disabled/enabled/error nesting', () => {
    const source = 'flowchart LR\n A["$$x$$"] --> B["$$x$$"]';
    const math = vi.fn(()=>{
      expect(render(source,{...options,mathMode:'disabled',math:()=>{throw new Error('disabled');}})).toEqual(render(source,options));
      render(source,{...options,mathMode:'enabled',math:()=>htmlMath});
      expect(()=>render(source,{...options,mathMode:'bad' as MathMode})).toThrow();
      expect(()=>render(source,{...options,mathMode:'enabled',math:()=>{throw new Error('inner');}})).toThrow('inner');
      return svgMath;
    });
    const result = render(source,{...options,mathMode:'enabled',math});
    expect(math).toHaveBeenCalledTimes(1);
    expect(result.svg).toContain('data-math="svg"');
    expect(result.svg).not.toContain('data-math="html"');
  });

  it('restores disabled mode after an enabled render inside measurement', () => {
    const source = fixtures[0][1];
    let nested = false;
    const blocked = vi.fn(()=>{throw new Error('disabled');});
    const result = render(source,{...options,mathMode:'disabled',math:blocked,measurer:{width(text,size,style) {
      if (!nested) {
        nested = true;
        expect(render(source,{...options,mathMode:'enabled',math:()=>svgMath}).svg).toContain('pele-math');
      }
      return metricsMeasurer.width(text,size,style);
    }}});
    expect(nested).toBe(true);
    expect(blocked).not.toHaveBeenCalled();
    expect(result).toEqual(render(source,options));
  });

  it('keeps math disabling independent from concrete emission across all 33 families', () => {
    const blocked = vi.fn(()=>{throw new Error('disabled');});
    const families = new Set<string>();
    for (const file of readdirSync('tests/corpus').filter(name=>name.endsWith('-docs.json'))) {
      const [source] = JSON.parse(readFileSync('tests/corpus/'+file,'utf8'));
      const model = parse(source);
      for (const concreteValues of [false,true]) {
        const result = render(model,{...options,concreteValues,mathMode:'disabled',math:blocked});
        families.add(result.type);
        expect(result).toEqual(render(model,{...options,concreteValues}));
      }
    }
    expect(families.size).toBe(33);
    expect(blocked).not.toHaveBeenCalled();
  });
});
