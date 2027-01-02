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
type Level = 'beginner'|'foundation'|'intermediate'|'advanced';
const rel=(from:string,kind:'recommended'|'optional'='recommended',fromUnits=['u1'],toUnits=['u1'])=>({from,kind,fromUnits,toUnits,reason:{ja:'該当単元の学習を推奨',en:'Suggested unit learning'}});
const node=(id:string,level:Level='foundation',count=6,recommendations:ReturnType<typeof rel>[]=[] )=>({
  id,titleEn:'Course '+id,kind:'course',entryLevel:level,exitLevel:level,levels:[level],units:count,
  sourceSha:'a'.repeat(40),unitLearning:Array.from({length:count},(_,i)=>({id:'u'+(i+1),number:i+1,title:'単元 '+(i+1),path:'talk-lessons/#chapter-'+(i+1),source:'https://example.test/source',stage:level,priorSkills:['edit'],environments:['editor'],recommendedUnits:i?['u'+i]:[]})),
  tags:[{ja:'教材',en:'material'}],recommendations,
});
const route = () => ({schema: 3, skills:{edit:{en:'Edit',ja:'編集'}},environments:{editor:{en:'Editor',ja:'エディター'}},groups: groups.map((id, i) => ({
  id, title: {ja: '領域 ' + id, en: id},
  courses: [node(ids[i]!,'foundation',6,i?[rel(ids[i-1]!)]:[])],
}))});

test('course-level flow uses the published snapshot, shows each course exactly once, and stays separate from filters', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-course-paths-'));
  const repo = (id: string) => 'turbowarp-plus-guides-' + (id === 'intro' ? 'editor' : id);
  const report: DashboardReport = {
    generatedAt: new Date().toISOString(), owner: 'test', scope: '@test', site: {},
    categories: [{id: 'courses', title: 'Courses', titleJa: '講座一覧'}],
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
    const reviewed = route();
    Object.assign(reviewed.groups[0]!.courses[0]!.unitLearning[0]!, {
      label: '11-2', priorSkills: [], outcomeSkills: ['edit'], learningNote: {ja:'編集は本単元で学ぶ',en:'Learn editing in this unit'}
    });
    await setData(reviewed);
    const run = render();
    assert.equal(run.status, 0, run.stderr);
    const page = await readFile(join(root, 'site/courses.html'), 'utf8');
    assert.match(page, /id="recommended-learning-paths"/);
    assert.match(page, /value="1" style="list-style-type:'11-2\. '"/);
    assert.match(page, /第11-2単元/);
    assert.match(page, /この単元で学ぶ技能/);
    assert.match(page, /編集は本単元で学ぶ/);
    assert.match(page, /Skills developed in this unit/);
    const invalidLabel=route();
    Object.assign(invalidLabel.groups[0]!.courses[0]!.unitLearning[0]!, {label:"1'"});
    await setData(invalidLabel);
    assert.notEqual(render().status,0);
    const invalidOutcome=route();
    Object.assign(invalidOutcome.groups[0]!.courses[0]!.unitLearning[0]!, {outcomeSkills:['not-a-skill']});
    await setData(invalidOutcome);
    assert.notEqual(render().status,0);
    assert.match(page, /推奨学習経路/);
    assert.match(page, /Recommended learning paths/);
    assert.match(page, /全7講座・0体験教材/);
    assert.match(page, /class="course-graph"/);
    assert.deepEqual([...page.matchAll(/data-course-from="([^"]+)" data-course-to="([^"]+)"/g)].map(m=>[m[1],m[2]]), ids.slice(1).map((id,i)=>[ids[i],id]));
    assert.match(page, /id="course-group"/);
    assert.match(page, /id="course-level"/);
    assert.match(page, /id="course-entry"/);
    assert.match(page, /id="course-exit"/);
    assert.match(page, /id="course-skill"/);
    assert.match(page, /id="course-environment"/);
    assert.match(page, /data-learning-unit="u1"/);
    assert.match(page, /data-relation="recommended"/);
    assert.match(page, /data-unit-link="intro\/u1" href="https:\/\/example.test\/intro\/talk-lessons\/#chapter-1"/);
    assert.match(page, /id="course-sort"/);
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
    assert.ok(page.indexOf('id="recommended-learning-paths"') > page.indexOf('id="q"'));
    assert.ok(!page.match(/<section class="course-paths"[^>]*data-category=/));

    // The count and global ranks must follow the snapshot, not a fixed
    // course count or source array order. A new design course can appear before
    // another development course that recommends it.
    const expanded = route();
    const component = 'component-design';
    expanded.groups[3]!.courses[0]!.recommendations = [rel(component)];
    expanded.groups[3]!.courses.push(node(component,'intermediate',15,[rel('functions')]));
    report.packages.push({repo: repo(component), label: '再利用のための部品づくり', category: 'courses',
      note: null, errors: [], pages: {enabled: true, live: true, url: 'https://example.test/component/'}});
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));
    await setData(expanded);
    const expandedRun = render();
    assert.equal(expandedRun.status, 0, expandedRun.stderr);
    const expandedPage = await readFile(join(root, 'site/courses.html'), 'utf8');
    assert.match(expandedPage, /全8講座・0体験教材/);
    assert.match(expandedPage, /data-course-from="component-design" data-course-to="git"/);
    assert.match(expandedPage, /data-course-id="component-design"[^>]*data-course-entry="intermediate"[^>]*data-course-units="15"/);
    report.packages.pop();
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify(report));

    const withActivity = route();
    withActivity.groups[0]!.courses.unshift({id:'programming', titleEn:'First programming', kind:'activity',
      entryLevel:'beginner',exitLevel:'beginner',levels:['beginner'],learning:{stage:'beginner',priorSkills:[],environments:['editor']},tags:[{ja:'変数',en:'Variables'}], repoId:'intro', path:'programming/',
      titleJa:'はじめてのプログラミング', description:{ja:'40分',en:'40 minutes'}, minutes:40, activities:5, recommendations:[]} as any);
    withActivity.groups[0]!.courses[1]!.recommendations=[rel('programming','optional',[])];
    await setData(withActivity);
    const activityRun=render(); assert.equal(activityRun.status,0,activityRun.stderr);
    const activity=await readFile(join(root,'site/courses.html'),'utf8');
    assert.match(activity,/全7講座・1体験教材/);
    assert.match(activity,/data-path-course="programming" href="https:\/\/example.test\/intro\/programming\/"/);
    assert.match(activity,/data-work="activity-programming"/);
    assert.match(activity,/data-course-from="programming" data-course-to="intro"/);

    // Drift and malformed recommendations must fail, not silently hide a newly published lecture.
    const stale = route();
    stale.groups[0]!.courses[0]!.id = 'unlisted';
    await setData(stale);
    assert.match(render().stderr, /Course-path\/catalog mismatch/);
    const cycle = route();
    cycle.groups[0]!.courses[0]!.recommendations = [rel('distribution','optional')];
    await setData(cycle);
    assert.match(render().stderr, /Cyclic course-path recommendation/);
    const malformed=route();
    malformed.groups[1]!.courses[0]!.recommendations[0]!.toUnits=['missing'];
    await setData(malformed);
    assert.match(render().stderr,/Invalid unit-scoped course recommendation/);
    const derived=route();
    derived.groups[0]!.courses[0]!.exitLevel='advanced';
    await setData(derived);
    assert.match(render().stderr,/Invalid derived learning stages/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
