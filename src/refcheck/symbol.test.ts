import { codes, run } from './test-helpers';

const PRESET = { presets: ['ja-code-symbol'] };

const CODE = [
  'export function buildCommand(): string {',
  '  const planRoot = "/";',
  '  return planRoot;',
  '}',
  'export interface Options { verbose: boolean }',
  'export type Mode = "a" | "b";',
  'export enum Level { Low, High }',
  'export class Runner {',
  '  start(): void {}',
  '}',
  'export const LIMITS = { maxItems: 10 };',
].join('\n');

describe('symbol references (docs → code)', () => {
  it('passes when the symbol is declared in the file', () => {
    const result = run(
      {
        'docs/a.md': '`src/run.ts` の `buildCommand` を呼ぶ。\n',
        'src/run.ts': CODE,
      },
      PRESET
    );
    expect(result.references).toHaveLength(1);
    expect(result.references[0]).toMatchObject({
      kind: 'symbol',
      from: 'docs/a.md',
      line: 1,
      column: 1,
      target: { path: 'src/run.ts', symbol: 'buildCommand' },
      resolvedPath: 'src/run.ts',
      resolvedVia: 'exact',
    });
    expect(result.findings).toEqual([]);
  });

  it('positive control: fails when the symbol is renamed', () => {
    const result = run(
      {
        'docs/a.md': '`src/run.ts` の `buildCommand` を呼ぶ。\n',
        'src/run.ts': CODE.replace('buildCommand', 'buildCmd'),
      },
      PRESET
    );
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:1']);
  });

  it.each([
    ['interface', 'Options'],
    ['type alias', 'Mode'],
    ['enum', 'Level'],
    ['enum member', 'Level.High'],
    ['class', 'Runner'],
    ['method with #', 'Runner#start'],
    ['method with .', 'Runner.start'],
    ['local variable', 'planRoot'],
    ['object literal key', 'LIMITS.maxItems'],
  ])('resolves a %s', (_label, symbol) => {
    const result = run(
      { 'docs/a.md': `\`src/run.ts\` の \`${symbol}\`\n`, 'src/run.ts': CODE },
      PRESET
    );
    expect(result.findings).toEqual([]);
  });

  it('fails when the method is missing from the class', () => {
    const result = run(
      { 'docs/a.md': '`src/run.ts` の `Runner#stop`\n', 'src/run.ts': CODE },
      PRESET
    );
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:1']);
  });

  it('reports a name declared in two unrelated places as ambiguous', () => {
    const code = 'function a() { const x = 1; }\nfunction b() { const x = 2; }\n';
    const result = run({ 'docs/a.md': '`src/x.ts` の `x`\n', 'src/x.ts': code }, PRESET);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      code: 'SYMBOL_AMBIGUOUS',
      locations: [
        { path: 'src/x.ts', line: 1 },
        { path: 'src/x.ts', line: 2 },
      ],
    });
  });

  it('prefers a top-level declaration over local ones with the same name', () => {
    const code = 'export const x = 0;\nfunction a() { const x = 1; }\n';
    const result = run({ 'docs/a.md': '`src/x.ts` の `x`\n', 'src/x.ts': code }, PRESET);
    expect(result.findings).toEqual([]);
  });

  it('treats overloads and declaration merging as one symbol', () => {
    const code = [
      'export function f(a: string): void;',
      'export function f(a: number): void;',
      'export function f(a: unknown): void {}',
      'export interface Box { a: 1 }',
      'export interface Box { b: 2 }',
    ].join('\n');
    const result = run(
      { 'docs/a.md': '`src/x.ts` の `f`\n\n`src/x.ts` の `Box`\n', 'src/x.ts': code },
      PRESET
    );
    expect(result.findings).toEqual([]);
  });

  it('resolves a name imported into the file', () => {
    const code = "import { writeFile } from 'node:fs/promises';\nawait writeFile('a', 'b');\n";
    const result = run({ 'docs/a.md': '`src/x.ts` の `writeFile`\n', 'src/x.ts': code }, PRESET);
    expect(result.findings).toEqual([]);
  });

  it('does not count destructured keys as declarations', () => {
    const code = 'const { source: renamed } = obj;\n';
    const result = run(
      { 'docs/a.md': '`src/x.ts` の `source`\n\n`src/x.ts` の `renamed`\n', 'src/x.ts': code },
      PRESET
    );
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:1']);
  });

  it('parses JSX in .tsx files', () => {
    const code = 'export function View() { return <div />; }\n';
    const result = run({ 'docs/a.md': '`src/v.tsx` の `View`\n', 'src/v.tsx': code }, PRESET);
    expect(result.findings).toEqual([]);
  });

  it('reports a file that cannot be parsed', () => {
    const result = run(
      { 'docs/a.md': '`src/x.ts` の `x`\n', 'src/x.ts': 'export const = ;' },
      PRESET
    );
    expect(codes(result)).toEqual(['PARSE_ERROR docs/a.md:1']);
  });

  describe('short paths', () => {
    const tree = {
      'apps/a/src/sandbox.ts': 'export function run() {}\n',
      'apps/b/src/sandbox.ts': 'export function run() {}\nexport function other() {}\n',
      'apps/a/src/unique.ts': 'export const only = 1;\n',
    };

    it('resolves a file name that is unique among the targets', () => {
      const result = run({ ...tree, 'docs/a.md': '`unique.ts` の `only`\n' }, PRESET);
      expect(result.references[0]).toMatchObject({
        resolvedPath: 'apps/a/src/unique.ts',
        resolvedVia: 'suffix',
      });
      expect(result.findings).toEqual([]);
    });

    it('resolves a partial path by its suffix', () => {
      const result = run({ ...tree, 'docs/a.md': '`src/unique.ts` の `only`\n' }, PRESET);
      expect(result.references[0].resolvedVia).toBe('suffix');
      expect(result.findings).toEqual([]);
    });

    it('uses the full path written earlier in the same paragraph', () => {
      const doc = [
        '`apps/b/src/sandbox.ts` の `run` は入口で、',
        '`sandbox.ts` の `other` が続く。',
      ].join('\n');
      const result = run({ ...tree, 'docs/a.md': doc }, PRESET);
      expect(result.references[1]).toMatchObject({
        resolvedPath: 'apps/b/src/sandbox.ts',
        resolvedVia: 'paragraph',
      });
      expect(result.findings).toEqual([]);
    });

    it('does not use a full path from an earlier paragraph', () => {
      const doc = '`apps/b/src/sandbox.ts` の `run`\n\n`sandbox.ts` の `other`\n';
      const result = run({ ...tree, 'docs/a.md': doc }, PRESET);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]).toMatchObject({
        code: 'PATH_AMBIGUOUS',
        candidates: ['apps/a/src/sandbox.ts', 'apps/b/src/sandbox.ts'],
      });
    });

    it('reports a path that matches no target file', () => {
      const result = run({ ...tree, 'docs/a.md': '`gone.ts` の `x`\n' }, PRESET);
      expect(codes(result)).toEqual(['FILE_NOT_FOUND docs/a.md:1']);
    });

    it('rejects a path that leaves the project root', () => {
      const result = run({ ...tree, 'docs/a.md': '`../outside.ts` の `x`\n' }, PRESET);
      expect(codes(result)).toEqual(['PATH_TRAVERSAL docs/a.md:1']);
    });
  });

  it('rejects line-number references', () => {
    const result = run(
      { 'docs/a.md': '`src/run.ts:1-4` の `buildCommand`\n', 'src/run.ts': CODE },
      PRESET
    );
    expect(codes(result)).toEqual(['LINE_REF_NOT_ALLOWED docs/a.md:1']);
  });

  it('ignores references inside fenced code blocks but reads inline code', () => {
    const doc = ['```md', '`src/run.ts` の `missing`', '```', '`src/run.ts` の `gone`'].join('\n');
    const result = run({ 'docs/a.md': doc, 'src/run.ts': CODE }, PRESET);
    expect(codes(result)).toEqual(['SYMBOL_NOT_FOUND docs/a.md:4']);
  });

  it('reads the preset only from markdown sources', () => {
    const result = run(
      {
        'src/run.ts': `${CODE}\n// \`src/run.ts\` の \`gone\`\n`,
      },
      PRESET
    );
    expect(result.references).toEqual([]);
  });

  describe('targets', () => {
    it('does not resolve to markdown files by default', () => {
      const kinds = [
        { kind: 'symbol' as const, pattern: '`(?<path>[^`]+)` の `(?<symbol>[^`]+)`' },
      ];
      const result = run(
        { 'docs/a.md': '`docs/b.md` の `Heading`\n', 'docs/b.md': '# Heading\n' },
        { kinds }
      );
      expect(codes(result)).toEqual(['FILE_NOT_FOUND docs/a.md:1']);
    });

    it('reports a target without a resolver instead of passing it', () => {
      const kinds = [
        { kind: 'symbol' as const, pattern: '`(?<path>[^`]+)` の `(?<symbol>[^`]+)`' },
      ];
      const result = run(
        { 'docs/a.md': '`scripts/run.sh` の `main`\n', 'scripts/run.sh': 'main() { :; }\n' },
        { kinds, targets: ['scripts/**'] }
      );
      expect(codes(result)).toEqual(['NO_RESOLVER docs/a.md:1']);
    });

    it('uses a resolver registered for the extension', () => {
      const kinds = [
        { kind: 'symbol' as const, pattern: '`(?<path>[^`]+)` の `(?<symbol>[^`]+)`' },
      ];
      const result = run(
        { 'docs/a.md': '`scripts/run.sh` の `main`\n', 'scripts/run.sh': 'main() { :; }\n' },
        { kinds, targets: ['scripts/**'] },
        {
          resolvers: {
            '.sh': (content, _file, symbol) =>
              content.includes(`${symbol}()`)
                ? { status: 'found', lines: [1] }
                : { status: 'missing', lines: [] },
          },
        }
      );
      expect(result.findings).toEqual([]);
    });
  });
});
