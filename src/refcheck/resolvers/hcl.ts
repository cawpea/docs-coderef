/**
 * Symbol resolver for HCL (Terraform).
 *
 * A small structural parser: it reads blocks, attributes and object keys, and skips
 * expressions. That is enough to answer "is this name declared here", and it keeps
 * line numbers. Names are listed in the form Terraform uses to refer to them:
 *
 * - `resource "t" "n"` → `t.n` (and the type `t` alone, as a weak entry)
 * - `data "t" "n"`     → `data.t.n` (and `data.t`, as a weak entry)
 * - `variable "x"`     → `var.x`
 * - `locals { x = … }` → `local.x`, and nested object keys → `local.x.key`
 * - `module "x"` / `output "x"` → `module.x` / `output.x`
 * - other blocks       → `<type>.<labels…>`
 * - attributes and object keys are weak entries under their block
 */

import type { DeclarationEntry } from '@/utils/declaration-lookup';

type TokenType = 'ident' | 'string' | 'newline' | 'punct' | 'other';

interface Token {
  type: TokenType;
  value: string;
  line: number;
}

/**
 * Skip a quoted template string starting at `start` (the opening `"`).
 * Returns the index after the closing quote. Interpolations (`${…}`, `%{…}`)
 * may contain nested strings and braces.
 */
function skipString(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') return i + 1;
    if ((ch === '$' || ch === '%') && text[i + 1] === '{') {
      i = skipInterpolation(text, i + 2);
      continue;
    }
    if (ch === '\n') return i; // unterminated: stop at end of line
    i++;
  }
  return i;
}

function skipInterpolation(text: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < text.length && depth > 0) {
    const ch = text[i];
    if (ch === '"') {
      i = skipString(text, i);
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    i++;
  }
  return i;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let i = 0;

  const countLines = (from: number, to: number): void => {
    for (let k = from; k < to; k++) if (text[k] === '\n') line++;
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\n') {
      tokens.push({ type: 'newline', value: '\n', line });
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    // Line comments
    if (ch === '#' || (ch === '/' && text[i + 1] === '/')) {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    // Block comments
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      countLines(i, stop);
      i = stop;
      continue;
    }
    // Heredoc: <<EOF or <<-EOF … EOF
    if (ch === '<' && text[i + 1] === '<') {
      const header = /^<<-?([A-Za-z_][A-Za-z0-9_]*)[ \t]*\r?\n/.exec(text.slice(i));
      if (header) {
        const marker = header[1];
        const startLine = line;
        let j = i + header[0].length;
        countLines(i, j);
        while (j < text.length) {
          const lineEnd = text.indexOf('\n', j);
          const current = text.slice(j, lineEnd < 0 ? text.length : lineEnd);
          if (current.trim() === marker) {
            j = lineEnd < 0 ? text.length : lineEnd;
            break;
          }
          if (lineEnd < 0) {
            j = text.length;
            break;
          }
          line++;
          j = lineEnd + 1;
        }
        tokens.push({ type: 'other', value: '<<heredoc', line: startLine });
        i = j;
        continue;
      }
    }
    if (ch === '"') {
      const end = skipString(text, i);
      tokens.push({ type: 'string', value: text.slice(i + 1, end - 1), line });
      countLines(i, end);
      i = end;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(text.slice(i));
      const value = match ? match[0] : ch;
      tokens.push({ type: 'ident', value, line });
      i += value.length;
      continue;
    }
    if ('{}[]()=:,.'.includes(ch)) {
      // `=>`, `==` are operators, not assignments
      if (ch === '=' && (text[i + 1] === '>' || text[i + 1] === '=')) {
        tokens.push({ type: 'other', value: text.slice(i, i + 2), line });
        i += 2;
        continue;
      }
      tokens.push({ type: 'punct', value: ch, line });
      i++;
      continue;
    }
    tokens.push({ type: 'other', value: ch, line });
    i++;
  }

  return tokens;
}

/**
 * Name path by which Terraform refers to a top-level block.
 */
function blockPaths(type: string, labels: string[]): string[][] {
  switch (type) {
    case 'resource':
      return labels.length > 0 ? [labels] : [[type]];
    case 'variable':
      return [['var', ...labels]];
    case 'locals':
      return [['local']];
    default:
      return [[type, ...labels]];
  }
}

class HclParser {
  private pos = 0;
  readonly entries: DeclarationEntry[] = [];

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private isPunct(token: Token | undefined, value: string): boolean {
    return token?.type === 'punct' && token.value === value;
  }

  /** Parse a body until `}` (consumed) or the end of input. */
  parseBody(scopes: string[][], topLevel: boolean, weakScope: boolean): void {
    while (this.pos < this.tokens.length) {
      const token = this.tokens[this.pos];
      if (token.type === 'newline') {
        this.pos++;
        continue;
      }
      if (this.isPunct(token, '}')) {
        this.pos++;
        return;
      }
      if (token.type === 'ident' && this.isPunct(this.peek(1), '=')) {
        this.pos += 2;
        this.parseAttribute(scopes, token, topLevel, weakScope);
        continue;
      }
      if (token.type === 'ident') {
        if (this.parseBlock(scopes, topLevel, weakScope)) continue;
      }
      this.skipToLineEnd();
    }
  }

