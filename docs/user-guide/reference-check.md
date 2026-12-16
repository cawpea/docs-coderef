# Reference Check

`docs-coderef check` verifies that **the things references point to exist**. Unlike `CODE_REF`
validation, it does not copy anything from the target into the source: no code block is
required, and nothing is fixed automatically.

It covers two directions:

- **docs → code**: a document names a symbol in a file (`` `src/run.ts` の `buildCommand` ``).
  The check fails when the file or the symbol is gone.
- **code / docs → docs**: a comment or a document points to a sentence, an anchor, or a
  section of a document. The check fails when the sentence, anchor, or section is gone.

The existing `validate` and `fix` commands are unchanged.

## Quick Start

```json
{
  "references": {
    "presets": ["ja-code-symbol", "ja-doc-pointer"],
    "sources": ["docs/**/*.md", "src/**/*.ts"],
    "targets": ["src/**/*.ts", "infra/**/*.tf", "**/*.{yml,yaml}"]
  }
}
```

```bash
npx docs-coderef check            # exits with 1 when any reference fails
npx docs-coderef check --json     # structured result
npx docs-coderef check --verbose  # also list passing references and how paths resolved
```

The command refuses to run when no reference kind is configured, so a misconfigured check
cannot pass silently.

## Reference Kinds

Four kinds are built in. Presets enable a set of them with defaults; `references.kinds` adds
kinds or replaces patterns.

| Kind      | Written as (preset defaults)                                  | Passes when                                               |
| --------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| `symbol`  | `` `src/run.ts` の `buildCommand` ``                          | the path resolves to one target file declaring the symbol |
| `quote`   | `` `docs/x.md` の「a sentence」 `` / `[x](docs/x.md) の「…」` | the quoted text appears in the document                   |
| `anchor`  | `@ref:c-foo` → `<a id="c-foo"></a>`                           | exactly one anchor with the ID exists                     |
| `section` | `` `docs/x.md` §3.2 ``                                        | the document has a heading numbered `3.2`                 |

### Presets

- **`ja-code-symbol`**: the `symbol` kind, reading `` `path` の `symbol` `` in markdown sources.
  Paths must end with an extension that has a built-in resolver.
- **`ja-doc-pointer`**: the `quote`, `anchor`, and `section` kinds with Japanese defaults
  (`の` and `「」`).

### `symbol`: docs → code

```json
{
  "kind": "symbol",
  "pattern": "see (?<path>\\S+) (?<symbol>\\w+)",
  "flags": "i",
  "include": ["docs/**/*.md"],
  "skipFencedCode": true
}
```

- `pattern` must have the named groups `path` and `symbol`.
- Matches inside fenced code blocks are ignored by default. Inline code is read, because the
  reference itself is usually written in inline code.
- A line range after the path (`src/run.ts:10-20`) fails with `LINE_REF_NOT_ALLOWED`: line
  numbers go stale.

**Short paths.** Documents often write the full path once and the file name afterwards. A
path is resolved, in order:

1. **exact** — as written, relative to the project root;
2. **paragraph** — the nearest full path written earlier in the same paragraph that ends with it;
3. **suffix** — the target files that end with it. One is resolved; two or more fail with
   `PATH_AMBIGUOUS` (listing the candidates); none fails with `FILE_NOT_FOUND`.

**Symbol resolvers.** Each extension has a resolver that answers found / missing / ambiguous.

| Extensions                                            | Symbols                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.ts` `.tsx` `.mts` `.cts` `.js` `.jsx` `.mjs` `.cjs` | Declarations anywhere in the file (functions, classes, interfaces, types, enums, namespaces, variables, members). `Class#member`, `Class.member`, `obj.key`. |
| `.tf`                                                 | `type.name` (resource), `data.type.name`, `var.x`, `local.x`, `local.x.key` (nested keys), `module.x`, `output.x`, a resource type alone, attribute names.   |
| `.yml` `.yaml`                                        | Key paths `a.b.c`. Sequence items add no path element. A trailing `:` is ignored.                                                                            |

How a name is decided:

- A top-level declaration wins over nested ones with the same name.
- Declarations win over weak entries (object literal keys, HCL attributes, imported names).
- Overloads and declaration merging count as one symbol.
- Two or more different declarations fail with `SYMBOL_AMBIGUOUS`.
- A name that only matches weak entries is found, however many there are.

A target without a resolver fails with `NO_RESOLVER` — it is never passed silently. Register
your own resolvers through the API (see below).

### `quote`: a sentence quoted verbatim

- The document path, then optionally a section number and `の`, then the quoted text, all on
  one line. Anything else between the path and the quote makes the line not a reference
  (`gapPattern`).
- Relative links (`[x](other.md) の「…」`) are read only from sources inside `docsDir`. They are
  resolved from the directory of the file they are written in, so `docsDir` may have
  subdirectories: in `docs/sandbox/a.md`, `](b.md)` is `docs/sandbox/b.md` and
  `](../glossary.md)` is `docs/glossary.md`. A link that leaves the project root is not read.
  Even in a flat `docsDir`, a link out of `docsDir` that stays inside the root (`](../README.md)`
  from `docs/a.md`) is read and checked.
