import { codes, run } from './test-helpers';

const PRESET = { presets: ['ja-doc-pointer'] };

const DESIGN = [
  '# 設計',
  '',
  '## 3. 境界',
  '',
  '### 3.2 取得の経路',
  '',
  '**通行証は `Basic` で届く（`Bearer` ではない）。**',
  '',
  '<a id="c-timeout"></a>',
  '**処理は 10 分で打ち切る。**',
  '',
  '## 10. 付録',
].join('\n');

describe('quote references (code/docs → docs)', () => {
  it('passes when the quoted text is in the document', () => {
    const result = run(
      {
        'docs/design.md': DESIGN,
        'src/a.ts': '// `docs/design.md` の「通行証は `Basic` で届く」。\n',
      },
      PRESET
    );
    expect(result.references).toEqual([
      expect.objectContaining({
        kind: 'quote',
        from: 'src/a.ts',
        line: 1,
        target: { doc: 'docs/design.md', quote: '通行証は `Basic` で届く' },
      }),
    ]);
    expect(result.findings).toEqual([]);
  });

  it('positive control: fails when one character of the document changes', () => {
    const result = run(
      {
        'docs/design.md': DESIGN.replace('通行証は', '通行券は'),
        'src/a.ts': '// `docs/design.md` の「通行証は `Basic` で届く」。\n',
      },
      PRESET
    );
    expect(codes(result)).toEqual(['QUOTE_NOT_FOUND src/a.ts:1']);
  });

  it('reports a missing document', () => {
    const result = run({ 'src/a.ts': '// `docs/gone.md` の「何か」\n' }, PRESET);
    expect(codes(result)).toEqual(['DOC_NOT_FOUND src/a.ts:1']);
  });

  it.each([
    ['section number before の', '// `docs/design.md` §3.2 の「通行証は」'],
    ['section number after の', '// `docs/design.md` の §3.2 の「通行証は」'],
    ['markdown link', '// [設計](docs/design.md) の「通行証は」'],
    ['short variant of の', '// `docs/design.md` の表の「通行証は」'],
  ])('reads the %s form', (_label, line) => {
    const result = run({ 'docs/design.md': DESIGN, 'src/a.ts': `${line}\n` }, PRESET);
    // A line with a path and `§N` is also a section reference; count the quote ones.
    expect(result.references.filter((r) => r.kind === 'quote')).toHaveLength(1);
    expect(result.findings).toEqual([]);
  });

  it('does not read a quote when other words stand between the path and the quote', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'src/a.ts': '// `docs/design.md` が言う「幻の文」\n' },
      PRESET
    );
    expect(result.references).toEqual([]);
  });

  it('reads relative links only from inside the docs directory', () => {
    const inside = run(
      { 'docs/design.md': DESIGN, 'docs/other.md': '[設計](design.md) の「幻の文」\n' },
      PRESET
    );
    expect(codes(inside)).toEqual(['QUOTE_NOT_FOUND docs/other.md:1']);

    const outside = run(
      { 'docs/design.md': DESIGN, 'README.md': '[設計](design.md) の「幻の文」\n' },
      PRESET
    );
    expect(outside.references).toEqual([]);
  });

  it('reads only the first quote per path on a line', () => {
    const result = run(
      {
        'docs/design.md': DESIGN,
        'src/a.ts': '// `docs/design.md` の「通行証は」と「幻の文」\n',
      },
      PRESET
    );
    expect(result.references).toHaveLength(1);
    expect(result.findings).toEqual([]);
  });

  it('handles nested quotes', () => {
    const doc = '絞るのは「常に載るもの」だけ\n';
    const result = run(
      { 'docs/g.md': doc, 'src/a.ts': '// `docs/g.md` の「絞るのは「常に載るもの」」\n' },
      PRESET
    );
    expect(result.references[0].target.quote).toBe('絞るのは「常に載るもの」');
    expect(result.findings).toEqual([]);
  });

  describe('supply: a line read as a reference does not supply its own text', () => {
    it('fails when the only line with the text is a reference to the same text', () => {
      const doc = '[自分](self.md) の「幻の文」\n';
      const result = run({ 'docs/self.md': doc }, PRESET);
      expect(codes(result)).toEqual(['QUOTE_NOT_FOUND docs/self.md:1']);
    });

    it('fails when two references support each other', () => {
      const doc = '[自分](self.md) の「幻の文」\n[自分](self.md) の「幻の文」\n';
      const result = run({ 'docs/self.md': doc }, PRESET);
      expect(result.findings).toHaveLength(2);
    });

    it('does not count a line that quotes the text after a bare section number', () => {
      const doc = '§3 の「幻の文」\n';
      const result = run(
        { 'docs/self.md': doc, 'src/a.ts': '// `docs/self.md` の「幻の文」\n' },
        PRESET
      );
      expect(codes(result)).toEqual(['QUOTE_NOT_FOUND src/a.ts:1']);
    });

    it('passes when another line holds the text', () => {
      const doc = '[自分](self.md) の「本文」\n\n本文はここ。\n';
      const result = run({ 'docs/self.md': doc }, PRESET);
      expect(result.findings).toEqual([]);
    });
  });

  it('keeps the blind spot: quotes inside fenced code are read', () => {
    const doc = '```ts\n// `docs/design.md` の「幻の文」\n```\n';
    const result = run({ 'docs/design.md': DESIGN, 'docs/x.md': doc }, PRESET);
    expect(codes(result)).toEqual(['QUOTE_NOT_FOUND docs/x.md:2']);
  });
});

