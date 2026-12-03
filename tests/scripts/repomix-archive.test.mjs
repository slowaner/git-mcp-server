/**
 * @fileoverview Exercises the patched repomix archive reader with a local gzip fixture.
 * @module tests/scripts/repomix-archive
 */
import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';

const repomix = import.meta.resolve('repomix');
const tar = createRequire(repomix)('tar');
const { downloadGitHubArchive } = await import(
  new URL('./core/git/gitHubArchive.js', repomix)
);
const { createArchiveEntryFilter } = await import(
  new URL('./core/git/archiveEntryFilter.js', repomix)
);

test('repomix extracts a gzipped snapshot and filters binary paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'repomix-archive-'));
  try {
    const snapshot = join(root, 'sample-main');
    const output = join(root, 'output');
    await mkdir(join(snapshot, 'src'), { recursive: true });
    await mkdir(output);
    const content = 'export const sample = 42;\n';
    await writeFile(join(snapshot, 'src', 'sample.js'), content);
    await writeFile(join(snapshot, 'logo.png'), new Uint8Array([0, 1, 2]));

    const file = join(root, 'snapshot.tar.gz');
    await tar.create({ cwd: root, file, gzip: true, portable: true }, [
      'sample-main',
    ]);
    const bytes = await readFile(file);
    await downloadGitHubArchive(
      { owner: 'example', repo: 'sample', ref: 'main' },
      output,
      { retries: 1, signal: AbortSignal.timeout(10_000) },
      undefined,
      {
        fetch: async () => new Response(bytes),
        pipeline,
        Transform,
        tarExtract: tar.extract,
        createArchiveEntryFilter,
      },
    );

    assert.deepEqual(await readdir(output), ['src']);
    assert.equal(
      await readFile(join(output, 'src', 'sample.js'), 'utf8'),
      content,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
