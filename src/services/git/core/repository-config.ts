/**
 * @fileoverview Bounded, non-executing validation of local Git config includes.
 * @module services/git/core/repository-config
 */
import path from 'node:path';
import { JsonRpcErrorCode, McpError } from '@/types-global/errors.js';
import {
  METADATA_BYTE_LIMIT,
  type RepositoryPathPolicy,
} from './repository-capability.js';

const MAX_INCLUDE_DEPTH = 8;
const MAX_CONFIG_BYTES = 4 * METADATA_BYTE_LIMIT;

function deny(reason: string): never {
  throw new McpError(
    JsonRpcErrorCode.Forbidden,
    `Repository metadata denied: ${reason}`,
  );
}

/** Conservative config: one initial BOM is syntax, value BOMs remain literal. */
function parseConfig(
  raw: string,
  values: Map<string, string[]>,
  include?: (target: string) => void,
): void {
  let section = '';
  const document = raw.startsWith('\ufeff') ? raw.slice(1) : raw;
  for (const line of document.split(/\r?\n/)) {
    if (/[\x00-\x08\x0b-\x1f\x7f]/.test(line))
      deny('unsupported configuration control character');
    // Only ASCII space and tab are config padding. Scan each run once.
    const text = line.replace(/^[ \t]+|(?<![ \t])[ \t]+$/g, '');
    if (!text || /^[#;]/.test(text)) continue;
    // A continued assignment can consume the following section header.
    if (line.endsWith('\\'))
      deny('continued configuration lines are unsupported');
    if (text.startsWith('[')) {
      const match = text.match(
        /^\[([A-Za-z0-9.-]+)(?: "([^"\\]*)")?\][ \t]*(?:[#;].*)?$/,
      );
      if (!match) deny('unsupported configuration section');
      const name = match[1]!.toLowerCase();
      if (name === 'includeif' || name.startsWith('includeif.'))
        deny('conditional configuration includes are unsupported');
      if (
        name.startsWith('include.') ||
        (name === 'include' && match[2] !== undefined)
      )
        deny('unsupported include subsection');
      section = name + (match[2] === undefined ? '' : `.${match[2]}`);
      continue;
    }
    const match = text.match(/^([A-Za-z][A-Za-z0-9-]*)(?:[ \t]*=[ \t]*(.*))?$/);
    if (!match || !section) deny('unsupported configuration assignment');
    const key = `${section}.${match[1]!.toLowerCase()}`;
    if (section === 'include') {
      const target = match[2];
      if (key !== 'include.path' || !target || !include)
        deny('unsupported configuration include directive');
      // Accept literal POSIX filenames. Normalizing "dir/../file" could
      // discard a linked or missing component that native Git must traverse.
      const remainder = target.replace(/^(?:\.{1,2}\/)+/, '');
      if (
        /[\t\\"#;]/.test(target) ||
        /^[A-Za-z]:\//.test(target) ||
        target.startsWith('~') ||
        target.includes('%(') ||
        /(?:^|\/)\.{0,2}$/.test(target) ||
        remainder.split('/').includes('..')
      )
        deny('unsupported configuration include path');
      include(target);
      continue;
    }
    // Only fields used as paths/URLs are interpreted here. Other Git config
    // remains the runtime profile's responsibility (hooks, filters, signing).
    if (
      key !== 'core.worktree' &&
      !key.startsWith('remote.') &&
      !key.startsWith('url.')
    )
      continue;
    const value = match[2] ?? 'true';
    // Native Git supports escapes, continuations, comments and interpolation.
    // Reject these forms instead of disagreeing with Git about an effective URL.
    if (/[\\"#;]/.test(value)) deny('ambiguous path or URL configuration');
    if (
      key === 'core.worktree' &&
      (value.startsWith('~') || value.includes('%('))
    )
      deny('unsupported worktree interpolation');
    const previous = values.get(key);
    if (previous) previous.push(value);
    else values.set(key, [value]);
  }
}

/** Parse standalone metadata without granting authority to open other files. */
export function metadataConfig(
  raw: string,
): ReadonlyMap<string, readonly string[]> {
  const values = new Map<string, string[]>();
  parseConfig(raw, values);
  return values;
}

type ConfigValues = ReadonlyMap<string, readonly string[]>;

/** One discovery budget covers the selected repository and its worktree inventory. */
export class RepositoryConfigReader {
  private visits = 0;
  private remainingBytes = MAX_CONFIG_BYTES;
  private readonly versions = new Map<string, string | undefined>();
  private readonly roots = new Map<string, ConfigValues>();

  constructor(
    private readonly policy: RepositoryPathPolicy,
    private readonly maxConfigVisits: number,
  ) {}

  /** An optional root may be absent. Every target it includes must be readable. */
  readRoot(filename: string): ConfigValues {
    const known = this.roots.get(filename);
    if (known) return known;
    const values = new Map<string, string[]>();
    if (this.policy.metadataVersionAt(filename) === undefined)
      this.recordVersion(filename, undefined);
    else this.visit(filename, new Set(), values);
    this.roots.set(filename, values);
    return values;
  }

  private visit(
    filename: string,
    active: Set<string>,
    values: Map<string, string[]>,
  ): void {
    if (active.size > MAX_INCLUDE_DEPTH)
      deny('configuration include depth limit exceeded');
    if (++this.visits > this.maxConfigVisits)
      deny('configuration file visit limit exceeded');
    let file;
    try {
      file = this.policy.readMetadataFile(
        filename,
        Math.min(METADATA_BYTE_LIMIT, this.remainingBytes),
      );
    } catch (error) {
      if (error instanceof McpError) throw error;
      deny('configuration file missing or unreadable');
    }
    if (active.has(file.identity)) deny('configuration include cycle');
    this.recordVersion(filename, file.version);
    this.remainingBytes -= file.bytes;
    active.add(file.identity);
    parseConfig(file.text, values, (target) =>
      this.visit(path.resolve(path.dirname(filename), target), active, values),
    );
    active.delete(file.identity);
  }

  private recordVersion(filename: string, version: string | undefined): void {
    if (this.versions.has(filename) && this.versions.get(filename) !== version)
      deny('configuration changed during discovery');
    this.versions.set(filename, version);
  }

  /** Detect changes between Git calls. The native open still requires trusted writers. */
  assertCurrent(): void {
    for (const [filename, version] of this.versions)
      if (this.policy.metadataVersionAt(filename) !== version)
        deny('configuration changed after discovery');
  }
}
