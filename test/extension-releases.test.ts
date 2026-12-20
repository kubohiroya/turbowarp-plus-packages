import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {parse} from 'yaml';
import {readDeployment, verifyRelease, snapshot, verifyDeployment} from '../scripts/lib/extension-releases.ts';
import {extendTrustHistory} from '../scripts/lib/extension-trust.ts';
import type {CatalogState, EditorCatalog, EditorExtension} from '../scripts/lib/extension-catalog.ts';
import type {DashboardPackage} from '../scripts/lib/types.ts';

const name = '@kubohiroya/turbowarp-test';
const second = '@kubohiroya/turbowarp-other';
const pkg = (name: string): DashboardPackage => ({
  repo: name.split('/')[1], label: name, category: 'wraps', extensionCatalog: true, note: null,
  npm: {name, latest: '1.1.0', published: true}, errors: []
});
const url = 'https://cdn.jsdelivr.net/npm/' + name + '@1.0.0/dist/';
const entry: EditorExtension = {name, package: name, repository: name, id: 'test', version: '1.0.0',
  url: url + 'main.js', sha256: 'a'.repeat(64), dependencies: [],
  variants: [{url: url + 'extra.js', sha256: 'b'.repeat(64)}]};
const catalog: EditorCatalog = {schemaVersion: 1, generatedAt: 'now', extensions: [entry]};
const history = extendTrustHistory(catalog, '123', [], []);
const state: CatalogState = {schemaVersion: 1, savedAt: 'now', published: [{entry, manifest: {}}], failures: {
  [name]: {attempts: 1, error: 'CDN unavailable', since: 'now'}
}};
const expected = snapshot([pkg(name), pkg(second)], state, catalog, history);

test('an old CDN fallback, omitted package, or wrong version cannot satisfy a release', () => {
  const actual = {snapshot: expected, catalog, history};
  verifyRelease(actual, name, '1.0.0');
  assert.throws(() => verifyRelease(actual, name, '1.1.0'), /安定版/);
  assert.throws(() => verifyRelease(actual, second, '1.1.0'), /掲載/);
  assert.throws(() => verifyRelease({...actual, catalog: {...catalog, extensions: [{...entry, version: '1.1.0'}]}},
    name, '1.0.0'), /掲載/);
});

test('only the expected live deployment is accepted', async () => {
  const get = async (url: Parameters<typeof fetch>[0]) => Response.json(
    String(url).includes('extension-releases') ? expected : String(url).includes('extension-trust') ? history : catalog);
  verifyRelease(await readDeployment('123', get, 0), name, '1.0.0');
  await assert.rejects(readDeployment('124', get, 0), /expected release/);
  await assert.rejects(readDeployment('123', async () => new Response(null, {status: 404}), 0), /404/);
});

test('verify generation, entire catalog, every variant, history and revocations', () => {
  verifyDeployment(expected, catalog, history);
  assert.throws(() => verifyDeployment(expected, catalog, {...history, run: '122'}), /stale/);
  assert.throws(() => verifyDeployment(expected, {...catalog, extensions: []}, history), /incomplete/);
  assert.throws(() => verifyDeployment(expected, catalog,
    {...history, buildCount: 1, extensions: history.extensions.slice(0, 1)}), /Unverified/);
  assert.throws(() => verifyDeployment(expected, catalog,
    {...history, revoked: [{sha256: entry.sha256, reason: 'withdrawn'}]}), /Unverified/);
  assert.throws(() => verifyDeployment(expected, catalog, {...history, revoked: [{sha256: 'c'.repeat(64)}]}), /incomplete/);
});

test('the post-deployment check never polls npm or dispatches Pages', async () => {
  const workflow = parse(await readFile('.github/workflows/extension-releases.yml', 'utf8'));
  assert.equal(workflow.on.schedule, undefined);
  assert.deepEqual(workflow.on.workflow_run.branches, ['main']);
  assert.equal(workflow.permissions.actions, 'read');
  assert.deepEqual(Object.keys(workflow.jobs), ['check']);
  assert.doesNotMatch(await readFile('scripts/check-extension-releases.ts', 'utf8'), /registry.npmjs|changedReleases/);
});