  private parseAttribute(
    scopes: string[][],
    name: Token,
    topLevel: boolean,
    weakScope: boolean
  ): void {
    const declared = scopes.map((scope) => [...scope, name.value]);
    // Attributes are weak, except the entries of `locals`, which are declarations.
    const isLocal = !topLevel && scopes.some((scope) => scope.length === 1 && scope[0] === 'local');
    for (const path of declared) {
      this.entries.push({
        path,
        line: name.line,
        ...(isLocal && !weakScope ? {} : { weak: true }),
      });
    }
    if (this.isPunct(this.peek(), '{')) {
      this.pos++;
      this.parseObject(declared);
    }
    this.skipExpression();
  }

  /** Try to read `type label* {`. Returns false when it is not a block. */
  private parseBlock(scopes: string[][], topLevel: boolean, weakScope: boolean): boolean {
    const start = this.pos;
    const type = this.tokens[this.pos];
    const labels: string[] = [];
    let i = this.pos + 1;
    while (i < this.tokens.length) {
      const token = this.tokens[i];
      if (token.type === 'string' || token.type === 'ident') {
        labels.push(token.value);
        i++;
        continue;
      }
      break;
    }
    if (!this.isPunct(this.tokens[i], '{')) {
      this.pos = start;
      return false;
    }
    this.pos = i + 1;

    let inner: string[][];
    if (topLevel) {
      inner = blockPaths(type.value, labels);
      if (type.value !== 'locals') {
        for (const path of inner) this.entries.push({ path, line: type.line });
      }
      // The type alone (`google_service_account`, `data.google_project`) names every
      // block of that type.
      if (type.value === 'resource' && labels.length > 1) {
        this.entries.push({ path: [labels[0]], line: type.line, weak: true });
      } else if (type.value === 'data' && labels.length > 1) {
        this.entries.push({ path: ['data', labels[0]], line: type.line, weak: true });
      }
    } else {
      inner = scopes.map((scope) => [...scope, type.value, ...labels]);
      for (const path of inner) this.entries.push({ path, line: type.line, weak: true });
    }
    this.parseBody(inner, false, !topLevel || weakScope);
    return true;
  }

  /** Parse an object literal after `{`, recording its keys as weak entries. */
  private parseObject(scopes: string[][]): void {
    while (this.pos < this.tokens.length) {
      const token = this.tokens[this.pos];
      if (token.type === 'newline' || this.isPunct(token, ',')) {
        this.pos++;
        continue;
      }
      if (this.isPunct(token, '}')) {
        this.pos++;
        return;
      }
      // `{ for k, v in … : k => v }` is an expression, not a set of keys.
      if (token.type === 'ident' && token.value === 'for') {
        this.skipUntilClose();
        return;
      }
      const next = this.peek(1);
      if (
        (token.type === 'ident' || token.type === 'string') &&
        (this.isPunct(next, '=') || this.isPunct(next, ':'))
      ) {
        const declared = scopes.map((scope) => [...scope, token.value]);
        for (const path of declared) this.entries.push({ path, line: token.line, weak: true });
        this.pos += 2;
        if (this.isPunct(this.peek(), '{')) {
          this.pos++;
          this.parseObject(declared);
        }
        this.skipValue();
        continue;
      }
      this.skipValue();
      if (this.pos < this.tokens.length && this.isPunct(this.peek(), '}')) continue;
      this.pos++;
    }
  }

  /** Skip tokens up to and including the `}` that closes the current object. */
  private skipUntilClose(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tokens[this.pos++];
      if (token.type !== 'punct') continue;
      if ('{[('.includes(token.value)) depth++;
      else if ('}])'.includes(token.value)) {
        if (depth === 0) return;
        depth--;
      }
    }
  }

  /** Skip an object value: stop before `,`, newline or `}` at depth 0. */
  private skipValue(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tokens[this.pos];
      if (depth === 0 && (token.type === 'newline' || this.isPunct(token, ','))) return;
      if (token.type === 'punct') {
        if ('{[('.includes(token.value)) depth++;
        else if ('}])'.includes(token.value)) {
          if (depth === 0) return;
          depth--;
        }
      }
      this.pos++;
    }
  }

  /** Skip an attribute expression up to the end of its line (at depth 0). */
  private skipExpression(): void {
    let depth = 0;
    while (this.pos < this.tokens.length) {
      const token = this.tokens[this.pos];
      if (depth === 0 && token.type === 'newline') return;
      if (token.type === 'punct') {
        if ('{[('.includes(token.value)) depth++;
        else if ('}])'.includes(token.value)) {
          if (depth === 0) return;
          depth--;
        }
      }
      this.pos++;
    }
  }

  private skipToLineEnd(): void {
    this.skipExpression();
    const token = this.peek();
    // A `}` at depth 0 closes the enclosing body: leave it to the caller.
    if (token && token.type !== 'newline' && !this.isPunct(token, '}')) this.pos++;
  }
}

/**
 * List the declarations of an HCL file as name paths.
 */
export function collectHclDeclarations(content: string): DeclarationEntry[] {
  const parser = new HclParser(tokenize(content));
  parser.parseBody([[]], true, false);
  return parser.entries;
}
