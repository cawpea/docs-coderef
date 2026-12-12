/**
 * Types of the reference check (`docs-coderef check`)
 */

import type { ReferenceExclusion } from '@/config';

/**
 * A file to check. `path` is relative to the project root and uses `/` as separator.
 */
export interface SourceFile {
  path: string;
  text: string;
}

export type ReferenceKind = 'symbol' | 'quote' | 'anchor' | 'section';

/**
 * How a short path was resolved.
 * - exact: the path exists as written (relative to the project root)
 * - paragraph: a full path written earlier in the same paragraph ends with it
 * - suffix: exactly one target file ends with it
 */
export type PathResolution = 'exact' | 'paragraph' | 'suffix';

/**
 * A reference found in a source file
 */
export interface Reference {
  kind: ReferenceKind;
  /** Source file (relative to the project root) */
  from: string;
  /** 1-indexed line */
  line: number;
  /** 1-indexed column */
  column: number;
  /** Text matched as the reference */
  raw: string;
  target: {
    /** symbol: path as written */
    path?: string;
    /** symbol: symbol as written */
    symbol?: string;
    /** quote / section: document path */
    doc?: string;
    /** quote: text inside the quotes */
    quote?: string;
    /** anchor: ID */
    id?: string;
    /** section: section number */
    section?: string;
  };
  /** symbol: resolved file path */
  resolvedPath?: string;
  /** symbol: how the path was resolved */
  resolvedVia?: PathResolution;
}

export type FindingCode =
  | 'FILE_NOT_FOUND'
  | 'PATH_AMBIGUOUS'
  | 'PATH_TRAVERSAL'
  | 'LINE_REF_NOT_ALLOWED'
  | 'SYMBOL_NOT_FOUND'
  | 'SYMBOL_AMBIGUOUS'
  | 'NO_RESOLVER'
  | 'PARSE_ERROR'
  | 'DOC_NOT_FOUND'
  | 'QUOTE_NOT_FOUND'
  | 'ANCHOR_NOT_FOUND'
  | 'ANCHOR_DUPLICATE'
  | 'SECTION_NOT_FOUND';

/**
 * A failed check
 */
export interface Finding {
  code: FindingCode;
  message: string;
  /** The failing reference. Absent for findings that are not about one reference. */
  reference?: Reference;
  /** PATH_AMBIGUOUS: candidate paths */
  candidates?: string[];
  /** ANCHOR_DUPLICATE: the duplicated ID */
  id?: string;
  /** SYMBOL_AMBIGUOUS / ANCHOR_DUPLICATE: where the candidates are */
  locations?: { path: string; line: number }[];
}

/**
 * A failing reference removed by an exclusion
 */
export interface ExcludedFinding {
  finding: Finding;
  exclusion: ReferenceExclusion;
}

export interface RefCheckResult {
  /** Source files that were scanned */
  scanned: string[];
  /** All references found (passing and failing) */
  references: Reference[];
  /** Failures that were not excluded */
  findings: Finding[];
  /** Failures removed by `references.exclusions` */
  excluded: ExcludedFinding[];
  /** Exclusions that removed no failure */
  unusedExclusions: ReferenceExclusion[];
}

/**
 * Result of looking up a symbol in one file
 */
export interface SymbolLookup {
  status: 'found' | 'missing' | 'ambiguous';
  /** Where the symbol (or each candidate) is declared */
  lines: number[];
}

/**
 * Looks up a symbol in a file of one language.
 */
export type SymbolResolver = (content: string, filePath: string, symbol: string) => SymbolLookup;
