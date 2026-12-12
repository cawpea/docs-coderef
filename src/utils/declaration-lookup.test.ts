import { lookupDeclaration, type DeclarationEntry } from '@/utils/declaration-lookup';

const entries: DeclarationEntry[] = [
  { path: ['run'], line: 1 },
  { path: ['outer', 'run'], line: 5 },
  { path: ['A', 'm'], line: 10 },
  { path: ['B', 'm'], line: 20 },
  { path: ['cfg', 'm'], line: 30, weak: true },
  { path: ['cfg', 'only'], line: 31, weak: true },
  { path: ['f'], line: 40 },
  { path: ['f'], line: 41 },
  { path: ['x', 'size'], line: 50, weak: true },
  { path: ['y', 'size'], line: 60, weak: true },
];

describe('lookupDeclaration', () => {
  it('prefers a top-level declaration over nested ones', () => {
    expect(lookupDeclaration(entries, ['run'])).toEqual({ status: 'found', lines: [1] });
  });

  it('resolves a qualified name', () => {
    expect(lookupDeclaration(entries, ['A', 'm'])).toEqual({ status: 'found', lines: [10] });
  });

  it('prefers declarations over weak entries, then reports ambiguity', () => {
    expect(lookupDeclaration(entries, ['m'])).toEqual({ status: 'ambiguous', lines: [10, 20] });
  });

  it('falls back to weak entries when nothing else matches', () => {
    expect(lookupDeclaration(entries, ['only'])).toEqual({ status: 'found', lines: [31] });
  });

  it('finds a weak entry repeated in several places (no declaration to choose)', () => {
    expect(lookupDeclaration(entries, ['size'])).toEqual({ status: 'found', lines: [50, 60] });
  });

  it('treats entries with the same path as one symbol', () => {
    expect(lookupDeclaration(entries, ['f'])).toEqual({ status: 'found', lines: [40, 41] });
  });

  it('reports missing names and empty parts', () => {
    expect(lookupDeclaration(entries, ['nope']).status).toBe('missing');
    expect(lookupDeclaration(entries, []).status).toBe('missing');
    expect(lookupDeclaration(entries, ['A', '']).status).toBe('missing');
  });
});
