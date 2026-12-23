import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import type {DashboardReport} from '../scripts/lib/types.ts';

const groups = ['entry', 'foundation', 'science', 'development', 'creative', 'evaluate', 'publish'];
const ids = ['intro', 'functions', 'algorithms', 'git', 'kamishibai-authoring', 'playtesting', 'distribution'];
const route = () => ({schema: 1, groups: groups.map((id, i) => ({
  id, title: {ja: '領域 ' + id, en: id},
  courses: [{id: ids[i]!, titleEn: 'Course ' + ids[i], after: i ? [ids[i - 1]!] : []}],
}))});

test('course-level flow uses the published snapshot, shows each course exactly once, and stays separate from filters', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-course-paths-'));
  const repo = (id: string) => 'turbowarp-plus-guides-' + id;
  const report: DashboardReport = {
    generatedAt: new Date().toISOString(), owner: 'test', scope: '@test', site: {},
    categories: [{id: 'courses', title: 'Tutorial Works'}],
    packages: ids.map((id, i) => ({repo: repo(id), label: '講座 ' + id, category: 'courses', note: null,
      errors: [], pages: {enabled: true, live: i !== 6, url: 'https://example.test/' + id + '/'}})),
  };
  const render = () => spawnSync(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', timeout: 15000,
  });
  const dataPath = join(root, 'site/curriculum/v1/course-paths.json');
  const setData = (value: unknown) => writeFile(dataPath, JSON.stringify(value));
  try {
    for (const directory of ['scripts/lib', 'data', 'site/curriculum/v1']) await mkdir(join(root, directory), {recursive:true});
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await copyFile(new URL('../scripts/render.ts', import.meta.url), join(root, 'scripts/render.ts'));
    await copyFile(new URL('../scripts/lib/relationships.ts', import.meta.url), join(root, 'scripts/lib/relationships.ts'));
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));
    await setData(route());
    const run = render();
    assert.equal(run.status, 0, run.stderr);
    const page = await readFile(join(root, 'site/courses.html'), 'utf8');
    assert.match(page, /id="recommended-learning-paths"/);
    assert.match(page, /推奨学習経路/);
    assert.match(page, /Recommended learning paths \(7 courses\)/);
    assert.match(page, /7講座の推奨学習経路/);
    // The two branches both start at the introduction; creative work does not
    // sit underneath the foundation or require either specialization.
    const foundationLane = page.indexOf('class="path-lane path-lane-foundation" data-path-start="intro"');
    const creativeLane = page.indexOf('class="path-lane path-lane-creative" data-path-start="intro"');
    assert.ok(foundationLane >= 0 && creativeLane > foundationLane);
    assert.ok(page.indexOf('data-path-group="foundation"') > foundationLane);
    assert.ok(page.indexOf('data-path-group="development"') < creativeLane);
    assert.ok(page.indexOf('data-path-group="creative"') > creativeLane);
    assert.ok(page.indexOf('data-path-group="evaluate"') > creativeLane);
    assert.match(page, /href="curriculum\/index.html#paths"/);
    assert.match(page, /href="#category-courses"/);
    for (const [i, id] of ids.entries()) {
      const link = page.match(new RegExp('data-path-course="' + id + '" href="([^"]+)"'));
      assert.ok(link);
      assert.equal(link[1], i === ids.length - 1 ? '#package-' + repo(id) : 'https://example.test/' + id + '/');
    }
    assert.deepEqual([...page.matchAll(/data-path-course="([^"]+)"/g)].map(m => m[1]), ids);
    assert.deepEqual([...page.matchAll(/<tr data-work="([^"]+)"/g)].map(m => m[1]), ids.map(repo));
    assert.doesNotMatch(await readFile(join(root, 'site/dashboard.html'), 'utf8'), /id="recommended-learning-paths"/);
    assert.ok(page.indexOf('id="recommended-learning-paths"') < page.indexOf('id="q"'));
    assert.ok(!page.match(/<section class="course-paths"[^>]*data-category=/));

    // The count and within-group levels must follow the snapshot, not a fixed
    // course count or source array order. A new design course can appear before
    // another development course that recommends it.
    const expanded = route();
    const component = 'component-design';
    expanded.groups[3]!.courses[0]!.after = [component];
    expanded.groups[3]!.courses.push({id: component, titleEn: 'Reusable components', after: ['functions']});
    report.packages.push({repo: repo(component), label: '再利用のための部品づくり', category: 'courses',
      note: null, errors: [], pages: {enabled: true, live: true, url: 'https://example.test/component/'}});
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));
    await setData(expanded);
    const expandedRun = render();
    assert.equal(expandedRun.status, 0, expandedRun.stderr);
    const expandedPage = await readFile(join(root, 'site/courses.html'), 'utf8');
    assert.match(expandedPage, /8講座の推奨学習経路/);
    const development = expandedPage.slice(expandedPage.indexOf('data-path-group="development"'),
      expandedPage.indexOf('data-path-group="creative"'));
    assert.match(development, /data-path-level="0"[\s\S]*data-path-course="component-design"[\s\S]*data-path-level="1"[\s\S]*data-path-course="git"/);
    assert.match(development, /href="#learning-course-component-design"/);
    report.packages.pop();
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));

    // Drift and malformed recommendations must fail, not silently hide a newly published lecture.
    const stale = route();
    stale.groups[0]!.courses[0]!.id = 'unlisted';
    await setData(stale);
    assert.match(render().stderr, /Course-path\/catalog mismatch/);
    const cycle = route();
    cycle.groups[0]!.courses[0]!.after = ['distribution'];
    await setData(cycle);
    assert.match(render().stderr, /Cyclic course-path recommendation/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
