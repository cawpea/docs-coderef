/**
 * docs-coderef - Validate and fix code references in markdown documentation
 *
 * This is the main entry point for programmatic usage.
 * For CLI usage, use the `docs-coderef` command.
 *
 * @example
 * ```typescript
 * import { validateCodeRef, extractCodeRefs, loadConfig } from 'docs-coderef';
 *
 * const config = loadConfig();
 * const refs = extractCodeRefs(markdownContent, 'docs/README.md');
 * const errors = validateCodeRef(refs[0], config);
 * ```
 */

// Core validation functions
export {
  findMarkdownFiles,
  extractCodeRefs,
  validateCodeRef,
  validateCodeContent,
  validateSymbolRef,
} from '@/core/validate';

// Configuration
export {
  loadConfig,
  loadFixConfig,
  resolveProjectPath,
  getDocsPath,
  getIgnoreFilePath,
  type CodeRefConfig,
  type CodeRefFixConfig,
  type PartialCodeRefConfig,
  type PartialCodeRefFixConfig,
  type ReferenceCheckConfig,
  type ReferenceExclusion,
  type ReferenceKindConfig,
  type SymbolKindConfig,
  type QuoteKindConfig,
  type AnchorKindConfig,
  type SectionKindConfig,
} from '@/config';

// Reference check (existence of what references point to)
export {
  checkReferences,
  DEFAULT_TARGETS,
  PRESET_NAMES,
  BUILTIN_RESOLVERS,
  collectHclDeclarations,
  collectYamlDeclarations,
  type CheckReferencesOptions,
  type ExcludedFinding,
  type Finding,
  type FindingCode,
  type PathResolution,
  type RefCheckResult,
  type Reference,
  type ReferenceKind,
  type SourceFile,
  type SymbolLookup,
  type SymbolResolver,
} from '@/refcheck';

// Types
export type {
  CodeRef,
  CodeRefError,
  SymbolMatch,
  FixAction,
  FixOptions,
  FixResult,
  ExpandedMatch,
  GitExecOptions,
} from '@/utils/types';

// Utility functions
export {
  isTypeScriptOrJavaScript,
  findSymbolInAST,
  parseSymbolPath,
  selectBestSymbolMatch,
  findDeclarationsByName,
  collectTypeScriptDeclarations,
} from '@/utils/ast-symbol-search';

export {
  lookupDeclaration,
  type DeclarationEntry,
  type DeclarationLookup,
} from '@/utils/declaration-lookup';

export {
  compareCodeContent,
  extractLinesFromFile,
  searchCodeInFile,
} from '@/utils/code-comparison';

export { isIgnored, loadDocsignorePatterns } from '@/utils/ignore-pattern';
