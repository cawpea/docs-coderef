/**
 * Symbol resolver for YAML.
 *
 * A symbol is a key path (`a.b.c`). Sequence items do not add a path element, so
 * `steps.name` matches the `name` key of any item of `steps`. A file may hold several
 * documents.
 */

import { LineCounter, isMap, isScalar, isSeq, parseAllDocuments, type Node } from 'yaml';

import type { DeclarationEntry } from '@/utils/declaration-lookup';

/**
 * List the keys of a YAML file as name paths.
 */
export function collectYamlDeclarations(content: string): DeclarationEntry[] {
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(content, { lineCounter });
  const entries: DeclarationEntry[] = [];

  function visit(node: unknown, scope: string[]): void {
    if (isMap(node)) {
      for (const pair of node.items) {
        const key = pair.key;
        if (!isScalar(key)) continue;
        const name = String(key.value);
        const offset = (key as Node).range?.[0] ?? 0;
        const declared = [...scope, name];
        entries.push({ path: declared, line: lineCounter.linePos(offset).line });
        visit(pair.value, declared);
      }
    } else if (isSeq(node)) {
      for (const item of node.items) visit(item, scope);
    }
  }

  const list = Array.isArray(documents) ? documents : [documents];
  for (const document of list) {
    if (document.errors.length > 0) {
      throw new Error(document.errors[0].message);
    }
    visit(document.contents, []);
  }

  return entries;
}
