import { test } from 'node:test';
import assert from 'node:assert/strict';

import { nestedFamilyDependencies, nestedManifestPaths } from '../scripts/lib/dependencies.ts';

const isFamily = (name: string) => name.startsWith('@kubohiroya/');

test('only source manifests below the root are inspected', () => {
  assert.deepEqual(nestedManifestPaths([
    'package.json', 'apps/camera-app/package.json', 'packages/app-extension/package.json',
    'node_modules/x/package.json', 'test/fixtures/a/package.json', 'tests/b/package.json', 'apps/camera-app/release.json',
  ]), ['apps/camera-app/package.json', 'packages/app-extension/package.json']);
});

test('a family version pinned below the root is reported with its location', () => {
  const problems = nestedFamilyDependencies([
    { path: 'apps/camera-app/package.json', text: JSON.stringify({ devDependencies: { '@kubohiroya/turbowarp-zxing': '0.6.0', vite: '8.0.0' } }) },
    { path: 'packages/local-host/package.json', text: JSON.stringify({ dependencies: { typescript: '5.9.3' } }) },
  ], isFamily);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^apps\/camera-app\/package\.json: .*@kubohiroya\/turbowarp-zxing@0\.6\.0$/u);
});

test('an unreadable nested manifest is reported instead of being skipped', () => {
  assert.deepEqual(nestedFamilyDependencies([{ path: 'a/package.json', text: '{' }], isFamily),
    ['a/package.json: package.json is not valid JSON']);
});

test('only a manifest declared as pinned is left out, and a stale declaration is reported', () => {
  const text = JSON.stringify({ dependencies: { '@kubohiroya/turbowarp-kvs': '0.7.3' } });
  const manifests = [{ path: 'course/template/package.json', text }, { path: 'apps/demo/package.json', text }];
  const problems = nestedFamilyDependencies(manifests, isFamily, { 'course/template/package.json': 'learners copy it' });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^apps\/demo\/package\.json: /u);
  assert.deepEqual(nestedFamilyDependencies([], isFamily, { 'gone/package.json': 'moved' }),
    ['catalog.yaml: pinnedManifests names gone/package.json, which is not in the repository']);
});
