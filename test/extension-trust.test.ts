import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import type {EditorCatalog, EditorExtension} from '../scripts/lib/extension-catalog.ts';
import {extendTrustHistory, installableCatalog, publishedBuilds, readTrustHistory} from '../scripts/lib/extension-trust.ts';

function release(id: string, version: string, hex: string): EditorExtension {
  const name = `@kubohiroya/turbowarp-${id}`;
  return {id, name, version, package: name, repository: `https://github.com/kubohiroya/turbowarp-${id}`,
    url: `https://cdn.jsdelivr.net/npm/${name}@${version}/dist/${id}.js`, sha256: hex.repeat(64), dependencies: []};
}
const catalog = (...extensions: EditorExtension[]): EditorCatalog => ({schemaVersion: 1, generatedAt: 'now', extensions});
const old = release('first', '1.0.0', '1');
const latest = release('first', '2.0.0', '2');
const other = release('second', '1.0.0', '3');
const variant = {url: other.url.replace('second.js', 'other.js'), sha256: '4'.repeat(64)};

test('all releases and variants survive upgrades, removals and cold builds without changing distribution', () => {
  const first = extendTrustHistory(catalog(old, {...other, variants: [variant]}), '1', [], []);
  const current = catalog(latest);
  const next = extendTrustHistory(current, '2', [], [], readTrustHistory(JSON.parse(JSON.stringify(first)), '1'));
  assert.deepEqual(current, catalog(latest));
  assert.deepEqual(next.extensions.map(item => item.url), [old.url, other.url, variant.url, latest.url]);
  const absent = extendTrustHistory(catalog(), '3', [], [], next);
  assert.deepEqual(absent.extensions, next.extensions);
  assert.deepEqual(extendTrustHistory(current, '4', [], [], absent).extensions, next.extensions);
  assert.equal(first.extensions.length, 3);
});

test('history is not limited by the catalog parser variant cap', () => {
  let history = extendTrustHistory(catalog(old), '1', [], []);
  for (let i = 2; i <= 100; i++) {
    history = extendTrustHistory(catalog(release('first', `1.0.${i}`, '1')), String(i), [], [], history);
  }
  assert.equal(new Set(history.extensions.map(row => row.id)).size, 100);
  assert.equal(new Set(history.extensions.map(row => row.url)).size, 100);
});

test('explicit revocation covers aliases, restored builds and later republication', () => {
  const restored = publishedBuilds(catalog(old), '1');
  const history = extendTrustHistory(catalog(latest), '2', restored, []);
  const alias = {...other, sha256: old.sha256};
  const revoked = [{sha256: old.sha256, reason: 'withdrawn by publisher'}];
  const next = extendTrustHistory(catalog(alias), '3', restored, revoked, history);
  const again = extendTrustHistory(catalog(old, alias), '4', restored, [], next);
  assert.deepEqual(again.extensions.map(item => item.url), [latest.url]);
  assert.deepEqual(again.revoked, revoked);
  assert.throws(() => extendTrustHistory(catalog(), '5', [], [{sha256: old.sha256, reason: ''}]), /revocation/);
});

test('reject missing, stale, truncated, conflicting and unverified inputs', () => {
  const first = extendTrustHistory(catalog(old, other), '1', [], []);
  for (const input of [undefined, {}, {...first, run: '2'}, {...first, extensions: [first.extensions[0]]}]) {
    assert.throws(() => readTrustHistory(input, '1'), /Missing or stale/);
  }
  assert.throws(() => extendTrustHistory(catalog({...old, sha256: latest.sha256}), '2', [], [], first), /Conflicting/);
  for (const item of [{...old, sha256: ''}, {...old, url: 'https://other.test/x.js'},
    {...old, url: old.url.replace('1.0.0', 'latest')}, {...old, variants: [{...variant, url: other.url}]}]) {
    assert.throws(() => extendTrustHistory(catalog(item), '2', [], []));
  }
  assert.throws(() => extendTrustHistory(catalog(), '2', publishedBuilds(catalog(old), 'local'), []), /Local/);
});

test('verified historical releases include courses, samples and retired IDs without relying on a cache', async () => {
  const restored = JSON.parse(await readFile(new URL('../trust/restored.json', import.meta.url), 'utf8'));
  const history = extendTrustHistory(catalog(), '1', restored, []);
  assert.equal(history.extensions.length, restored.length);
  const digests = new Set(history.extensions.map(entry => entry.sha256));
  assert.ok(digests.has('238a83cc91b3fe7fd35fe4c8c7d4865bcfeea14888591cbafc39b41dd1fd2c57'));
  assert.ok(digests.has('4b5198b9892bb1479685998a4215151848aa51ed0e57e365662d8108921e63a1'));
  assert.ok(history.extensions.some(entry => entry.extensionId === 'kubohiroyajsqr'));
});

test('revoked main builds, dependents and variants leave the install list without revoking unrelated history', () => {
  const depends = {...release('depends', '1.0.0', '5'), dependencies: [old.id]};
  const indirect = {...release('indirect', '1.0.0', '6'), dependencies: [depends.id]};
  const current = catalog(indirect, depends, old, {...other, variants: [variant]});
  const previous = extendTrustHistory(current, '1', [], []);
  const revoked = [old, variant].map(({sha256}) => ({sha256, reason: 'withdrawn'}));
  const dist = installableCatalog(current, revoked);
  assert.deepEqual(dist.extensions, [{...other, variants: []}]);
  const next = extendTrustHistory(dist, '2', [], revoked, previous);
  assert.deepEqual(next.extensions.map(item => item.url), [indirect.url, depends.url, other.url]);
  assert.equal(current.extensions.length, 4);
});
