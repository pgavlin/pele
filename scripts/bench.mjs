// Times complete render batches. External workers report internal times, excluding IPC.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { cpus, platform, arch } from 'node:os';
import { render } from '../dist/pele.js';
import { createRunner, measure, externalWorker } from './bench-engine.mjs';
import { buildRustVariant, loadNodeRust, defaultNodeKernel } from './bench-layout-rust.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${name}`);
  return args[i + 1];
};
const switches = new Set(['--rust-kernel', '--rust-route-path', '--compare']);
const valueFlags = new Set(['--budget-ms', '--minimum', '--rust-external', '--rust-wasm', '--warmup-ms', '--case', '--json']);
for (let i = 0; i < args.length; i++) {
  if (switches.has(args[i])) continue;
  if (valueFlags.has(args[i])) { option(args[i]); i++; continue; }
  throw new Error(`Unknown option: ${args[i]}`);
}
const budget = Number(option('--budget-ms', 300));
const minimum = Number(option('--minimum', 5));
if (!Number.isFinite(budget) || budget <= 0 || !Number.isInteger(minimum) || minimum < 1 || minimum > 2000) throw new Error('Invalid measurement settings');
const rustExecutable = option('--rust-external');
const rustEnabled = args.includes('--rust-kernel') || args.includes('--rust-route-path');
const kernels = { layered: args.includes('--rust-kernel') || (!rustEnabled && Boolean(rustExecutable)), routePath: args.includes('--rust-route-path') };
const rustModule = option('--rust-wasm', defaultNodeKernel);
if (args.includes('--rust-wasm') && !rustEnabled) throw new Error('--rust-wasm requires --rust-kernel or --rust-route-path');
const warmupMs = Number(option('--warmup-ms', 0));
if (!Number.isFinite(warmupMs) || warmupMs < 0) throw new Error('Invalid warmup');
const filter = option('--case', '');
const docs = JSON.parse(readFileSync('tests/corpus/flowchart-docs.json', 'utf8'));
function chain(n, fan) {
  let s = 'flowchart TD\n';
  for (let i = 1; i < n; i++) s += `  n${Math.floor((i - 1) / fan)}[Node ${Math.floor((i - 1) / fan)}] --> n${i}[Node ${i}]\n`;
  return s;
}
function mesh(n, extra) {
  let s = 'flowchart TD\n';
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 1; i < n; i++) s += `  n${Math.floor(rnd() * i)} --> n${i}\n`;
  for (let i = 0; i < extra; i++) s += `  n${Math.floor(rnd() * n)} -->|label ${i}| n${Math.floor(rnd() * n)}\n`;
  return s;
}
const cases = [
  ['docs: all examples', docs],
  ['tree: 50 nodes', [chain(50, 3)]],
  ['mesh: 50 nodes, 20 extra labelled edges', [mesh(50, 20)]],
  ['tree: 500 nodes', [chain(500, 3)]],
  ['mesh: 500 nodes, 200 extra labelled edges', [mesh(500, 200)]],
].filter(([name]) => name.includes(filter));
if (!cases.length) throw new Error('No benchmark cases selected');
const options = rustExecutable ? { now: 1768478400000, fontFamily: 'Charter', fontFamilyMono: 'Fira Code', fontSize: 16, responsive: false, links: false, images: false, mathMode: 'disabled' } : {};
const workers = [];
const runner = createRunner(render);
const engines = [{ name: 'Node built-in', runner, parity: true }];
const rows = [], results = [];
let rustNode, rustStartup, rustBundle;
try {
  if (rustEnabled) {
    rustNode = await loadNodeRust(rustModule, kernels);
    engines.push({ name: 'Node Rust/WASM', runner: createRunner(rustNode.render), parity: true, exact: true });
  }
  if (rustExecutable) {
    const rustWorker = externalWorker(rustExecutable); workers.push(rustWorker);
    rustBundle = await buildRustVariant('iife', kernels, 'quickjs');
    rustStartup = await rustWorker.request({ op: 'init', bundle: readFileSync('dist/pele.global.js', 'utf8'), rust_bundle: rustBundle,
      driver: `globalThis.benchRunner = (${createRunner.toString()})(pele.render);`,
      rust_driver: `peleRust.installKernel(hostLayered); peleRust.installRoutePath(hostRoutePath); globalThis.benchRunner = (${createRunner.toString()})(peleRust.render);`, measure: measure.toString() });
    engines.push({ name: 'QuickJS JS (kernel worker)', engine: 'js', worker: rustWorker, parity: true, exact: true },
      { name: 'QuickJS Rust/native', engine: 'rust', worker: rustWorker, parity: true, exact: true });
  }
  if (args.includes('--compare')) {
    const bm = await import('beautiful-mermaid');
    engines.push({ name: 'beautiful-mermaid*', runner: createRunner((source) => ({ svg: bm.renderMermaidSVG(source) })) });
  }
  for (const [name, inputs] of cases) {
    const checks = [];
    for (const engine of engines) {
      if (engine.runner) { engine.runner.load(JSON.stringify({ inputs, options })); checks.push(JSON.parse(engine.runner.check())); }
      else checks.push(await engine.worker.request({ op: 'check', engine: engine.engine, inputs, options }));
    }
    for (let e = 1; e < engines.length; e++) if (engines[e].parity) for (let i = 0; i < inputs.length; i++) {
      const a = checks[0][i], b = checks[e][i];
      if (a.ok !== b.ok || (a.ok && (a.hash !== b.hash || a.length !== b.length || (engines[e].exact && (a.svg !== b.svg || a.width !== b.width || a.height !== b.height))))) throw new Error(`${name}, input ${i}: Node/${engines[e].name} parity failure`);
    }
    const accepted = inputs.filter((_, i) => checks.every((check) => check[i].ok));
    const rejected = engines.map((engine, e) => ({ engine: engine.name, failures: checks[e].flatMap((r, i) => r.ok ? [] : [{ index: i, message: r.message }]) }));
    for (const rejection of rejected) if (rejection.failures.length) console.error(`${name}: ${rejection.engine} rejected ${rejection.failures.length}/${inputs.length}: ${JSON.stringify(rejection.failures)}`);
    if (!accepted.length) throw new Error(`${name}: no common accepted inputs`);
    const row = { case: name, diagrams: `${accepted.length}/${inputs.length}` };
    const timings = {};
    for (const engine of engines) {
      let timing;
      if (engine.runner) {
        engine.runner.load(JSON.stringify({ inputs: accepted, options }));
        timing = measure(() => engine.runner.run(), budget, minimum, warmupMs);
      } else timing = await engine.worker.request({ op: 'measure', engine: engine.engine, inputs: accepted, options, budget, minimum, warmup_ms: warmupMs });
      if (engine.name === 'QuickJS Rust/native' && ((kernels.layered && !(timing.kernel_calls > 0)) || (kernels.routePath && !(timing.route_path_calls > 0)))) throw new Error('Native benchmark never invoked a selected Rust kernel');
      if (engine.exact) {
        const after = engine.runner ? JSON.parse(engine.runner.check()) : await engine.worker.request({ op: 'check', engine: engine.engine, inputs: accepted, options });
        const before = checks[engines.indexOf(engine)].filter((_, i) => checks.every((check) => check[i].ok));
        if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`${name}: ${engine.name} output changed after timing`);
      }
      timings[engine.name] = timing;
      row[engine.name] = `${timing.ms.toFixed(3)} ms`;
    }
    rows.push(row); results.push({ name, submitted: inputs.length, accepted: accepted.length, rejected, timings });
  }
  console.table(rows);
  if (rustNode && ((kernels.layered && rustNode.layoutCalls() === 0) || (kernels.routePath && rustNode.routeCalls() === 0))) throw new Error('Rust/WASM benchmark did not invoke a selected kernel');
  if (rustEnabled || rustExecutable) console.log(`Rust kernels: ${JSON.stringify(kernels)}.`);
  if (rustExecutable) console.log('QuickJS kernels use direct native bindings; Node/WASM uses JSON.');
  if (rustNode) console.log(`Node Rust/WASM setup: ${rustNode.startup_ms.toFixed(2)} ms (build/module/WASM init outside samples); layout calls ${rustNode.layoutCalls()}, routePath calls ${rustNode.routeCalls()}. `);
  if (rustStartup) console.log(`Native kernel worker startup: ${JSON.stringify(rustStartup)} (outside samples).`);
  const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  const artifacts = { esm: sha('dist/pele.js'), global: sha('dist/pele.global.js'), driver: sha('scripts/bench-engine.mjs'), script: sha('scripts/bench.mjs'), rustWorker: rustExecutable ? sha(rustExecutable) : undefined, rustBundle: rustBundle ? createHash('sha256').update(rustBundle).digest('hex') : undefined, rustWasm: rustNode?.artifacts };
  const report = { artifacts, pele: JSON.parse(readFileSync('package.json', 'utf8')).version, host: { cpu: cpus()[0]?.model, platform: platform(), arch: arch() }, node: process.version, v8: process.versions.v8, execArgv: process.execArgv, options, budget, minimum, warmupMs, rustStartup, kernels, rustNode: rustNode ? { startup_ms: rustNode.startup_ms, kernel_calls: rustNode.layoutCalls(), route_path_calls: rustNode.routeCalls() } : undefined, results };
  const destination = option('--json');
  if (destination) writeFileSync(destination, JSON.stringify(report, null, 2) + '\n');
  const code = readFileSync('dist/pele.js');
  console.log(`bundle: ${(code.length / 1024).toFixed(1)} kB minified, ${(gzipSync(code).length / 1024).toFixed(1)} kB gzipped`);
} finally { await Promise.all(workers.map((worker) => worker.close())); }
