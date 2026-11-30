import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error The script is plain JavaScript so other repositories can run it without a build.
import { formatChanges, isRanged, lowerManifest } from '../scripts/lowest-dependencies.mjs';

const published: Record<string, string[]> = {
  '@kubohiroya/windows': ['0.2.0', '0.3.0', '0.3.4'],
  '@kubohiroya/loader': ['0.11.1', '0.12.0', '0.16.2'],
  '@kubohiroya/toolchain': ['0.33.4', '0.34.0'],
};
// A fake registry: the lowest listed version the range names by its first bound.
const lowest = (name: string, range: string) => {
  const floor = /(\d+\.\d+\.\d+)/.exec(range)?.[1];
  return published[name]?.find(version => version === floor) ?? null;
};

test('exact, local and tag specifications are not ranges', () => {
  for (const range of ['1.2.3', 'v1.2.3', '1.2.3-rc.1', 'file:../x', 'workspace:*', 'git+https://x/y.git', 'github:a/b', 'latest', '*', 'npm:other@1'])
    assert.equal(isRanged(range), false, range);
  for (const range of ['^0.3.0', '~1.2.0', '>=0.11.1 <0.12.0 || 0.12.0', '0.32.0 || 0.33.4'])
    assert.equal(isRanged(range), true, range);
});

test('ranged dependencies are pinned to the lower bound, and a ranged peer through the devDependency', () => {
  const manifest = {
    name: 'lib',
    dependencies: { '@kubohiroya/toolchain': '^0.33.4', '@kubohiroya/exact': '1.0.0', 'external': '^2.0.0' },
    peerDependencies: { '@kubohiroya/loader': '>=0.11.1 <0.12.0 || 0.12.0', '@kubohiroya/windows': '^0.3.0', react: '^18' },
    devDependencies: { '@kubohiroya/loader': '0.16.2', typescript: '^6' },
  };
  const before = JSON.stringify(manifest);
  const { manifest: next, changes, unresolved } = lowerManifest(manifest, lowest);
  assert.equal(JSON.stringify(manifest), before, 'the input is not modified');
  assert.deepEqual(unresolved, []);
  assert.deepEqual(next.dependencies, { '@kubohiroya/toolchain': '0.33.4', '@kubohiroya/exact': '1.0.0', external: '^2.0.0' });
  assert.deepEqual(next.peerDependencies, manifest.peerDependencies, 'the declared peer range is what is being checked');
  assert.deepEqual(next.devDependencies, { '@kubohiroya/loader': '0.11.1', typescript: '^6', '@kubohiroya/windows': '0.3.0' });
  assert.deepEqual(changes.map((c: { field: string; name: string; version: string }) => [c.field, c.name, c.version]), [
    ['dependencies', '@kubohiroya/toolchain', '0.33.4'],
    ['peerDependencies', '@kubohiroya/loader', '0.11.1'],
    ['peerDependencies', '@kubohiroya/windows', '0.3.0'],
  ]);
  assert.match(formatChanges({ changes, unresolved }), /devDependencies で入れる/);
});

test('a range with no published version is reported, and a peer that is also a dependency is lowered once', () => {
  const { changes, unresolved } = lowerManifest({
    dependencies: { '@kubohiroya/windows': '^0.3.0', '@kubohiroya/missing': '^9.0.0' },
    peerDependencies: { '@kubohiroya/windows': '^0.3.0' },
  }, lowest);
  assert.deepEqual(changes.map((c: { field: string }) => c.field), ['dependencies']);
  assert.deepEqual(unresolved, [{ field: 'dependencies', name: '@kubohiroya/missing', range: '^9.0.0' }]);
  assert.match(formatChanges({ changes, unresolved }), /該当する公開版なし/);
});

test('another scope can be selected', () => {
  const { changes } = lowerManifest({ dependencies: { '@kubohiroya/windows': '^0.3.0', '@other/x': '^1.0.0' } },
    (name: string) => name === '@other/x' ? '1.0.0' : null, { scope: '@other/' });
  assert.deepEqual(changes.map((c: { name: string }) => c.name), ['@other/x']);
});
