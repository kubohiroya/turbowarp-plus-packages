import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadCatalog } from '../scripts/lib/catalog.ts';
import type { DashboardPackage, DashboardReport } from '../scripts/lib/types.ts';

test('dashboard separates runnable extensions, support and forks without losing category relationships', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-groups-'));
  try {
    const catalog = await loadCatalog(fileURLToPath(new URL('../catalog.yaml', import.meta.url)));
    const packages: DashboardPackage[] = catalog.entries.map((entry) => ({
      repo: entry.repo, label: entry.label, category: entry.category,
      dashboardGroup: entry.dashboardGroup, availability: entry.availability, note: null, errors: [],
      workPageUrl: entry.workPageUrl, practiceFor: entry.practiceFor, workTitle: entry.workTitle,
      manifest: {name: entry.npm, private: false, version: null, license: null},
    }));
    // A held, unpublished extension still belongs with runnable extensions.
    packages.find((pkg) => pkg.repo === 'turbowarp-runtime-expression')!.editorCatalogHold = 'not published yet';
    const deprecated = packages.find((pkg) => pkg.repo === 'turbowarp-3d-scene-dsl')!;
    deprecated.npm = {name: deprecated.manifest!.name!, published: true, deprecated: 'replaced',
      latest: '0.1.0'};
    // A new domain without an explicit role stays visible under support.
    packages.push({repo: 'future-library', label: 'future-library', category: 'future', note: null, errors: []});
    const report: DashboardReport = {
      owner: catalog.owner, scope: catalog.scope, generatedAt: '2026-11-21', site: {},
      categories: [...catalog.categories, {id: 'future', title: 'Future'}], packages,
    };
    for (const directory of ['scripts/lib', 'data', 'site']) await mkdir(join(root, directory), {recursive: true});
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    for (const file of ['render.ts', 'lib/relationships.ts']) {
      await copyFile(new URL(`../scripts/${file}`, import.meta.url), join(root, 'scripts', file));
    }
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));
    const result = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {
      cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    const html = await readFile(join(root, 'site/dashboard.html'), 'utf8');
    // The entry page links to sections of the extensions page and forwards the dashboard's former bookmarks.
    const extensions = await readFile(join(root, 'site/extensions.html'), 'utf8');
    const portal = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
    const apps = await readFile(join(root, 'site/apps.html'), 'utf8');
    const develop = await readFile(join(root, 'site/develop.html'), 'utf8');
    for (const [, id] of portal.matchAll(/href="apps\.html#([^"]+)"/g))
      assert.ok(apps.includes(` id="${id}"`), `Missing apps section ${id}`);
    const sections = [...portal.matchAll(/href="extensions\.html#([^"]+)"/g)].map(([, id]) => id!);
    assert.equal(new Set(sections).size, 6);
    assert.doesNotMatch(portal, /href="dashboard\.html#/);
    const menu = portal.match(/<nav aria-label="TurboWarp Plus">([\s\S]*?)<\/nav>/)?.[1] ?? '';
    assert.deepEqual([...menu.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), [
      'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html',
      'courses.html',
      'https://kubohiroya.github.io/turbowarp-kamishibai-app/',
      'apps.html',
      'extensions.html',
      'develop.html',
    ]);
    for (const id of sections) {
      assert.ok(extensions.includes(` id="${id}"`), `Missing extensions section ${id}`);
      // Links made while the dashboard was the only list keep working.
      assert.ok(html.includes(` id="${id}"`), `Missing dashboard section ${id}`);
    };
    const bookmarks = new RegExp(portal.match(/if \(\/(.+)\/\.test\(location\.hash\)\)/)![1]!);
    for (const id of ['category-courses', 'package-turbowarp-kvs', 'package-list', 'work-turbowarp', 'group-heading-forks', 'relationships-camera'])
      assert.match(`#${id}`, bookmarks);
    for (const id of ['apps', 'extensions', 'develop', 'main']) assert.doesNotMatch(`#${id}`, bookmarks);
    for (const repo of ['stick-figure-draw', 'teachable-machine-training']) {
      const row = html.split(`data-repo="${repo}"`)[1]?.split('</tr>')[0];
      assert.ok(row?.includes(`>${repo}</a>`), `Missing package name for ${repo}`);
    }
    const list = html.slice(html.indexOf('<section id="package-list"'), html.indexOf('</main>'));
    const groups = new Map([...list.matchAll(/<div class="package-group" data-package-group="([^"]+)"[\s\S]*?(?=<div class="package-group"|$)/g)]
      .map(([body, id]) => [id, body]));
    assert.deepEqual([...groups.keys()], ['use', 'works', 'learn', 'extensions', 'editor', 'toolchain', 'infrastructure', 'forks']);
    const categoriesFor = (group: string) =>
      [...groups.get(group)!.matchAll(/<section data-category="([^"]+)"/g)].map(([, id]) => id);
    assert.deepEqual(categoriesFor('use'), ['foundation', 'kamishibai', 'auxiliary-tools', 'measurement-apps', 'communication-apps', 'project-library']);
    assert.deepEqual(categoriesFor('works'), ['kamishibai-works']);
    assert.deepEqual(categoriesFor('learn'), ['education', 'courses']);
    assert.doesNotMatch(html, /<tr data-work=/);
    const stories = await readFile(join(root, 'site/kamishibai-works.html'), 'utf8');
    const courses = await readFile(join(root, 'site/courses.html'), 'utf8');
    assert.match(stories, /<h1[^>]*><span lang="en">Kamishibai Works<\/span><span lang="ja">紙芝居作品/);
    assert.match(courses, /<h1[^>]*><span lang="en">Courses<\/span><span lang="ja">講座一覧/);
    for (const [file, page] of [['dashboard', html], ['apps', apps], ['develop', develop], ['extensions', extensions], ['kamishibai-works', stories], ['courses', courses]]) {
      if (!['apps', 'develop', 'extensions'].includes(file!)) {
      assert.match(page, /data-filter="stale-family".*更新あり（ファミリー内）/);
      assert.match(page, /data-filter="stale-external".*更新あり（ファミリー外）/);
      assert.match(page, /id="external".*ファミリー外の依存もすべて表示/);
      }
      assert.doesNotMatch(page, /他社/);
      const nav = page.match(/<nav class="page-nav"[\s\S]*?<\/nav>/)![0];
      assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(([, href]) => href),
        ['apps.html', 'extensions.html', 'kamishibai-works.html', 'courses.html', 'curriculum/index.html', 'glossary.html', 'develop.html', 'dashboard.html']);
      assert.ok(nav.includes(`href="${file}.html" aria-current="page"`));
      assert.equal(nav.match(/aria-current="page"/g)?.length, 1);
      assert.match(page, /<input id="q" type="search"/);
    }
    const workRepos = (page: string) => [...page.matchAll(/<tr data-work="([^"]+)"/g)].map(([, repo]) => repo);
    assert.deepEqual(workRepos(stories), packages.filter(pkg => pkg.category === 'kamishibai' && pkg.workPageUrl && !pkg.practiceFor).map(pkg => pkg.repo));
    const urashima = stories.match(/<tr data-work="turbowarp-kamishibai-samples-urashima"[\s\S]*?<\/tr>/)![0];
    assert.match(urashima, /実習用ファイル[\s\S]*>my-urashima<\/a>/);
    assert.match(urashima, /id="package-turbowarp-kamishibai-samples-my-urashima"/);
    assert.doesNotMatch(stories, /data-work="turbowarp-kamishibai-samples-my-urashima"/);
    assert.deepEqual(workRepos(courses), packages.filter(pkg => pkg.category === 'courses').map(pkg => pkg.repo));
    const repos = (group: string) => [...groups.get(group)!.matchAll(/<tr [^>]*data-repo="([^"]+)"/g)].map(([, repo]) => repo!);
    // The extensions page lists the dashboard's working extensions, without development state.
    const listed = [...extensions.matchAll(/<tr [^>]*data-repo="([^"]+)"/g)].map(([, repo]) => repo);
    const unimplemented = ['turbowarp-photogrammetry', 'turbowarp-visual-tracking'];
    for (const repo of unimplemented) assert.ok(repos('extensions').includes(repo), repo);
    assert.deepEqual(listed, repos('extensions').filter((repo) => !unimplemented.includes(repo)));
    const needSetup = [...extensions.matchAll(/<tr [^>]*data-repo="([^"]+)"[\s\S]*?<\/tr>/g)]
      .filter(([row]) => row.includes('>設定が必要<')).map(([, repo]) => repo).sort();
    assert.deepEqual(needSetup, packages.filter((pkg) => pkg.availability === 'setup').map((pkg) => pkg.repo).sort());
    assert.equal(needSetup.length, 7);
    assert.ok(needSetup.includes('turbowarp-chat'));
    assert.deepEqual([...extensions.matchAll(/<section data-category="([^"]+)"/g)].map(([, id]) => id), categoriesFor('extensions'));
    assert.match(extensions, /<h1[^>]*><span lang="en">Extensions<\/span><span lang="ja">拡張</);
    assert.match(extensions, /<turbowarp-plus-header [^>]*section="extensions"/);
    assert.match(apps, /<turbowarp-plus-header [^>]*section="apps"/);
    assert.match(develop, /<turbowarp-plus-header [^>]*section="develop"/);
    assert.match(stories, /<turbowarp-plus-header [^>]*section="kamishibai"/);
    assert.match(extensions, /href="dashboard\.html#package-turbowarp-browser-storage"/);
    assert.doesNotMatch(extensions, /data-filter=|class="stats"|<dialog|id="external"/);
    // Only the family menu's anchor moves; package and category anchors stay on the dashboard.
    assert.doesNotMatch(html, /data-anchors="[^"]*(?:package|category)-/);
    assert.match(html, /href="extensions\.html" data-anchors="group-heading-extensions"/);
    assert.ok(repos('use').includes('stick-figure-draw'));
    assert.ok(repos('use').includes('teachable-machine-training'));
    assert.ok(repos('extensions').includes('turbowarp-teachable-machine'));
    assert.ok(repos('extensions').includes('turbowarp-browser-storage'));
    assert.equal(repos('extensions').length, 55);
    for (const slug of ['events', 'clones', 'table', 'arrays', 'collections', 'data-observer', 'chat-ui', 'chat', 'structured-data-visualizer']) {
      assert.ok(listed.includes('turbowarp-' + slug), slug);
    }
    assert.equal(repos('infrastructure').length, 23);
    assert.ok(repos('infrastructure').includes('turbowarp-plus-site-header'));
    assert.ok(!repos('use').includes('turbowarp-plus-site-header'));
    assert.match(groups.get('use')!,/計測・空間・動作認識アプリ/);
    assert.match(groups.get('use')!,/通信・接続アプリ/);
    assert.match(groups.get('use')!,/公開プロジェクト集/);
    assert.doesNotMatch(groups.get('use')!,/data-category="in-development"/);
    assert.ok(repos('learn').includes('turbowarp-plus-curriculum'));
    assert.match(groups.get('use')!,/補助ツール/);
    assert.ok(repos('infrastructure').includes('turbowarp-kamishibai-site-navigation'));
    assert.equal(repos('forks').length, 6);
    assert.ok(repos('forks').includes('rubygana'));
    for (const repo of ['turbowarp-title-menu', 'turbowarp-runtime-expression', 'turbowarp-named-data',
      'turbowarp-named-functions', 'turbowarp-named-values', 'turbowarp-jotai-adapter', 'turbowarp-react-islands', 'turbowarp-diagnostic-overlay', 'turbowarp-compute']) {
      assert.ok(repos('extensions').includes(repo), repo);
    }
    for (const repo of ['turbowarp-extension-template', 'turbowarp-extension-manifest', 'vite-plugin-turbowarp-extension',
      'turbowarp-extension-tools', 'turbowarp-extension-data-editor',
      'turbowarp-document-source', 'turbowarp-app-shell', 'turbowarp-runtime-adapter', 'turbowarp-extension-loader',
      'turbowarp-extension-security-dialog',
      'turbowarp-plus-editor-windows', 'turbowarp-plus-editor-project-model', 'turbowarp-plus-editor-variable-table',
      'turbowarp-live-reload-controller', 'turbowarp-sb3-save-format', 'turbowarp-scene-graph', 'qrcode-structured-append', 'turbowarp-algorithm-trace',
      'webrtc-group-chat', 'webrtc-air-hockey', 'future-library']) {
      assert.ok(repos('infrastructure').includes(repo), repo);
    }
    assert.ok(repos('toolchain').includes('turbowarp-app-template'));
    // The dashboard lists the whole family once.
    const rows = [...groups.keys()].flatMap(repos);
    const live = packages.map((pkg) => pkg.repo).filter((repo) => repo !== deprecated.repo).sort();
    assert.deepEqual([...rows].sort(), live);
    // Every package is on exactly one page by purpose as well, so none is left out.
    const tableRepos = (page: string) => [...page.matchAll(/<tr [^>]*data-repo="([^"]+)"/g)].map(([, repo]) => repo!);
    const byPurpose = [...tableRepos(apps), ...tableRepos(develop), ...tableRepos(extensions), ...workRepos(stories), ...workRepos(courses),
      ...[...stories.matchAll(/class="practice-file" id="package-([^"]+)"/g)].map(([, repo]) => repo),
      'turbowarp-plus-curriculum']; // its own site, curriculum/, built from another repository
    assert.deepEqual([...byPurpose].sort(), live);
    assert.deepEqual(tableRepos(apps), repos('use'));
    for (const repo of unimplemented) assert.ok(tableRepos(develop).includes(repo), repo);
    // Each contents list has the sections of its own page and nothing else.
    for (const page of [apps, develop, extensions, html]) {
      const listed = [...page.slice(page.indexOf('id="package-list"')).matchAll(/<section data-category="([^"]+)"/g)].map(([, id]) => id);
      assert.ok(listed.length > 1);
      assert.deepEqual([...page.matchAll(/data-category-link="([^"]+)"/g)].map(([, id]) => id), listed);
    }
    for (const page of [apps, develop]) assert.doesNotMatch(page, /data-filter=|class="stats"|<dialog|id="external"/);
    assert.ok(workRepos(stories).includes('turbowarp-kamishibai-samples-urashima'));
    assert.ok(!repos('use').includes('turbowarp-kamishibai-samples-urashima'));
    assert.ok(!rows.includes(deprecated.repo));
    assert.doesNotMatch(html, /Development Packages|開発用パッケージ/);
    assert.match(groups.get('extensions')!, /共通機能・UI/);
    assert.match(groups.get('infrastructure')!, /拡張開発基盤/);
    const listCategories = [...list.matchAll(/<section data-category="([^"]+)"/g)].map(([, id]) => id);
    const tocCategories = [...html.matchAll(/data-category-link="([^"]+)"/g)].map(([, id]) => id);
    assert.deepEqual(tocCategories, listCategories);
    assert.equal(new Set(listCategories).size, listCategories.length);
    // Both role-specific sections open the unchanged, complete domain graph.
    assert.equal([...list.matchAll(/data-graph-open="relationships-camera"/g)].length, 2);
    const graph = html.match(/<dialog[^>]*id="relationships-camera"[\s\S]*?<\/dialog>/)![0];
    assert.match(graph, /data-repo="turbowarp-camera-source"/);
    assert.match(graph, /data-repo="qrcode-structured-append"/);
    assert.equal([...html.matchAll(/<dialog[^>]*id="relationships-camera"/g)].length, 1);
    assert.doesNotMatch(html, /data-category-cycles/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
