import { vi } from 'vitest';

vi.mock('../src/layout/layered.js', async (importOriginal) => {
  const reference = await importOriginal();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const { createWasmLayered } = await import('./layout-rust-adapter.mjs');
  const path = process.env.PELE_RUST_LAYOUT_MODULE ?? resolve(import.meta.dirname, '../crates/pele-kernels/pkg/pele_kernels.js');
  const wasm = createRequire(import.meta.url)(path);
  return { ...reference, layered: createWasmLayered(wasm.layeredJson) };
});
