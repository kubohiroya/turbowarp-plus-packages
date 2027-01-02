import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {compareGaps, findGaps, hasSample, indexedIds, parseKnownGaps, repositoryName} from '../scripts/lib/extension-guides.ts';

const repository = 'https://github.com/kubohiroya/turbowarp-a';

test('reports each aid an extension lacks, and nothing for a complete one', () => {
  const extensions = [
    {id: 'full', repository, docsURL: 'https://kubohiroya.github.io/a/'},
    {id: 'bare', repository},
    {id: 'japaneseOnly', repository, docsURL: 'https://kubohiroya.github.io/a/'},
  ];
  const gaps = findGaps(extensions, new Set(['full', 'japaneseOnly']), [new Set(['full', 'japaneseOnly']), new Set(['full'])]);
  assert.deepEqual([...gaps], [['bare', ['guide', 'sample', 'index']], ['japaneseOnly', ['index']]]);
});

test('separates new gaps from recorded ones that are resolved', () => {
  const found = new Map([['a', ['guide' as const, 'sample' as const]], ['b', ['index' as const]]]);
  const known = new Map([['a', ['guide' as const]], ['c', ['sample' as const]]]);
  assert.deepEqual(compareGaps(found, known), {added: [['a', 'sample'], ['b', 'index']], resolved: [['c', 'sample']]});
});

test('reads the feature index, sample manifests and repository names', () => {
  assert.deepEqual(indexedIds('<tr id="extension-a"><td>…</td></tr><tr id="addon-b"></tr>'), new Set(['a']));
  // A changed page must not read as "every extension is missing".
  assert.throws(() => indexedIds('<p>moved</p>'), /No extensions/);
  assert.equal(hasSample({samples: [{}]}), true);
  for (const empty of [null, {}, {samples: []}]) assert.equal(hasSample(empty), false);
  assert.equal(repositoryName(repository), 'turbowarp-a');
  assert.throws(() => repositoryName('https://example.com/a'), /Unexpected repository/);
});

test('recorded gaps need a known aid and a reason', async () => {
  assert.throws(() => parseKnownGaps('a: {missing: [video], reason: x}'), /missing must list/);
  assert.throws(() => parseKnownGaps('a: {missing: []  , reason: x}'), /missing must list/);
  assert.throws(() => parseKnownGaps('a: {missing: [guide]}'), /reason is required/);
  assert.ok(parseKnownGaps(await readFile(new URL('../extension-guide-gaps.yaml', import.meta.url), 'utf8')).size > 0);
});
