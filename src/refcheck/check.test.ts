import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { loadConfig } from '@/config';

import { checkReferences } from './check';
import { codes, emptyProjectRoot, filesOf, run } from './test-helpers';

const PRESETS = { presets: ['ja-code-symbol', 'ja-doc-pointer'] };

describe('exclusions', () => {
  const tree = {
    'docs/history.md': '`src/a.ts` の `removedFn` は撤去した。\n',
    'docs/current.md': '`src/a.ts` の `removedFn` を呼ぶ。\n',
    'src/a.ts': 'export function kept() {}\n',
  };

  it('removes a failing reference and lists it with its reason', () => {
    const exclusion = { target: 'src/a.ts', symbol: 'removedFn', reason: '撤去の記録' };
    const result = run(tree, { ...PRESETS, exclusions: [exclusion] });
    expect(result.findings).toEqual([]);
    expect(
      result.excluded.map((e) => `${e.finding.reference?.from} ${e.exclusion.reason}`)
    ).toEqual(['docs/current.md 撤去の記録', 'docs/history.md 撤去の記録']);
    expect(result.unusedExclusions).toEqual([]);
  });

  it('limits an exclusion to the sources given in "from"', () => {
    const exclusion = {
      target: 'src/*.ts',
      symbol: 'removedFn',
      from: 'docs/history.md',
      reason: '撤去の記録',
    };
    const result = run(tree, { ...PRESETS, exclusions: [exclusion] });
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/current.md:1']);
    expect(result.excluded).toHaveLength(1);
  });

  it('matches the resolved path of a short path', () => {
    const exclusion = { target: 'src/a.ts', symbol: 'gone', reason: 'r' };
    const result = run(
      { 'docs/x.md': '`a.ts` の `gone`\n', 'src/a.ts': 'export const x = 1;\n' },
      { ...PRESETS, exclusions: [exclusion] }
    );
    expect(result.findings).toEqual([]);
    expect(result.excluded).toHaveLength(1);
  });

  it('excludes a named reference by ID', () => {
    const result = run(
      { 'src/a.ts': '// @ref:c-retired\n' },
      { ...PRESETS, exclusions: [{ ref: 'c-retired', reason: 'r' }] }
    );
    expect(result.findings).toEqual([]);
    expect(result.excluded).toHaveLength(1);
  });

  it('reports an exclusion that removed nothing, without failing', () => {
    const exclusion = { target: 'src/a.ts', symbol: 'kept', reason: 'r' };
    const result = run(
      { 'docs/x.md': '`src/a.ts` の `kept`\n', 'src/a.ts': 'export function kept() {}\n' },
      { ...PRESETS, exclusions: [exclusion] }
    );
    expect(result.findings).toEqual([]);
    expect(result.unusedExclusions).toEqual([exclusion]);
  });

  it('requires a reason', () => {
    expect(() =>
      loadConfig({
        projectRoot: emptyProjectRoot(),
        references: { exclusions: [{ target: 'a.ts', symbol: 'x' } as never] },
      })
    ).toThrow('"reason" is required');
  });

  it('requires either target and symbol, or ref', () => {
    expect(() =>
      loadConfig({
        projectRoot: emptyProjectRoot(),
        references: { exclusions: [{ target: 'a.ts', reason: 'r' }] },
      })
    ).toThrow('specify either');
  });
});

describe('configuration', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-coderef-refcheck-config-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('merges a partial programmatic "references" over the configuration file', () => {
    fs.writeFileSync(
      path.join(root, '.docs-coderefrc.json'),
      JSON.stringify({ references: { presets: ['ja-doc-pointer'], targets: ['src/**'] } })
    );
    const config = loadConfig({
      projectRoot: root,
      references: { targets: ['lib/**'] },
    });
    expect(config.references).toEqual({ presets: ['ja-doc-pointer'], targets: ['lib/**'] });
  });

  it('does not add "references" when nothing configures it', () => {
    expect(loadConfig({ projectRoot: root }).references).toBeUndefined();
  });

  it('rejects an unknown kind and invalid patterns', () => {
    expect(() =>
      loadConfig({ projectRoot: root, references: { kinds: [{ kind: 'nope' } as never] } })
    ).toThrow('unknown kind');
    expect(() =>
      loadConfig({
        projectRoot: root,
        references: { kinds: [{ kind: 'symbol', pattern: '(?<path>a)' }] },
      })
    ).toThrow('named groups');
    expect(() =>
      loadConfig({
        projectRoot: root,
        references: { kinds: [{ kind: 'quote', gapPattern: '(' }] },
      })
    ).toThrow('not a valid regular expression');
  });

  it('rejects an unknown preset', () => {
    expect(() =>
      checkReferences({
        config: { projectRoot: root, references: { presets: ['nope'] } },
        files: [],
      })
    ).toThrow('Unknown reference preset "nope"');
  });

  it('refuses to run without any reference kind (no silent pass)', () => {
    expect(() => checkReferences({ config: { projectRoot: root }, files: [] })).toThrow(
      'No reference kinds configured'
    );
  });
});

