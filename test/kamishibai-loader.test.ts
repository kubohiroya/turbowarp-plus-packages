import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runtimeReference, bindRuntime} from '../scripts/lib/kamishibai-loader.ts';

const id = 'kubohiroyakamishibai4';
const digest = 'ab'.repeat(32);
test('rejects aliases, malformed versions and invalid digests', () => {
  for (const version of ['latest', 'next', '4.0', '4.0.01', '4.0.113-rc.1', '4.0.113/../latest']) {
    assert.throws(() => runtimeReference(version, 'authoring', digest));
  }
  assert.throws(() => runtimeReference('4.0.113', 'playback', 'bad'));
});
test('only the requested runtime is replaced and existing pins cannot drift', () => {
  for (const profile of ['playback', 'authoring', 'narrative'] as const) {
    const spec = runtimeReference('4.0.103', profile, digest);
    assert(spec.source.url.includes('turbowarp-kamishibai-app@4.0.103/'));
    const project: Record<string, any> = {extensions: [id, 'other'], extensionURLs: {[id]: 'data:...', other: 'custom'}};
    bindRuntime(project, spec);
    bindRuntime(project, spec);
    assert.deepEqual(project.extensionURLs, {other: 'custom'});
    assert.deepEqual(project.turboWarpPlus.extensions, [spec]);
    assert.throws(() => bindRuntime(project, runtimeReference('4.0.113', profile, digest)));
  }
});
