import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {APP_NAME, APP_REPO} from '../scripts/lib/kamishibai-release.ts';
import {pinKamishibai} from '../scripts/lib/pin-kamishibai.ts';
import type {Runner} from '../scripts/lib/release-driver.ts';

const course = 'turbowarp-plus-guides-git';
const story = 'turbowarp-kamishibai-samples-tekona';
const version = '4.0.103';
const bytes = 'published test asset';
const artifact = {filename: 'kamishibai-4.0.103.sb3', size: bytes.length,
  url: 'https://github.com/kubohiroya/turbowarp-kamishibai-app/releases/download/v4.0.103/kamishibai-4.0.103.sb3',
  sha256: createHash('sha256').update(bytes).digest('hex')};
const fixtureDir = await mkdtemp(join(tmpdir(), 'pin-npm-'));
const files = join(fixtureDir, 'package/dist/builder/generated');
await mkdir(files, {recursive: true});
for (const name of ['playback', 'narrative-authoring']) await writeFile(join(files, 'dsl4-' + name + '-runtime-extension.js'), bytes);
const archive = execFileSync('tar', ['-czf', '-', 'package'], {cwd: fixtureDir});
await rm(fixtureDir, {recursive: true});
const tarball = 'https://registry.npmjs.org/' + APP_NAME + '/-/turbowarp-kamishibai-app-' + version + '.tgz';
const download: typeof fetch = async url => {
  const urls = ['playback', 'narrative-authoring'].map(profile =>
    'https://cdn.jsdelivr.net/npm/@kubohiroya/turbowarp-kamishibai-app@' + version +
    '/dist/builder/generated/dsl4-' + profile + '-runtime-extension.js');
  if (url === 'https://registry.npmjs.org/' + APP_NAME.replace('/', '%2f') + '/' + version) {
    return Response.json({name: APP_NAME, version, dist: {tarball,
      integrity: 'sha512-' + createHash('sha512').update(archive).digest('base64')}});
  }
  if (url === tarball) return new Response(new Uint8Array(archive));
  if (urls.includes(String(url))) return new Response(bytes);
  assert.equal(url, artifact.url);
  return new Response(bytes);
};
const run: Runner = async (cmd, options) => {
  if (cmd[0] === 'npm') {
    assert(cmd.includes('--ignore-scripts') && cmd.includes('--package-lock-only'));
    await writeFile(join(options!.cwd!, 'package-lock.json'), JSON.stringify({packages: {
      '': {dependencies: {[APP_NAME]:version}}, ['node_modules/' + APP_NAME]: {version},
    }}));
    return '';
  }
  assert.deepEqual(cmd.slice(0, 2), ['gh', 'api']);
  const path = cmd[2];
  if (path.endsWith('releases/tags/v' + version)) return JSON.stringify({
    tag_name: 'v' + version, draft: false, prerelease: false, published_at: '2026-12-01T00:00:00Z',
    assets: [{name: artifact.filename, size: bytes.length, digest: 'sha256:' + artifact.sha256, browser_download_url: artifact.url}],
  });
  if (path.endsWith('commits/v' + version)) return JSON.stringify({sha: 'a'.repeat(40)});
  assert(path.endsWith('release-metadata/' + version + '.json?ref=' + 'a'.repeat(40)));
  return JSON.stringify({encoding: 'base64', content: Buffer.from(JSON.stringify({version, series: '4.0', state: 'published',
    channel: 'latest', sourceIdentity: 'sha256:' + 'b'.repeat(64), artifact})).toString('base64')});
};

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pin-work-')));
  t.after(() => rm(root, {recursive:true, force:true}));
  for (const repo of [course,story]) {
    await mkdir(join(root,repo));
    await writeFile(join(root,repo,'package.json'), JSON.stringify({name:repo, private:true,
      dependencies: {[APP_NAME]: repo === course ? '4.0.88' : '3.2.5'}}));
    await writeFile(join(root,repo,'app-release.json'), JSON.stringify({repository:'kubohiroya/' + APP_REPO, version:'4.0.88'}));
  }
  await writeFile(join(root,story,'runtime-assets.json'), '{}');
  await writeFile(join(root,course,'package-lock.json'), '{}');
  return {root, read: async (repo: string, name = 'app-release.json') => JSON.parse(await readFile(join(root,repo,name),'utf8'))};
}

test('only an explicit application changes one course, including its exact lock and versioned URL', async t => {
  const {root, read} = await fixture(t);
  const pin = (apply: boolean) => pinKamishibai(root, course, version, apply, run, download);
  assert.equal((await pin(false)).files.length, 3);
  assert.equal((await read(course)).version, '4.0.88');
  assert.deepEqual(await read(course,'package-lock.json'), {});
  await pin(true);
  assert.deepEqual((await read(course)).artifact, artifact);
  assert.equal((await read(course,'package.json')).dependencies[APP_NAME], version);
  assert.equal((await read(course,'package-lock.json')).packages['node_modules/' + APP_NAME].version, version);
  assert.deepEqual((await pin(true)).files, []);
  assert.equal((await read(story)).version, '4.0.88');
});

test('a story can change its 4.0 base while leaving the independent 3.2 builder untouched', async t => {
  const {root, read} = await fixture(t);
  const result = await pinKamishibai(root, story, version, true, run, download);
  assert.deepEqual(result.files, [join(root,story,'app-release.json'), join(root,story,'runtime-assets.json')]);
  assert.equal((await read(story,'runtime-assets.json')).playback.sha256, artifact.sha256);
  assert.deepEqual((await pinKamishibai(root, story, version, true, run, download)).files, []);
  assert.equal((await read(story)).version, version);
  assert.equal((await read(story,'package.json')).dependencies[APP_NAME], '3.2.5');
  assert.equal((await read(course)).version, '4.0.88');
});

test('aliases, ranges, wrong targets, modified bytes and lock failures never change a work', async t => {
  const {root, read} = await fixture(t);
  for (const invalid of ['latest','4.0.x','4.0.103-rc.1','^4.0.103','v4.0.103','3.2.5']) {
    await assert.rejects(pinKamishibai(root, course, invalid, true, run, download), /完全な版番号/);
  }
  await assert.rejects(pinKamishibai(root, '../' + story, version, true, run, download), /リポジトリ名/);
  await assert.rejects(pinKamishibai(root, course, version, true, run, async () => new Response(bytes.toUpperCase())));
  await assert.rejects(pinKamishibai(root, course, version, true, async (cmd, opts) => {
    if (cmd[0] === 'npm') throw Error('offline');
    return run(cmd,opts);
  }, download), /offline/);
  assert.equal((await read(course)).version, '4.0.88');
  assert.equal((await read(course,'package.json')).dependencies[APP_NAME], '4.0.88');
  assert.deepEqual(await read(course,'package-lock.json'), {});
});

test('a missing or incorrect runtime cannot advance a work pin', async t => {
  const {root, read} = await fixture(t);
  for (const suffix of ['/' + version, '.tgz', 'playback-runtime-extension.js', 'narrative-authoring-runtime-extension.js']) {
    const fetchAsset: typeof fetch = url =>
      String(url).endsWith(suffix)
        ? Promise.resolve(new Response('changed')) : download(url);
    await assert.rejects(pinKamishibai(root, story, version, true, run, fetchAsset));
    assert.equal((await read(story)).version, '4.0.88');
    assert.deepEqual(await read(story,'runtime-assets.json'), {});
  }
});