describe('reading from disk', () => {
  let root: string;

  const write = (relative: string, text: string): void => {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, text);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-coderef-refcheck-disk-'));
    write('docs/a.md', '`src/a.ts` の `run`\n\n`src/a.ts` の `gone`\n');
    write('docs/design.md', '## 1. 概要\n\n本文の文。\n');
    write('src/a.ts', 'export function run() {}\n// `docs/design.md` の「本文の文」\n');
    write('node_modules/pkg/src/a.ts', 'export function gone() {}\n');
    write('drafts/b.md', '`src/a.ts` の `alsoGone`\n');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reads markdown under docsDir by default and resolves against target files', () => {
    const result = checkReferences({
      config: { projectRoot: root, references: { presets: ['ja-code-symbol'] } },
    });
    expect(result.scanned).toEqual(['docs/a.md', 'docs/design.md']);
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:3']);
  });

  it('reads the sources given as globs, minus ignore patterns', () => {
    const result = checkReferences({
      config: {
        projectRoot: root,
        ignorePatterns: ['drafts/'],
        references: { ...PRESETS, sources: ['**/*.{md,ts}'] },
      },
    });
    expect(result.scanned).toEqual(['docs/a.md', 'docs/design.md', 'src/a.ts']);
    expect(result.references.map((r) => r.kind).sort()).toEqual(['quote', 'symbol', 'symbol']);
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:3']);
  });

  it('uses the ignore file for sources and targets', () => {
    write('.gitignore', 'src/\n');
    const result = checkReferences({
      config: {
        projectRoot: root,
        ignoreFile: '.gitignore',
        references: { presets: ['ja-code-symbol'] },
      },
    });
    expect(codes(result)).toEqual(['FILE_NOT_FOUND docs/a.md:1', 'FILE_NOT_FOUND docs/a.md:3']);
  });
});

describe('determinism', () => {
  it('returns the same result for the same input', () => {
    const map = {
      'docs/b.md': '`x.ts` の `a`\n<a id="c-1"></a>\n',
      'docs/a.md': '`x.ts` の `b`\n<a id="c-1"></a>\n',
      'src/x.ts': 'export const a = 1;\n// @ref:c-2 `docs/a.md` の「無い」 docs/a.md §9\n',
    };
    const first = run(map, PRESETS);
    const second = checkReferences({
      config: { projectRoot: emptyProjectRoot(), references: PRESETS },
      files: filesOf(map).reverse(),
    });
    expect(second).toEqual(first);
    // Sorted by location: the duplicate is located at its first anchor (docs/a.md:2).
    expect(codes(first)).toEqual([
      'SYMBOL_NOT_FOUND docs/a.md:1',
      'ANCHOR_DUPLICATE',
      'ANCHOR_NOT_FOUND src/x.ts:2',
      'QUOTE_NOT_FOUND src/x.ts:2',
      'SECTION_NOT_FOUND src/x.ts:2',
    ]);
  });
});

describe('exclusions: what they do not match', () => {
  it('does not apply a symbol exclusion to other kinds, nor a ref exclusion to symbols', () => {
    const result = run(
      {
        'docs/x.md': '`src/a.ts` の `gone`\n',
        'src/a.ts': '// @ref:c-gone\n',
      },
      {
        ...PRESETS,
        exclusions: [
          { target: 'src/a.ts', symbol: 'c-gone', reason: 'r' },
          { ref: 'gone', reason: 'r' },
        ],
      }
    );
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/x.md:1', 'ANCHOR_NOT_FOUND src/a.ts:1']);
    expect(result.unusedExclusions).toHaveLength(2);
  });

  it('matches the written path when the path does not resolve', () => {
    const result = run(
      { 'docs/x.md': '`.yarnrc.yml` の `npmScopes`\n' },
      { ...PRESETS, exclusions: [{ target: '.yarnrc.yml', symbol: 'npmScopes', reason: 'r' }] }
    );
    expect(result.findings).toEqual([]);
    expect(result.excluded[0].finding.code).toBe('FILE_NOT_FOUND');
  });

  it('does not exclude a ref outside "from", nor findings without a reference', () => {
    const result = run(
      {
        'src/a.ts': '// @ref:c-gone\n',
        'docs/a.md': '<a id="c-dup"></a>\n',
        'docs/b.md': '<a id="c-dup"></a>\n',
      },
      { ...PRESETS, exclusions: [{ ref: 'c-gone', from: 'docs/**', reason: 'r' }] }
    );
    expect(codes(result)).toEqual(['ANCHOR_DUPLICATE', 'ANCHOR_NOT_FOUND src/a.ts:1']);
  });
});

describe('custom kinds', () => {
  it('accepts flags, include globs, and reading inside fenced code', () => {
    const kinds = [
      {
        kind: 'symbol' as const,
        pattern: 'SEE (?<path>\\S+) (?<symbol>\\w+)',
        flags: 'gi',
        include: ['notes/**'],
        skipFencedCode: false,
      },
    ];
    const result = run(
      {
        'notes/a.txt': '```\nsee src/a.ts gone\n```\n',
        'docs/b.md': 'SEE src/a.ts other\n',
        'src/a.ts': 'export const x = 1;\n',
      },
      { kinds }
    );
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND notes/a.txt:2']);
  });
});
