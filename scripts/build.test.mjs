import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
function fingerprints(directory) {
  return Object.fromEntries(readdirSync(resolve(root, directory), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = resolve(entry.parentPath ?? entry.path, entry.name);
      return [path, createHash('sha256').update(readFileSync(path)).digest('hex')];
    }));
}

test('debug builds preserve release artifacts, names, maps, declarations and output parity', async () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: root });
  const release = fingerprints('dist');
  const output = execFileSync(process.execPath, ['scripts/build.mjs', '--debug', '--sizes'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /dist-debug\/pele\.js.*unminified/);
  assert.deepEqual(fingerprints('dist'), release);

  const debug = fingerprints('dist-debug');
  for (const path of Object.keys(debug).filter((path) => path.endsWith('.js'))) {
    const map = JSON.parse(readFileSync(`${path}.map`, 'utf8'));
    assert.equal(map.sourcesContent.length, map.sources.length);
    assert.ok(map.sourcesContent.every((source) => typeof source === 'string'));
  }
  const map = JSON.parse(readFileSync(resolve(root, 'dist-debug/pele.js.map'), 'utf8'));
  assert.ok(map.sources.some((source) => source.endsWith('/src/layout/layered.ts')));
  for (const file of ['index.d.ts', 'core.d.ts', 'entries/flowchart.d.ts']) {
    assert.ok(readFileSync(resolve(root, 'dist-debug', file), 'utf8').length > 0);
  }

  const minified = await import(pathToFileURL(resolve(root, 'dist/pele.js')).href);
  const readable = await import(pathToFileURL(resolve(root, 'dist-debug/pele.js')).href);
  const global = {};
  runInNewContext(readFileSync(resolve(root, 'dist-debug/pele.global.js'), 'utf8'), global);
  assert.equal(readable.render.name, 'render');
  assert.equal(global.pele.render.name, 'render');
  for (const source of [
    'flowchart TD\nA[Hello] --> B[World]',
    'sequenceDiagram\nAlice->>Bob: Hello',
    'classDiagram\nclass Example',
    'pie title Example\n"One": 2\n"Two": 3',
  ]) {
    const expected = minified.render(source);
    for (const render of [readable.render, global.pele.render]) {
      const result = render(source);
      assert.equal(result.svg, expected.svg);
      assert.equal(result.width, expected.width);
      assert.equal(result.height, expected.height);
    }
  }
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: root });
  assert.deepEqual(fingerprints('dist'), release);
  assert.deepEqual(fingerprints('dist-debug'), debug);
});
