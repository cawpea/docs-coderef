/**
 * Helpers for the reference check tests (not exported from the package).
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { ReferenceCheckConfig } from '@/config';

import { checkReferences } from './check';
import type { RefCheckResult, SourceFile, SymbolResolver } from './types';

let sharedRoot: string | undefined;

/**
 * An empty project root, so that no configuration file of this repository is read.
 * Shared by the in-memory tests and removed when the process exits.
 */
export function emptyProjectRoot(): string {
  if (sharedRoot === undefined) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-coderef-refcheck-'));
    process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
    sharedRoot = root;
  }
  return sharedRoot;
}

/** Build in-memory files from a `{ path: text }` map. */
export function filesOf(map: Record<string, string>): SourceFile[] {
  return Object.entries(map).map(([p, text]) => ({ path: p, text }));
}

/** Run the check on in-memory files. */
export function run(
  map: Record<string, string>,
  references: ReferenceCheckConfig,
  extra: { resolvers?: Record<string, SymbolResolver>; ignorePatterns?: string[] } = {}
): RefCheckResult {
  return checkReferences({
    config: {
      projectRoot: emptyProjectRoot(),
      references,
      ...(extra.ignorePatterns ? { ignorePatterns: extra.ignorePatterns } : {}),
    },
    files: filesOf(map),
    resolvers: extra.resolvers,
  });
}

/** `code from:line` of each finding, for compact assertions. */
export function codes(result: RefCheckResult): string[] {
  return result.findings.map((f) =>
    f.reference ? `${f.code} ${f.reference.from}:${f.reference.line}` : f.code
  );
}
