import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const defaultNodeKernel = resolve(root, 'crates/pele-kernels/pkg/pele_kernels.js');
export const defaultWebKernel = resolve(root, 'crates/pele-kernels/pkg-web/pele_kernels.js');
export const sha = (data) => createHash('sha256').update(data).digest('hex');
let instance = 0;

// An isolated module capability, not a process-global backend switch. Only benchmark
// builds use this substitution; dist/ and the default library remain untouched.
export async function buildRustVariant(format = 'esm', kernels = { layered: true, routePath: false }, backend = 'wasm') {
  if (!['wasm', 'quickjs'].includes(backend)) throw new Error('Unknown kernel backend');
  const native = backend === 'quickjs';
  const layoutFactory = native ? 'createNativeLayered' : 'createWasmLayered';
  const routeFactory = native ? 'createNativeRoutePath' : 'createWasmRoutePath';
  const runLayout = native
    ? `export function run(nodes,edges,options){if(!kernel)throw new Error('Rust kernel not installed');return kernel(nodes,edges,options);}`
    : `export function run(input){if(!kernel)throw new Error('Rust kernel not installed');return kernel(input);}`;
  const runPath = native
    ? `export function runPath(route,curve,startTrim,endTrim,startReach,endReach){if(!path)throw new Error('Rust routePath not installed');return path(route,curve,startTrim,endTrim,startReach,endReach);}`
    : `export function runPath(input){if(!path)throw new Error('Rust routePath not installed');return path(input);}`;
  const edges = resolve(root, 'src/svg/edges.ts');
  const routeAdapter = resolve(root, 'scripts/route-rust-adapter.mjs');
  const reference = resolve(root, 'src/layout/layered.ts');
  const adapter = resolve(root, 'scripts/layout-rust-adapter.mjs');
  const result = await build({
    stdin: { contents: `export * from './src/index.ts'; export {installKernel,installRoutePath} from 'rust-capability';`, resolveDir: root, sourcefile: 'benchmark-rust-entry.js' },
    bundle: true, format, ...(format === 'iife' ? { globalName: 'peleRust' } : {}),
    target: 'es2021', minify: true, charset: 'utf8', legalComments: 'none', write: false,
    plugins: [{ name: 'benchmark-rust-layout', setup(b) {
      b.onResolve({ filter: /^rust-capability$/ }, () => ({ path: 'capability', namespace: 'rust-capability' }));
      b.onLoad({ filter: /.*/, namespace: 'rust-capability' }, () => ({ contents: `let kernel,path; export function installKernel(fn){if(typeof fn!=='function')throw new TypeError('Missing Rust kernel');kernel=fn;} export function installRoutePath(fn){if(typeof fn!=='function')throw new TypeError('Missing Rust routePath');path=fn;} ${runLayout} ${runPath}` }));
      b.onResolve({ filter: /(^|\/)layered\.(js|ts)$/ }, (a) => {
        if (!kernels.layered || a.namespace !== 'file' || resolve(dirname(a.importer), a.path).replace(/\.js$/, '.ts') !== reference) return;
        return { path: reference, namespace: 'rust-layered' };
      });
      b.onResolve({ filter: /(^|\/)edges\.(js|ts)$/ }, (a) => {
        if (!kernels.routePath || a.namespace !== 'file' || resolve(dirname(a.importer), a.path).replace(/\.js$/, '.ts') !== edges) return;
        return { path: edges, namespace: 'rust-route' };
      });
      b.onLoad({ filter: /.*/, namespace: 'rust-route' }, () => ({
        contents: `export * from ${JSON.stringify(edges)}; import {${routeFactory}} from ${JSON.stringify(routeAdapter)}; import {runPath} from 'rust-capability'; export const routePath=${routeFactory}(runPath);`,
        loader: 'js', resolveDir: root,
      }));
      b.onLoad({ filter: /.*/, namespace: 'rust-layered' }, () => ({
        contents: `export * from ${JSON.stringify(reference)}; import {${layoutFactory}} from ${JSON.stringify(adapter)}; import {run} from 'rust-capability'; export const layered=${layoutFactory}(run);`,
        loader: 'js', resolveDir: root,
      }));
    } }],
  });
  return result.outputFiles[0].text;
}

export async function loadNodeRust(path = defaultNodeKernel, kernels = { layered: true, routePath: false }) {
  const started = performance.now();
  const modulePath = resolve(path);
  const wasm = createRequire(import.meta.url)(modulePath);
  const code = await buildRustVariant('esm', kernels);
  const api = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}#${instance++}`);
  let layoutCalls = 0, routeCalls = 0;
  api.installKernel((input) => { layoutCalls++; return wasm.layeredJson(input); });
  api.installRoutePath((input) => { routeCalls++; return wasm.routePathJson(input); });
  return { render: api.render, calls: () => layoutCalls + routeCalls, layoutCalls: () => layoutCalls, routeCalls: () => routeCalls, startup_ms: performance.now() - started,
    artifacts: { bundle: sha(code), glue: sha(readFileSync(modulePath)), wasm: sha(readFileSync(modulePath.replace(/\.js$/, '_bg.wasm'))) } };
}
