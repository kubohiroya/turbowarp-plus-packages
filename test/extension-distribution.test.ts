import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {EditorCatalog, EditorExtension} from '../scripts/lib/extension-catalog.ts';
import {installableCatalog, publishedBuilds} from '../scripts/lib/extension-distribution.ts';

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

test('revoked main builds, dependents and variants leave the install list and retain explicit denials', () => {
  const depends = {...release('depends', '1.0.0', '5'), dependencies: [old.id]};
  const indirect = {...release('indirect', '1.0.0', '6'), dependencies: [depends.id]};
  const current = catalog(indirect, depends, old, {...other, variants: [variant]});
  const revoked = [old, variant].map(({sha256}) => ({sha256, reason: 'withdrawn'}));
  const dist = installableCatalog(current, revoked);
  assert.deepEqual(dist.extensions, [{...other, variants: []}]);
  assert.deepEqual(dist.revoked, [old.sha256, variant.sha256]);
  // Revoking one version does not make the extension unofficial: its other versions still open.
  const official = [old, other].map(({id, package: name}) => ({id, package: name}));
  assert.deepEqual(installableCatalog({...current, official}, revoked).official, official);
  assert.equal(current.extensions.length, 4);
  assert.throws(() => installableCatalog(current, [{sha256: old.sha256, reason: ''}]), /reason/);
});

test('only exact official paths belonging to the selected release are eligible', () => {
  assert.equal(publishedBuilds(catalog(latest), '123').length, 1);
  assert.throws(() => publishedBuilds(catalog(release('zero', '01.0.0', '1')), '123'));
  assert.throws(() => publishedBuilds(catalog(latest, latest), '123'));
  for (const url of [old.url, latest.url.replace('2.0.0', 'latest'), latest.url + '?x', latest.url.replace('dist/', 'dist/../')]) {
    assert.throws(() => publishedBuilds(catalog({...latest, url}), '123'));
  }
});
