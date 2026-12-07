// Times complete render batches. External workers report internal times, excluding IPC.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { cpus, platform, arch } from 'node:os';
import { render } from '../dist/pele.js';
import { createRunner, measure, externalWorker } from './bench-engine.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${name}`);
  return args[i + 1];
};
const budget = Number(option('--budget-ms', 300));
const minimum = Number(option('--minimum', 5));
if (!Number.isFinite(budget) || budget <= 0 || !Number.isInteger(minimum) || minimum < 1 || minimum > 2000) throw new Error('Invalid measurement settings');
const executable = option('--external');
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
const options = executable ? { now: 1768478400000, fontFamily: 'Charter', fontFamilyMono: 'Fira Code', fontSize: 16, responsive: false, links: false, images: false, mathMode: 'disabled' } : {};
const worker = executable ? externalWorker(executable) : undefined;
const runner = createRunner(render);
const engines = [{ name: 'Node built-in', runner }];
const rows = [], results = [];
let startup;
try {
  if (worker) {
    const bundle = readFileSync('dist/pele.global.js', 'utf8');
    startup = await worker.request({ op: 'init', bundle, driver: `globalThis.benchRunner = (${createRunner.toString()})(pele.render);` });
    // Script-only changes are fine; the production Flow bridge must use identical library sources.
    execFileSync('git', ['diff', '--exit-code', startup.bridge_revision, '--', 'src', 'vendor', 'package.json', 'scripts/build.mjs'], { stdio: 'pipe' });
    engines.push({ name: 'QuickJS built-in', engine: 'builtin' }, { name: 'QuickJS Flow fonts*', engine: 'flow' });
  }
  if (args.includes('--compare')) {
    const bm = await import('beautiful-mermaid');
    engines.push({ name: 'beautiful-mermaid*', runner: createRunner((source) => ({ svg: bm.renderMermaidSVG(source) })) });
  }
  for (const [name, inputs] of cases) {
    const checks = [];
    for (const engine of engines) {
      if (engine.runner) { engine.runner.load(JSON.stringify({ inputs, options })); checks.push(JSON.parse(engine.runner.check())); }
      else checks.push(await worker.request({ op: 'check', engine: engine.engine, inputs, options }));
    }
    if (worker) for (let i = 0; i < inputs.length; i++) {
      const a = checks[0][i], b = checks[1][i];
      if (a.ok !== b.ok || (a.ok && (a.hash !== b.hash || a.length !== b.length))) throw new Error(`${name}, input ${i}: Node/QuickJS built-in parity failure`);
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
        timing = measure(() => engine.runner.run(), budget, minimum);
      } else timing = await worker.request({ op: 'measure', engine: engine.engine, inputs: accepted, options, budget, minimum });
      timings[engine.name] = timing;
      row[engine.name] = `${timing.ms.toFixed(3)} ms`;
    }
    rows.push(row); results.push({ name, submitted: inputs.length, accepted: accepted.length, rejected, timings });
  }
  console.table(rows);
  if (worker) {
    console.log(`Worker startup (outside samples): built-in ${startup.builtin_startup_ms.toFixed(2)} ms; Flow bridge ${startup.flow_startup_ms.toFixed(2)} ms.`);
    console.log('* Flow fonts includes Rust bridge/shaping work and different geometry; not an equivalent-measurer speed comparison. No rasterization.');
  }
  const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  const artifacts = { esm: sha('dist/pele.js'), global: sha('dist/pele.global.js'), driver: sha('scripts/bench-engine.mjs'), script: sha('scripts/bench.mjs'), worker: executable ? sha(executable) : undefined };
  const report = { artifacts, pele: JSON.parse(readFileSync('package.json', 'utf8')).version, host: { cpu: cpus()[0]?.model, platform: platform(), arch: arch() }, node: process.version, v8: process.versions.v8, execArgv: process.execArgv, options, budget, minimum, startup, results };
  const destination = option('--json');
  if (destination) writeFileSync(destination, JSON.stringify(report, null, 2) + '\n');
  const code = readFileSync('dist/pele.js');
  console.log(`bundle: ${(code.length / 1024).toFixed(1)} kB minified, ${(gzipSync(code).length / 1024).toFixed(1)} kB gzipped`);
} finally { if (worker) await worker.close(); }
