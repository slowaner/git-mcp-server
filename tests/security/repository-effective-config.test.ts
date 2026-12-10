/**
 * @fileoverview Native effective-config fixtures and bounded parser failures.
 * @module tests/security/repository-effective-config.test
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { config } from '@/config/index.js';
import os from 'node:os';
import path from 'node:path';
import { RepositoryPathPolicy } from '@/services/git/core/repository-capability.js';
import {
  parseEffectiveGitConfig,
  resolveEffectiveRepository,
} from '@/services/git/core/repository-effective-config.js';
import { discoverRepository } from '@/services/git/core/repository-discovery.js';
import { authorizeGitCommand } from '@/services/git/core/repository-command-gate.js';
import { rewriteRemoteUrl } from '@/services/git/core/repository-remotes.js';

describe('effective repository configuration', () => {
  let dir: string;
  let root: string;
  let repo: string;
  let home: string;
  let outside: string;
  let policy: RepositoryPathPolicy;
  let reads: number;
  let savedMaxVisits: number;
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, {
      cwd,
      env: { PATH: process.env.PATH!, HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
    });
  const readConfig = async (
    cwd: string,
  ): Promise<{ stdout: string; exitCode: number }> => {
    reads++;
    return {
      stdout: git(cwd, 'config', '--null', '--list', '--includes'),
      exitCode: 0,
    };
  };
  beforeEach(() => {
    savedMaxVisits = config.git.maxConfigVisits;
    dir = mkdtempSync(path.join(os.tmpdir(), 'effective-config-'));
    root = path.join(dir, 'root');
    home = path.join(dir, 'home');
    outside = path.join(dir, 'outside');
    for (const directory of [root, home, outside]) mkdirSync(directory);
    repo = path.join(root, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '--initial-branch=main');
    writeFileSync(path.join(outside, 'sentinel'), 'unchanged');
    policy = new RepositoryPathPolicy([root]);
    reads = 0;
  });
  afterEach(() => {
    config.git.maxConfigVisits = savedMaxVisits;
    rmSync(dir, { recursive: true, force: true });
  });

  it('parses complete framing, duplicate precedence and case-sensitive subsections', () => {
    const config = parseEffectiveGitConfig(
      'Core.Worktree\nfirst\0core.worktree\nsecond\0remote.Origin.URL\n/repo\0user.name\nline1\nline2\0core.flag\0',
    );
    expect(config.get('core.worktree')).toEqual(['first', 'second']);
    expect(config.get('remote.Origin.url')).toEqual(['/repo']);
    expect(config.get('user.name')).toEqual(['line1\nline2']);
    expect(config.get('core.flag')).toEqual(['true']);
    for (const raw of [
      'core.worktree\n/partial',
      '\0',
      'invalid\nvalue\0',
      'remote.origin.url\n/path\n/other\0',
      'core.worktree\n' + 'x'.repeat(1024 * 1024) + '\0',
      'user.name\nx\0'.repeat(10001),
    ]) {
      expect(() => parseEffectiveGitConfig(raw)).toThrow();
    }
  });

  it('uses trusted includes and includeIf in the intended canonical cwd', async () => {
    const included = path.join(home, 'included');
    writeFileSync(
      included,
      '[user]\n name = Native Fixture\n[commit]\n gpgSign = true\n',
    );
    writeFileSync(
      path.join(home, '.gitconfig'),
      `[includeIf "gitdir:${policy.resolve(repo).path}/"]\n path = ${included}\n`,
    );
    const result = await resolveEffectiveRepository(policy, repo, readConfig);
    expect(result.config.get('user.name')).toEqual(['Native Fixture']);
    expect(result.config.get('commit.gpgsign')).toEqual(['true']);
    expect(reads).toBe(1);
  });

  it('rejects effective global worktree and rewrite paths before transfer', async () => {
    git(repo, 'remote', 'add', 'origin', 'https://alias.example/repo');
    writeFileSync(
      path.join(home, '.gitconfig'),
      `[url "${outside}/"]\n insteadOf = https://alias.example/\n`,
    );
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow();
    writeFileSync(
      path.join(home, '.gitconfig'),
      `[core]\n worktree = ${outside}\n`,
    );
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow();
    expect(readFileSync(path.join(outside, 'sentinel'), 'utf8')).toBe(
      'unchanged',
    );
  });

  it('resolves nested paths from each parent and preserves native include order', async () => {
    const admin = path.join(repo, '.git');
    const remote = (name: string) =>
      `[remote "origin"]\n url = https://example.test/${name}\n`;
    for (const name of ['left', 'right']) {
      mkdirSync(path.join(admin, name));
      writeFileSync(
        path.join(admin, name, 'branch'),
        remote(name) + '[include]\n path = ../shared  config\n',
      );
    }
    writeFileSync(path.join(admin, 'shared  config'), remote('shared'));
    appendFileSync(
      path.join(admin, 'config'),
      '[include]\n path = left/branch\n path = right/branch\n' +
        remote('last') +
        `[core]\n worktree = ${repo}\n`,
    );
    appendFileSync(
      path.join(admin, 'shared  config'),
      '[core]\n worktree = ..\n',
    );
    const expected = ['left', 'shared', 'right', 'shared', 'last'].map(
      (name) => `https://example.test/${name}`,
    );
    const local = discoverRepository(policy, repo);
    const effective = await resolveEffectiveRepository(
      policy,
      repo,
      readConfig,
    );
    expect(local.config.get('remote.origin.url')).toEqual(expected);
    expect(effective.config.get('remote.origin.url')).toEqual(expected);
    expect(git(repo, 'config', '--get', 'core.worktree').trimEnd()).toBe(repo);
    expect(local.config.get('core.worktree')?.at(-1)).toBe(repo);
    expect(effective.worktree).toBe(policy.resolve(repo).path);
  });

  it('counts repeated includes up to the configured visit limit', async () => {
    const admin = path.join(repo, '.git');
    appendFileSync(
      path.join(admin, 'config'),
      '[include]\n' + ' path = empty\n'.repeat(256),
    );
    writeFileSync(path.join(admin, 'empty'), '');
    config.git.maxConfigVisits = 256;
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow('configuration file visit limit exceeded');
    expect(reads).toBe(0);
    config.git.maxConfigVisits = 257;
    await resolveEffectiveRepository(policy, repo, readConfig);
    expect(reads).toBe(1);
  });

  it('rejects an include with a single visit available', async () => {
    config.git.maxConfigVisits = 1;
    const admin = path.join(repo, '.git');
    appendFileSync(path.join(admin, 'config'), '[include]\n path = empty\n');
    writeFileSync(path.join(admin, 'empty'), '');
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow('configuration file visit limit exceeded');
    expect(reads).toBe(0);
  });

  it('counts existing roots once and starts fresh on each discovery', async () => {
    config.git.maxConfigVisits = 1;
    await resolveEffectiveRepository(policy, repo, readConfig);
    writeFileSync(path.join(repo, '.git/config.worktree'), '');
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow('configuration file visit limit exceeded');
    expect(reads).toBe(1);
    config.git.maxConfigVisits = 2;
    await resolveEffectiveRepository(policy, repo, readConfig);
    await resolveEffectiveRepository(policy, repo, readConfig);
    expect(reads).toBe(3);
  });

  it.each(['direct', 'indirect', 'depth', 'bytes'] as const)(
    'rejects the %s graph before native config reads',
    async (kind) => {
      const admin = path.join(repo, '.git');
      config.git.maxConfigVisits = 1024;
      const include = (name: string) => `[include]\n path = ${name}\n`;
      let expected: string;
      switch (kind) {
        case 'direct':
          appendFileSync(path.join(admin, 'config'), include('config'));
          expected = 'cycle';
          break;
        case 'indirect':
          appendFileSync(path.join(admin, 'config'), include('a'));
          writeFileSync(path.join(admin, 'a'), include('b'));
          writeFileSync(path.join(admin, 'b'), include('a'));
          expected = 'cycle';
          break;
        case 'depth':
          appendFileSync(path.join(admin, 'config'), include('1'));
          for (let i = 1; i <= 8; i++)
            writeFileSync(path.join(admin, String(i)), include(String(i + 1)));
          writeFileSync(path.join(admin, '9'), '');
          expected = 'depth limit';
          break;
        case 'bytes':
          appendFileSync(
            path.join(admin, 'config'),
            include('large').repeat(4),
          );
          writeFileSync(path.join(admin, 'large'), '#'.repeat(1024 * 1024));
          expected = 'byte limit';
          break;
      }
      await expect(
        resolveEffectiveRepository(policy, repo, readConfig),
      ).rejects.toThrow(expected);
      expect(reads).toBe(0);
    },
  );

  it.each([
    'missing',
    'directory',
    'symlink',
    'hardlink',
    'utf8',
    'grant',
  ] as const)(
    'applies the metadata policy to a nested %s target before native reads',
    async (kind) => {
      const target = path.join(root, 'target');
      let requestPolicy = policy;
      switch (kind) {
        case 'directory':
          mkdirSync(target);
          break;
        case 'symlink':
          symlinkSync(path.join(outside, 'sentinel'), target);
          break;
        case 'hardlink':
          linkSync(path.join(outside, 'sentinel'), target);
          break;
        case 'utf8':
          writeFileSync(target, Buffer.from([0xff]));
          break;
        case 'grant':
          writeFileSync(target, '');
          requestPolicy = policy.restrict([repo]);
          break;
      }
      appendFileSync(
        path.join(repo, '.git/config'),
        '[include]\n path = intermediate\n',
      );
      writeFileSync(
        path.join(repo, '.git/intermediate'),
        `[include]\n path = ${target}\n`,
      );
      await expect(
        resolveEffectiveRepository(requestPolicy, repo, readConfig),
      ).rejects.toThrow(/denied/i);
      expect(reads).toBe(0);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'rejects an unreadable include before native reads',
    async () => {
      const target = path.join(root, 'private');
      writeFileSync(target, '[user]\n name = Fixture\n');
      chmodSync(target, 0);
      appendFileSync(
        path.join(repo, '.git/config'),
        `[include]\n path = ${target}\n`,
      );
      await expect(
        resolveEffectiveRepository(policy, repo, readConfig),
      ).rejects.toThrow('unreadable');
      expect(reads).toBe(0);
    },
  );

  it.each([
    '[includeIf "gitdir:unused"]\n path = config',
    '[includeIf.unused]\n path = config',
    '[include]\n path = ~/config',
    '[include]\n path = C:/config',
    '[include]\n path = %(prefix)/config',
    '[include]\n path = "quoted"',
    '[include]\n path = missing/../config',
    '[include]\n path = file # comment',
    '[user]\n name = continued\\\n[include]\n path = config',
  ])(
    'rejects unsupported config syntax before native reads (%#)',
    async (contents) => {
      appendFileSync(path.join(repo, '.git/config'), contents);
      await expect(
        resolveEffectiveRepository(policy, repo, readConfig),
      ).rejects.toThrow(/denied/i);
      expect(reads).toBe(0);
    },
  );

  it.each(['worktree', 'remote', 'rewrite'] as const)(
    'rejects an unauthorized %s supplied by a valid include',
    async (kind) => {
      const contents = {
        worktree: `[core]\n worktree = ${outside}\n`,
        remote: `[remote "origin"]\n url = ${outside}\n`,
        rewrite: `[remote "origin"]\n url = alias:repo\n[url "${outside}/"]\n insteadOf = alias:\n`,
      };
      appendFileSync(
        path.join(repo, '.git/config'),
        '[include]\n path = settings\n',
      );
      writeFileSync(path.join(repo, '.git/settings'), contents[kind]);
      await expect(
        resolveEffectiveRepository(policy, repo, readConfig),
      ).rejects.toThrow(/denied/i);
      expect(reads).toBe(kind === 'worktree' ? 0 : 1);
    },
  );

  it('rejects a changed include before authorizing the requested command', async () => {
    const included = path.join(repo, '.git/settings');
    const admin = policy.resolve(path.join(repo, '.git')).path;
    appendFileSync(path.join(admin, 'config'), '[include]\n path = settings\n');
    writeFileSync(included, '[user]\n name = Before\n');
    const commands: string[][] = [];
    await expect(
      authorizeGitCommand(policy, ['status'], repo, async (args, cwd) => {
        commands.push(args);
        const stdout = git(cwd, ...args);
        if (args.includes('--show-toplevel'))
          writeFileSync(included, `[remote "origin"]\n url = ${outside}\n`);
        return { stdout, exitCode: 0 };
      }),
    ).rejects.toThrow('configuration changed');
    expect(commands.at(-1)).toContain('--show-toplevel');
  });

  it('rejects out-of-root includes before config Git is invoked', async () => {
    writeFileSync(
      path.join(repo, '.git/config'),
      `[include]\n path = ${outside}/sentinel\n`,
    );
    await expect(
      resolveEffectiveRepository(policy, repo, readConfig),
    ).rejects.toThrow();
    expect(reads).toBe(0);
    expect(readFileSync(path.join(outside, 'sentinel'), 'utf8')).toBe(
      'unchanged',
    );
  });

  it('rejects nonzero introspection and worktree interpolation', async () => {
    await expect(
      resolveEffectiveRepository(policy, repo, async () => ({
        stdout: '',
        exitCode: 1,
      })),
    ).rejects.toThrow();
    await expect(
      resolveEffectiveRepository(policy, repo, async () => ({
        stdout: 'core.worktree\n~/outside\0',
        exitCode: 0,
      })),
    ).rejects.toThrow();
  });

  it('matches native push rewrite composition and explicit push URL handling', () => {
    const source = 'https://source.example/repo';
    git(repo, 'remote', 'add', 'origin', source);
    git(
      repo,
      'config',
      'url.https://push.example/.pushInsteadOf',
      'https://source.example/',
    );
    git(repo, 'config', `url.${outside}/.insteadOf`, 'https://push.example/');
    const config = parseEffectiveGitConfig(
      git(repo, 'config', '--null', '--list', '--includes'),
    );
    expect(rewriteRemoteUrl(source, config, true)).toBe(
      git(repo, 'remote', 'get-url', '--push', '--all', 'origin').trim(),
    );
    git(
      repo,
      'remote',
      'set-url',
      '--push',
      'origin',
      'https://push.example/explicit',
    );
    expect(
      rewriteRemoteUrl('https://push.example/explicit', config, true, true),
    ).toBe(git(repo, 'remote', 'get-url', '--push', '--all', 'origin').trim());
  });
});
