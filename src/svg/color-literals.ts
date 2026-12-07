// Standard CSS named-color values (CSS Color 4). No browser lookup is used.
const NAMED = new Map(
  `aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc
bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a
burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed
cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b
darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f
darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b
darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff
dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22
fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080
green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c
indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00
lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3
lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa
lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32
linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3
mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585
midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080
oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6
palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9
peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399
red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460
seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd
slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c
teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3
white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32`.split(/\s+/).map(entry => entry.split(':') as [string, string])
);

export type Rgba = readonly [number, number, number, number];
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));

function scalar(raw: string): number | undefined {
  if (!NUMBER.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}
function channel(raw: string, scale: number, percentOnly = false): number | undefined {
  const percent = raw.endsWith('%');
  if (percentOnly && !percent) return undefined;
  const n = scalar(percent ? raw.slice(0, -1) : raw);
  return n === undefined ? undefined : clamp(n / (percent ? 100 : scale));
}
function hue(raw: string): number | undefined {
  const match = /^(.*?)(deg|grad|rad|turn)?$/i.exec(raw)!;
  const n = scalar(match[1]);
  if (n === undefined) return undefined;
  const factor = {deg:1, grad:0.9, rad:180/Math.PI, turn:360}[match[2]?.toLowerCase() ?? 'deg']!;
  const degrees = (n % (360 / factor)) * factor;
  return ((degrees % 360) + 360) % 360;
}

// Only context-independent CSS literals. Missing channels and CSS expressions are not literals.
export function parseColorLiteral(raw: string): Rgba | undefined {
  const value = raw.trim().toLowerCase();
  if (value === 'transparent') return [0, 0, 0, 0];
  const named = NAMED.get(value);
  const hex = named ?? (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value) ? value.slice(1) : undefined);
  if (hex !== undefined) {
    const digits = hex.length < 6 ? hex.replace(/./g, '$&$&') : hex;
    const at = (i: number): number => parseInt(digits.slice(i, i + 2), 16) / 255;
    return [at(0), at(2), at(4), digits.length === 8 ? at(6) : 1];
  }
  const fn = /^(rgb|rgba|hsl|hsla)\(([^()]*)\)$/.exec(value);
  if (!fn) return undefined;
  const hsl = fn[1].startsWith('hsl');
  const comma = fn[2].includes(',');
  let parts: string[];
  if (comma) {
    if (fn[2].includes('/')) return undefined;
    parts = fn[2].split(',').map(v => v.trim());
    if (parts.length !== 3 && parts.length !== 4) return undefined;
    if (!hsl) {
      const percentages = parts.slice(0, 3).filter(v => v.endsWith('%')).length;
      if (percentages !== 0 && percentages !== 3) return undefined;
    }
  } else {
    const split = fn[2].split('/');
    if (split.length > 2) return undefined;
    parts = split[0].trim().split(/\s+/);
    if (parts.length !== 3) return undefined;
    if (split.length === 2) parts.push(split[1].trim());
  }
  const alpha = parts.length === 4 ? channel(parts[3], 1) : 1;
  if (alpha === undefined) return undefined;
  if (!hsl) {
    const rgb = parts.slice(0, 3).map(v => channel(v, 255));
    return rgb.some(v => v === undefined) ? undefined : [rgb[0]!, rgb[1]!, rgb[2]!, alpha];
  }
  const h = hue(parts[0]), s = channel(parts[1], 1, true), l = channel(parts[2], 1, true);
  if (h === undefined || s === undefined || l === undefined) return undefined;
  const a = s * Math.min(l, 1-l);
  const rgb = [0, 8, 4].map(k => {
    const t = (k + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1));
  });
  return [rgb[0], rgb[1], rgb[2], alpha];
}

export function rgbaCss([r, g, b, a]: Rgba): string {
  return `rgba(${r * 255},${g * 255},${b * 255},${a})`;
}
