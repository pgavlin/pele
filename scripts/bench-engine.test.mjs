import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRunner, measure, externalWorker } from './bench-engine.mjs';

test('preflight exposes failures and deterministic UTF-16 output hashes', () => {
  const runner = createRunner((source) => {
    if (source === 'bad') throw new Error('invalid fixture');
    return { svg: source };
  });
  runner.load(JSON.stringify({ inputs: ['🙂', 'bad', '🙂'], options: {} }));
  const checks = JSON.parse(runner.check());
  assert.deepEqual(checks[0], checks[2]);
  assert.equal(checks[0].length, 2);
  assert.equal(checks[1].ok, false);
  assert.match(checks[1].message, /invalid fixture/);
  assert.throws(() => runner.run(), /invalid fixture/);
  runner.load(JSON.stringify({ inputs: ['🙂'], options: {} }));
  assert.equal(runner.run(), 2);
});

test('timing consumes outputs and never silently skips errors', () => {
  let calls = 0;
  const result = measure(() => ++calls, 0.01, 2);
  assert.ok(result.samples >= 2);
  assert.equal(calls, result.samples + 1);
  assert.ok(result.checksum > 0);
  assert.equal(result.sample_ms.length, result.samples);
  assert.throws(() => measure(() => { throw new Error('render failed'); }), /render failed/);
});

test('persistent native worker protocol and preflight recovery', { skip: !process.env.PELE_BENCH_WORKER }, async () => {
  const worker = externalWorker(process.env.PELE_BENCH_WORKER);
  const options = { now: 1768478400000, links: false, images: false };
  const inputs = ['flowchart TD; a-->b', 'not a diagram'];
  try {
    await assert.rejects(worker.request({ op: 'check' }), /Initialize first/);
    const startup = await worker.request({
      op: 'init', bundle: readFileSync('dist/pele.global.js', 'utf8'),
      driver: `globalThis.benchRunner = (${createRunner.toString()})(pele.render);`,
    });
    assert.ok(startup.builtin_startup_ms > 0);
    for (const engine of ['builtin', 'flow']) {
      const checks = await worker.request({ op: 'check', engine, inputs, options });
      assert.equal(checks[0].ok, true);
      assert.equal(checks[1].ok, false);
      const measured = await worker.request({ op: 'measure', engine, inputs: inputs.slice(0, 1), options, budget: 0.01, minimum: 2 });
      assert.ok(measured.samples >= 2);
      assert.equal(measured.sample_ms.length, measured.samples);
    }
    await assert.rejects(worker.request({ op: 'bad', engine: 'builtin', inputs: [], options }), /Unknown operation/);
    await assert.rejects(worker.request({ op: 'check', engine: 'bad', inputs: [], options }), /Unknown engine/);
  } finally { await worker.close(); }
});
