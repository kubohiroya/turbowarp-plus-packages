import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {parse} from 'yaml';
import {changedReleases, snapshot, verifyDeployment} from '../scripts/lib/extension-releases.ts';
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

test('a CDN fallback stays pending while unchanged packages do not request deployment', async () => {
  assert.deepEqual(expected.versions, {[name]: '1.0.0', [second]: '1.1.0'});
  const result = await changedReleases(expected, async url => {
    const id = decodeURIComponent(String(url)).split('org/')[1].split('/latest')[0];
    return Response.json({name: id, version: '1.1.0'});
  });
  assert.deepEqual(result, {changes: [name + '@1.1.0'], failures: []});
});

test('discover first stable releases, ignore held, archived and non-extension packages', async () => {
  const first = snapshot([{...pkg(name), npm: {name, published: false}},
    {...pkg(second), editorCatalogHold: 'review'}, {...pkg(second), extensionCatalog: undefined},
    {...pkg(second), github: {isArchived: true} as DashboardPackage['github']}],
  {...state, published: [], failures: {}}, {...catalog, extensions: []}, history);
  assert.deepEqual(first.versions, {[name]: null});
  for (const data of [{version: '2.0.0-rc.1'}, {version: '2.0.0', deprecated: 'withdrawn'}]) {
    assert.deepEqual(await changedReleases(first, async () => Response.json({name, ...data})), {changes: [], failures: []});
  }
  const check = await changedReleases(first, async () => Response.json({name, version: '1.0.0'}));
  assert.deepEqual(check.changes, [name + '@1.0.0']);
});

test('registry errors are surfaced without losing another detected release', async () => {
  for (const bad of [() => new Response(null, {status: 503}), () => Response.json({name: 'other', version: '2.0.0'})]) {
    const result = await changedReleases(expected, async url => String(url).includes('other') ?
      bad() : Response.json({name, version: '1.1.0'}));
    assert.equal(result.failures.length, 1);
    assert.deepEqual(result.changes, [name + '@1.1.0']);
  }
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

test('only the isolated refresh job can dispatch; verification cannot trigger itself', async () => {
  const workflow = parse(await readFile('.github/workflows/extension-releases.yml', 'utf8'));
  assert.equal(workflow.on.schedule[0].cron, '2-57/5 * * * *');
  assert.deepEqual(workflow.on.workflow_run.branches, ['main']);
  assert.equal(workflow.jobs.check.permissions.actions, 'read');
  assert.deepEqual(workflow.jobs.refresh.permissions, {actions: 'write'});
  assert.match(workflow.jobs.refresh.if, /github.event_name != 'workflow_run'/);
  assert.match(workflow.jobs.refresh.if, /changed == 'true'/);
  assert.match(workflow.jobs.refresh.steps[0].run, /gh workflow run pages.yml .*--ref main/);
});
