/**
 * AST解析によるシンボル検索ユーティリティ
 */

import * as path from 'path';

import { parse as parseTypeScript } from '@typescript-eslint/typescript-estree';
import type { TSESTree } from '@typescript-eslint/typescript-estree';

import {
  lookupDeclaration,
  type DeclarationEntry,
  type DeclarationLookup,
} from '@/utils/declaration-lookup';
import type { SymbolMatch } from '@/utils/types';

/**
 * ASTキャッシュ（同じファイルを複数回パースしない）
 */
const astCache = new Map<string, TSESTree.Program>();

/**
 * ファイルがTypeScript/JavaScriptかどうかを判定
 */
export function isTypeScriptOrJavaScript(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext);
}

/**
 * ASTをパースまたはキャッシュから取得
 */
function getOrParseAST(filePath: string, fileContent: string): TSESTree.Program {
  if (astCache.has(filePath)) {
    return astCache.get(filePath)!;
  }

  const ast = parseTypeScript(fileContent, {
    loc: true,
    range: true,
    comment: true,
    jsx: filePath.endsWith('.tsx') || filePath.endsWith('.jsx'),
  });

  astCache.set(filePath, ast);
  return ast;
}

/**
 * JSDocコメントを含む開始行を取得
 */
function getStartLineWithJSDoc(node: TSESTree.Node, fileContent: string): number {
  if (!node.loc) return 1;

  const lines = fileContent.split('\n');
  const startLine = node.loc.start.line;

  // ノードの直前の行から上に向かってJSDocを探す
  for (let i = startLine - 2; i >= 0; i--) {
    const line = lines[i].trim();

    // JSDocの終わり（*/）を見つけた場合
    if (line.endsWith('*/')) {
      // さらに上に向かってJSDocの始まり（/**）を探す
      for (let j = i; j >= 0; j--) {
        const docLine = lines[j].trim();
        if (docLine.startsWith('/**')) {
          return j + 1; // 1-indexed
        }
      }
      break;
    }

    // 空行やコメントでない行が見つかったら終了
    if (line.length > 0 && !line.startsWith('//')) {
      break;
    }
  }

  return startLine;
}

/**
 * クラス名でクラスを検索
 */
function findClassByName(ast: TSESTree.Program, className: string): TSESTree.ClassDeclaration[] {
  const classes: TSESTree.ClassDeclaration[] = [];

  function visit(node: TSESTree.Node) {
    if (node.type === 'ClassDeclaration' && node.id?.name === className) {
      classes.push(node);
    }

    // 子ノードを再帰的に探索
    const keys = Object.keys(node) as (keyof TSESTree.Node)[];
    for (const key of keys) {
      const value = node[key];
      if (value && typeof value === 'object') {
        if (Array.isArray(value)) {
          value.forEach((child) => {
            if (child && typeof child === 'object' && 'type' in child) {
              visit(child);
            }
          });
        } else if ('type' in value) {
          visit(value);
        }
      }
    }
  }

  visit(ast);
  return classes;
}

/**
 * クラス内のメソッドを検索
 */
function findMethodInClass(
  classNode: TSESTree.ClassDeclaration,
  methodName: string
): TSESTree.MethodDefinition | null {
  if (!classNode.body?.body) return null;

  for (const member of classNode.body.body) {
    if (member.type === 'MethodDefinition' && member.key.type === 'Identifier') {
      if (member.key.name === methodName) {
        return member;
      }
    }
  }

  return null;
}

/**
 * トップレベル関数を検索
 */
function findFunctionByName(
  ast: TSESTree.Program,
  functionName: string
): TSESTree.FunctionDeclaration[] {
  const functions: TSESTree.FunctionDeclaration[] = [];

  // トップレベルの関数のみ検索
  for (const statement of ast.body) {
    if (statement.type === 'FunctionDeclaration' && statement.id?.name === functionName) {
      functions.push(statement);
    } else if (statement.type === 'ExportNamedDeclaration' && statement.declaration) {
      const decl = statement.declaration;
      if (decl.type === 'FunctionDeclaration' && decl.id?.name === functionName) {
        functions.push(decl);
      }
    }
  }

  return functions;
}

/**
 * 変数宣言内に指定された名前の変数が含まれるか
 */
