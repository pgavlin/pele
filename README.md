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

## Fork theme inputs

`themeValues` supplies explicit host theme values. Output is CSS-dependent by
default; `concreteValues: true` resolves generated colors, fonts, weights and radii (details
below). `mathMode` independently enables or disables the existing math resolver.

```ts
import type { RenderOptions, ThemeValues } from 'pele';

const themeValues: ThemeValues = {
  background: '#ffffff',
  foreground: '#202020',
  surface: '#f5f5f5',
  accent: '#4263eb',
  radius: 4,
  titleWeight: 'normal',
};

const options: RenderOptions = {
  themeValues,
  links: false,
  images: false,
  responsive: false,
};
```

The theme inputs are background, foreground, muted, line, border, surface,
surfaceAlt, accent, critical, foregroundOnLight, foregroundOnDark, eight series
colors, radius, and normal/bold title, heading and bold weights. Fonts remain in
the existing font options. There is no canvas option or background rectangle;
background is a reference color for internal fills, mixing and contrast.

Host colors accept hex (3/4/6/8 digits), CSS named colors including transparent,
rgb/rgba and hsl/hsla literals. Context-dependent values such as currentColor,
CSS variables, inheritance, light-dark and color-mix are rejected. Radius must
be finite and nonnegative; weights must be normal or bold. All supplied fields
are validated, even if unused by the current family. Invalid host values return
a PeleError with code `invalid-options`, rather than silently falling back.
The host interface deliberately does not use the more permissive Mermaid-input
style/color acceptance rules.

Explicit host values take precedence over applicable Mermaid theme variables,
then Pele defaults. Existing family-specific theme-variable palette mappings are
preserved; supplying one host field does not discard other configured values.
A supplied series palette replaces all eight slots and retains the existing
eight-slot cycle. Series-label contrast uses those selected colors with Pele's
existing contrast policy. Explicit Mermaid element styles still override theme
defaults. Existing input filtering/fallback is unchanged.

In CSS-dependent mode, supplied values are emitted as root-level `--pele-*`
declarations in a fixed order.
Normal browser cascade rules still apply; this is not forced recoloring or a
security policy. With concreteValues omitted or false, omitted fields retain their
existing behavior, and omitted/empty themeValues preserve output byte-for-byte. Weight choices affect measurement as
well as emitted tokens. Internal title/heading/explicit-weight markers are removed
before invoking the host's TextMeasurer, which still sees the existing public
style bits. External CSS can still override emitted values; Pele cannot measure
such later page-style changes.

### Concrete emission

With `concreteValues: true`, generated theme slots, selected series colors, contrast
colors and sRGB mixes are emitted as `rgba()` literals, using the same host/source/
default precedence. Alpha is preserved, not flattened against a canvas. Mixes use
encoded sRGB with premultiplied alpha and the same percentage rounding as the CSS
constructor. Fully transparent mixes produce transparent black.

Accepted authored colors in styles/class definitions and configured palettes are
now parsed/evaluated through the vendored CSSTools stack directly in the compilation
color context. Its supported color grammar is used, including color-mix, calculations,
relative colors and additional color spaces. Numeric results are converted to encoded
sRGB, preserving unrounded numeric channel and alpha data rather than using the
upstream rounded serializer. Out-of-gamut results are errors, not silently clipped
or gamut-mapped (only boundary rounding noise within 1e-12 is clamped). Remaining
missing or nonnumeric channels/alpha also produce a semantic compilation error.

Controlled var() references resolve from the declarations used by CSS-dependent mode, with
fallbacks. An absent public token does not acquire a generated slot's default:
var(--pele-accent,red) is red when the host has not supplied accent. Private color
aliases are defined with resolved defaults; configured series declarations are
available across all eight slots. Palette selection precedes evaluation and contrast.
Reference cycles, including dependencies in unused fallbacks, are compilation errors.
Unknown external variables, currentColor and light-dark() are not guessed; unresolved
uses are explicit errors. The paint keyword none is preserved. Existing Mermaid
parsers and acceptance filters are unchanged: only expressions they already accept
reach evaluation. In particular, this does not add new per-family Mermaid syntax.

Generated font families use explicit validated option lists (sans-serif/monospace
fallbacks), with font-size/style/weight emitted as longhands rather than font shorthand.
Weights use normal/bold values, and rounded shapes use numeric rx
attributes. Host zero/fractional radii and the existing tiny-treemap cap are preserved.
Authored CSS overrides still take precedence over generated presentation attributes.
Weights affect measurement as well as SVG, including explicit normal headings.
Existing font-list validation and font measurement APIs are unchanged; this does not
add per-span font-family information to TextMeasurer.

Generated custom-property declarations are omitted in concrete mode. Authored style
references to controlled color/font/weight/radius tokens resolve before omission;
unknown or undefined references without usable fallbacks are errors. Font options
remain fallback values, not definitions of public --pele-font/--pele-font-mono.
Other accepted authored CSS is preserved: this is not a general CSS expression or
cascade evaluator. **It does not guarantee arbitrary authored/callback SVG is
CSS-free.** Standard generated icon currentColor inheritance and math output remain
unchanged. Host literal color resolution and generated sRGB mix evaluation retain
their existing implementations in this checkpoint.
Generated literal paint attributes no longer follow color-token overrides, though
ordinary CSS fill/stroke rules can still override SVG presentation attributes.

