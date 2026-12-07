# Pele

Pele renders [Mermaid](https://mermaid.js.org) diagrams to SVG. It is small, synchronous, has no runtime dependencies, and uses CSS variables for colors and fonts.

Pele supports every diagram type built into Mermaid 12.1.0.

Documentation, examples, and a playground are at [pele.run](https://pele.run).

## Install

```sh
npm install pele
```

Or load it [from a CDN](https://pele.run/api#using-a-cdn):

```html
<script src="https://cdn.jsdelivr.net/npm/pele@1/dist/pele.global.js"></script>
<script>
  for (const el of document.querySelectorAll('pre.mermaid')) pele.mount(el, el.textContent);
</script>
```

## Use

```ts
import { render } from 'pele';

const { svg } = render(`flowchart LR
  A[Mermaid text] --> B[SVG]`);

document.querySelector('#diagram').innerHTML = svg;
```

In a browser, `mount()` renders into an element, reads fonts from CSS, and adapts the layout to the container width:

```ts
import { mount } from 'pele';

mount(document.querySelector('#diagram'), text);
```

See the [API](https://pele.run/api) for options and error handling.

The main entry point includes every diagram type. Reduce the initial bundle size by registering individual types or loading them on demand:

```ts
import { register, render } from 'pele/core';
import flowchart from 'pele/diagrams/flowchart';

register(flowchart);
```

```ts
import { renderAsync } from 'pele/lazy';

const { svg } = await renderAsync(text);
```

## Theme

Set CSS variables on the diagram or a parent element to customize colors and fonts:

```css
.pele {
  --pele-bg: #fffcf0;
  --pele-fg: #100f0f;
  --pele-muted: #6f6e69;
  --pele-line: #100f0f;
  --pele-surface: #f2f0e5;
  --pele-surface-alt: #e6e4d9;
  --pele-border: #cecdc3;
  --pele-accent: #205ea6;
  --pele-font: sans-serif;
  --pele-radius: 4px;
}
```

Charts use `--pele-series-1` through `--pele-series-8`. Colors adapt to theme changes without being re-rendered. See [Theming](https://pele.run/theming) for all variables, fonts, and class names.

## Fork API additions (declarations only)

This fork declares three independent render options: `themeValues`,
`concreteValues`, and `mathMode`. **They do not affect rendering yet.** Theme
resolution, concrete emission, and math-mode enforcement will follow separately.
Existing options and output are unchanged.

```ts
import type { RenderOptions, ThemeValues } from 'pele';

const themeValues: ThemeValues = {
  background: '#ffffff',
  foreground: '#202020',
  surface: '#f5f5f5',
  accent: '#4263eb',
  radius: 4,
};

const options: RenderOptions = {
  themeValues,
  concreteValues: true,
  mathMode: 'svg',
  links: false,
  images: false,
  responsive: false,
};
```

The declared theme inputs are background, foreground, muted, line, border, surface,
surfaceAlt, accent, critical, foregroundOnLight, foregroundOnDark, eight series
colors, radius, and normal/bold title, heading and bold weights. Fonts remain in
the existing font options. There is no canvas option or background rectangle;
background is a reference color for internal fills, mixing and contrast.

The intended omitted-option behavior is unchanged CSS-dependent output and
`mathMode: 'svg-or-html'`. Other modes are `'disabled'` and `'svg'`.
These modes will control whether the existing math resolver is used and whether
HTML results are accepted; they do not provide a typesetter. Color syntax,
validation, precedence, and resolution are not implemented by these declarations.

All new types are exported by both `pele` and `pele/core`.

Internally, each compilation now creates an explicit color context and passes it
through diagram renderers and SVG helpers. Theme/concrete-value options are
snapshotted but not resolved yet. Color-dependent attributes, shape tables,
contrast memoization, and configured palettes belong to that context rather than
to module-level color state. The low-level `Diagram.render` hook receives the
context as an optional fourth argument; the ordinary `render` API is unchanged.
Standalone internal helpers retain default CSS behavior when no context is given.

## Security

Pele escapes diagram text, filters links and styles, and limits source and output size. See [Security](https://pele.run/security) for handling untrusted diagrams, displaying errors, and supplying icons.

## Compatibility

Pele targets Mermaid 12.1.0 syntax, with its own layout and visual style. Its parsers are tested against Mermaid's parser specs and with differential fuzzing.

## Develop

```sh
npm install
npm test
npm run build
npm run bench
```

`npm run bench:mermaid` times Pele and Mermaid.js in headless Chrome on the same diagrams and compares bundle sizes. It needs Node 22 or later. It fetches Mermaid 12.1.0 from unpkg; pass `-- --mermaid <version>` for another release, and set `CHROME` if Chrome is not in `/Applications`.

The documentation site and playground are in `website/` and use Node 24 and pnpm 12. With nvm:

```sh
cd website
nvm use
pnpm install
pnpm dev
```

After installing the website dependencies, run `npm run test:website` from the repository root to check the playground.

See [Contributing](CONTRIBUTING.md) for parser testing.

## License

MIT. The specs under `tests/compat` and the grammar files beside them come from Mermaid, which is also MIT licensed.