function hasVariableNamed(varDecl: TSESTree.VariableDeclaration, targetName: string): boolean {
  for (const declarator of varDecl.declarations) {
    // 単純な識別子: const x = 1;
    if (declarator.id.type === 'Identifier' && declarator.id.name === targetName) {
      return true;
    }

    // オブジェクトデストラクチャリング: const { x, y } = obj;
    if (declarator.id.type === 'ObjectPattern') {
      for (const prop of declarator.id.properties) {
        if (prop.type === 'Property' && prop.value.type === 'Identifier') {
          if (prop.value.name === targetName) {
            return true;
          }
        }
        // RestElement: const { ...rest } = obj;
        if (prop.type === 'RestElement' && prop.argument.type === 'Identifier') {
          if (prop.argument.name === targetName) {
            return true;
          }
        }
      }
    }

    // 配列デストラクチャリング: const [x, y] = arr;
    if (declarator.id.type === 'ArrayPattern') {
      for (const element of declarator.id.elements) {
        if (element?.type === 'Identifier' && element.name === targetName) {
          return true;
        }
        // RestElement: const [...rest] = arr;
        if (element?.type === 'RestElement' && element.argument.type === 'Identifier') {
          if (element.argument.name === targetName) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

/**
 * トップレベル変数を検索
 */
function findVariableByName(
  ast: TSESTree.Program,
  variableName: string
): TSESTree.VariableDeclaration[] {
  const variables: TSESTree.VariableDeclaration[] = [];

  // トップレベルの変数のみ検索
  for (const statement of ast.body) {
    // Case 1: エクスポートされた変数
    if (statement.type === 'ExportNamedDeclaration' && statement.declaration) {
      const decl = statement.declaration;
      if (decl.type === 'VariableDeclaration') {
        if (hasVariableNamed(decl, variableName)) {
          variables.push(decl);
        }
      }
    }

    // Case 2: トップレベル変数
    if (statement.type === 'VariableDeclaration') {
      if (hasVariableNamed(statement, variableName)) {
        variables.push(statement);
      }
    }
  }

  return variables;
}

/**
 * シンボルパスをパースしてクラス名とメンバー名に分割
 */
export function parseSymbolPath(symbolPath: string): {
  className?: string;
  memberName: string;
} {
  const parts = symbolPath.split('#');
  if (parts.length === 1) {
    // 関数のみ: "functionName"
    return { memberName: parts[0].trim() };
  } else if (parts.length === 2) {
    // クラス+メソッド: "ClassName#methodName"
    return {
      className: parts[0].trim(),
      memberName: parts[1].trim(),
    };
  }
  throw new Error(`Invalid symbol path: ${symbolPath}`);
}

/**
 * ASTを使ってシンボルを検索
 */
export function findSymbolInAST(
  fileContent: string,
  filePath: string,
  options: {
    className?: string;
    memberName: string;
  }
): SymbolMatch[] {
  // TypeScript/JavaScriptファイルのみ
  if (!isTypeScriptOrJavaScript(filePath)) {
    throw new Error('TypeScript/JavaScript files only');
  }

  const ast = getOrParseAST(filePath, fileContent);
  const matches: SymbolMatch[] = [];

  if (options.className) {
    // クラス+メソッドを検索
    const classes = findClassByName(ast, options.className);

    for (const classNode of classes) {
      const method = findMethodInClass(classNode, options.memberName);
      if (method && method.loc) {
        matches.push({
          className: options.className,
          memberName: options.memberName,
          startLine: getStartLineWithJSDoc(method, fileContent),
          endLine: method.loc.end.line,
          scopeType: 'method',
          confidence: 'high',
        });
      }
    }
  } else {
    // 関数を検索（トップレベル）
    const functions = findFunctionByName(ast, options.memberName);

    for (const funcNode of functions) {
      if (funcNode.loc) {
        matches.push({
          memberName: options.memberName,
          startLine: getStartLineWithJSDoc(funcNode, fileContent),
          endLine: funcNode.loc.end.line,
          scopeType: 'function',
          confidence: 'high',
        });
      }
    }

    // 変数を検索（トップレベル）
    const variables = findVariableByName(ast, options.memberName);

    for (const varNode of variables) {
      if (varNode.loc) {
        matches.push({
          memberName: options.memberName,
          startLine: getStartLineWithJSDoc(varNode, fileContent),
          endLine: varNode.loc.end.line,
          scopeType: varNode.kind as 'const' | 'let' | 'var',
          confidence: 'high',
        });
      }
    }
  }

  return matches;
}

/**
 * 複数マッチ時の最適な選択
 */
export function selectBestSymbolMatch(
  matches: SymbolMatch[],
  hintLines?: { start: number; end: number }
): SymbolMatch | null {
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  // 行番号ヒントがある場合、最も近いものを選択
  if (hintLines) {
    return matches.reduce((best, current) => {
      const bestDistance = Math.abs(best.startLine - hintLines.start);
      const currentDistance = Math.abs(current.startLine - hintLines.start);
      return currentDistance < bestDistance ? current : best;
    });
  }

  // 信頼度が最も高いものを選択
  const confidenceScore = { high: 3, medium: 2, low: 1 };
  return matches.sort((a, b) => confidenceScore[b.confidence] - confidenceScore[a.confidence])[0];
}

/**
 * ASTキャッシュをクリア
 */
export function clearASTCache(): void {
  astCache.clear();
}

/**
 * Name of a property key, or null for computed keys.
 */
function keyName(key: TSESTree.Node | null | undefined): string | null {
  if (!key) return null;
  if (key.type === 'Identifier' || key.type === 'PrivateIdentifier') return key.name;
  if (key.type === 'Literal' && (typeof key.value === 'string' || typeof key.value === 'number')) {
    return String(key.value);
  }
  return null;
}

/**
 * Names bound by a destructuring pattern.
 */
function boundNames(pattern: TSESTree.Node): { name: string; line: number }[] {
  const out: { name: string; line: number }[] = [];

  function visit(node: TSESTree.Node | null): void {
    if (!node) return;
    switch (node.type) {
      case 'Identifier':
        out.push({ name: node.name, line: node.loc.start.line });
        break;
      case 'ObjectPattern':
        for (const prop of node.properties) {
          visit(prop.type === 'Property' ? prop.value : prop.argument);
        }
        break;
      case 'ArrayPattern':
        node.elements.forEach((element) => visit(element));
        break;
      case 'RestElement':
        visit(node.argument);
        break;
      case 'AssignmentPattern':
        visit(node.left);
        break;
      default:
        break;
    }
  }

  visit(pattern);
  return out;
}

const SKIPPED_KEYS = new Set(['parent', 'loc', 'range', 'type']);

/**
 * List every declaration of a TypeScript/JavaScript file as a name path.
 *
 * Unlike {@link findSymbolInAST}, this looks at the whole file: functions, classes,
 * interfaces, type aliases, enums, namespaces and variables at any depth, class and
 * interface members, enum members, and (as weak entries) object literal keys and
 * imported names.
 */
export function collectTypeScriptDeclarations(
  fileContent: string,
  filePath: string
): DeclarationEntry[] {
  const ext = path.extname(filePath).toLowerCase();
  const ast = parseTypeScript(fileContent, {
    loc: true,
    range: true,
    jsx: ext !== '.ts' && ext !== '.mts' && ext !== '.cts',
  });
  const entries: DeclarationEntry[] = [];

  function add(scope: string[], name: string, line: number, weak = false): string[] {
    const declared = [...scope, name];
    entries.push({ path: declared, line, ...(weak ? { weak } : {}) });
    return declared;
  }

  function visitChildren(node: TSESTree.Node, scope: string[]): void {
    for (const key of Object.keys(node)) {
      if (SKIPPED_KEYS.has(key)) continue;
      const value = (node as unknown as Record<string, unknown>)[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child === 'object' && 'type' in child) {
            visit(child as TSESTree.Node, scope);
          }
        }
      } else if (value && typeof value === 'object' && 'type' in value) {
        visit(value as TSESTree.Node, scope);
      }
    }
  }

  function visit(node: TSESTree.Node, scope: string[]): void {
    const line = node.loc.start.line;

    switch (node.type) {
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
      case 'ClassDeclaration':
      case 'ClassExpression':
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration':
      case 'TSEnumDeclaration':
        if (node.id) {
          visitChildren(node, add(scope, node.id.name, line));
          return;
        }
        break;
      case 'TSModuleDeclaration':
        if (node.id.type === 'Identifier') {
          visitChildren(node, add(scope, node.id.name, line));
          return;
        }
        break;
      case 'VariableDeclarator':
        if (node.id.type === 'Identifier') {
          const declared = add(scope, node.id.name, line);
          if (node.init) visit(node.init, declared);
        } else {
          for (const bound of boundNames(node.id)) add(scope, bound.name, bound.line);
          if (node.init) visit(node.init, scope);
        }
        return;
      case 'MethodDefinition':
      case 'PropertyDefinition':
      case 'TSAbstractMethodDefinition':
      case 'TSAbstractPropertyDefinition':
      case 'TSPropertySignature':
      case 'TSMethodSignature': {
        const name = node.computed ? null : keyName(node.key);
        if (name !== null) {
          visitChildren(node, add(scope, name, line));
          return;
        }
        break;
      }
      case 'TSEnumMember': {
        const name = keyName(node.id);
        if (name !== null) {
          visitChildren(node, add(scope, name, line));
          return;
        }
        break;
      }
      case 'Property': {
        const name = node.computed ? null : keyName(node.key);
        if (name !== null) {
          visit(node.value, add(scope, name, line, true));
          return;
        }
        break;
      }
      case 'ImportSpecifier':
      case 'ImportDefaultSpecifier':
      case 'ImportNamespaceSpecifier':
        // An imported name is a binding of this file, but not declared here.
        add(scope, node.local.name, line, true);
        return;
      case 'ObjectPattern':
      case 'ArrayPattern':
        // Destructuring targets are not declarations of their keys.
        return;
      default:
        break;
    }

    visitChildren(node, scope);
  }

  visit(ast, []);
  return entries;
}

/**
 * Look up a symbol in a TypeScript/JavaScript file.
 *
 * `symbol` is a name (`foo`) or a qualified name (`ClassName#method`, `ClassName.method`,
 * `obj.key.nested`). See {@link lookupDeclaration} for how found / ambiguous is decided.
 */
export function findDeclarationsByName(
  fileContent: string,
  filePath: string,
  symbol: string
): DeclarationLookup {
  return lookupDeclaration(
    collectTypeScriptDeclarations(fileContent, filePath),
    symbol.split(/[.#]/)
  );
}
