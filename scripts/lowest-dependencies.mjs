#!/usr/bin/env node
// Rewrite package.json so the family's ranged dependencies install at the lowest version
// their range admits. CI then installs without the lockfile and runs the usual tests.
//
// A library declares the range it is compatible with; apps' lockfiles choose the versions.
// This checks the low end of that promise. See docs/dependency-range-policy.ja.md (3.5).
//
// Plain Node with no dependencies, so other repositories' workflows can run it from a checkout
// of this repository. Lowest versions come from `npm view <name>@<range> version`.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const EXACT = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const LOCAL = /^(?:file:|link:|workspace:|portal:|patch:|npm:|git[+:]|github:|https?:)|\//;

/** Whether the range is a plain range npm can resolve, and not already one exact version. */
export function isRanged(range) {
  const value = range.trim();
  return value !== '' && value !== '*' && value !== 'latest' && !EXACT.test(value) && !LOCAL.test(value);
}

/**
 * Plan the rewrite. `lowest(name, range)` returns the lowest published version in the range,
 * or null. Ranged `dependencies` are pinned there. A ranged peer is what users install, so the
 * library's own copy for its tests (its devDependency) is pinned to the peer's lowest version.
 */
export function lowerManifest(manifest, lowest, { scope = '@kubohiroya/' } = {}) {
  const next = structuredClone(manifest);
  const changes = [];
  const unresolved = [];
  const inScope = (name) => name.startsWith(scope);
  for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
    if (!inScope(name) || !isRanged(range)) continue;
    const version = lowest(name, range);
    if (!version) { unresolved.push({ field: 'dependencies', name, range }); continue; }
    next.dependencies[name] = version;
    changes.push({ field: 'dependencies', name, range, version });
  }
  for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (!inScope(name) || !isRanged(range)) continue;
    const version = lowest(name, range);
    if (!version) { unresolved.push({ field: 'peerDependencies', name, range }); continue; }
    // A peer that is also a regular dependency was already lowered above.
    if (next.dependencies?.[name]) continue;
    next.devDependencies = { ...(next.devDependencies ?? {}), [name]: version };
    changes.push({ field: 'peerDependencies', name, range, version, via: 'devDependencies' });
  }
  return { manifest: next, changes, unresolved };
}

/** The lowest version npm publishes within the range, or null when none matches. */
export function npmLowest(name, range) {
  let output;
  try {
    output = execFileSync('npm', ['view', `${name}@${range}`, 'version', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
  if (!output.trim()) return null;
  const versions = [JSON.parse(output)].flat();
  // npm lists matching versions in ascending order.
  return versions[0] ?? null;
}

export function formatChanges({ changes, unresolved }) {
  const lines = ['| 指定 | パッケージ | 範囲 | 下限 |', '| --- | --- | --- | --- |'];
  for (const c of changes) {
    const range = c.range.length > 48 ? `${c.range.slice(0, 48)}…` : c.range;
    lines.push(`| ${c.field}${c.via ? `（${c.via} で入れる）` : ''} | \`${c.name}\` | \`${range}\` | ${c.version} |`);
  }
  for (const u of unresolved) lines.push(`| ${u.field} | \`${u.name}\` | \`${u.range}\` | **該当する公開版なし** |`);
  return lines.join('\n');
}

function main() {
  const { values } = parseArgs({ options: {
    manifest: { type: 'string', default: 'package.json' },
    scope: { type: 'string', default: '@kubohiroya/' },
    'dry-run': { type: 'boolean', default: false },
    'github-output': { type: 'string' },
  } });
  const manifest = JSON.parse(readFileSync(values.manifest, 'utf8'));
  const result = lowerManifest(manifest, npmLowest, { scope: values.scope });
  if (!result.changes.length && !result.unresolved.length) {
    console.log('範囲で指定したファミリー依存はありません。下限の検証は不要です。');
  } else {
    console.log(formatChanges(result));
  }
  if (values['github-output']) {
    writeFileSync(values['github-output'], `changed=${result.changes.length ? 'true' : 'false'}\n`, { flag: 'a' });
  }
  if (result.unresolved.length) {
    console.error('範囲に該当する公開版がない依存があります。');
    process.exitCode = 1;
    return;
  }
  if (!values['dry-run'] && result.changes.length) {
    const indent = /\n([\t ]+)\S/.exec(readFileSync(values.manifest, 'utf8'))?.[1] ?? 2;
    writeFileSync(values.manifest, JSON.stringify(result.manifest, null, indent) + '\n');
  }
}

// Run as a script whether it is called by an absolute or a relative path.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
