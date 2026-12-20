import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {applyEdits, type Edit} from './apply-release-plan.ts';
import {APP_NAME, APP_REPO, isRuntimeWork, publishedAppSnapshot, stablePatch} from './kamishibai-release.ts';
import {runtimeReference} from './kamishibai-loader.ts';
import {runCommand, type Runner} from './release-driver.ts';

async function input(path: string): Promise<Edit> {
  const stat = await lstat(path);
  assert(stat.isFile(), '通常ファイルが必要です: ' + path);
  const before = await readFile(path, 'utf8');
  return {path, before, after: before, mode: stat.mode & 0o777};
}

// Generate the lock away from the checkout. A registry failure must leave all pins untouched.
async function courseLock(manifest: Edit, lock: Edit, version: string, run: Runner) {
  const cwd = await mkdtemp(join(tmpdir(), 'kamishibai-lock-'));
  try {
    await writeFile(join(cwd, 'package.json'), manifest.after);
    await writeFile(join(cwd, 'package-lock.json'), lock.before);
    await run(['npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd});
    lock.after = await readFile(join(cwd, 'package-lock.json'), 'utf8');
    const {packages} = JSON.parse(lock.after);
    assert.equal(packages[''].dependencies[APP_NAME], version);
    assert.equal(packages['node_modules/' + APP_NAME].version, version);
  } finally {
    await rm(cwd, {recursive: true, force: true});
  }
}

// Resolve trust once during an explicit pin. Opening or rebuilding a work never selects a newer release.
async function runtimeAssets(version: string, download: typeof fetch) {
  const response = await download('https://kubohiroya.github.io/turbowarp-plus-packages/extension-trust-v1.json',
    {signal: AbortSignal.timeout(30000)});
  assert(response.ok, '公式の信頼履歴を取得できません。');
  const history = await response.json() as {schemaVersion: number; extensions: {
    url: string; sha256: string; extensionId: string;
  }[]};
  assert.equal(history.schemaVersion, 1);
  const entries = await Promise.all((['playback', 'narrative'] as const).map(async profile => {
    const {source: {url}, id} = runtimeReference(version, profile, '0'.repeat(64));
    const matches = history.extensions.filter(item => item.url === url && item.extensionId === id);
    assert.equal(matches.length, 1, '信頼履歴で配布物を特定できません。' + url);
    const asset = await download(url, {signal: AbortSignal.timeout(60000), redirect: 'error'});
    assert(asset.ok, '公式ランタイムを取得できません。' + url);
    const sha256 = createHash('sha256').update(new Uint8Array(await asset.arrayBuffer())).digest('hex');
    assert.equal(sha256, matches[0].sha256, '公式ランタイムが信頼履歴と一致しません。' + url);
    return [profile, {url, sha256}] as const;
  }));
  return Object.fromEntries(entries);
}

export async function pinKamishibai(reposDir: string, repo: string, version: string, apply = false,
  run: Runner = runCommand, download: typeof fetch = fetch) {
  assert(isRuntimeWork(repo), '紙芝居作品または講座のリポジトリ名を1つ指定してください。');
  assert(stablePatch(version), '公開済みの安定版 4.0.x を完全な版番号で指定してください。');
  const parent = await realpath(reposDir);
  const dir = join(parent, repo);
  assert.equal(await realpath(dir), dir, '対象は指定した親ディレクトリ直下に置いてください。');
  const release = await input(join(dir, 'app-release.json'));
  const previous = JSON.parse(release.before);
  assert(previous.repository === 'kubohiroya/' + APP_REPO && stablePatch(previous.version),
    '紙芝居 App 4.0 の固定記録が必要です。');
  const manifest = await input(join(dir, 'package.json'));
  const pkg = JSON.parse(manifest.before);
  const course = repo.startsWith('turbowarp-plus-guides-');
  const names = course ? [repo] : [repo, repo + '-publication', repo.replace('-samples-', '-') + '-publication'];
  assert(pkg.private === true && names.includes(pkg.name),
    '対象と package.json が一致しません。');
  // The samples can have a separate 3.2 builder. Never replace it with a 4.0 dependency.
  const dep = pkg.dependencies?.[APP_NAME];
  if (course) assert.equal(dep, previous.version, '講座の App 依存と固定記録が一致しません。');
  else assert(dep === undefined || /^3\.2\.\d+$/u.test(dep), 'この作品のビルダー構成は手動で確認してください。');
  const snapshot = await publishedAppSnapshot(version, async path => JSON.parse(await run(['gh', 'api', path])));
  const response = await download(snapshot.artifact.url, {signal: AbortSignal.timeout(60000)});
  assert(response.ok, '公開 SB3 を取得できません。');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, snapshot.artifact.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), snapshot.artifact.sha256);
  const edits: Edit[] = [];
  if (previous.version === version) {
    assert(isDeepStrictEqual(previous, snapshot), '同じ版の公開記録が異なります。上書きしません。');
  } else {
    release.after = JSON.stringify(snapshot, null, 2) + '\n';
    edits.push(release);
    if (course) {
      const lock = await input(join(dir, 'package-lock.json'));
      pkg.dependencies[APP_NAME] = version;
      manifest.after = JSON.stringify(pkg, null, 2) + '\n';
      await courseLock(manifest, lock, version, run);
      edits.push(manifest, lock);
    }
  }
  if (!course) {
    const lock = await input(join(dir, 'runtime-assets.json'));
    const assets = await runtimeAssets(version, download);
    if (previous.version === version) {
      assert(isDeepStrictEqual(JSON.parse(lock.before), assets), '同じ版のランタイム記録が異なります。');
    } else {
      lock.after = JSON.stringify(assets, null, 2) + '\n';
      edits.push(lock);
    }
  }
  if (apply) await applyEdits(edits);
  return {mode: apply ? 'applied' : 'dry-run', repo, from: previous.version, to: version,
    artifact: snapshot.artifact, files: edits.map(e => e.path)};
}
