/**
 * Registry of symbol resolvers by file extension.
 */

import * as path from 'path';

import { collectTypeScriptDeclarations } from '@/utils/ast-symbol-search';
import { lookupDeclaration, type DeclarationEntry } from '@/utils/declaration-lookup';

import type { SymbolResolver } from '../types';

import { collectHclDeclarations } from './hcl';
import { collectYamlDeclarations } from './yaml';

const CACHE_LIMIT = 64;

/**
 * Build a resolver from a declaration collector. Declarations are cached by file
 * content, so a file referenced many times is parsed once.
 */
function fromCollector(
  collect: (content: string, filePath: string) => DeclarationEntry[],
  separator: RegExp
): SymbolResolver {
  const cache = new Map<string, DeclarationEntry[]>();
  return (content, filePath, symbol) => {
    const key = `${filePath}\u0000${content}`;
    let entries = cache.get(key);
    if (!entries) {
      entries = collect(content, filePath);
      if (cache.size >= CACHE_LIMIT) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, entries);
    }
    return lookupDeclaration(entries, symbol.split(separator));
  };
}

/** TypeScript / JavaScript: `name`, `Class#member`, `Class.member`, `obj.key` */
export const resolveTypeScriptSymbol = fromCollector(collectTypeScriptDeclarations, /[.#]/);
/** HCL: `type.name`, `var.x`, `local.x.y`, `module.x`, … */
export const resolveHclSymbol = fromCollector((content) => collectHclDeclarations(content), /\./);
/** YAML: key path `a.b.c` (a trailing `:`, as in `key:`, is ignored) */
const resolveYamlKeyPath = fromCollector((content) => collectYamlDeclarations(content), /\./);
export const resolveYamlSymbol: SymbolResolver = (content, filePath, symbol) =>
  resolveYamlKeyPath(content, filePath, symbol.replace(/:$/, ''));

/**
 * Built-in resolvers. Extensions are lower case and start with a dot.
 */
export const BUILTIN_RESOLVERS: Record<string, SymbolResolver> = {
  '.ts': resolveTypeScriptSymbol,
  '.tsx': resolveTypeScriptSymbol,
  '.mts': resolveTypeScriptSymbol,
  '.cts': resolveTypeScriptSymbol,
  '.js': resolveTypeScriptSymbol,
  '.jsx': resolveTypeScriptSymbol,
  '.mjs': resolveTypeScriptSymbol,
  '.cjs': resolveTypeScriptSymbol,
  '.tf': resolveHclSymbol,
  '.yml': resolveYamlSymbol,
  '.yaml': resolveYamlSymbol,
};

/**
 * Pick the resolver of a file. User resolvers override the built-in ones.
 */
export function resolverFor(
  filePath: string,
  custom: Record<string, SymbolResolver> = {}
): SymbolResolver | undefined {
  const ext = path.extname(filePath).toLowerCase();
  return custom[ext] ?? BUILTIN_RESOLVERS[ext];
}

export { collectHclDeclarations } from './hcl';
export { collectYamlDeclarations } from './yaml';
