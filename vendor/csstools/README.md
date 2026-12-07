# Vendored CSSTools color stack

Upstream: https://github.com/csstools/postcss-plugins

Pinned upstream `main` snapshot: `231618e1f3ce985c6b75a51cba8de4726d03155d`.
This is built from source, not the npm release of css-color-parser 4.2.8. The pin
includes the subsequent RGB clamping fix used by nested color mixes.

`index.js` is a readable, standalone ES2022 ESM bundle. It has no external imports,
Node dependencies or DOM requirements. It exposes three internal namespaces:

- `tokenizer`: CSS tokens, lexical diagnostics, decoded escapes, source positions.
- `parser`: CSS component-value grouping, AST nodes and structural diagnostics.
- `colors`: color grammar, evaluation, conversions and serializers.

The complete implementation closure includes css-tokenizer,
css-parser-algorithms, css-color-parser, css-calc and color-helpers. No hand-pruned
color grammar or local semantic patches are maintained. The source package
versions, tool versions, generated file sizes and SHA-256 hashes are recorded in
`manifest.json`. `LICENSES.txt` retains each package's license and is included in
Pele's npm package. Generated declarations use namespaced ambient modules so the
bundle needs no installed CSSTools packages for typechecking either.

The JavaScript is 293,557 bytes, unminified. This is source size, not an estimate
of future QuickJS bytecode size or runtime memory. Gzip size is not relevant to
the intended embedding and is not tracked here.

## Regeneration

From the Pele checkout, after installing its locked development tools:

    npm run vendor:csstools

The updater fetches the exact commit through a sparse Git checkout, aliases all
five packages to that checkout's source, and bundles with the existing esbuild
installation. It downloads TypeScript 5.9.3 into a temporary directory for its
stable declaration compiler API (Pele's TypeScript 7 installation supplies the
CLI rather than that API). This is update-time tooling only: no project or
runtime dependencies are added. Git, npm, tar and network access are required.
All temporary source/tool files are cleaned up.

A clean existing checkout of the pinned commit can be supplied instead:

    node scripts/vendor-csstools.mjs /path/to/upstream-checkout

The checkout must be clean and at the exact pin; the updater creates and removes
a temporary entry within it. To update upstream, change the revision in the
updater, regenerate, review the upstream changes/licenses and run validation.
Do not edit the generated files. Declaration bundling only rewrites module names;
the bundled runtime is unmodified upstream code.

## Boundary and validation

ColorContext now imports this stack directly for accepted authored colors in concrete
mode. There is no separate parser/adapter abstraction or Pele public vendor export.
The integration owns controlled variable substitution and diagnostics, and requires
numeric results. It converts other color spaces via upstream sRGB mixing, rejects
out-of-gamut results rather than silently clipping them, and serializes numeric
data without upstream serializer rounding. Contextual
currentColor/light-dark values remain errors. Integration must continue to respect
these upstream boundaries:

- Tokenizer and parser recover by default; use their error callbacks for strict
  compilation. Grouping has an upstream 512-level nesting limit.
- `color()` does not resolve `var()`, currentColor or light-dark().
- A successful ColorData may still have an AST-valued alpha or missing channels
  represented by NaN. Success is not proof of fully concrete output.
- Newer draft syntax is accepted upstream; acceptance must be an explicit policy.
- Upstream RGB serialization rounds channel values and alpha. Numeric ColorData
  remains available when our output needs different precision.

`tests/vendor/csstools.test.ts` checks provenance, the main-only clamping fix,
literals, mixing/alpha, syntax errors, escapes, remaining contextual values and
execution without Node/DOM globals or structuredClone. `api.types.ts` verifies
that the generated declarations are usable without external type packages.

A local native QuickJS smoke test via rquickjs 0.15.0 also executed literals,
HSL conversion, the clamping regression and alpha/percentage mixes. This is not
a full upstream-suite or WASM validation. Flow's pinned Pele bundle is untouched.
