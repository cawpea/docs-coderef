/**
 * Resolve the path written in a reference to one target file.
 *
 * Documents often write the full path once and the file name alone afterwards.
 * Resolution tries, in order:
 *
 * 1. exact: the path as written, relative to the project root
 * 2. paragraph: the nearest full path written earlier in the same paragraph that ends
 *    with `/<path>`
 * 3. suffix: target files that end with `/<path>` — one is resolved, two or more are
 *    ambiguous
 */

import * as path from 'path';

import type { PathResolution } from './types';

export type PathResult =
  | { status: 'ok'; path: string; via: PathResolution }
  | { status: 'missing' }
  | { status: 'ambiguous'; candidates: string[] }
  | { status: 'traversal' };

/** A path-like token: at least two segments joined by `/`. */
const PATH_TOKEN = /[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)+/g;

export class TargetIndex {
  private readonly set: Set<string>;

  constructor(readonly paths: string[]) {
    this.set = new Set(paths);
  }

  has(p: string): boolean {
    return this.set.has(p);
  }
}

/**
 * Normalize a written path. Returns null when it points outside the project root.
 */
export function normalizeWrittenPath(written: string): string | null {
  if (path.posix.isAbsolute(written)) return null;
  const normalized = path.posix.normalize(written);
  if (normalized === '..' || normalized.startsWith('../')) return null;
  return normalized.startsWith('./') ? normalized.slice(2) : normalized;
}

/**
 * Resolve a written path.
 *
 * @param written the path as written in the reference
 * @param paragraphBefore the text of the same paragraph before the reference
 * @param index the files a reference may resolve to
 */
export function resolveWrittenPath(
  written: string,
  paragraphBefore: string,
  index: TargetIndex
): PathResult {
  const normalized = normalizeWrittenPath(written);
  if (normalized === null) return { status: 'traversal' };

  if (index.has(normalized)) return { status: 'ok', path: normalized, via: 'exact' };

  const suffix = `/${normalized}`;

  const earlier = (paragraphBefore.match(PATH_TOKEN) ?? []).filter(
    (token) => token.endsWith(suffix) && index.has(token)
  );
  if (earlier.length > 0) {
    return { status: 'ok', path: earlier[earlier.length - 1], via: 'paragraph' };
  }

  const candidates = index.paths.filter((p) => p.endsWith(suffix));
  if (candidates.length === 1) return { status: 'ok', path: candidates[0], via: 'suffix' };
  if (candidates.length > 1) return { status: 'ambiguous', candidates };
  return { status: 'missing' };
}
