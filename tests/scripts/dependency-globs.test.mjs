/**
 * @fileoverview Checks file selection in the tools with minimatch version overrides.
 * @module tests/scripts/dependency-globs
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import depcheck from 'depcheck';
import { Application, ReflectionKind } from 'typedoc';

async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'dependency-globs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src', 'nested'), { recursive: true });
  return root;
}

test('TypeDoc traverses nested entry points and respects exclusions', async (t) => {
  const root = await createFixture(t);
  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { types: [] },
      include: ['src/**/*.ts'],
    }),
  );
  await writeFile(
    join(root, 'src/nested/keep.ts'),
    'export const visible = 1;',
  );
  await writeFile(join(root, 'src/nested/omit.ts'), 'export const hidden = 2;');
  const app = await Application.bootstrap({
    tsconfig: join(root, 'tsconfig.json'),
    entryPoints: [join(root, 'src/**/*.ts')],
    exclude: ['**/omit.ts'],
  });
  const project = await app.convert();
  assert.ok(project);
  assert.deepEqual(
    project.getReflectionsByKind(ReflectionKind.Variable).map((r) => r.name),
    ['visible'],
  );
});

test('depcheck matches a nested dotfile with its JavaScript parser glob', async (t) => {
  const root = await createFixture(t);
  const entry = join(root, 'src/nested/.entry.js');
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({
      dependencies: { 'fixture-used': '1.0.0', 'fixture-unused': '1.0.0' },
    }),
  );
  await writeFile(entry, "require('fixture-used');");
  const result = await depcheck(root, {});
  assert.deepEqual(result.invalidFiles, {});
  assert.deepEqual(result.using['fixture-used'], [entry]);
  assert.deepEqual(result.dependencies, ['fixture-unused']);
});
