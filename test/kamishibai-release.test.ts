import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyReleasePlan } from '../scripts/lib/apply-release-plan.ts';
import { loadCatalog } from '../scripts/lib/catalog.ts';
import { APP_NAME, APP_REPO, appPreparation, assertWorkManifest, publishedAppSnapshot } from '../scripts/lib/kamishibai-release.ts';
import { resolveContracts } from '../scripts/lib/release-contract.ts';
import { validateExecution } from '../scripts/lib/release-execution.ts';
import { createDownstreamReleasePlan, createReleasePlan } from '../scripts/lib/release-plan.ts';
import type { DashboardPackage, DashboardReport, Dependency } from '../scripts/lib/types.ts';

const dep = (range: string, name = APP_NAME): Dependency =>
  ({ name, range, family: true, kind: 'prod', local: false, stale: false });
const pkg = (repo: string, version: string, ...dependencies: Dependency[]): DashboardPackage => ({
  repo, label: repo, category: 'library', note: null, errors: [], dependencies,
  manifest: { name: `@kubohiroya/${repo}`, version, private: false, license: null },
  npm: { name: `@kubohiroya/${repo}`, published: true, latest: version, versions: [version] },
  revision: {
    state: 'unreleased', head: { oid: 'a'.repeat(40), committedDate: '2026-12-17T00:00:00Z' },
    tag: { name: `v${version}`, oid: 'b'.repeat(40), committedDate: null }, release: null, aheadBy: 1,
  },
});
const report = (...packages: DashboardPackage[]): DashboardReport => ({
  generatedAt: '2026-12-18T00:00:00Z', owner: 'kubohiroya', scope: '@kubohiroya', site: {}, categories: [], packages,
});

test('only the App leaves the catalog hold and stays on patch with ahead commits and no --patch', async () => {
  const catalog = await loadCatalog();
  const hold = (repo: string) => catalog.entries.find(entry => entry.repo === repo)!.releaseHold;
  assert.equal(hold(APP_REPO), undefined);
  assert(hold('turbowarp-plus-desktop'));
  assert(hold('turbowarp-kamishibai-samples'));
  const app = pkg(APP_REPO, '4.0.2');
  const data = report(app);
  assert.equal(createReleasePlan(data, APP_NAME).steps[0].nextVersion, '4.0.3');
  app.npm!.versions!.push('4.0.3');
  assert.equal(createDownstreamReleasePlan(data, APP_REPO, { keepDependencies: true }).steps[0].nextVersion, '4.0.4');
  app.manifest!.version = '4.0.4';
  assert.equal(createReleasePlan(data, APP_REPO).steps[0].versionChange, 'prepared');
});

test('a different series, RC or stale checkout cannot produce an App release', () => {
  for (const [current, published] of [['4.1.0', '4.0.2'], ['4.0.3-rc.1', '4.0.2'], ['3.2.5', '3.2.5'],
    ['4.0.2', '4.0.3'], ['4.0.2', '5.0.0'], ['4.0.2', '4.0.2-rc.5']]) {
    const app = pkg(APP_REPO, published);
    app.manifest!.version = current;
    const plan = createDownstreamReleasePlan(report(app), APP_REPO, { patch: true });
    assert.equal(plan.ready, false);
    assert.equal(plan.steps[0].nextVersion, null);
    assert.deepEqual(plan.publishTargets, []);
  }
});

test('legacy works stay untouched even as roots or via a second dependency, and 4.0 pins stay exact', () => {
  for (const range of ['3.2.5', '^3.2.5', '~3.2.0', '3.2.x', '>=3.2.0 <3.3.0', '3.2.5 || 4.0.2', 'latest']) {
    const tool = dep('^0.10.1', '@kubohiroya/tool');
    const data = report(pkg('tool', '0.10.2'), pkg(APP_REPO, '4.0.2', tool),
      pkg('legacy', '1.2.3', dep(range), tool), pkg('current', '1.0.0', dep('4.0.2')));
    const plan = createDownstreamReleasePlan(data, ['tool', APP_REPO, 'legacy'], { dependenciesOnly: true });
    assert.equal(plan.ready, true);
    assert.deepEqual(plan.order, ['tool', APP_REPO, 'current']);
    assert.equal(plan.steps[1].dependencyUpdates[0].to, '^0.10.2');
    assert.equal(plan.steps[2].dependencyUpdates[0].to, '4.0.3');
    assert.deepEqual(plan.held?.map(h => h.repo), ['legacy']);
    assert.deepEqual(createReleasePlan(data, 'legacy').order, []);
    assert.throws(() => assertWorkManifest({ name: 'legacy', devDependencies: { [APP_NAME]: range } }), /維持/);
  }
});

test('App releases leave work runtimes fixed in both directions, including multi-root plans', () => {
  const course = pkg('turbowarp-plus-guides-editor', '1.0.0', dep('4.0.1'));
  const story = pkg('turbowarp-kamishibai-samples-tekona', '1.0.0', dep('4.0.2'));
  const data = report(pkg(APP_REPO, '4.0.2'), course, story);
  const before = structuredClone(data);
  const plan = createDownstreamReleasePlan(data, APP_REPO);
  assert.deepEqual(plan.order, [APP_REPO]);
  assert.equal(plan.steps[0].nextVersion, '4.0.3');
  assert.deepEqual(plan.held?.map(h => h.repo), [story.repo, course.repo]);
  for (const work of [story,course]) {
    assert.deepEqual(createReleasePlan(data, work.repo).order, [work.repo]);
    const mixed = createDownstreamReleasePlan(data, [APP_REPO, work.repo], {reconcile: true});
    assert.deepEqual(mixed.steps.find(s => s.repo === work.repo)?.dependencyUpdates, []);
  }
  assert.deepEqual(data, before);
  for (const range of ['latest', '^4.0.1', '4.0.x', '3.2.5']) {
    course.dependencies = [dep(range)];
    assert.throws(() => assertWorkManifest({name: course.repo, dependencies: {[APP_NAME]: range}}), /維持/);
    assert.deepEqual(createReleasePlan(data, course.repo).order, []);
  }
});

