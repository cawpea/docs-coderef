/**
 * Section references: a document path and a section number on the same line
 * (`` `docs/x.md` §5.2 ``).
 *
 * The check: the document has a heading whose number is exactly the section number.
 * Only the part before `-` is compared (`§8-3` checks section `8`).
 *
 * Read only from sources outside the docs directory by default: inside a document, a
 * section number often points to its own section even when another path is on the line.
 * Section numbers inside inline code are not read (they are examples); paths are.
 * A section number binds to the nearest path before it, or to the first path of the line.
 */

import type { ResolvedSectionKind } from '../presets';
import type { Finding, Reference, SourceFile } from '../types';
import { splitLines } from '../text';

export interface SectionContext {
  kind: ResolvedSectionKind;
  docsDir: string;
}

const INLINE_CODE = /`[^`]*`/g;

/** Replace inline code with spaces of the same length (keeps positions). */
function maskInlineCode(line: string): string {
  return line.replace(INLINE_CODE, (code) => ' '.repeat(code.length));
}

export function extractSectionReferences(files: SourceFile[], ctx: SectionContext): Reference[] {
  const out: Reference[] = [];
  for (const file of files) {
    if (ctx.kind.outsideDocsDirOnly && file.path.startsWith(`${ctx.docsDir}/`)) continue;
    const lines = splitLines(file.text);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const paths = [...line.matchAll(new RegExp(ctx.kind.docPathPattern, 'g'))].map((m) => ({
        doc: m[0],
        at: m.index ?? 0,
      }));
      if (paths.length === 0) continue;
      for (const match of maskInlineCode(line).matchAll(new RegExp(ctx.kind.sectionPattern, 'g'))) {
        const at = match.index ?? 0;
        const before = paths.filter((p) => p.at < at);
        const nearest = before.length > 0 ? before[before.length - 1] : paths[0];
        out.push({
          kind: 'section',
          from: file.path,
          line: i + 1,
          column: at + 1,
          raw: match[0],
          target: { doc: nearest.doc, section: match[1] ?? '' },
        });
      }
    }
  }
  return out;
}

function headingNumbers(text: string, headingPattern: string): Set<string> {
  const pattern = new RegExp(headingPattern);
  const out = new Set<string>();
  for (const line of splitLines(text)) {
    const number = pattern.exec(line)?.[1];
    if (number !== undefined) out.add(number);
  }
  return out;
}

export function verifySectionReferences(
  references: Reference[],
  docText: (doc: string) => string | null,
  ctx: SectionContext
): Finding[] {
  const numbers = new Map<string, Set<string> | null>();
  const findings: Finding[] = [];
  for (const reference of references) {
    const doc = reference.target.doc ?? '';
    const section = reference.target.section ?? '';
    if (!numbers.has(doc)) {
      const text = docText(doc);
      numbers.set(doc, text === null ? null : headingNumbers(text, ctx.kind.headingPattern));
    }
    const known = numbers.get(doc) ?? null;
    if (known === null) {
      findings.push({
        code: 'DOC_NOT_FOUND',
        message: `Referenced document not found: ${doc}`,
        reference,
      });
    } else if (!known.has(section.split('-')[0])) {
      findings.push({
        code: 'SECTION_NOT_FOUND',
        message: `Section ${section} not found in ${doc}`,
        reference,
      });
    }
  }
  return findings;
}
