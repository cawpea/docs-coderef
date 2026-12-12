import { BUILTIN_RESOLVERS, resolverFor, resolveTypeScriptSymbol } from './index';

describe('resolver registry', () => {
  it('picks a resolver by extension, case-insensitively', () => {
    expect(resolverFor('a/b.TS')).toBe(BUILTIN_RESOLVERS['.ts']);
    expect(resolverFor('a/b.sh')).toBeUndefined();
  });

  it('lets a custom resolver override a built-in one', () => {
    const custom = () => ({ status: 'found' as const, lines: [1] });
    expect(resolverFor('a/b.ts', { '.ts': custom })).toBe(custom);
  });

  it('keeps working after the declaration cache is full', () => {
    for (let i = 0; i < 70; i++) {
      expect(
        resolveTypeScriptSymbol(`export const v${i} = ${i};`, `f${i}.ts`, `v${i}`).status
      ).toBe('found');
    }
    expect(resolveTypeScriptSymbol('export const v0 = 0;', 'f0.ts', 'v0').status).toBe('found');
  });
});
