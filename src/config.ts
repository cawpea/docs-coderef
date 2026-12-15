/**
 * Configuration system for docs-coderef
 *
 * Supports loading configuration from:
 * - .docs-coderefrc.json file
 * - package.json "docs-coderef" field
 * - Environment variables (DOCS_CODEREF_*)
 * - Programmatic options
 */

import * as fs from 'fs';
import * as path from 'path';

/**
 * Exclusion of a single failing reference from the reference check (`docs-coderef check`).
 *
 * Use it for references that name something on purpose although it no longer exists
 * (for example, a document that records a removal). Every exclusion needs a `reason`,
 * and every reference it removes is still listed in the output.
 */
export interface ReferenceExclusion {
  /** Resolved path of the referenced file (glob allowed). Used together with `symbol`. */
  target?: string;
  /** Symbol name as written in the reference. Used together with `target`. */
  symbol?: string;
  /** ID of a named reference (`@ref:<id>`). */
  ref?: string;
  /** Limit the exclusion to references written in these source files (glob). */
  from?: string;
  /** Why this reference is excluded. Required. */
  reason: string;
}

/**
 * Reference written as `path` + `symbol` (docs → code). Matched with a regular expression
 * that has the named groups `path` and `symbol`.
 */
export interface SymbolKindConfig {
  kind: 'symbol';
  pattern: string;
  flags?: string;
  /** Source files (glob) this kind applies to. Default: all sources. */
  include?: string[];
  /** Ignore matches inside fenced code blocks (default: true). */
  skipFencedCode?: boolean;
}

/**
 * Reference written as a document path followed by a quoted sentence (code/docs → docs).
 */
export interface QuoteKindConfig {
  kind: 'quote';
  /** Document path. Default: `<docsDir>/<file>.md`, subdirectories allowed. */
  docPathPattern?: string;
  /**
   * Relative link read only from sources inside docsDir. Group 1 is the path, resolved from
   * the directory of the file it is written in (`./` and `../` allowed; a leading `/` means
   * docsDir). Links that leave the project root are not read.
   */
  relativeLinkPattern?: string;
  /** What may appear between the path and the opening quote. */
  gapPattern?: string;
  quoteOpen?: string;
  quoteClose?: string;
  /** Mark of a section number (used to detect quotes that only point by section). */
  sectionMark?: string;
  include?: string[];
}

/**
 * Named reference (`@ref:<id>`) and its anchor (`<a id="<id>"></a>`).
 */
export interface AnchorKindConfig {
  kind: 'anchor';
  /** Group 1 is the ID. */
  anchorPattern?: string;
  /** Group 1 is the ID. */
  refPattern?: string;
  /** File extensions that may hold anchors. Default: [".md"]. */
  anchorExtensions?: string[];
  include?: string[];
}

/**
 * Reference written as a document path and a section number on the same line.
 */
export interface SectionKindConfig {
  kind: 'section';
  docPathPattern?: string;
  /** Group 1 is the section number. */
  sectionPattern?: string;
  /** Group 1 is the heading number. */
  headingPattern?: string;
  /** Read only sources outside docsDir (default: true). */
  outsideDocsDirOnly?: boolean;
  include?: string[];
}

export type ReferenceKindConfig =
  | SymbolKindConfig
  | QuoteKindConfig
  | AnchorKindConfig
  | SectionKindConfig;

/**
 * Configuration of the reference check (`docs-coderef check`)
 */
export interface ReferenceCheckConfig {
  /** Files (glob) whose references are checked. */
  sources?: string[];
  /** Files (glob) that symbol references may resolve to. */
  targets?: string[];
  /** Built-in sets of reference kinds, e.g. "ja-doc-pointer", "ja-code-symbol". */
  presets?: string[];
  /** Additional reference kinds. */
  kinds?: ReferenceKindConfig[];
  /** Failing references to exclude (each needs a reason). */
  exclusions?: ReferenceExclusion[];
}

/**
 * Base configuration for CODE_REF validation
 */
export interface CodeRefConfig {
  /**
   * Project root directory (default: process.cwd())
   */
  projectRoot: string;

  /**
   * Documentation directory relative to projectRoot (default: "docs")
   */
  docsDir: string;

  /**
   * Path to ignore file relative to projectRoot
   */
  ignoreFile?: string;

  /**
   * Additional ignore patterns (globs)
   */
  ignorePatterns?: string[];

  /**
   * Enable verbose logging
   */
  verbose?: boolean;

  /**
   * Specific files or directories to validate (relative to docsDir)
   */
  targets?: string[];

  /**
   * Reference check configuration (`docs-coderef check`)
   */
  references?: ReferenceCheckConfig;
}

