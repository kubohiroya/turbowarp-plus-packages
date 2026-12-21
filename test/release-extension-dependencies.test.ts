import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { knownExtensions } from '../scripts/lib/extension-catalog.ts';
import { verifyExtensionDependencies } from '../scripts/lib/release-extension-dependencies.ts';
import type { PackagePlan, ReleasePlan } from '../scripts/lib/release-plan.ts';

const catalog = { schemaVersion: 1, generatedAt: '2026-12-21T00:00:00Z', extensions: [
  { id: 'kubohiroyayamljson', package: '@family/yaml-json' },
  { id: 'kubohiroyastructureddata', package: '@family/structured-data' },
] };
const known = knownExtensions(catalog);
const manifest = (dependencies: string[]) => JSON.stringify({ name: '@family/structured-data', version: '0.13.0',
  packageManager: 'pnpm@11.11.0', scripts: { 'release:prepare': 'node prepare.js', 'release:verify': 'node verify.js' },
  turbowarpExtension: { catalog: [{ artifact: 'dist/structured-data.js', dependencies }] } });
const workflow = `name: Release
on:
  push:
    tags: ['v*']
permissions: { contents: read }
jobs:
  publish:
    permissions: { contents: read, id-token: write }
    runs-on: ubuntu-latest
    steps:
      - run: npm publish --provenance
`;
function plan(sha = 'a'.repeat(40), action: PackagePlan['action'] = 'publish', name = '@family/structured-data'): ReleasePlan {
  const step: PackagePlan = { repo: 'structured-data', repository: 'family/structured-data', name, headSha: sha,
    currentVersion: '0.13.0', publishedVersion: '0.13.0', nextVersion: '0.13.1', versionChange: 'patch', sourceChanges: 'ahead',
    action, reasons: ['commits-ahead'], issues: [], dependencyUpdates: [] };
  return { schemaVersion: 1, mode: 'plan', ready: true, applyReady: true, target: step.repo,
    snapshot: { generatedAt: '2026-12-21T00:00:00Z', sha256: 'b'.repeat(64) }, order: [step.repo], steps: [step],
    publishTargets: [{ repository: step.repository, name, version: '0.13.1', tag: 'v0.13.1', headSha: sha }] };
}
const reading = (dependencies: string[]) => (_repo: string, _sha: string, file: string) => {
  assert.equal(file, 'package.json');
  return manifest(dependencies);
};
const load = async () => known;

test('a published package declaring an extension ID the catalog lacks stops with the repository and the ID', async () => {
  await assert.rejects(verifyExtensionDependencies(plan(), reading(['kubohiroyamljson', 'kubohiroyayamljson']), { load }),
    error => {
      assert.match(String(error), /公開は開始しません/u);
      assert.match(String(error), /structured-data: kubohiroyamljson/u);
      assert.doesNotMatch(String(error), /: kubohiroyayamljson/u);
      return true;
    });
});

test('declared IDs the catalog lists pass, and only steps that publish are read', async () => {
  const summary = await verifyExtensionDependencies(plan(), reading(['kubohiroyayamljson']), { load, catalog: 'fixture.json' });
  assert.deepEqual(summary, { catalog: 'fixture.json', checked: ['structured-data'] });
  let loaded = false;
  const untouched = await verifyExtensionDependencies(plan(undefined, 'update-only'), () => { throw new Error('must not read'); },
    { load: async () => { loaded = true; return known; } });
  assert.deepEqual(untouched.checked, []);
  // Nothing declared, nothing to look up: the catalog is not fetched.
  const plain = await verifyExtensionDependencies(plan(), () => JSON.stringify({ name: '@family/structured-data' }),
    { load: async () => { loaded = true; return known; } });
  assert.deepEqual(plain.checked, []);
  assert.equal(loaded, false);
});

test('an unreadable catalog or declaration stops the plan instead of skipping the check', async () => {
  await assert.rejects(verifyExtensionDependencies(plan(), reading(['kubohiroyayamljson']),
    { load: async () => { throw new Error('HTTP 503'); } }), /公式カタログを読めません.*HTTP 503/su);
  await assert.rejects(verifyExtensionDependencies(plan(), () => JSON.stringify({ name: 'x', turbowarpExtension: { catalog: [] } }), { load }),
    /structured-data: .*1-16 extensions/u);
});

test('an extension published for the first time is named explicitly, and only when the plan publishes a new package', async () => {
  const fresh = plan(undefined, 'publish', '@family/new-extension');
  await assert.rejects(verifyExtensionDependencies(fresh, reading(['kubohiroyanewone']), { load }), /structured-data: kubohiroyanewone/u);
  const summary = await verifyExtensionDependencies(fresh, reading(['kubohiroyanewone']), { load, newExtensionIds: ['kubohiroyanewone'] });
  assert.deepEqual(summary.newExtensionIds, ['kubohiroyanewone']);
  // A typo cannot be waved through by naming it when every published package is already listed.
  await assert.rejects(verifyExtensionDependencies(plan(), reading(['kubohiroyamljson']), { load, newExtensionIds: ['kubohiroyamljson'] }),
    /--new-extension-id kubohiroyamljson/u);
});

test('release dry-run stops before publishing on an unknown dependency ID and passes a correct plan', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-extension-dependencies-'));
  try {
    const repo = join(root, 'structured-data');
    await mkdir(join(repo, '.github/workflows'), { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
    git('init', '--quiet'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@localhost');
    await writeFile(join(repo, '.github/workflows/release.yml'), workflow);
    const commit = async (dependencies: string[]) => {
      await writeFile(join(repo, 'package.json'), manifest(dependencies));
      git('add', '.'); git('commit', '--quiet', '--allow-empty', '-m', dependencies.join(' '));
      return git('rev-parse', 'HEAD');
    };
    const catalogFile = join(root, 'extensions-v1.json');
    await writeFile(catalogFile, JSON.stringify(catalog));
    const dryRun = async (sha: string) => {
      const planFile = join(root, `plan-${sha}.json`);
      await writeFile(planFile, JSON.stringify(plan(sha)));
      return spawnSync(process.execPath, ['--import', 'tsx', resolve('scripts/release.ts'), '--plan', planFile,
        '--workspace', join(root, 'execution'), '--discover', '--repos-dir', root, '--extension-catalog', catalogFile], { encoding: 'utf8' });
    };
    const wrong = await dryRun(await commit(['kubohiroyamljson']));
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /structured-data: kubohiroyamljson/u);
    assert.equal(wrong.stdout, '');
    const right = await dryRun(await commit(['kubohiroyayamljson']));
    assert.equal(right.status, 0, right.stderr);
    assert.deepEqual(JSON.parse(right.stdout).extensionDependencies, { catalog: catalogFile, checked: ['structured-data'] });
  } finally { await rm(root, { recursive: true, force: true }); }
});
