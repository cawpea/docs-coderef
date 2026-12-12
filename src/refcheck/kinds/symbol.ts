/**
 * Symbol references: a path and a symbol (docs → code), matched by a regular expression
 * with the named groups `path` and `symbol`.
 *
 * The check: the path resolves to one target file, and the symbol is declared in it once.
 * Only existence is checked; no code is copied into the document.
 */

import { getFencedCodeRanges, isInsideRanges } from '@/utils/code-ranges';

import { resolveWrittenPath, type TargetIndex } from '../path-resolution';
import type { ResolvedSymbolKind } from '../presets';
import { resolverFor } from '../resolvers';
import type { Finding, Reference, SourceFile, SymbolLookup, SymbolResolver } from '../types';
import { TextPositions } from '../text';

/** A line range written after the path (`path:10-20`). */
const LINE_SUFFIX = /:\d+(?:-\d+)?$/;

interface SymbolCandidate {
  reference: Reference;
  /** Text of the same paragraph before the reference */
  paragraphBefore: string;
}

export function extractSymbolReferences(
  files: SourceFile[],
  kind: ResolvedSymbolKind
): SymbolCandidate[] {
  const flags = kind.flags.includes('g') ? kind.flags : `${kind.flags}g`;
  const out: SymbolCandidate[] = [];

  for (const file of files) {
    const fenced = kind.skipFencedCode ? getFencedCodeRanges(file.text) : [];
    const positions = new TextPositions(file.text);
    for (const match of file.text.matchAll(new RegExp(kind.pattern, flags))) {
      const offset = match.index ?? 0;
      if (isInsideRanges(offset, fenced)) continue;
      const written = match.groups?.path;
      const symbol = match.groups?.symbol;
      if (written === undefined || symbol === undefined) continue;
      const { line, column } = positions.at(offset);
      out.push({
        reference: {
          kind: 'symbol',
          from: file.path,
          line,
          column,
          raw: match[0],
          target: { path: written, symbol },
        },
        paragraphBefore: file.text.slice(positions.paragraphStart(offset), offset),
      });
    }
  }
  return out;
}

export interface SymbolVerifyContext {
  index: TargetIndex;
  targetText: (path: string) => string | null;
  resolvers: Record<string, SymbolResolver>;
}

/**
 * Resolve each reference's path and look up its symbol. Sets `resolvedPath` and
 * `resolvedVia` on references whose path resolves.
 */
export function verifySymbolReferences(
  candidates: SymbolCandidate[],
  ctx: SymbolVerifyContext
): Finding[] {
  const findings: Finding[] = [];
  const lookups = new Map<string, SymbolLookup | Error>();

  for (const { reference, paragraphBefore } of candidates) {
    const written = reference.target.path ?? '';
    const symbol = reference.target.symbol ?? '';

    if (LINE_SUFFIX.test(written)) {
      findings.push({
        code: 'LINE_REF_NOT_ALLOWED',
        message: `Line numbers are not allowed in references: ${written}`,
        reference,
      });
      continue;
    }

    const resolved = resolveWrittenPath(written, paragraphBefore, ctx.index);
    if (resolved.status === 'traversal') {
      findings.push({
        code: 'PATH_TRAVERSAL',
        message: `Referenced path points outside project root: ${written}`,
        reference,
      });
      continue;
    }
    if (resolved.status === 'missing') {
      findings.push({
        code: 'FILE_NOT_FOUND',
        message: `Referenced file not found among targets: ${written}`,
        reference,
      });
      continue;
    }
    if (resolved.status === 'ambiguous') {
      findings.push({
        code: 'PATH_AMBIGUOUS',
        message: `Path "${written}" matches ${resolved.candidates.length} files`,
        reference,
        candidates: resolved.candidates,
      });
      continue;
    }

    reference.resolvedPath = resolved.path;
    reference.resolvedVia = resolved.via;

    const resolver = resolverFor(resolved.path, ctx.resolvers);
    if (!resolver) {
      findings.push({
        code: 'NO_RESOLVER',
        message: `No symbol resolver for ${resolved.path}`,
        reference,
      });
      continue;
    }

    const key = `${resolved.path}\u0000${symbol}`;
    let lookup = lookups.get(key);
    if (lookup === undefined) {
      try {
        lookup = resolver(ctx.targetText(resolved.path) ?? '', resolved.path, symbol);
      } catch (error) {
        lookup = error instanceof Error ? error : new Error(String(error));
      }
      lookups.set(key, lookup);
    }

    if (lookup instanceof Error) {
      findings.push({
        code: 'PARSE_ERROR',
        message: `Failed to parse ${resolved.path}: ${lookup.message}`,
        reference,
      });
    } else if (lookup.status === 'missing') {
      findings.push({
        code: 'SYMBOL_NOT_FOUND',
        message: `Symbol "${symbol}" not found in ${resolved.path}`,
        reference,
      });
    } else if (lookup.status === 'ambiguous') {
      findings.push({
        code: 'SYMBOL_AMBIGUOUS',
        message: `Symbol "${symbol}" is declared in ${lookup.lines.length} places in ${resolved.path}`,
        reference,
        locations: lookup.lines.map((line) => ({ path: resolved.path, line })),
      });
    }
  }
  return findings;
}
