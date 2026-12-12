/**
 * Collect the files of the reference check.
 *
 * Disk and in-memory inputs are filtered by the same rules (picomatch), so a test that
 * passes `files` sees the same selection as the CLI.
 */

import * as fs from 'fs';
import * as path from 'path';

import picomatch from 'picomatch';

import { isIgnored } from '@/utils/ignore-pattern';

/** Directories never walked into. */
export const DEFAULT_IGNORED_DIRECTORIES = [
  'node_modules',
  '.git',
  'dist',
  '.next',
  'out',
  '.terraform',
];

export type PathMatcher = (relativePath: string) => boolean;

/**
 * Build a matcher from glob patterns. An empty list matches nothing.
 */
export function createMatcher(patterns: string[]): PathMatcher {
  if (patterns.length === 0) return () => false;
  return picomatch(patterns, { dot: true });
}

/**
 * Whether a relative path is under a default-ignored directory.
 */
function inIgnoredDirectory(relativePath: string): boolean {
  return relativePath.split('/').some((part) => DEFAULT_IGNORED_DIRECTORIES.includes(part));
}

/**
 * Compare strings by code unit (independent of locale).
 */
export function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Walk the project and return every file path (relative, `/`-separated, sorted).
 */
export function walkProject(projectRoot: string): string[] {
  const out: string[] = [];

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRECTORIES.includes(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(path.relative(projectRoot, path.join(dir, entry.name)).split(path.sep).join('/'));
      }
    }
  }

  walk(projectRoot);
  return out.sort(compareStrings);
}

export interface FileFilter {
  include: string[];
  ignorePatterns: string[];
}

/**
 * Select paths by include globs, minus default-ignored directories and ignore patterns.
 */
export function selectPaths(paths: string[], filter: FileFilter): string[] {
  const included = createMatcher(filter.include);
  return paths
    .filter((p) => included(p) && !inIgnoredDirectory(p) && !isIgnored(p, filter.ignorePatterns))
    .sort(compareStrings);
}