describe('quote references in a docs directory with subdirectories', () => {
  const quoteTargets = (result: ReturnType<typeof run>) =>
    result.references.filter((r) => r.kind === 'quote').map((r) => r.target.doc);

  it.each([
    ['a sibling (A-1)', 'docs/sandbox/a.md', 'b.md', 'docs/sandbox/b.md'],
    ['a sibling with ./ (A-1)', 'docs/sandbox/a.md', './b.md', 'docs/sandbox/b.md'],
    ['the parent directory (A-2)', 'docs/sandbox/a.md', '../glossary.md', 'docs/glossary.md'],
    ['a cousin (A-2)', 'docs/sandbox/a.md', '../reference/c.md', 'docs/reference/c.md'],
    ['a subdirectory (A-3)', 'docs/README.md', 'sandbox/a.md', 'docs/sandbox/a.md'],
    ['a flat sibling', 'docs/README.md', 'b.md', 'docs/b.md'],
  ])('resolves a link to %s from the directory of the source', (_label, from, link, doc) => {
    const result = run({ [from]: `[x](${link}) の「本文」\n`, [doc]: '本文はここ。\n' }, PRESET);
    expect(quoteTargets(result)).toEqual([doc]);
    expect(result.findings).toEqual([]);
  });

  it('positive control: fails when the quoted text is not in the resolved document', () => {
    const result = run(
      {
        'docs/sandbox/a.md': '[x](../glossary.md) の「本文」\n',
        'docs/glossary.md': '別の文。\n',
        // Same text in the wrongly resolved place must not make it pass.
        'docs/sandbox/glossary.md': '本文はここ。\n',
      },
      PRESET
    );
    expect(codes(result)).toEqual(['QUOTE_NOT_FOUND docs/sandbox/a.md:1']);
  });

  it('reports a missing document through a subdirectory (A-4)', () => {
    const result = run(
      { 'docs/sandbox/a.md': '[x](missing.md) の「本文」\n', 'docs/missing.md': '本文\n' },
      PRESET
    );
    expect(codes(result)).toEqual(['DOC_NOT_FOUND docs/sandbox/a.md:1']);
    expect(result.findings[0].message).toContain('docs/sandbox/missing.md');
  });

  it('does not read a link that leaves the project root (A-6)', () => {
    const result = run({ 'docs/a.md': '[x](../../x.md) の「本文」\n' }, PRESET);
    expect(result.references).toEqual([]);
    expect(result.findings).toEqual([]);
  });

  it('reads a link out of the docs directory that stays inside the root', () => {
    const result = run(
      { 'docs/a.md': '[x](../NOTES.md) の「本文」\n', 'NOTES.md': '本文はここ。\n' },
      PRESET
    );
    expect(quoteTargets(result)).toEqual(['NOTES.md']);
    expect(result.findings).toEqual([]);
  });

  it('reads document paths with subdirectories from code', () => {
    const result = run(
      {
        'docs/sandbox/a.md': '## 3. 境界\n\n本文はここ。\n',
        'src/a.ts': '// `docs/sandbox/a.md` の「本文」\n// `docs/sandbox/a.md` §4\n',
      },
      PRESET
    );
    expect(quoteTargets(result)).toEqual(['docs/sandbox/a.md']);
    expect(codes(result)).toEqual(['SECTION_NOT_FOUND src/a.ts:2']);
  });

  it('reads a link starting with / from the docs directory, not from the source directory', () => {
    const result = run(
      {
        'docs/sandbox/a.md': '[x](/x.md) の「本文」\n',
        'docs/x.md': '本文はここ。\n',
        'docs/sandbox/x.md': '本文はここ。\n',
      },
      PRESET
    );
    expect(quoteTargets(result)).toEqual(['docs/x.md']);
    expect(result.findings).toEqual([]);
  });

  it('does not let a written path with .. be supplied by a reference line in the target', () => {
    const result = run(
      {
        'src/a.ts': '// `docs/sandbox/../b.md` の「本文」\n',
        'docs/b.md': '`docs/b.md` の「本文」\n',
      },
      PRESET
    );
    // docs/b.md:1 is itself a reference with no line to supply it.
    expect(codes(result)).toEqual(['QUOTE_NOT_FOUND docs/b.md:1', 'QUOTE_NOT_FOUND src/a.ts:1']);
  });

  it('reads a link starting with ./ and the docs directory from the project root', () => {
    const result = run(
      {
        'docs/sandbox/a.md': '[x](./docs/x.md) の「本文」\n',
        'docs/x.md': '本文はここ。\n',
      },
      PRESET
    );
    expect(quoteTargets(result)).toEqual(['docs/x.md']);
    expect(result.findings).toEqual([]);
  });

  it('reads a link whose path contains the docs directory name as the relative link', () => {
    const result = run(
      {
        'docs/README.md': '[x](api-docs/a.md) の「本文」\n',
        'docs/api-docs/a.md': '本文はここ。\n',
        'docs/a.md': '別の文。\n',
      },
      PRESET
    );
    expect(quoteTargets(result)).toEqual(['docs/api-docs/a.md']);
    expect(result.findings).toEqual([]);
  });

  it('positive control: a link containing the docs directory name is not checked against docs/a.md', () => {
    const result = run(
      {
        'docs/README.md': '[x](api-docs/a.md) の「本文」\n',
        'docs/api-docs/a.md': '別の文。\n',
        // Same text in the document the inner `docs/a.md` would point to must not make it pass.
        'docs/a.md': '本文はここ。\n',
      },
      PRESET
    );
    expect(codes(result)).toEqual(['QUOTE_NOT_FOUND docs/README.md:1']);
  });

  it('keeps the results on a flat docs directory (A-5)', () => {
    const result = run(
      {
        'docs/design.md': DESIGN,
        'docs/other.md': [
          '[設計](design.md) の「通行証は」',
          '[設計](./design.md) の「処理は 10 分で打ち切る」',
          '[設計](/design.md) の「幻の文」',
          '[無い](gone.md) の「何か」',
          '`docs/design.md` §3.2 の「通行証は」',
          '`docs/design.md` の「幻の文」',
          '[設計](docs/design.md) の「通行証は」',
          '[設計](/docs/design.md) の「通行証は」',
          '[設計](./docs/design.md) の「通行証は」',
          '[設計](/./docs/design.md) の「通行証は」',
          '[設計](././docs/design.md) の「通行証は」',
        ].join('\n'),
        'src/a.ts': '// `docs/design.md` の「通行証は」\n// `docs/gone.md` §1\n',
        'README.md': '[設計](design.md) の「幻の文」\n',
      },
      PRESET
    );
    expect(result.references.map((r) => `${r.kind} ${r.from}:${r.line} ${r.target.doc}`)).toEqual([
      'quote docs/other.md:1 docs/design.md',
      'quote docs/other.md:2 docs/design.md',
      'quote docs/other.md:3 docs/design.md',
      'quote docs/other.md:4 docs/gone.md',
      'quote docs/other.md:5 docs/design.md',
      'quote docs/other.md:6 docs/design.md',
      'quote docs/other.md:7 docs/design.md',
      'quote docs/other.md:8 docs/design.md',
      'quote docs/other.md:9 docs/design.md',
      'quote docs/other.md:10 docs/design.md',
      'quote docs/other.md:11 docs/design.md',
      'quote src/a.ts:1 docs/design.md',
      'section src/a.ts:2 docs/gone.md',
    ]);
    expect(codes(result)).toEqual([
      'QUOTE_NOT_FOUND docs/other.md:3',
      'DOC_NOT_FOUND docs/other.md:4',
      'QUOTE_NOT_FOUND docs/other.md:6',
      'DOC_NOT_FOUND src/a.ts:2',
    ]);
  });
});

