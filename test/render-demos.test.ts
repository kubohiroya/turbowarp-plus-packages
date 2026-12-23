import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import type { DashboardPackage, DashboardReport } from '../scripts/lib/types.ts';

test('Demo precedes Issues and opens only available SB3s in TurboWarp-Plus-Editor in a new tab', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-demos-'));
  const projectUrl = 'https://example.org/samples/hello-world.sb3?x=1&y=2';
  const title = 'Hello "world" <demo>';
  const pkg = (repo: string): DashboardPackage => ({ repo, label: repo, category: 'data', note: null, errors: [] });
  const report: DashboardReport = {
    generatedAt: '2026-10-27T00:00:00Z', owner: 'test', scope: '@test', site: {},
    categories: [{ id: 'data', title: 'Data' }],
    packages: [
      { ...pkg('ready'), demo: { projectUrl, title } },
      pkg('missing'),
      { ...pkg('unpublished'), demo: null },
      { ...pkg('invalid'), demo: { projectUrl: 'javascript:alert(1)', title: 'Unsafe' } },
    ],
  };
  try {
    for (const directory of ['scripts', 'data', 'site']) await mkdir(join(root, directory));
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await copyFile(new URL('../scripts/render.ts', import.meta.url), join(root, 'scripts/render.ts'));
    await mkdir(join(root, 'scripts/lib'), { recursive: true });
    await copyFile(new URL('../scripts/lib/relationships.ts', import.meta.url), join(root, 'scripts/lib/relationships.ts'));
    async function render() {
      await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));
      const result = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {
        cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', timeout: 10000,
      });
      assert.equal(result.status, 0, result.stderr);
      return readFile(join(root, 'site/dashboard.html'), 'utf8');
    }
    const html = await render();
    assert.match(html, /<th><span lang="en">Demo<\/span><span lang="ja">Demo<\/span><\/th><th><span lang="en">Issues/);
    const rows = [...html.matchAll(/<tr data-search=[\s\S]*?<\/tr>/g)].map(match => match[0]);
    assert.equal(rows.length, 4);
    assert.equal([...rows[0].matchAll(/<td\b/g)].length, 8);
    const link = rows[0].match(/<a class="demo-play twpe-edit-button twpe-edit-button--small" href="([^"]+)"[^>]*>/)?.[0];
    assert.ok(link);
    const href = link.match(/href="([^"]+)"/)![1].replaceAll('&amp;', '&');
    const url = new URL(href);
    assert.equal(`${url.origin}${url.pathname}`, 'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html');
    assert.equal(url.searchParams.get('project_url'), projectUrl);
    assert.equal(url.searchParams.get('project_title'), title);
    assert.match(link, /target="_blank" rel="noopener noreferrer"/);
    assert.match(rows[0], /<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5v14l11-7z"\/><\/svg>/);
    assert.doesNotMatch(rows[0], /turbowarp-plus-editor\/assets\/icon\.svg/);
    assert.match(rows[0], /<span lang="en">Demo<\/span><span lang="ja">デモ<\/span>/);
    assert.match(link, /title="Open demo in TurboWarp-Plus-Editor"/);
    assert.match(rows[0], /TurboWarp-Plus-Editorで開く/);
    assert.match(rows[0], /Hello &quot;world&quot; &lt;demo&gt;/);
    assert.match(rows[0], /新しいタブ/);
    for (const row of rows.slice(1)) {
      assert.doesNotMatch(row, /demo-play|javascript:/);
      assert.match(row, /<td class="demo"><span class="muted">—<\/span><\/td>/);
    }

    // The family header offers the same demos, and nothing for the rows without one.
    const feed = JSON.parse(await readFile(join(root, 'site/demos-v1.json'), 'utf8'));
    assert.equal(feed.schemaVersion, 1);
    assert.deepEqual(feed.demos, { ready: { projectUrl, title } });

    report.site.demoEditorUrl = 'https://plus.example/editor.html?lang=ja';
    const custom = await render();
    assert.match(custom, /href="https:\/\/plus.example\/editor.html\?lang=ja&amp;project_url=/);
    report.site.demoEditorUrl = 'javascript:alert(1)';
    assert.doesNotMatch(await render(), /<a class="demo-play twpe-edit-button twpe-edit-button--small"/);

    delete report.site.demoEditorUrl;
    const guideUrl = 'https://example.github.io/course/';
    await mkdir(join(root, 'site/thumbs'));
    for (const scheme of ['light', 'dark']) await writeFile(join(root, `site/thumbs/course.${scheme}.png`), '');
    report.categories.push({ id: 'courses', title: 'Courses' }, {id: 'kamishibai', title: 'Kamishibai'});
    report.packages = [
      { ...pkg('course'), category: 'courses', demo: { projectUrl, title },
        descriptions: {en: 'Learn <stories>', ja: '紙芝居の使い方', enSource: null, jaSource: null},
        github: {name: 'course', description: null, url: 'https://example.org/course', homepageUrl: null,
          isArchived: false, isPrivate: false, isFork: false, pushedAt: null, stars: 0, license: null,
          openIssues: 2, openPullRequests: 3, defaultBranch: 'main'},
        revision: {state: 'released', head: null, tag: null, aheadBy: 0,
          release: {tagName: 'v1', publishedAt: '2026-12-02', url: 'https://example.org/course/releases/tag/v1', isPrerelease: false}},
        pages: { enabled: true, url: guideUrl, live: true } },
      { ...pkg('pending'), category: 'courses', demo: { projectUrl, title },
        pages: { enabled: true, url: guideUrl, live: false, status: 'building' } },
      {...pkg('story'), category: 'kamishibai', workPageUrl: 'https://example.org/story/'},
    ];
    const dashboard = await render();
    assert.doesNotMatch(dashboard, /<tr data-work=/);
    const courses = await readFile(join(root, 'site/courses.html'), 'utf8');
    const stories = await readFile(join(root, 'site/kamishibai-works.html'), 'utf8');
    assert.doesNotMatch(courses, /data-work="story"/);
    assert.doesNotMatch(stories, /data-work="course"/);
    const courseSection = courses.match(/<section data-category="courses"[\s\S]*?<\/section>/)![0];
    const storySection = stories.match(/<section data-category="kamishibai-works"[\s\S]*?<\/section>/)![0];
    assert.equal(courseSection.match(/<thead>[\s\S]*?<\/thead>/)![0], storySection.match(/<thead>[\s\S]*?<\/thead>/)![0]);
    assert.match(courseSection, /<table class="work-table">/);
    assert.match(storySection, /<table class="work-table">/);
    const [published, pending] = [...courseSection.matchAll(/<tr data-work=[\s\S]*?<\/tr>/g)].map(match => match[0]);
    assert.equal([...published.matchAll(/<td\b/g)].length, 3);
    assert.equal([...courses.matchAll(/id="package-course"/g)].length, 1);
    assert.match(published, /data-repo="course"/);
    assert.match(published, /data-flags="[^"]*issues/);
    assert.match(published, /data-search="[^"]*learn &lt;stories&gt;[^"]*紙芝居の使い方/);
    assert.match(published, /class="work-description"/);
    assert.match(published, /<details class="work-details"><summary>/);
    assert.match(published, /開発情報/);
    assert.match(published, /href="https:\/\/example.org\/course\/issues">2/);
    assert.match(published, /href="https:\/\/example.org\/course\/pulls">3/);
    assert.match(published, /class="work-release-link" href="https:\/\/example.org\/course\/releases\/tag\/v1"/);
    assert.match(published, /href="https:\/\/example\.github\.io\/course\/"[^>]*><span lang="en">Read guide<\/span><span lang="ja">解説を読む/);
    assert.match(published, /<a class="page-thumbnail" href="https:\/\/example\.github\.io\/course\/">/);
    assert.match(published, /src="thumbs\/course.light.png"/);
    assert.match(published, /srcset="thumbs\/course.dark.png"/);
    assert.match(published, /<span lang="en">Open story<\/span><span lang="ja">紙芝居を開く/);
    assert.match(published, /title="Open story in TurboWarp-Plus-Editor" data-course-story/);
    assert.match(pending, /紙芝居を開く/);
    assert.doesNotMatch(pending, /解説を読む|href="https:\/\/example\.github\.io\/course\/"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
