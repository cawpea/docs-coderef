/**
 * Quote references: a document path followed by a sentence quoted verbatim.
 *
 * `` `docs/x.md` の「…」 ``, `[name](docs/x.md) の「…」`, and from inside the docs
 * directory `[name](x.md) の「…」`. The check: the quoted text appears in the document.
 *
 * A relative link is resolved from the directory of the file it is written in
 * (`docs/a/x.md` → `](../y.md)` is `docs/y.md`), so the docs directory may have
 * subdirectories. A link that leaves the project root is not read.
 *
 * Rules kept on purpose (each changes the result if relaxed):
 * - Only a narrow set of text may stand between the path and the quote (`gapPattern`).
 * - Per path on a line, only the first quote is read.
 * - A line read as a reference to the same document and text does not supply that text
 *   (otherwise references could support each other). Neither does a line that quotes the
 *   text right after a bare section number.
 * - Every line of every source is read, including code and fenced blocks.
 */

import * as path from 'path';

import { normalizeWrittenPath } from '../path-resolution';
import type { ResolvedQuoteKind } from '../presets';
import type { Finding, Reference, SourceFile } from '../types';
import { splitLines } from '../text';

interface PathHit {
  doc: string;
  /** Offset in the line where the path match starts */
  start: number;
  /** Offset in the line where the text after the path starts */
  restStart: number;
}

export interface QuoteContext {
  kind: ResolvedQuoteKind;
  docsDir: string;
}

/** Inside of the first balanced quote at the start of `rest`, or null if not closed. */
function balancedQuote(rest: string, open: string, close: string): string | null {
  if (!rest.startsWith(open)) return null;
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return rest.slice(open.length, i);
    }
  }
  return null;
}

function globalRegExp(source: string): RegExp {
  return new RegExp(source, 'g');
}

/**
 * The document a relative link in `from` points to, relative to the project root.
 *
 * The link is joined to the directory of `from` first and normalized afterwards, so that
 * `../x.md` from a subdirectory is not mistaken for leaving the root. A link starting with
 * `/` is read from the docs directory. Returns null when the link leaves the project root.
 */
function resolveRelativeLink(from: string, link: string, docsDir: string): string | null {
  const joined = link.startsWith('/')
    ? `${docsDir}${link}`
    : path.posix.join(path.posix.dirname(from), link);
  return normalizeWrittenPath(joined);
}

/**
 * Document paths on a line, and where the text after each starts.
 *
 * One `)` right after the path is skipped (the end of a markdown link — or of any
 * parenthesis). A document path is normalized (`docs/a/../b.md` is `docs/b.md`). Relative
 * links are read only from sources inside the docs directory, and are resolved from the
 * directory of `from`.
 *
 * When a document path and a relative link overlap on the same line, one of them is read:
 * - the document path, when it starts where the link's path starts, or right after its
 *   leading `/` and the run of `./` that follows (`](docs/b.md)`, `](/docs/b.md)`,
 *   `](./docs/b.md)`, `](/./docs/b.md)`);
 * - the relative link otherwise, when the document path starts in the middle of the link's
 *   path (`](api-docs/a.md)` is not `docs/a.md`).
 */
function pathsIn(from: string, line: string, ctx: QuoteContext): PathHit[] {
  const docHits: { hit: PathHit | null; start: number; end: number }[] = [];
  for (const match of line.matchAll(globalRegExp(ctx.kind.docPathPattern))) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const doc = normalizeWrittenPath(match[0]);
    let restStart = end;
    if (line[restStart] === ')') restStart++;
    docHits.push({ hit: doc === null ? null : { doc, start, restStart }, start, end });
  }
  const linkHits: PathHit[] = [];
  if (from.startsWith(`${ctx.docsDir}/`)) {
    for (const match of line.matchAll(globalRegExp(ctx.kind.relativeLinkPattern))) {
      const link = match[1];
      if (link === undefined) continue;
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const linkStart = start + match[0].indexOf(link);
      const pathStart = linkStart + (/^\/?(?:\.\/)*/.exec(link)?.[0].length ?? 0);
      const overlapping = docHits.filter((d) => d.start < end && start < d.end);
      if (overlapping.some((d) => d.start === linkStart || d.start === pathStart)) continue;
      for (const d of overlapping) d.hit = null;
      const doc = resolveRelativeLink(from, link, ctx.docsDir);
      if (doc === null) continue;
      linkHits.push({ doc, start, restStart: end });
    }
  }
  const out: PathHit[] = [];
  for (const d of docHits) if (d.hit !== null) out.push(d.hit);
  return out.concat(linkHits);
}

