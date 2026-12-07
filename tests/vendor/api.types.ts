import { tokenizer, parser, colors } from '../../vendor/csstools/index.js';

export function parseColor(css: string): colors.ColorData | false {
  const onParseError = (error: tokenizer.ParseError): never => {throw error;};
  const tokens: tokenizer.CSSToken[] = tokenizer.tokenize({css},{onParseError});
  const node: parser.ComponentValue | undefined = parser.parseComponentValue(tokens,{onParseError});
  if (!node) return false;
  const value = colors.color(node);
  if (value && typeof value.alpha !== 'number') {
    const alpha: parser.ComponentValue = value.alpha;
    alpha.toString();
  }
  return value;
}
