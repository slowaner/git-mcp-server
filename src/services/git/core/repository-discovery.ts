/**
 * @fileoverview Non-executing repository metadata discovery within capabilities.
 * Run inside the execution profile's filesystem boundary for hostile trees.
 * @module services/git/core/repository-discovery
 */
import { lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { config as appConfig } from '@/config/index.js';
import { JsonRpcErrorCode, McpError } from '@/types-global/errors.js';
import {
  RepositoryPathPolicy,
  type RepositoryCapability,
} from './repository-capability.js';

import { RepositoryConfigReader } from './repository-config.js';

export { metadataConfig } from './repository-config.js';

function deny(reason: string): never {
  throw new McpError(
    JsonRpcErrorCode.Forbidden,
    `Repository metadata denied: ${reason}`,
  );
}

function statIfPresent(
  filename: string,
): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(filename);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT'
    )
      return undefined;
    throw error;
  }
}

/** Pointer records allow one line ending, never Unicode whitespace trimming. */
function metadataPointer(
  policy: RepositoryPathPolicy,
  filename: string,
): string {
  const value = policy.readMetadata(filename).replace(/\r?\n$/, '');
  if (!value || /[\r\n\0]/.test(value) || /^[ \t]|[ \t]$/.test(value))
    deny('unsupported metadata path pointer');
  return value;
}

/** All effective repository filesystem locations, with canonical path authority. */
export interface AuthorizedRepository extends RepositoryCapability {
  readonly gitDirectory: string;
  readonly commonDirectory: string;
  readonly worktree: string | undefined;
  readonly config: ReadonlyMap<string, readonly string[]>;
  readonly assertConfigCurrent: () => void;
}

/**
 * Discover and validate local config includes without starting Git. Ancestor walking
 * stops at the authorized union. Normal, bare and linked repositories work
 * when every administrative backing path stays in that union.
 */
export function discoverRepository(
  policy: RepositoryPathPolicy,
  input: string,
  allowMissing?: false,
): AuthorizedRepository;
export function discoverRepository(
  policy: RepositoryPathPolicy,
  input: string,
  allowMissing: true,
): AuthorizedRepository | undefined;
export function discoverRepository(
  policy: RepositoryPathPolicy,
  input: string,
  allowMissing = false,
): AuthorizedRepository | undefined {
  const capability = policy.resolve(input);
  let current = capability.path;
  let gitDirectory: string | undefined;
  let worktree: string | undefined;
  for (;;) {
    const marker = path.join(current, '.git');
    const stat = statIfPresent(marker);
    if (stat) {
      policy.resolve(marker);
      if (stat.isDirectory()) gitDirectory = marker;
      else if (stat.isFile()) {
        const match = policy
          .readMetadata(marker)
          .match(/^gitdir: ([^\r\n\0]+)\r?\n?$/);
        if (!match) deny('invalid gitdir pointer');
        gitDirectory = policy.resolve(match[1]!, current).path;
      } else deny('unsupported gitdir marker');
      worktree = current;
      break;
    }
    if (
      statIfPresent(path.join(current, 'HEAD')) &&
      statIfPresent(path.join(current, 'objects')) &&
      statIfPresent(path.join(current, 'config'))
    ) {
      gitDirectory = current;
      break;
    }
    const parent = path.dirname(current);
    if (
      parent === current ||
      (policy.roots &&
        !policy.roots.some(
          (root) =>
            root !== current &&
            root.length <= parent.length &&
            (parent === root || parent.startsWith(`${root}${path.sep}`)),
        ))
    ) {
      if (allowMissing) return undefined;
      throw new McpError(
        JsonRpcErrorCode.ValidationError,
        'Repository metadata denied: not a git repository before root boundary.',
      );
    }
    current = policy.resolve(parent).path;
  }
  gitDirectory = policy.resolve(gitDirectory).path;
  const commonFile = path.join(gitDirectory, 'commondir');
  const commonDirectory = statIfPresent(commonFile)
    ? policy.resolve(metadataPointer(policy, commonFile), gitDirectory).path
    : gitDirectory;
  const reader = new RepositoryConfigReader(
    policy,
    appConfig.git.maxConfigVisits,
  );
  const config = new Map<string, readonly string[]>();
  for (const filename of [
    ...new Set([
      path.join(commonDirectory, 'config'),
      path.join(gitDirectory, 'config.worktree'),
    ]),
  ]) {
    for (const [key, values] of reader.readRoot(filename))
      config.set(key, [...(config.get(key) ?? []), ...values]);
  }
  const configuredWorktree = config.get('core.worktree');
  if (configuredWorktree)
    worktree = policy.resolve(configuredWorktree.at(-1)!, gitDirectory).path;
  if (worktree) policy.resolve(worktree);

  const legacyDirectories = new Set(
    [gitDirectory, commonDirectory].flatMap((directory) =>
      ['remotes', 'branches'].map((name) => path.join(directory, name)),
    ),
  );
  const visited = new Set<string>();
  let entries = 0;
  const scan = (directory: string, legacyRemote = false): void => {
    const resolved = policy.resolve(directory).path;
    legacyRemote ||= legacyDirectories.has(resolved);
    if (visited.has(resolved)) return;
    visited.add(resolved);
    if (!lstatSync(resolved).isDirectory()) deny('metadata directory expected');
    for (const entry of readdirSync(resolved, { withFileTypes: true })) {
      if (++entries > 100000) deny('metadata inventory exceeds entry limit');
      const filename = path.join(resolved, entry.name);
      policy.resolve(filename);
      if (entry.isDirectory()) scan(filename, legacyRemote);
      else if (legacyRemote || legacyDirectories.has(filename))
        deny('legacy named remote files are unsupported');
      else if (!entry.isFile()) deny('linked or special metadata');
      else if (entry.name === 'index' && lstatSync(filename).nlink !== 1)
        deny('hardlinked index');
      if (
        entry.isFile() &&
        (entry.name === 'config' || entry.name === 'config.worktree')
      ) {
        const nested = reader.readRoot(filename);
        const nestedWorktree = nested.get('core.worktree')?.at(-1);
        if (nestedWorktree !== undefined)
          policy.resolve(nestedWorktree, resolved);
      }
    }
    const alternates = path.join(resolved, 'info/alternates');
    const httpAlternates = path.join(resolved, 'info/http-alternates');
    if (
      statIfPresent(httpAlternates) &&
      policy.readMetadata(httpAlternates) !== ''
    )
      deny('HTTP object alternates are unsupported');
    if (statIfPresent(alternates)) {
      for (const alternate of policy
        .readMetadata(alternates)
        .split(/\r?\n/)
        .filter(Boolean)) {
        if (/["\\\0]/.test(alternate)) deny('unsupported alternate encoding');
        scan(policy.resolve(alternate, resolved).path);
      }
    }
  };
  scan(commonDirectory);
  if (gitDirectory !== commonDirectory) scan(gitDirectory);
  // Linked worktree records may point to a worktree not currently selected.
  const worktrees = path.join(commonDirectory, 'worktrees');
  if (statIfPresent(worktrees)) {
    for (const entry of readdirSync(worktrees)) {
      const pointer = path.join(worktrees, entry, 'gitdir');
      if (statIfPresent(pointer))
        policy.resolve(metadataPointer(policy, pointer), path.dirname(pointer));
    }
  }
  return Object.freeze({
    ...capability,
    gitDirectory,
    commonDirectory,
    worktree,
    config,
    assertConfigCurrent: () => reader.assertCurrent(),
  });
}
