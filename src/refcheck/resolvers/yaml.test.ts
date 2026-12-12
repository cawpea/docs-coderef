import { collectYamlDeclarations } from './yaml';
import { resolveYamlSymbol } from './index';

const WORKFLOW = `
name: test
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: checkout
        uses: actions/checkout@v4
      - name: test
        run: npm test
---
npmScopes:
  example:
    npmRegistryServer: https://registry.example.com
`;

const lookup = (symbol: string) => resolveYamlSymbol(WORKFLOW, 'ci.yml', symbol);

describe('YAML resolver', () => {
  it.each([
    ['top-level key', 'jobs'],
    ['key path', 'jobs.build.runs-on'],
    ['key inside sequence items', 'jobs.build.steps.uses'],
    ['key in the second document', 'npmScopes.example'],
    ['unqualified nested key', 'npmRegistryServer'],
    ['key written with a trailing colon', 'npmScopes:'],
  ])('finds a %s', (_label, symbol) => {
    expect(lookup(symbol).status).toBe('found');
  });

  it('positive control: a removed key is missing', () => {
    const without = WORKFLOW.replace('    runs-on: ubuntu-latest\n', '');
    expect(resolveYamlSymbol(without, 'ci.yml', 'jobs.build.runs-on').status).toBe('missing');
  });

  it('treats the same key in several sequence items as one symbol', () => {
    expect(lookup('steps.name').status).toBe('found');
  });

  it('reports an unqualified key under two parents as ambiguous', () => {
    const text = 'a:\n  port: 1\nb:\n  port: 2\n';
    expect(resolveYamlSymbol(text, 'x.yml', 'port').status).toBe('ambiguous');
  });

  it('records the line of each key', () => {
    const entry = collectYamlDeclarations(WORKFLOW).find((e) => e.path.join('.') === 'jobs.build');
    expect(WORKFLOW.split('\n')[(entry?.line ?? 0) - 1]).toBe('  build:');
  });

  it('throws on invalid YAML', () => {
    expect(() => collectYamlDeclarations('a: [1, 2\n')).toThrow();
  });
});

describe('YAML resolver edge cases', () => {
  it('skips complex keys and empty documents', () => {
    const text = '? [a, b]\n: 1\nplain: 2\n---\n';
    expect(resolveYamlSymbol(text, 'x.yml', 'plain').status).toBe('found');
  });
});
