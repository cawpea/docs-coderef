/**
 * Look up a symbol among the declarations of one file.
 *
 * Each resolver (TypeScript, HCL, YAML) lists the declarations of a file as name paths
 * (`['ClassName', 'method']`, `['local', 'map', 'key']`), and this module decides
 * whether a written symbol is found, missing, or ambiguous. Keeping the rule in one place
 * makes the languages behave alike.
 */

export interface DeclarationEntry {
  /** Names from the outermost container to the declaration itself */
  path: string[];
  /** 1-indexed line of the declaration */
  line: number;
  /**
   * A weak entry (object literal key, attribute) is used only when no other
   * declaration matches.
   */
  weak?: boolean;
}

export interface DeclarationLookup {
  status: 'found' | 'missing' | 'ambiguous';
  lines: number[];
}

function endsWith(path: string[], parts: string[]): boolean {
  if (parts.length > path.length) return false;
  const offset = path.length - parts.length;
  return parts.every((part, i) => path[offset + i] === part);
}

/**
 * Find the declarations whose name path ends with `parts`.
 *
 * - Entries that are not weak win over weak entries.
 * - Entries whose whole path is `parts` (declared at the top level) win over nested ones.
 * - Entries with the same path are one symbol (overloads, declaration merging, a key
 *   repeated in the same place).
 * - One symbol left: found. Two or more declarations: ambiguous. None: missing.
 * - Only weak entries left: found, however many. A key or attribute repeated across
 *   objects and blocks is normal, and there is no single declaration to point to.
 */
export function lookupDeclaration(entries: DeclarationEntry[], parts: string[]): DeclarationLookup {
  if (parts.length === 0 || parts.some((part) => part === '')) {
    return { status: 'missing', lines: [] };
  }

  const matches = entries.filter((entry) => endsWith(entry.path, parts));
  if (matches.length === 0) return { status: 'missing', lines: [] };

  const strong = matches.filter((entry) => !entry.weak);
  let pool = strong.length > 0 ? strong : matches;
  const anchored = pool.filter((entry) => entry.path.length === parts.length);
  if (anchored.length > 0) pool = anchored;

  const groups = new Map<string, number[]>();
  for (const entry of pool) {
    const key = entry.path.join('\u0000');
    const lines = groups.get(key) ?? [];
    lines.push(entry.line);
    groups.set(key, lines);
  }

  if (groups.size === 1 || strong.length === 0) {
    if (groups.size > 1) {
      return { status: 'found', lines: pool.map((entry) => entry.line).sort((a, b) => a - b) };
    }
    const [lines] = [...groups.values()];
    return { status: 'found', lines: [...lines].sort((a, b) => a - b) };
  }

  return {
    status: 'ambiguous',
    lines: [...groups.values()].map((lines) => Math.min(...lines)).sort((a, b) => a - b),
  };
}
