import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

export default mergeConfig(base, defineConfig({
  test: { setupFiles: ['scripts/layout-rust-setup.mjs', 'scripts/route-rust-setup.mjs'] },
}));
