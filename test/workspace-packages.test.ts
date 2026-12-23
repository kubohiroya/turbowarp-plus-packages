import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { loadCatalog } from '../scripts/lib/catalog.ts';
import { workspacePackages } from '../scripts/lib/workspace-packages.ts';

test('lists private workspace samples separately from standalone repositories', async () => {
  const catalog = await loadCatalog();
  const prefix = 'turbowarp-kamishibai-samples-';
  const collection = catalog.entries.find(({ repo }) => repo === 'turbowarp-kamishibai-samples')!;
  assert.equal(collection.npm, null);
  assert.equal(collection.workspacePackages, undefined);
  const repositories = catalog.entries.filter(({ repo }) => repo.startsWith(prefix));
  assert.deepEqual(repositories.map(entry => entry.repo), [
    'lighthouse', 'tekona', 'urashima', 'manju-kowai', 'earthquake', 'my-urashima',
  ].map(name => prefix + name));
  assert(repositories.every(entry => entry.npm === null && entry.category === 'kamishibai'));
  const standalone = repositories.filter(entry => entry.demoUrl);
  assert.deepEqual(standalone.map(entry => new URL(entry.demoUrl!).pathname.split('/').at(-1)), [
    'lighthouse.sb3', 'tekona-4.0.sb3', 'manju-kowai-4.0.sb3', 'tutorial-4.0.sb3', 'my-urashima-4.0.sb3',
  ]);
  assert(standalone.every(entry =>
    new URL(entry.demoUrl!).pathname === `/${entry.repo}/latest/${new URL(entry.demoUrl!).pathname.split('/').at(-1)}` &&
    entry.workPageUrl === `https://kubohiroya.github.io/${entry.repo}/`));
  const repo = repositories.find(entry => entry.repo === prefix + 'urashima')!;
  assert.equal(repo.workPageUrl, 'https://kubohiroya.github.io/turbowarp-kamishibai-samples-urashima/');
  const latest = 'latest/';
  assert.equal(repo.workspacePackages?.works?.[prefix + 'urashima-3']?.projectPath, latest + 'urashima.sb3');
  assert.equal(repo.workspacePackages?.works?.[prefix + 'urashima-4']?.projectPath, latest + 'urashima-4.0.sb3');
  assert.equal(repo.workspacePackages?.works?.[prefix + 'urashima-3']?.pagePath, latest + '#dsl32');
  assert.equal(repo.workspacePackages?.works?.[prefix + 'urashima-4']?.pagePath, latest + '#dsl4');
  const expected = ['urashima-3', 'urashima-4'];
  const manifests = expected.map(id => ({
    path: `packages/${prefix}${id}/package.json`,
    text: JSON.stringify({ name: prefix + id, private: true }),
  }));
  const source = 'https://github.com/owner/samples/tree/revision/';
  const pages = 'https://example.org/samples/';
  const result = workspacePackages([
    ...manifests,
    { path: 'packages/new/package.json', text: JSON.stringify({ name: prefix + 'urashima-new', description: 'New work', private: true }) },
    { path: 'packages/other/package.json', text: JSON.stringify({ name: 'other', private: true }) },
    { path: 'packages/public/package.json', text: JSON.stringify({ name: prefix + 'public' }) },
    { path: 'packages/invalid/package.json', text: '{' },
  ], repo.workspacePackages!, source, pages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.packages.map(p => p.name), [...expected, 'urashima-new'].sort().map(id => prefix + id));
  assert.equal(result.packages.find(p => p.name.endsWith('urashima-3'))?.pageUrl, pages + latest + '#dsl32');
  assert.equal(result.packages.find(p => p.name.endsWith('urashima-4'))?.pageUrl, pages + latest + '#dsl4');
  assert.equal(result.packages.find(p => p.name.endsWith('new'))?.title, 'New work');
  assert.equal(result.packages.find(p => p.name.endsWith('new'))?.pageUrl, undefined);
  const missing = workspacePackages(manifests.slice(1), repo.workspacePackages!, source);
  assert.deepEqual(missing.errors, ['private workspace package not found: ' + prefix + 'urashima-3']);
  assert(missing.packages.every(p => p.pageUrl === undefined));
});


