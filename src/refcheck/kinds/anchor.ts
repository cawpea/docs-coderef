/**
 * Named references: `@ref:<id>` points to `<a id="<id>"></a>`.
 *
 * The check: an anchor with the ID exists among the scanned files that may hold anchors.
 * An ID placed twice or more is reported on its own, whether referenced or not.
 */

import type { ResolvedAnchorKind } from '../presets';
import type { Finding, Reference, SourceFile } from '../types';
import { extensionOf, splitLines } from '../text';

export interface AnchorLocation {
  path: string;
  line: number;
  id: string;
}

function scan(
  file: SourceFile,
  source: string
): { line: number; column: number; id: string; raw: string }[] {
  const out: { line: number; column: number; id: string; raw: string }[] = [];
  const lines = splitLines(file.text);
  for (let i = 0; i < lines.length; i++) {
    for (const match of lines[i].matchAll(new RegExp(source, 'g'))) {
      out.push({ line: i + 1, column: (match.index ?? 0) + 1, id: match[1] ?? '', raw: match[0] });
    }
  }
  return out;
}

export function collectAnchors(files: SourceFile[], kind: ResolvedAnchorKind): AnchorLocation[] {
  const out: AnchorLocation[] = [];
  for (const file of files) {
    if (!kind.anchorExtensions.includes(extensionOf(file.path))) continue;
    for (const { line, id } of scan(file, kind.anchorPattern))
      out.push({ path: file.path, line, id });
  }
  return out;
}

export function extractAnchorReferences(
  files: SourceFile[],
  kind: ResolvedAnchorKind
): Reference[] {
  const out: Reference[] = [];
  for (const file of files) {
    for (const { line, column, id, raw } of scan(file, kind.refPattern)) {
      out.push({ kind: 'anchor', from: file.path, line, column, raw, target: { id } });
    }
  }
  return out;
}

export function verifyAnchorReferences(
  references: Reference[],
  anchors: AnchorLocation[]
): Finding[] {
  const known = new Set(anchors.map((a) => a.id));
  return references
    .filter((reference) => !known.has(reference.target.id ?? ''))
    .map((reference) => ({
      code: 'ANCHOR_NOT_FOUND' as const,
      message: `No anchor for @ref:${reference.target.id ?? ''}`,
      reference,
    }));
}

/**
 * IDs placed two or more times (sorted by ID).
 */
export function findDuplicateAnchors(anchors: AnchorLocation[]): Finding[] {
  const byId = new Map<string, AnchorLocation[]>();
  for (const anchor of anchors) {
    const list = byId.get(anchor.id) ?? [];
    list.push(anchor);
    byId.set(anchor.id, list);
  }
  return [...byId.entries()]
    .filter(([, list]) => list.length > 1)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, list]) => ({
      code: 'ANCHOR_DUPLICATE' as const,
      message: `Anchor "${id}" is placed ${list.length} times`,
      id,
      locations: list.map(({ path, line }) => ({ path, line })),
    }));
}
