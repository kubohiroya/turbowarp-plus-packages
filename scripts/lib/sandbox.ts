import ts from 'typescript';
import type { DashboardPackage, UnsandboxedRequirement } from './types.ts';

function unwrap(node: ts.Expression): ts.Expression {
  while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
    node = node.expression;
  }
  return node;
}

function property(object: ts.ObjectLiteralExpression, name: string): { value?: ts.Expression } | undefined {
  for (const member of [...object.properties].reverse()) {
    // A later spread may override an earlier declaration; do not guess its value.
    if (ts.isSpreadAssignment(member) || (member.name && ts.isComputedPropertyName(member.name))) return {};
    if (!member.name || (!ts.isIdentifier(member.name) && !ts.isStringLiteral(member.name)) ||
        member.name.text !== name) continue;
    return ts.isPropertyAssignment(member) ? { value: member.initializer } : {};
  }
  return undefined;
}

function requirement(expression?: ts.Expression): UnsandboxedRequirement {
  if (!expression) return 'unknown';
  const value = unwrap(expression);
  if (value.kind === ts.SyntaxKind.TrueKeyword) return 'required';
  if (value.kind === ts.SyntaxKind.FalseKeyword) return 'not-needed';
  if (ts.isStringLiteral(value) && ['required', 'optional', 'not-needed'].includes(value.text)) {
    return value.text as UnsandboxedRequirement;
  }
  return 'unknown';
}

/** The extension template keeps its values in extension-config.json and only freezes them in config.ts. */
function isImportedConfig(value: ts.Expression, configText: string): boolean {
  const name = /^import (\w+) from '\.\/extension-config\.json'/m.exec(configText)?.[1];
  if (ts.isCallExpression(value) && value.expression.getText() === 'Object.freeze' && value.arguments[0]) {
    value = value.arguments[0];
  }
  return name !== undefined && ts.isIdentifier(value) && value.text === name;
}

/** Read declarations without executing repository code; absence never means permission is unnecessary. */
export function extensionUnsandboxed(
  configText: string | null | undefined,
  viteText: string | null | undefined,
  configJsonText?: string | null,
): UnsandboxedRequirement | undefined {
  let config: ts.ObjectLiteralExpression | undefined;
  let options: ts.ObjectLiteralExpression | undefined;
  const parse = (text: string) => ts.createSourceFile('config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (configText) {
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'extensionConfig' && node.initializer) {
        const value = unwrap(node.initializer);
        if (ts.isObjectLiteralExpression(value)) config = value;
        else if (configJsonText && isImportedConfig(value, configText)) {
          const json = ts.parseJsonText('extension-config.json', configJsonText).statements[0]?.expression;
          if (json && ts.isObjectLiteralExpression(json)) config = json;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(configText));
  }
  if (viteText) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'turboWarpExtension' && node.arguments[0]) {
        const value = unwrap(node.arguments[0]);
        if (ts.isObjectLiteralExpression(value)) options = value;
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(viteText));
  }
  if (!config && !options) return undefined;
  const override = options && property(options, 'unsandboxed');
  if (override) {
    if (!override.value) return 'unknown';
    const value = unwrap(override.value);
    if (ts.isPropertyAccessExpression(value) && ts.isIdentifier(value.expression) &&
        value.expression.text === 'extensionConfig' && value.name.text === 'unsandboxed') {
      const declared = config && property(config, 'unsandboxed');
      return requirement(declared?.value);
    }
    return requirement(value);
  }
  const declared = config && property(config, 'unsandboxed');
  return requirement(declared?.value);
}

/** Find required extensions reachable through each app or extension's catalog dependencies. */
export function inheritedUnsandboxedRequirements(
  packages: readonly DashboardPackage[],
  npmToRepo: ReadonlyMap<string, string>,
): Map<string, string[]> {
  const byRepo = new Map(packages.map(pkg => [pkg.repo, pkg]));
  const result = new Map<string, string[]>();
  for (const pkg of packages) {
    if (!pkg.application && pkg.category !== 'apps' && pkg.unsandboxed === undefined) continue;
    const visited = new Set([pkg.repo]);
    const required = new Set<string>();
    const pending = [pkg];
    while (pending.length) {
      const current = pending.pop()!;
      for (const dependency of current.dependencies ?? []) {
        if (!dependency.family) continue;
        // An app's build dependencies can be bundled extensions; a library's are not shipped.
        if (dependency.kind === 'dev' && !current.application && current.category !== 'apps') continue;
        const repo = npmToRepo.get(dependency.name);
        const target = repo && byRepo.get(repo);
        if (!target || visited.has(target.repo)) continue;
        visited.add(target.repo);
        if (target.unsandboxed === 'required') required.add(target.repo);
        pending.push(target);
      }
    }
    if (required.size) result.set(pkg.repo, [...required].sort());
  }
  return result;
}

/**
 * Whether a repository's package.json names the extensions it publishes
 * (`turbowarpExtension.catalog`). Such a package needs no extension config file to be collected;
 * what it declares is read and checked from the published version itself.
 */
export function declaresExtensionCatalog(packageJsonText: string | null | undefined): boolean {
  if (!packageJsonText) return false;
  try {
    const catalog = JSON.parse(packageJsonText)?.turbowarpExtension?.catalog;
    return Array.isArray(catalog) && catalog.length > 0;
  } catch {
    return false;
  }
}
