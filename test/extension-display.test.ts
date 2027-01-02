import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups, plusOnly, withExtensionDisplay} from '../scripts/lib/extension-display.ts';
import type {EditorCatalog} from '../scripts/lib/extension-catalog.ts';

const ids = groups.filter((g) => g.id !== 'local').flatMap((g) => g.extensions);
const catalog: EditorCatalog = {
  schemaVersion: 1,
  generatedAt: '',
  extensions: ids.map((id) => ({
    id,
    name: id,
    version: '1.0.0',
    package: id,
    repository: '',
    url: '',
    sha256: '',
    dependencies: []
  }))
};
const {display} = withExtensionDisplay(catalog);
test('one primary category per extension and two distinct Kamishibai IDs', () => {
  assert.equal(new Set(ids).size, 58);
  assert.deepEqual(
    display.categories.map((c) => c.extensions.length),
    [5, 10, 4, 8, 3, 4, 4, 5, 7, 4, 2, 1, 1, 3]
  );
  assert.equal(display.categories.filter((c) => c.palette).length, 10);
  assert.equal(display.meta.length, 10);
  assert.equal(display.categories[3].extensions.at(-1), 'kubohiroyakamishibai4');
  assert.equal(display.categories[12].extensions[0], 'kubohiroyakamishibaiauthoring4');
});
test('withdrawing a member withdraws all dependent sets, never an unrelated set', () => {
  const {meta} = withExtensionDisplay({
    ...catalog,
    extensions: catalog.extensions.filter((x) => x.id !== 'kubohiroyacamerasource')
  }).display;
  assert.deepEqual(
    meta.map((x) => x.id),
    [0, 1, 2, 3, 6, 9].map((i) => display.meta[i].id)
  );
});
test('a nested set can provide a runtime, but cannot reference an unknown member or itself', () => {
  const a = display.meta[0];
  const b = {...a, id: 'nested', runtime: ids[0], members: [a.id]};
  assert.equal(withExtensionDisplay(catalog, [a, b]).display.meta[1].runtime, ids[0]);
  assert.throws(() => withExtensionDisplay(catalog, [b]), /Unknown/);
  assert.throws(() => withExtensionDisplay(catalog, [b, {...a, members: [b.id]}]), /Cyclic/);
});
test('every extension has exactly one packaging kind, and a published one is never Plus only', () => {
  const {standard, plusOnly: host} = display.packaging;
  assert.deepEqual([...standard].sort(), [...ids].sort());
  assert.deepEqual(host, groups.find((g) => g.id === 'local')!.extensions);
  assert.equal(standard.some((id) => host.includes(id)), false);
  assert.throws(() => withExtensionDisplay({...catalog,
    extensions: [...catalog.extensions, {...catalog.extensions[0], id: plusOnly[0]}]}), /declared as Plus only/);
});

test('the six standalone extensions only appear when available and retain saved IDs', () => {
  const slots = new Map([
    ['kubohiroyaevents', 'variables'], ['kubohiroyaactors', 'stage'],
    ['kubohiroyatable', 'storage'], ['kubohiroyadataobserver', 'storage'],
    ['kubohiroyachatui', 'stage'], ['kubohiroyachat', 'web']
  ]);
  const old = withExtensionDisplay({...catalog, extensions: catalog.extensions.filter(e => !slots.has(e.id))});
  for (const [id, category] of slots) {
    assert.equal(display.categories.find(c => c.extensions.includes(id) && c.palette)?.id, category);
    assert.ok(!old.display.categories.some(c => c.extensions.includes(id)));
  }
  assert.deepEqual(old.display.meta, display.meta);
});