Resolution happens at generated-operation boundaries, not by rewriting finished
SVG. Compilations can alternate or nest CSS/concrete modes without sharing palettes
or contrast state. Contextual-color and SVG-only math policies remain separate checkpoints.

All new types are exported by both `pele` and `pele/core`. `mathMode` accepts `'enabled'` and `'disabled'`. Omitted/enabled preserves the
existing behavior: math-capable families may use the supplied resolver and accept
SVG or HTML results. Enabling does not supply a typesetter, enable math in other
families, or change the existing plain-text treatment of diagram titles.
Disabled never invokes the supplied resolver, withholds it from render options,
and uses the exact existing no-resolver text fallback (including literal $$
delimiters). It is independent of concreteValues. Other mode values return an
invalid-options error, even in a family without math. SVG-only enforcement is
deferred. This is not sanitization of trusted icon/math callback markup.

Internally, each compilation creates an explicit color context and passes it
through diagram renderers and SVG helpers. Color-dependent attributes, shape
tables, contrast memoization, and configured palettes belong to that context
rather than module-level color state. The low-level `Diagram.render` hook receives
the context as an optional fourth argument; the ordinary `render` API is unchanged.
Standalone internal helpers retain default CSS behavior without a context.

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

For readable bundles with preserved function names and linked source maps, run:

```sh
npm run build-debug
```

This writes the same ESM, global IIFE, split modules, and declarations to
`dist-debug/`, without changing `dist/`. Source maps include the original sources.
Both builds support `-- --sizes`. Debug bundles are for inspection and profiling;
name preservation and different optimizations can affect timings, so compare
engines using the same artifact. `npm run test:build` verifies isolated outputs,
source maps, declarations, preserved names, and release/debug rendering parity.

`npm run bench` times complete parse-and-render batches using the existing
114-example documentation corpus and four generated tree/mesh cases. The docs
row is the whole corpus, not per-diagram latency. For a V8 interpreter comparison,
run `node --jitless scripts/bench.mjs` with the same options.

`--case <substring>` filters cases; `--budget-ms` and `--minimum` control sampling
(defaults: 300 ms accumulated time, five samples, at most 2000). `--warmup-ms`
adds an untimed warmup for each engine; the default retains one warmup batch.
These medians are exploratory, not confidence intervals. Use `--json <path>` to
capture Node/V8 versions, flags, options, startup and raw samples. Benchmark
adapters add no library runtime dependencies or rendering API changes.

`npm run bench:mermaid` times Pele and Mermaid.js in headless Chrome on the same diagrams and compares bundle sizes. It needs Node 22 or later. It fetches Mermaid 12.1.0 from unpkg; pass `-- --mermaid <version>` for another release, and set `CHROME` if Chrome is not in `/Applications`.

### Rust kernels

Optional `layered()` and `routePath()` implementations live in
[`crates/pele-kernels`](crates/pele-kernels/README.md). They share numerical code
between native QuickJS and WebAssembly. The default JavaScript library is unchanged.

Build from the repository root (wasm-bindgen CLI 0.2.129 and the Rust wasm32 target
are required for WASM):

```sh
cargo build --locked --release --manifest-path crates/pele-kernels/Cargo.toml --features quickjs
cargo build --locked --release --manifest-path crates/pele-kernels/Cargo.toml --target wasm32-unknown-unknown
wasm-bindgen crates/pele-kernels/target/wasm32-unknown-unknown/release/pele_kernels.wasm --target nodejs --out-dir crates/pele-kernels/pkg
wasm-bindgen crates/pele-kernels/target/wasm32-unknown-unknown/release/pele_kernels.wasm --target web --out-dir crates/pele-kernels/pkg-web
npm run build
node scripts/bench.mjs --rust-kernel --rust-route-path \
  --rust-external "$PWD/crates/pele-kernels/target/release/layout-bench-worker"
```

`--rust-kernel` selects layered; `--rust-route-path` selects routePath. Each can be
used independently. Node and Chrome kernel columns use WASM's JSON interface;
native QuickJS uses direct bindings that snapshot inputs into Rust and copy results
back into the original JS records. There are no transport-selection flags.

`--rust-external` adds JS-only and native-Rust QuickJS engines from the same worker
build. Native comparisons fix reference time, fonts, sizing and emission options
across engines. The ordinary benchmark retains the default JS options. Startup,
IPC and pre/postflight are outside samples; conversion/copy-back costs are included.
Exact SVG/dimension parity and selected-kernel invocation are required, never a
silent fallback. Browser samples include DOM insertion.

`npm run test:layout-rust` substitutes both WASM kernels in the existing test suite;
`npm run test:route-rust` substitutes only routePath. Tests, assertions and tolerances
are unchanged. `PELE_RUST_LAYOUT_MODULE` overrides the generated Node module path;
`--rust-wasm <glue.js>` does the same for benchmarks. The corresponding `_bg.wasm`
must be alongside the glue.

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