- A link starting with `/` (`](/x.md)`) is read from `docsDir`: `docs/x.md`.
- A link written from `docsDir` (`](docs/x.md)`) is read from the project root, whichever
  directory it is written in: `docs/x.md`. `./docs/x.md` is read the same way.
- Document paths may include subdirectories (`` `docs/sandbox/a.md` の「…」 ``).
- Per document path on a line, only the first quote is read.
- The quoted text may be a fragment of a sentence (substring match).
- **A line read as a reference to the same document and text does not supply that text**, so
  references cannot support each other. A line that quotes the text right after a bare section
  number does not supply it either.
- Every line of every source is read, fenced code blocks included.

Options: `docPathPattern`, `relativeLinkPattern`, `gapPattern`, `quoteOpen`, `quoteClose`,
`sectionMark`, `include`.

### `anchor`: named references

- References (`refPattern`) are read from every source; anchors (`anchorPattern`) only from
  sources with `anchorExtensions` (default `.md`).
- An ID placed two or more times fails with `ANCHOR_DUPLICATE`, whether or not it is referenced.
- Rewording the anchored sentence does not break the reference.

### `section`: section numbers

- A section number is bound to the nearest document path before it on the line, or to the
  first path of the line.
- Numbers are compared exactly (`§1` does not match `## 10.`). Only the part before `-` is
  compared (`§8-3` checks section `8`).
- Section numbers inside inline code are not read.
- By default only sources outside `docsDir` are read (`outsideDocsDirOnly`): inside a document,
  `§N` usually points to its own section.

## Files

- **`references.sources`** — files whose references are checked. Default: `<docsDir>/**/*.md`.
- **`references.targets`** — files a `symbol` reference may resolve to. Default: every extension
  with a built-in resolver. Markdown is not a target by default, so text in documents never
  makes a missing symbol look present.
- `ignoreFile` and `ignorePatterns` apply to both. `node_modules`, `.git`, `dist`, `.next`,
  `out`, and `.terraform` are never walked.

## Exclusions

Some references name something on purpose although it no longer exists — for example, a
document recording that a function was removed. Exclude those failures one by one:

```json
{
  "references": {
    "exclusions": [
      {
        "target": "src/run.ts",
        "symbol": "oldFunction",
        "from": "docs/history.md",
        "reason": "Removed in 2026-11; this document records the removal"
      },
      { "ref": "c-retired", "reason": "Kept for old links" }
    ]
  }
}
```

- `reason` is required.
- `target` (glob) and `symbol` match `symbol` references by the resolved path, or by the written
  path when it does not resolve. `ref` matches `anchor` references by ID.
- `from` (glob, optional) limits the exclusion to references written in those files. Another
  document that starts naming the removed symbol still fails.
- An exclusion applies only to failures. Excluded failures are always listed with their reason,
  and an exclusion that removed nothing is reported as unused, so the list does not go stale.

File-level exclusion stays with `ignoreFile` and `ignorePatterns`.

## Programmatic API

```typescript
import { checkReferences } from 'docs-coderef';

const result = checkReferences({
  config: { references: { presets: ['ja-doc-pointer'] } },
  // Optional: check these files instead of reading the disk
  files: [{ path: 'docs/a.md', text: '…' }],
  // Optional: resolvers by extension, overriding the built-in ones
  resolvers: {
    '.sh': (content, filePath, symbol) =>
      content.includes(`${symbol}()`)
        ? { status: 'found', lines: [] }
        : { status: 'missing', lines: [] },
  },
});

result.scanned; // source files read
result.references; // every reference found: kind, from, line, column, raw, target, resolvedPath
result.findings; // failures: code, message, reference, candidates, locations
result.excluded; // failures removed by exclusions, with the exclusion
result.unusedExclusions; // exclusions that removed nothing
```

- The function is synchronous, deterministic, and never writes files.
- With `files`, the given files are the whole universe: sources, documents, and targets. Without
  `references.sources`, every given file is a source.
- Compare `references` as well as `findings` in tests: zero failures alone also passes when
  nothing was read.

## Failure Codes

| Code                   | Meaning                                             |
| ---------------------- | --------------------------------------------------- |
| `FILE_NOT_FOUND`       | The path matches no target file                     |
| `PATH_AMBIGUOUS`       | The path matches two or more target files           |
| `PATH_TRAVERSAL`       | The path points outside the project root            |
| `LINE_REF_NOT_ALLOWED` | The reference uses line numbers                     |
| `SYMBOL_NOT_FOUND`     | The symbol is not declared in the file              |
| `SYMBOL_AMBIGUOUS`     | The symbol is declared in two or more places        |
| `NO_RESOLVER`          | No resolver for the target file's extension         |
| `PARSE_ERROR`          | The target file could not be parsed                 |
| `DOC_NOT_FOUND`        | The referenced document does not exist              |
| `QUOTE_NOT_FOUND`      | The quoted text is not in the document              |
| `ANCHOR_NOT_FOUND`     | No anchor has the referenced ID                     |
| `ANCHOR_DUPLICATE`     | An ID is placed two or more times                   |
| `SECTION_NOT_FOUND`    | The document has no heading with the section number |