test('lists a work repository once with both DSL editions and the same thumbnail as standalone works', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-workspaces-'));
  try {
    for (const dir of ['scripts/lib', 'site/thumbs', 'data']) await mkdir(join(root, dir), { recursive: true });
    for (const repo of ['samples', 'earthquake']) await writeFile(join(root, 'site/thumbs', repo + '.light.png'), '');
    for (const path of ['scripts/render.ts', 'scripts/lib/relationships.ts']) {
      await copyFile(new URL('../' + path, import.meta.url), join(root, path));
    }
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify({
      generatedAt: '2026-12-02T00:00:00Z', owner: 'owner', scope: '@owner', site: {},
      categories: [{ id: 'kamishibai', title: 'Kamishibai' }],
      packages: [{
        repo: 'samples', label: 'samples', category: 'kamishibai', note: null, errors: [],
        workPageUrl: 'https://example.org/urashima/', workTitle: {en: 'Urashima Taro', ja: '浦島太郎'},
        pages: {enabled: true, live: true, url: 'https://example.org/urashima/'},
        github: {url: 'https://example.org/samples/'},
        revision: { release: { url: 'https://example.org/shared-release/v9' } },
        workspacePackages: [{
          name: 'samples-urashima-4', title: 'Urashima Taro <4>', titleJa: '浦島太郎（4.0）',
          sourceUrl: 'https://example.org/source/', pageUrl: 'https://example.org/urashima/#dsl4',
          demo: {workRuntime: {sb3: '4.0.69', web: '4.0.69'}, projectUrl: 'https://example.org/urashima-4.0.sb3', title: 'Urashima Taro <4>'},
        }, {
          name: 'samples-urashima-3', title: 'DSL 3.2', titleJa: 'DSL 3.2',
          sourceUrl: 'https://example.org/source-3/', pageUrl: 'https://example.org/urashima/#dsl32',
          demo: {projectUrl: 'https://example.org/urashima.sb3', title: 'DSL 3.2'},
        }],
      }, {
        repo: 'earthquake', label: 'earthquake', category: 'kamishibai', note: null, errors: [],
        workPageUrl: 'https://example.org/earthquake/', workTitle: {en: 'Earthquake', ja: '地震だ！頭を守ろう'},
        pages: {enabled: true, live: true, url: 'https://example.org/earthquake/'},
        demo: {projectUrl: 'https://example.org/tutorial-4.0.sb3', title: 'Earthquake'},
        github: {url: 'https://example.org/earthquake/source/', openIssues: 2},
        revision: { release: {url: 'https://example.org/releases/v0.1.0'} },
      }],
    }));
    await promisify(execFile)(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], { timeout: 10000 });
    const html = await readFile(join(root, 'site/kamishibai-works.html'), 'utf8');
    const rows = [...html.matchAll(/<tr data-search=[\s\S]*?<\/tr>/gu)].map(match => match[0]);
    assert.equal(rows.length, 0);
    const works = [...html.matchAll(/<tr data-work=[\s\S]*?<\/tr>/gu)].map(match => match[0]);
    assert.equal(works.length, 2);
    for (const work of works) {
      assert.match(work, /class="demo-play twpe-edit-button twpe-edit-button--small"/);
      assert.match(work, /target="_blank" rel="noopener noreferrer"/);
      assert.match(work, /data-course-story/);
      assert.match(work, /紙芝居を開く/);
    }
    assert.match(works[0], /project_url=https%3A%2F%2Fexample.org%2Furashima-4.0.sb3/);
    assert.match(works[1], /project_url=https%3A%2F%2Fexample.org%2Ftutorial-4.0.sb3/);
    assert.match(works[0], /data-search="[^"]*浦島太郎[^"]*samples-urashima-4/);
    assert.match(works[0], /class="work-source-link" href="https:\/\/example.org\/samples\/"/);
    assert.match(works[0], /href="https:\/\/example.org\/source\/"/);
    assert.match(works[0], /href="https:\/\/example.org\/urashima\/#dsl4"/);
    assert.match(works[0], /href="https:\/\/example.org\/urashima\/#dsl32"/);
    assert.match(works[0], /project_url=https%3A%2F%2Fexample.org%2Furashima.sb3/);
    assert.equal([...html.matchAll(/id="package-samples"/g)].length, 1);
    assert.match(works[0], /src="thumbs\/samples.light.png"/);
    assert.match(works[1], /src="thumbs\/earthquake.light.png"/);
    assert.match(works[0], /配布版の紙芝居 App.*4\.0\.69/);
    assert.match(works[1], /版未確認/);
    assert.match(works[0], /Urashima Taro &lt;4&gt;/);
    assert.match(works[0], /class="work-release-link" href="https:\/\/example.org\/shared-release\/v9"/);
    assert.match(works[1], /地震だ！頭を守ろう/);
    assert.match(works[1], /id="package-earthquake"/);
    assert.match(works[1], /class="work-release-link" href="https:\/\/example.org\/releases\/v0.1.0"/);
    assert.doesNotMatch(works[1], /Repository releases|配布元のリリース一覧/);
    const dashboard = await readFile(join(root, 'site/dashboard.html'), 'utf8');
    assert.match(dashboard, /href="kamishibai-works.html" data-anchors="category-kamishibai-works package-samples work-samples-urashima-4/);
    assert.doesNotMatch(dashboard, /href="courses.html"|<tr data-work=/);
    assert.match(dashboard, /class="stat"><b>2<\/b>/);
    const data = JSON.parse(await readFile(join(root, 'data/dashboard.json'), 'utf8'));
    data.packages[0].workspacePackages.push({
      name: 'earthquake', title: 'Old Earthquake', titleJa: '旧作品名',
      sourceUrl: 'https://example.org/old-source/', pageUrl: 'https://example.org/old-page/',
    });
    data.packages[0].workspacePackages[0].pageUrl = 'javascript:alert(1)';
    data.packages[0].workspacePackages[0].sourceUrl = 'https://user:password@example.org/private/';
    data.packages[0].workspacePackages[0].demo!.projectUrl = 'https://user:password@example.org/private.sb3';
    data.packages[0].workspacePackages[1].demo = null;
    data.packages[1].demo = null;
    data.packages[1].revision.release.url = 'javascript:alert(2)';
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(data));
    await promisify(execFile)(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {timeout: 10000});
    const updated = await readFile(join(root, 'site/kamishibai-works.html'), 'utf8');
    const workRows = [...updated.matchAll(/<tr data-work=[\s\S]*?<\/tr>/gu)].map(match => match[0]);
    assert.equal(workRows.length, 2);
    assert.doesNotMatch(workRows.join(''), /javascript:|user:password|Old Earthquake|old-source|old-page/);
    assert.doesNotMatch(workRows.join(''), /class="demo-play/);
    assert.match(workRows[1], /地震だ！頭を守ろう/);
    assert.match(workRows[1], /class="work-release-link" href="https:\/\/example.org\/earthquake\/source\/releases"/);
    assert.match(workRows[1], /リリース一覧/);
    data.packages[0].github!.url = 'https://user:password@example.org/private/';
    data.packages[0].revision.release.url = 'javascript:alert(2)';
    data.packages[1].github!.url = 'javascript:alert(3)';
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(data));
    await promisify(execFile)(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {timeout: 10000});
    const unsafe = await readFile(join(root, 'site/kamishibai-works.html'), 'utf8');
    const unsafeWorks = [...unsafe.matchAll(/<tr data-work=[\s\S]*?<\/tr>/gu)].map(match => match[0]);
    assert.doesNotMatch(unsafeWorks.join(''), /work-release-link|javascript:|user:password/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
