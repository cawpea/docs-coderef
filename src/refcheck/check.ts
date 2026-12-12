/**
 * Reference check: are the things that references point to there?
 *
 * Nothing is copied from the target into the source, and no file is modified.
 */

import * as fs from 'fs';
import * as path from 'path';

import { getIgnoreFilePath, loadConfig, type PartialCodeRefConfig } from '@/config';
import { loadDocsignorePatterns } from '@/utils/ignore-pattern';

import { applyExclusions } from './exclusions';
import {
  collectAnchors,
  extractAnchorReferences,
  findDuplicateAnchors,
  verifyAnchorReferences,
} from './kinds/anchor';
import { extractQuoteReferences, verifyQuoteReferences } from './kinds/quote';
import { extractSectionReferences, verifySectionReferences } from './kinds/section';
import { extractSymbolReferences, verifySymbolReferences } from './kinds/symbol';
import { normalizeWrittenPath, TargetIndex } from './path-resolution';
import { resolveKinds } from './presets';
import { compareStrings, createMatcher, selectPaths, walkProject } from './sources';
import type { Finding, RefCheckResult, Reference, SourceFile, SymbolResolver } from './types';

/** Default target files: every extension that has a built-in resolver. */
export const DEFAULT_TARGETS = ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,tf,yml,yaml}'];

export interface CheckReferencesOptions {
  /** Configuration (merged over the configuration files, as in `loadConfig`) */
  config?: PartialCodeRefConfig;
  /**
   * Check these files instead of reading the disk. They are the whole universe:
   * sources, documents and targets are all taken from them. Without
   * `references.sources`, every file is a source.
   */
  files?: SourceFile[];
  /** Symbol resolvers by extension (`.ext`), overriding the built-in ones */
  resolvers?: Record<string, SymbolResolver>;
}

function compareReferences(a: Reference, b: Reference): number {
  return (
    compareStrings(a.from, b.from) ||
    a.line - b.line ||
    a.column - b.column ||
    compareStrings(a.kind, b.kind)
  );
}

function findingKey(finding: Finding): [string, number, number] {
  if (finding.reference) {
    return [finding.reference.from, finding.reference.line, finding.reference.column];
  }
  const first = finding.locations?.[0];
  return [first?.path ?? '', first?.line ?? 0, 0];
}

function compareFindings(a: Finding, b: Finding): number {
  const [pa, la, ca] = findingKey(a);
  const [pb, lb, cb] = findingKey(b);
  return compareStrings(pa, pb) || la - lb || ca - cb || compareStrings(a.code, b.code);
}

/**
 * Check that references point to things that exist.
 *
 * @throws when no reference kind is configured, or the configuration is invalid
 */
export function checkReferences(options: CheckReferencesOptions = {}): RefCheckResult {
  const config = loadConfig(options.config);
  const references = config.references ?? {};
  const docsDir = config.docsDir.replace(/\/+$/, '');
  const kinds = resolveKinds(references, docsDir);
  if (kinds.length === 0) {
    throw new Error(
      'No reference kinds configured. Set "references.presets" or "references.kinds".'
    );
  }

  const ignoreFilePath = getIgnoreFilePath(config);
  const ignorePatterns = [
    ...(ignoreFilePath ? loadDocsignorePatterns(ignoreFilePath) : []),
    ...(config.ignorePatterns ?? []),
  ];

  let allPaths: string[];
  let read: (relativePath: string) => string | null;
  if (options.files) {
    const byPath = new Map(options.files.map((file) => [file.path, file.text]));
    allPaths = [...byPath.keys()].sort(compareStrings);
    read = (relativePath) => byPath.get(relativePath) ?? null;
  } else {
    allPaths = walkProject(config.projectRoot);
    const cache = new Map<string, string | null>();
    read = (relativePath) => {
      if (!cache.has(relativePath)) {
        const absolute = path.join(config.projectRoot, relativePath);
        let text: string | null = null;
        try {
          text = fs.statSync(absolute).isFile() ? fs.readFileSync(absolute, 'utf-8') : null;
        } catch {
          text = null;
        }
        cache.set(relativePath, text);
      }
      return cache.get(relativePath) ?? null;
    };
  }

  const sourcePatterns = references.sources ?? (options.files ? ['**/*'] : [`${docsDir}/**/*.md`]);
  const sourcePaths = selectPaths(allPaths, { include: sourcePatterns, ignorePatterns });
  const sources: SourceFile[] = sourcePaths.map((p) => ({ path: p, text: read(p) ?? '' }));

  const targetPaths = selectPaths(allPaths, {
    include: references.targets ?? DEFAULT_TARGETS,
    ignorePatterns,
  });
  const index = new TargetIndex(targetPaths);

  const docText = (doc: string): string | null => {
    const normalized = normalizeWrittenPath(doc);
    return normalized === null ? null : read(normalized);
  };

  const sourcesFor = (include: string[]): SourceFile[] => {
    if (include.length === 0) return sources;
    const matcher = createMatcher(include);
    return sources.filter((file) => matcher(file.path));
  };

  const found: Reference[] = [];
  const failures: Finding[] = [];

  for (const kind of kinds) {
    switch (kind.kind) {
      case 'symbol': {
        const candidates = extractSymbolReferences(sourcesFor(kind.include), kind);
        failures.push(
          ...verifySymbolReferences(candidates, {
            index,
            targetText: read,
            resolvers: options.resolvers ?? {},
          })
        );
        found.push(...candidates.map((candidate) => candidate.reference));
        break;
      }
      case 'quote': {
        const ctx = { kind, docsDir };
        const refs = extractQuoteReferences(sourcesFor(kind.include), ctx);
        failures.push(...verifyQuoteReferences(refs, docText, ctx));
        found.push(...refs);
        break;
      }
      case 'anchor': {
        const anchors = collectAnchors(sources, kind);
        const refs = extractAnchorReferences(sourcesFor(kind.include), kind);
        failures.push(...verifyAnchorReferences(refs, anchors), ...findDuplicateAnchors(anchors));
        found.push(...refs);
        break;
      }
      case 'section': {
        const ctx = { kind, docsDir };
        const refs = extractSectionReferences(sourcesFor(kind.include), ctx);
        failures.push(...verifySectionReferences(refs, docText, ctx));
        found.push(...refs);
        break;
      }
    }
  }

  const { findings, excluded, unused } = applyExclusions(
    failures.sort(compareFindings),
    references.exclusions ?? []
  );

  return {
    scanned: sourcePaths,
    references: found.sort(compareReferences),
    findings,
    excluded,
    unusedExclusions: unused,
  };
}