/** Read `gap + quote` after a path. Returns the quote and where it ends, or null. */
function quoteAfterGap(rest: string, ctx: QuoteContext): { quote: string; end: number } | null {
  const open = rest.indexOf(ctx.kind.quoteOpen);
  if (open < 0) return null;
  if (!new RegExp(ctx.kind.gapPattern).test(rest.slice(0, open))) return null;
  const quote = balancedQuote(rest.slice(open), ctx.kind.quoteOpen, ctx.kind.quoteClose);
  if (quote === null) return null;
  return {
    quote,
    end: open + ctx.kind.quoteOpen.length + quote.length + ctx.kind.quoteClose.length,
  };
}

/**
 * Extract quote references.
 */
export function extractQuoteReferences(files: SourceFile[], ctx: QuoteContext): Reference[] {
  const out: Reference[] = [];
  for (const file of files) {
    const lines = splitLines(file.text);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const hit of pathsIn(file.path, line, ctx)) {
        const found = quoteAfterGap(line.slice(hit.restStart), ctx);
        if (found === null) continue;
        out.push({
          kind: 'quote',
          from: file.path,
          line: i + 1,
          column: hit.start + 1,
          raw: line.slice(hit.start, hit.restStart + found.end),
          target: { doc: hit.doc, quote: found.quote },
        });
      }
    }
  }
  return out;
}

/** Whether the line quotes `quote` right after a bare section number (`§5.4 の「…」`). */
function quotedAfterBareSection(line: string, quote: string, ctx: QuoteContext): boolean {
  const at = line.indexOf(`${ctx.kind.quoteOpen}${quote}${ctx.kind.quoteClose}`);
  if (at < 0) return false;
  const before = line.slice(0, at);
  const section = before.lastIndexOf(ctx.kind.sectionMark);
  if (section < 0) return false;
  return new RegExp(ctx.kind.gapPattern).test(before.slice(section));
}

/**
 * Verify quote references against the documents.
 *
 * @param docText text of a document, or null when it does not exist
 */
export function verifyQuoteReferences(
  references: Reference[],
  docText: (doc: string) => string | null,
  ctx: QuoteContext
): Finding[] {
  const findings: Finding[] = [];
  const pointersByDoc = new Map<string, Reference[]>();

  const pointersIn = (doc: string, text: string): Reference[] => {
    let pointers = pointersByDoc.get(doc);
    if (!pointers) {
      pointers = extractQuoteReferences([{ path: doc, text }], ctx);
      pointersByDoc.set(doc, pointers);
    }
    return pointers;
  };

  for (const reference of references) {
    const doc = reference.target.doc ?? '';
    const quote = reference.target.quote ?? '';
    const text = docText(doc);
    if (text === null) {
      findings.push({
        code: 'DOC_NOT_FOUND',
        message: `Referenced document not found: ${doc}`,
        reference,
      });
      continue;
    }
    const pointing = new Set(
      pointersIn(doc, text)
        .filter((p) => p.target.doc === doc && p.target.quote === quote)
        .map((p) => p.line)
    );
    const supplied = splitLines(text).some(
      (line, i) =>
        line.includes(quote) && !pointing.has(i + 1) && !quotedAfterBareSection(line, quote, ctx)
    );
    if (!supplied) {
      findings.push({
        code: 'QUOTE_NOT_FOUND',
        message: `Quoted text not found in ${doc}: ${ctx.kind.quoteOpen}${quote}${ctx.kind.quoteClose}`,
        reference,
      });
    }
  }
  return findings;
}
