import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildSync } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { tokenizer, parser, colors } from '../../vendor/csstools/index.js';

function parse(css: string) {
  const onParseError = (error: Error): never => { throw error; };
  const node = parser.parseComponentValue(tokenizer.tokenize({css},{onParseError}),{onParseError});
  if (!node) throw new Error('Expected one component value');
  return colors.color(node);
}
function numeric(css: string) {
  const value = parse(css);
  if (!value || typeof value.alpha !== 'number') throw new Error('Expected numeric color');
  return value;
}

describe('vendored CSSTools main snapshot', () => {
  it('matches the provenance checksums', () => {
    const root = new URL('../../vendor/csstools/',import.meta.url);
    const manifest = JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
    expect(manifest.revision).toBe('231618e1f3ce985c6b75a51cba8de4726d03155d');
    for (const [file,expected] of Object.entries(manifest.files) as [string,{bytes:number,sha256:string}][]) {
      const bytes = readFileSync(new URL(file,root));
      expect(bytes.length).toBe(expected.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(expected.sha256);
    }
  });

  it.each([
    ['red','rgb(255, 0, 0)'], ['#1234','rgba(17, 34, 51, 0.267)'],
    ['hsl(120 100% 50%)','rgb(0, 255, 0)'], ['rgb(calc(20 + 30) 0 0)','rgb(50, 0, 0)'],
    ['rgb(from red r g b / .5)','rgba(255, 0, 0, 0.5)'],
    ['color-mix(in srgb, red, blue)','rgb(128, 0, 128)'],
  ])('parses and serializes %s', (input,expected) => {
    expect(colors.serializeRGB(numeric(input)).toString()).toBe(expected);
  });

  it('contains the unreleased RGB clamping fix, rather than npm 4.2.8 behavior', () => {
    const value = numeric('color-mix(in srgb, rgb(300 0 0), black)');
    expect(value.channels).toEqual([.5,0,0]);
    expect(value.alpha).toBe(1);
    expect(numeric('rgb(300 0 0)').channels).toEqual([1,0,0]);
  });

  it('normalizes percentages and preserves premultiplied alpha without serialization rounding', () => {
    const value = numeric('color-mix(in srgb, rgba(255,0,0,.5) 25%, blue)');
    expect(value.channels[0]).toBeCloseTo(1/7,14);
    expect(value.channels[2]).toBeCloseTo(6/7,14);
    expect(value.alpha).toBe(.875);
    expect(numeric('color-mix(in srgb,red 20%,blue 20%)').alpha).toBe(.4);
    expect(numeric('color-mix(in srgb,red 80%,blue 80%)').alpha).toBe(1);
    expect(numeric('color-mix(in srgb,transparent,transparent)').alpha).toBe(0);
  });

  it.each(['var(--pele-accent,red)','currentColor','light-dark(white,black)'])('leaves contextual resolution to Pele: %s', input => {
    expect(parse(input)).toBe(false);
  });

  it('can return unresolved alpha and missing channels, requiring policy at the integration boundary', () => {
    const value = parse('rgb(0 0 0 / var(--alpha))');
    expect(value).not.toBe(false);
    if (value) {
      expect(typeof value.alpha).not.toBe('number');
      if (typeof value.alpha !== 'number') expect(value.alpha.toString()).toBe('var(--alpha)');
    }
    expect(numeric('rgb(none 0 0)').channels[0]).toBeNaN();
  });

  it('preserves draft syntax instead of silently imposing our eventual supported subset', () => {
    expect(numeric('color-mix(in srgb,red,blue,green)').syntaxFlags.has(colors.SyntaxFlag.ColorMixVariadic)).toBe(true);
  });

  it('decodes CSS escapes and tokenizes nested multiplication correctly', () => {
    const tokens = tokenizer.tokenize({css:String.raw`color-\6d ix(in srgb, \72 ed, blue)`});
    expect(tokens[0][4]?.value).toBe('color-mix');
    expect(parse(String.raw`\72 ed`)).toEqual(parse('red'));
    const nested = tokenizer.tokenize({css:'calc((-1*var(--a)))'});
    expect(nested.filter(token => token[0] === tokenizer.TokenType.Function).map(token=>token[4]?.value)).toEqual(['calc','var']);
    expect(nested.some(token => token[0]===tokenizer.TokenType.Delim && token[4]?.value==='*')).toBe(true);
  });

  it.each(['/*/','a /*/ b','rgb(1 2 3','rgb(1 2 3))'])('strict caller rejects malformed input: %s', input => {
    expect(()=>parse(input)).toThrow();
  });

  it('runs without Node or DOM globals and without structuredClone', () => {
    const result = buildSync({entryPoints:['vendor/csstools/index.js'],bundle:true,format:'iife',globalName:'CSSTools',write:false,platform:'neutral',target:'es2022'});
    const value = runInNewContext(result.outputFiles[0].text + `
      const tokens = CSSTools.tokenizer.tokenize({css:'color-mix(in srgb,red,blue)'});
      const node = CSSTools.parser.parseComponentValue(tokens);
      JSON.stringify({color:CSSTools.colors.color(node).channels, cloned:CSSTools.tokenizer.cloneTokens(tokens).length});
    `);
    expect(JSON.parse(value)).toEqual({color:[.5,0,.5],cloned:10});
  });
});