test('other course dependencies can move, but an old App update is refused before execution or apply', async () => {
  const tool = pkg('tool', '1.0.0');
  const course = pkg('turbowarp-plus-guides-editor', '1.0.0', dep('4.0.2'), dep('1.0.0', '@kubohiroya/tool'));
  course.manifest = { name: course.repo, private: true, version: null, license: null };
  course.npm = { name: null, published: false, notAPackage: true };
  const data = report(pkg(APP_REPO, '4.0.2'), tool, course);
  const plan = createDownstreamReleasePlan(data, [APP_REPO, 'tool']);
  const [app, , guide] = plan.steps;
  assert.deepEqual(guide.dependencyUpdates.map(u => u.name), [tool.manifest!.name]);
  const cfg = resolveContracts(plan, (repository, _, file) => {
    if (repository === guide.repository) return JSON.stringify({
      name: guide.name, private: true, dependencies: { [APP_NAME]: '4.0.2' },
      scripts: { 'prepare:app': 'setup', build: 'build', 'check:talk': 'talk', 'check:dsl': 'dsl' },
    });
    if (file === 'package.json') return JSON.stringify({ name: repository === app.repository ? APP_NAME : tool.manifest!.name, version: repository === app.repository ? '4.0.2' : '1.0.0',
      packageManager: 'pnpm@11.28.8', scripts: { build: 'site', 'verify:release': 'verify' } });
    return "on: { push: { tags: ['v*'] } }\njobs:\n  publish:\n    permissions: { id-token: write }\n    steps:\n      - run: npm publish\n";
  });
  validateExecution(plan, cfg);
  assert.deepEqual(cfg.repositories[app.repository].prepare![0], appPreparation);
  assert.equal(guide.nextVersion, null);
  assert.equal(guide.action, 'update-only');
  assert.deepEqual(cfg.repositories[guide.repository].verify, [['npm', 'run', 'check:talk'], ['npm', 'run', 'check:dsl']]);
  for (const mutate of [
    () => { app.nextVersion = '4.1.0'; },
    () => { guide.dependencyUpdates.push({field: 'dependencies', name: APP_NAME, upstreamRepo: APP_REPO,
      from: '4.0.2', to: '4.0.3', targetVersion: '4.0.3', source: 'planned'}); },
    () => { guide.dependencyUpdates[0].name = APP_NAME; },
  ]) {
    const copy = structuredClone(plan.steps);
    mutate();
    assert.throws(() => validateExecution(plan, cfg), /紙芝居 App/);
    await assert.rejects(applyReleasePlan(plan, '/nonexistent'), /紙芝居 App/);
    Object.assign(app, copy[0]);
    Object.assign(guide, copy[2]);
  }
  cfg.repositories[app.repository].prepare = [];
  assert.throws(() => validateExecution(plan, cfg), /準備手順/);
});

test('course snapshot requires a published stable App, matching source commit and frozen SB3', async () => {
  const version = '4.0.104';
  const sha = 'a'.repeat(40);
  const filename = `kamishibai-${version}.sb3`;
  const url = `https://github.com/kubohiroya/${APP_REPO}/releases/download/v${version}/${filename}`;
  const artifact = { filename, sha256: 'b'.repeat(64), size: 100, url };
  const metadata = { version, series: '4.0', state: 'frozen', channel: 'latest', sourceIdentity: `sha256:${'c'.repeat(64)}`, artifact };
  const release = {
    tag_name: `v${version}`, draft: false, prerelease: false, published_at: '2026-12-18T00:00:00Z',
    assets: [{ name: filename, size: 100, digest: `sha256:${artifact.sha256}`, browser_download_url: url }],
  };
  const get = async <T>(path: string) => {
    if (path.endsWith(`/releases/tags/v${version}`)) return release as T;
    if (path.endsWith(`/commits/v${version}`)) return { sha } as T;
    assert(path.endsWith(`/release-metadata/${version}.json?ref=${sha}`));
    return { encoding: 'base64', content: Buffer.from(JSON.stringify(metadata)).toString('base64') } as T;
  };
  assert.deepEqual((await publishedAppSnapshot(version, get, sha)).artifact, artifact);
  await assert.rejects(publishedAppSnapshot(version, get, 'd'.repeat(40)));
  await assert.rejects(publishedAppSnapshot('3.2.5', get));
  release.assets[0].browser_download_url = url.replace('download/v' + version, 'latest/download');
  await assert.rejects(publishedAppSnapshot(version, get), /公開 SB3/);
  release.assets[0].browser_download_url = url;
  release.draft = true;
  await assert.rejects(publishedAppSnapshot(version, get), /公開安定版/);
  release.draft = false;
  release.assets[0].digest = 'sha256:bad';
  await assert.rejects(publishedAppSnapshot(version, get), /公開 SB3/);
});
