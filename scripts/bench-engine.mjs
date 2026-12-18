import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// This exact function runs in Node and QuickJS. Hash full output only in preflight.
export function createRunner(render) {
  let inputs, options;
  const hash = (svg) => {
    let value = 2166136261;
    for (let i = 0; i < svg.length; i++) value = Math.imul(value ^ svg.charCodeAt(i), 16777619) >>> 0;
    return value;
  };
  return {
    load(json) { ({ inputs, options } = JSON.parse(json)); },
    check() {
      return JSON.stringify(inputs.map((source) => {
        try { const { svg, width, height } = render(source, options); return { ok: true, hash: hash(svg), length: svg.length, svg, width, height }; }
        catch (error) { return { ok: false, message: String(error.message ?? error) }; }
      }));
    },
    run() {
      let result = 0;
      for (const source of inputs) result = (result + render(source, options).svg.length) >>> 0;
      return result;
    },
  };
}

export function measure(run, budget = 300, minimum = 5, warmupMs = 0) {
  const warmup = [];
  const warmStart = performance.now();
  do { const start = performance.now(); run(); warmup.push(performance.now() - start); } while (performance.now() - warmStart < warmupMs);
  const samples = [];
  let elapsed = 0, checksum = 0;
  while (elapsed < budget || samples.length < minimum) {
    const start = performance.now();
    checksum = (checksum + run()) >>> 0;
    const ms = performance.now() - start;
    samples.push(ms);
    elapsed += ms;
    if (samples.length >= 2000) break;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  return { ms: sorted[sorted.length >> 1], samples: samples.length, sample_ms: samples, warmup_ms: warmup, checksum };
}

export function externalWorker(executable, args = []) {
  const child = spawn(executable, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = [];
  let failure;
  const fail = (error) => { failure = error; for (const waiter of pending.splice(0)) waiter.reject(error); };
  child.on('error', fail);
  const closed = new Promise((resolve) => child.on('close', (code) => {
    fail(new Error(`Benchmark worker exited (${code})`)); resolve(code);
  }));
  createInterface({ input: child.stdout }).on('line', (line) => {
    const waiter = pending.shift();
    if (!waiter) return fail(new Error('Unsolicited worker response'));
    try {
      const response = JSON.parse(line);
      if (response.error) waiter.reject(new Error(response.error));
      else waiter.resolve(response);
    } catch (error) { waiter.reject(error); }
  });
  child.stdin.on('error', fail);
  return {
    request(value) {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        pending.push({ resolve, reject }); child.stdin.write(JSON.stringify(value) + '\n');
      });
    },
    async close() { child.stdin.end(); await closed; },
  };
}