describe('anchor references (@ref)', () => {
  const src = '// 根拠は @ref:c-timeout。\n';

  it('passes when the anchor exists', () => {
    const result = run({ 'docs/design.md': DESIGN, 'src/a.ts': src }, PRESET);
    expect(result.references).toEqual([
      expect.objectContaining({ kind: 'anchor', from: 'src/a.ts', target: { id: 'c-timeout' } }),
    ]);
    expect(result.findings).toEqual([]);
  });

  it('positive control: fails when the anchor is removed', () => {
    const result = run(
      { 'docs/design.md': DESIGN.replace('<a id="c-timeout"></a>', ''), 'src/a.ts': src },
      PRESET
    );
    expect(codes(result)).toEqual(['ANCHOR_NOT_FOUND src/a.ts:1']);
  });

  it('does not fail when the anchored sentence is reworded', () => {
    const result = run(
      { 'docs/design.md': DESIGN.replace('10 分で打ち切る', '別の言い方'), 'src/a.ts': src },
      PRESET
    );
    expect(result.findings).toEqual([]);
  });

  it('positive control: reports an ID placed twice, even when nobody refers to it', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'docs/other.md': '<a id="c-timeout"></a>\n' },
      PRESET
    );
    expect(result.findings).toEqual([
      expect.objectContaining({
        code: 'ANCHOR_DUPLICATE',
        id: 'c-timeout',
        locations: [
          { path: 'docs/design.md', line: 9 },
          { path: 'docs/other.md', line: 1 },
        ],
      }),
    ]);
  });

  it('does not count anchors outside markdown files', () => {
    const result = run({ 'src/b.ts': '// <a id="c-timeout"></a>\n', 'src/a.ts': src }, PRESET);
    expect(codes(result)).toEqual(['ANCHOR_NOT_FOUND src/a.ts:1']);
  });

  it('a reference line never supplies its own anchor', () => {
    const result = run({ 'docs/x.md': '// @ref:c-sample\n' }, PRESET);
    expect(codes(result)).toEqual(['ANCHOR_NOT_FOUND docs/x.md:1']);
  });
});

