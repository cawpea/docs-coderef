/**
 * Reference check (`docs-coderef check`)
 */

export { checkReferences, DEFAULT_TARGETS, type CheckReferencesOptions } from './check';
export { PRESET_NAMES } from './presets';
export { BUILTIN_RESOLVERS, collectHclDeclarations, collectYamlDeclarations } from './resolvers';
export type {
  ExcludedFinding,
  Finding,
  FindingCode,
  PathResolution,
  RefCheckResult,
  Reference,
  ReferenceKind,
  SourceFile,
  SymbolLookup,
  SymbolResolver,
} from './types';
