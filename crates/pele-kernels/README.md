# Rust numerical kernels

Optional Rust implementations of Pele's `layered()` and `routePath()`, shared by
native QuickJS and WebAssembly hosts. The default JS library is unchanged. Parsers,
measurement, compound/lanes layout and remaining SVG emission stay in JavaScript.

## Contracts and bindings

The translations follow `src/layout/layered.ts` and `src/svg/edges.ts`; the MIT
license is retained. Numerical algorithms, f64 precision, synchronous call
boundaries and renderer execution order are preserved, with no batching.

`layered()` mutates numeric node/edge fields and returns dimensions and optional
crossing counts. Group shapes, parent cycles and edge endpoints are checked before
calculation. `routePath()` reads at least two complete x/y/axis triples and returns
path text, numeric tokens, endpoints and marker directions. Unknown curves retain
smooth behavior.

Native QuickJS bindings copy input records/numbers into owned Rust data, compute
without JS access, then write results into the original objects. Node and edge
identities are retained, and points become ordinary JS arrays. No JS-backed
algorithm loops, proxies or generic object runtime are used.

The WASM interface is JSON: `layeredJson` maps `{nodes, edges, options}` to
`{nodes, edges, result}`; `routePathJson` maps one route request to its path result.
Typed group arrays become JSON arrays and hint/key NaN sentinels use null. These
bindings are confined to `src/wasm.rs`; native QuickJS does not use JSON for kernel
calls. Both backends invoke the same numerical core.

The crate owns no font service, executor or result cache. Runtime budgets remain
the embedding host's responsibility.

## Build

Run from the repository root. Rust is pinned in `rust-toolchain.toml`; WASM also
requires the wasm32 target and wasm-bindgen CLI 0.2.129.

```sh
cargo build --locked --release --manifest-path crates/pele-kernels/Cargo.toml --features quickjs
cargo build --locked --release --manifest-path crates/pele-kernels/Cargo.toml --target wasm32-unknown-unknown
wasm-bindgen crates/pele-kernels/target/wasm32-unknown-unknown/release/pele_kernels.wasm --target nodejs --out-dir crates/pele-kernels/pkg
wasm-bindgen crates/pele-kernels/target/wasm32-unknown-unknown/release/pele_kernels.wasm --target web --out-dir crates/pele-kernels/pkg-web
cargo clippy --locked --manifest-path crates/pele-kernels/Cargo.toml --all-features --all-targets -- -D warnings
```

The tracked `pkg/package.json` marks generated Node glue as CommonJS inside this
ESM repository. Other generated files are ignored; web glue is an ES module.
The `quickjs` feature builds the persistent `layout-bench-worker` using stock
rquickjs 0.15.0. No modified interpreter or another checkout is required.

## Validation

```sh
npm test
npm run test:layout-rust
npm run test:route-rust
npm run build
PELE_KERNEL_BENCH_WORKER="$PWD/crates/pele-kernels/target/release/layout-bench-worker" node --test scripts/bench-engine.test.mjs
```

The original tests/assertions are unchanged. The first suite uses JS alone, the
second substitutes both WASM kernels, and the third substitutes only routePath.
`PELE_RUST_LAYOUT_MODULE` can override the generated Node module. These suites
exercise WASM bindings; native worker tests and benchmark parity checks separately
exercise QuickJS.

## Performance checks

```sh
node scripts/bench.mjs --rust-kernel --rust-route-path \
  --rust-external "$PWD/crates/pele-kernels/target/release/layout-bench-worker" \
  --json /tmp/pele-kernels.json
npm run bench:mermaid -- --rust-kernel --rust-route-path
```

Both kernels may be selected independently. Native comparisons include JS-only
and native-Rust QuickJS engines from the same build plus Node/V8 controls. Node and
browser kernel columns use WASM; without flags the normal benchmarks remain JS.

Pre/postflight requires exact SVG/dimension parity and proof that selected kernels
were invoked. Full-render samples include conversions and copy-back, but exclude
build, startup, IPC and validation. Browser samples include DOM insertion. Reports
retain artifact hashes, options, raw samples and call counts. Use `--case`,
`--budget-ms`, `--minimum` and `--warmup-ms` for measurement settings. Profile
separately from clean timings; runtime-specific throughput, startup and memory
should be evaluated before selecting a backend.