describe('section references (path + §N)', () => {
  it('passes when the section exists', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'infra/main.tf': '# docs/design.md §3.2 を参照\n' },
      PRESET
    );
    expect(result.references).toEqual([
      expect.objectContaining({
        kind: 'section',
        from: 'infra/main.tf',
        target: { doc: 'docs/design.md', section: '3.2' },
      }),
    ]);
    expect(result.findings).toEqual([]);
  });

  it('positive control: fails when the section is removed', () => {
    const result = run(
      {
        'docs/design.md': DESIGN.replace('### 3.2 取得の経路', '### 取得の経路'),
        'infra/main.tf': '# docs/design.md §3.2 を参照\n',
      },
      PRESET
    );
    expect(codes(result)).toEqual(['SECTION_NOT_FOUND infra/main.tf:1']);
  });

  it('compares numbers exactly (no prefix match)', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'src/a.ts': '// `docs/design.md` §1\n' },
      PRESET
    );
    expect(codes(result)).toEqual(['SECTION_NOT_FOUND src/a.ts:1']);
  });

  it('checks only the section part of an item number', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'src/a.ts': '// `docs/design.md` §3-9\n' },
      PRESET
    );
    expect(result.findings).toEqual([]);
  });

  it('does not read sources inside the docs directory', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'docs/x.md': '[設計](design.md) と docs/design.md §99\n' },
      PRESET
    );
    expect(result.references.filter((r) => r.kind === 'section')).toEqual([]);
  });

  it('does not read section numbers inside inline code', () => {
    const result = run(
      { 'docs/design.md': DESIGN, 'src/a.ts': '// `docs/design.md` の書き方（`§99`）\n' },
      PRESET
    );
    expect(result.references).toEqual([]);
  });

  it('binds a section number to the nearest path before it, else the first path', () => {
    const result = run(
      {
        'docs/design.md': DESIGN,
        'docs/other.md': '## 7. 別\n',
        'src/a.ts': '// §7 は docs/other.md、docs/design.md §3\n',
      },
      PRESET
    );
    expect(result.references.map((r) => `${r.target.doc} §${r.target.section}`)).toEqual([
      'docs/other.md §7',
      'docs/design.md §3',
    ]);
    expect(result.findings).toEqual([]);
  });

  it('reports a missing document', () => {
    const result = run({ 'src/a.ts': '// docs/gone.md §1\n' }, PRESET);
    expect(codes(result)).toEqual(['DOC_NOT_FOUND src/a.ts:1']);
  });
});