/**
 * Configuration for CODE_REF fix command
 */
export interface CodeRefFixConfig extends CodeRefConfig {
  /**
   * Dry-run mode: show what would be fixed without modifying files
   */
  dryRun?: boolean;

  /**
   * Auto-fix mode: apply fixes without prompting
   */
  auto?: boolean;

  /**
   * Create backup before fixing (default: true)
   */
  backup?: boolean;
}

/**
 * Partial configuration that can be provided by users
 */
export type PartialCodeRefConfig = Partial<CodeRefConfig>;
export type PartialCodeRefFixConfig = Partial<CodeRefFixConfig>;

/**
 * Get default configuration values
 * Note: Function to ensure process.cwd() is evaluated at call time
 */
function getDefaultConfig(): CodeRefConfig {
  return {
    projectRoot: process.cwd(),
    docsDir: 'docs',
    verbose: false,
  };
}

/**
 * Load configuration from .docs-coderefrc.json file
 */
function loadConfigFile(projectRoot: string): PartialCodeRefConfig | null {
  const configPath = path.join(projectRoot, '.docs-coderefrc.json');

  if (!fs.existsSync(configPath)) {
    return null;
  }

  try {
    const content = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    throw new Error(
      `Failed to load .docs-coderefrc.json: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Load configuration from package.json "docs-coderef" field
 */
function loadPackageJsonConfig(projectRoot: string): PartialCodeRefConfig | null {
  const packageJsonPath = path.join(projectRoot, 'package.json');

  if (!fs.existsSync(packageJsonPath)) {
    return null;
  }

  try {
    const content = fs.readFileSync(packageJsonPath, 'utf-8');
    const packageJson = JSON.parse(content);
    return packageJson['docs-coderef'] || null;
  } catch (_error) {
    // Silently ignore package.json parsing errors
    return null;
  }
}

/**
 * Load configuration from environment variables
 */
function loadEnvConfig(): PartialCodeRefConfig {
  const config: PartialCodeRefConfig = {};

  if (process.env.DOCS_CODEREF_PROJECT_ROOT) {
    config.projectRoot = process.env.DOCS_CODEREF_PROJECT_ROOT;
  }

  if (process.env.DOCS_CODEREF_DOCS_DIR) {
    config.docsDir = process.env.DOCS_CODEREF_DOCS_DIR;
  }

  if (process.env.DOCS_CODEREF_IGNORE_FILE) {
    config.ignoreFile = process.env.DOCS_CODEREF_IGNORE_FILE;
  }

  if (process.env.DOCS_CODEREF_VERBOSE) {
    config.verbose = process.env.DOCS_CODEREF_VERBOSE === 'true';
  }

  return config;
}

/**
 * Merge configuration objects with proper precedence
 *
 * Precedence (highest to lowest):
 * 1. Programmatic options
 * 2. Environment variables
 * 3. .docs-coderefrc.json
 * 4. package.json "docs-coderef" field
 * 5. Default values
 */
function mergeConfigs(
  defaultConfig: CodeRefConfig,
  ...configs: (PartialCodeRefConfig | null)[]
): CodeRefConfig {
  const merged: Partial<CodeRefConfig> = {};

  for (const config of configs) {
    if (config) {
      Object.assign(merged, config);
    }
  }

  // `references` is merged one level deeper so that a partial programmatic value
  // does not drop the rest of the file configuration. Arrays are replaced, not concatenated.
  let references: ReferenceCheckConfig | undefined;
  for (const config of configs) {
    if (config?.references) {
      references = { ...references, ...config.references };
    }
  }

  return {
    ...defaultConfig,
    ...merged,
    ...(references ? { references } : {}),
  };
}

/**
 * Validate configuration values
 */
function validateConfig(config: CodeRefConfig): void {
  // Ensure projectRoot is an absolute path
  if (!path.isAbsolute(config.projectRoot)) {
    config.projectRoot = path.resolve(config.projectRoot);
  }

  // Validate projectRoot exists
  if (!fs.existsSync(config.projectRoot)) {
    throw new Error(`Project root does not exist: ${config.projectRoot}`);
  }

  // Validate docsDir (it's okay if it doesn't exist yet)
  if (!config.docsDir || config.docsDir.trim() === '') {
    throw new Error('docsDir cannot be empty');
  }

  // Ensure docsDir is not absolute
  if (path.isAbsolute(config.docsDir)) {
    throw new Error('docsDir must be a relative path');
  }

  if (config.references) {
    validateReferenceConfig(config.references);
  }
}

const KNOWN_KINDS = new Set(['symbol', 'quote', 'anchor', 'section']);

function assertRegExp(source: string | undefined, flags: string | undefined, where: string): void {
  if (source === undefined) return;
  try {
    new RegExp(source, flags);
  } catch (error) {
    throw new Error(
      `${where} is not a valid regular expression: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Validate the reference check configuration
 */
function validateReferenceConfig(references: ReferenceCheckConfig): void {
  for (const [index, exclusion] of (references.exclusions ?? []).entries()) {
    const where = `references.exclusions[${index}]`;
    if (typeof exclusion.reason !== 'string' || exclusion.reason.trim() === '') {
      throw new Error(`${where}: "reason" is required`);
    }
    const bySymbol = exclusion.target !== undefined && exclusion.symbol !== undefined;
    const byRef = exclusion.ref !== undefined;
    if (bySymbol === byRef) {
      throw new Error(`${where}: specify either "target" and "symbol", or "ref"`);
    }
  }

  for (const [index, kind] of (references.kinds ?? []).entries()) {
    const where = `references.kinds[${index}]`;
    if (!KNOWN_KINDS.has(kind.kind)) {
      throw new Error(`${where}: unknown kind "${String(kind.kind)}"`);
    }
    if (kind.kind === 'symbol') {
      if (typeof kind.pattern !== 'string' || kind.pattern === '') {
        throw new Error(`${where}: "pattern" is required for the symbol kind`);
      }
      assertRegExp(kind.pattern, kind.flags, `${where}.pattern`);
      if (!kind.pattern.includes('(?<path>') || !kind.pattern.includes('(?<symbol>')) {
        throw new Error(`${where}.pattern must have the named groups "path" and "symbol"`);
      }
    } else if (kind.kind === 'quote') {
      assertRegExp(kind.docPathPattern, undefined, `${where}.docPathPattern`);
      assertRegExp(kind.relativeLinkPattern, undefined, `${where}.relativeLinkPattern`);
      assertRegExp(kind.gapPattern, undefined, `${where}.gapPattern`);
    } else if (kind.kind === 'anchor') {
      assertRegExp(kind.anchorPattern, undefined, `${where}.anchorPattern`);
      assertRegExp(kind.refPattern, undefined, `${where}.refPattern`);
    } else {
      assertRegExp(kind.docPathPattern, undefined, `${where}.docPathPattern`);
      assertRegExp(kind.sectionPattern, undefined, `${where}.sectionPattern`);
      assertRegExp(kind.headingPattern, undefined, `${where}.headingPattern`);
    }
  }
}

/**
 * Load and merge configuration from all sources
 *
 * @param options - Programmatic configuration options
 * @returns Complete configuration object
 */
export function loadConfig(options: PartialCodeRefConfig = {}): CodeRefConfig {
  // Get default configuration (evaluated at call time)
  const defaultConfig = getDefaultConfig();

  // Determine projectRoot first (needed for loading config files)
  const projectRoot = options.projectRoot || process.env.DOCS_CODEREF_PROJECT_ROOT || process.cwd();

  // Load from all sources
  const packageJsonConfig = loadPackageJsonConfig(projectRoot);
  const fileConfig = loadConfigFile(projectRoot);
  const envConfig = loadEnvConfig();

  // Merge with proper precedence
  const config = mergeConfigs(defaultConfig, packageJsonConfig, fileConfig, envConfig, options);

  // Validate final configuration
  validateConfig(config);

  return config;
}

/**
 * Load configuration for fix command
 *
 * @param options - Programmatic configuration options for fix
 * @returns Complete fix configuration object
 */
export function loadFixConfig(options: PartialCodeRefFixConfig = {}): CodeRefFixConfig {
  const baseConfig = loadConfig(options);

  // Fix-specific defaults
  const fixDefaults = {
    dryRun: false,
    auto: false,
    backup: true,
  };

  return {
    ...baseConfig,
    ...fixDefaults,
    ...options,
  };
}

/**
 * Resolve a path relative to projectRoot
 *
 * @param config - Configuration object
 * @param relativePath - Path relative to projectRoot
 * @returns Absolute path
 */
export function resolveProjectPath(config: CodeRefConfig, relativePath: string): string {
  return path.join(config.projectRoot, relativePath);
}

/**
 * Get absolute path to docs directory
 *
 * @param config - Configuration object
 * @returns Absolute path to docs directory
 */
export function getDocsPath(config: CodeRefConfig): string {
  return resolveProjectPath(config, config.docsDir);
}

/**
 * Get absolute path to ignore file (if configured)
 *
 * @param config - Configuration object
 * @returns Absolute path to ignore file, or null if not configured
 */
export function getIgnoreFilePath(config: CodeRefConfig): string | null {
  if (!config.ignoreFile) {
    return null;
  }
  return resolveProjectPath(config, config.ignoreFile);
}
