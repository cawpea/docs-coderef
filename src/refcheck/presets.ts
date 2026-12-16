/**
 * Built-in reference kinds and presets.
 *
 * The defaults of the quote / anchor / section kinds follow a Japanese writing convention:
 * a document path, then `の` and a sentence quoted verbatim in `「」`. They are the
 * `ja-doc-pointer` preset. Every value can be replaced in the configuration.
 */

import type {
  AnchorKindConfig,
  QuoteKindConfig,
  ReferenceCheckConfig,
  ReferenceKindConfig,
  SectionKindConfig,
  SymbolKindConfig,
} from '@/config';

export type ResolvedSymbolKind = Required<Omit<SymbolKindConfig, 'flags'>> & { flags: string };
export type ResolvedQuoteKind = Required<QuoteKindConfig>;
export type ResolvedAnchorKind = Required<AnchorKindConfig>;
export type ResolvedSectionKind = Required<SectionKindConfig>;
export type ResolvedKind =
  | ResolvedSymbolKind
  | ResolvedQuoteKind
  | ResolvedAnchorKind
  | ResolvedSectionKind;

/** Escape a string for use in a regular expression. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** File extensions that have a built-in symbol resolver. */
const RESOLVABLE_EXTENSIONS = 'tsx?|jsx?|mjs|cjs|tf|ya?ml';

/**
 * `` `path` の `symbol` `` — a path and a symbol, each in inline code, joined by `の`.
 * A trailing `:10-20` is captured on purpose, so that line-number references are reported.
 */
const JA_CODE_SYMBOL_PATTERN = `\`(?<path>[A-Za-z0-9_./@-]+\\.(?:${RESOLVABLE_EXTENSIONS})(?::\\d+(?:-\\d+)?)?)\` の \`(?<symbol>[A-Za-z_$][A-Za-z0-9_$.:#-]*)\``;

/**
 * What may stand between a document path and the opening quote:
 * a closing backtick, a section number, and `の` with a few short variants.
 * Anything else is not read as a reference (to avoid reading an unrelated quote).
 */
const JA_POINTER_GAP = '^`?\\s*((の\\s*)?§[0-9A-Za-z.\\-]+)?\\s*(の(囲みの|表の|節の)?)?$';

export const PRESET_NAMES = ['ja-doc-pointer', 'ja-code-symbol'] as const;

function presetKinds(name: string): ReferenceKindConfig[] {
  switch (name) {
    case 'ja-doc-pointer':
      return [{ kind: 'quote' }, { kind: 'anchor' }, { kind: 'section' }];
    case 'ja-code-symbol':
      return [{ kind: 'symbol', pattern: JA_CODE_SYMBOL_PATTERN, include: ['**/*.md'] }];
    default:
      throw new Error(
        `Unknown reference preset "${name}". Available presets: ${PRESET_NAMES.join(', ')}`
      );
  }
}

/** One path segment of a document path. */
const SEGMENT = '[A-Za-z0-9._-]+';

/** `<docsDir>/<file>.md`, with any number of subdirectories in between. */
function docPathPattern(docsDir: string): string {
  return `${escapeRegExp(docsDir)}\\/(?:${SEGMENT}\\/)*${SEGMENT}\\.md`;
}

/**
 * `](<path>.md)` — group 1 is the path, relative to the directory of the file it is written in.
 * `.` and `..` are read as segments, so `./x.md` and `../x.md` are captured whole.
 */
const RELATIVE_LINK_PATTERN = `\\]\\((\\/?(?:${SEGMENT}\\/)*${SEGMENT}\\.md)\\)`;

function resolveKind(kind: ReferenceKindConfig, docsDir: string): ResolvedKind {
  switch (kind.kind) {
    case 'symbol':
      return {
        kind: 'symbol',
        pattern: kind.pattern,
        flags: kind.flags ?? '',
        include: kind.include ?? [],
        skipFencedCode: kind.skipFencedCode ?? true,
      };
    case 'quote':
      return {
        kind: 'quote',
        docPathPattern: kind.docPathPattern ?? docPathPattern(docsDir),
        relativeLinkPattern: kind.relativeLinkPattern ?? RELATIVE_LINK_PATTERN,
        gapPattern: kind.gapPattern ?? JA_POINTER_GAP,
        quoteOpen: kind.quoteOpen ?? '「',
        quoteClose: kind.quoteClose ?? '」',
        sectionMark: kind.sectionMark ?? '§',
        include: kind.include ?? [],
      };
    case 'anchor':
      return {
        kind: 'anchor',
        anchorPattern: kind.anchorPattern ?? '<a id="([a-z0-9][a-z0-9-]*)"><\\/a>',
        refPattern: kind.refPattern ?? '@ref:([a-z0-9][a-z0-9-]*)',
        anchorExtensions: kind.anchorExtensions ?? ['.md'],
        include: kind.include ?? [],
      };
    case 'section':
      return {
        kind: 'section',
        docPathPattern: kind.docPathPattern ?? docPathPattern(docsDir),
        sectionPattern: kind.sectionPattern ?? '§([0-9][0-9A-Za-z.\\-]*)',
        headingPattern:
          kind.headingPattern ?? '^#{1,6} +([0-9]+(?:\\.[0-9A-Za-z]+)*)[.．]?(?=\\s|$)',
        outsideDocsDirOnly: kind.outsideDocsDirOnly ?? true,
        include: kind.include ?? [],
      };
  }
}

/**
 * Expand presets and fill in defaults. Presets come first, then `kinds`.
 */
export function resolveKinds(references: ReferenceCheckConfig, docsDir: string): ResolvedKind[] {
  const kinds = [...(references.presets ?? []).flatMap(presetKinds), ...(references.kinds ?? [])];
  return kinds.map((kind) => resolveKind(kind, docsDir));
}
