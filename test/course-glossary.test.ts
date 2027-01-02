import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// @ts-expect-error The generator is a standalone ES module with no build dependencies.
import {compile, render, extract, courses} from '../scripts/course-glossary.mjs';
const data = JSON.parse(readFileSync(new URL('../glossary/sources.json',import.meta.url),'utf8')) as string[][];
type Entry = {name:string; key:string; items:{course:string;id:string}[]};
const entries:Entry[] = compile();
test('all source terms are reachable once, including the feature guide',()=>{
  const refs=entries.flatMap(e=>e.items.map(i=>i.course+'/'+i.id));
  assert.equal(Object.keys(courses).length,19);
  assert.equal(refs.length,data.length);
  assert.equal(new Set(refs).size,data.length);
  const html=render(entries);
  assert.equal(html.match(/<article id=/g).length,entries.length);
  for(const [c,id,,,,path] of data){
    const base='https://kubohiroya.github.io/turbowarp-plus-guides-'+(c==='intro'?'editor':c)+'/';
    assert.ok(html.includes('href="'+base+'glossary.html#term-'+id+'"'));
    assert.ok(html.includes('href="'+base+path+'"'));
  }
  assert.ok(data.some(row=>row[5].startsWith('features/')));
});
test('aliases merge while ambiguous meanings remain distinct',()=>{
  const find=(ref:string)=>entries.find(e=>e.items.some(i=>i.course+'/'+i.id===ref))!.name;
  assert.equal(find('intro/push'),find('pair-programming/push'));
  assert.equal(find('git/push'),find('intro/push'));
  assert.notEqual(find('parallel/main'),find('git/main'));
  assert.notEqual(find('git/init'),find('events/reset'));
  assert.notEqual(find('extension-authoring/id'),find('parallel/id'));
  assert.notEqual(find('git/clone'),find('remix/clone'));
  assert.notEqual(find('git/stage'),find('intro/scratch-stage'));
});
test('algorithm terms have stable cross-course keys and actual unit anchors',()=>{
  const find=(ref:string)=>entries.find(e=>e.items.some(i=>i.course+'/'+i.id===ref))!;
  assert.equal(find('algorithms/list').key,'intro-list');
  assert.equal(find('algorithms/initialization').key,'debugging-initialize');
  assert.equal(find('algorithms/queue').key,'parallel-queue');
  assert.notEqual(find('algorithms/initialization').key,find('git/init').key);
  assert.equal(data.filter(row=>row[0]==='algorithms').length,36);
});

test('component design terms retain cross-course keys and each unit is indexed',()=>{
  const find=(ref:string)=>entries.find(e=>e.items.some(i=>i.course+'/'+i.id===ref))!;
  assert.equal(find('component-design/contract').key,'functions-contract');
  assert.equal(find('component-design/dependency').key,'remix-dependency');
  assert.equal(find('component-design/two-clients').key,'vibe-coding-regression');
  assert.equal(data.filter(row=>row[0]==='component-design').length,15);
});

test('GitHub course terms join existing entries and link to each numbered unit',()=>{
  const find=(ref:string)=>entries.find(e=>e.items.some(i=>i.course+'/'+i.id===ref))!;
  assert.equal(find('github/01').key,'intro-visibility');
  assert.equal(find('github/03').key,'remix-license');
  assert.equal(find('github/06').key,'intro-github-pages');
  assert.equal(data.filter(row=>row[0]==='github').length,10);
  const units=joinLessons(entries).filter((u:{course:string})=>u.course==='github');
  assert.deepEqual(units.map((u:{terms:Map<string,{href:string}>})=>[...u.terms.values()].map(t=>t.href.split('#')[1])),
    Array.from({length:10},(_,i)=>['chapter-'+String(i+1).padStart(2,'0')]));
});

test('updates cannot silently change a reviewed definition or lose a course',()=>{
  const copy=structuredClone(data);
  copy.find(r=>r[0]==='git' && r[1]==='push')![4]+='変更';
  assert.throws(()=>compile(copy),/再確認/);
  assert.throws(()=>compile(data.filter(row=>row[0]!=='git')));
  assert.throws(()=>compile([...data,data[0]]));
  assert.throws(()=>extract('git','<h1>not a glossary</h1>'));
});

// @ts-expect-error Standalone generator.
import {joinLessons,renderMap,supplement} from '../scripts/glossary-curriculum.mjs';
test('Git glossary and lesson map open the conversation in the matching part',()=>{
  const titles=JSON.parse(readFileSync(new URL('../glossary/lesson-titles.json',import.meta.url),'utf8'));
  const seen=new Set<number>();
  for(const html of [render(entries),renderMap()]){
    const links=[...html.matchAll(/href="https:\/\/kubohiroya\.github\.io\/turbowarp-plus-guides-git\/talk-lessons\/([^"]+)"/g)];
    assert.ok(links.length);
    for(const [,link] of links){
      const [,file,id]=/^([a-z]+\.html)#(git-[a-z-]+)--[\w-]+$/.exec(link) ?? [];
      assert.ok(id,link);
      const number=titles['git/'+id].number;
      assert.equal(file,number<=10?'local.html':number<=15?'github.html':'applied.html',link);
      seen.add(number);
    }
  }
  assert.equal(seen.size,25);
});

test('sub-units keep their printed number and follow their main unit',()=>{
  const intro=joinLessons(entries).filter((u:{course:string})=>u.course==='intro');
  const numbers=intro.map((u:{number:number|string})=>String(u.number));
  assert.equal(numbers.length,76);
  assert.deepEqual(numbers.slice(10,13),['11','11-2','11-3']);
  assert.deepEqual(numbers.slice(24,27),['11-15','11-16','12']);
  assert.match(renderMap(),/第11-2単元/);
});

test('join by course and unit ID, keeping unassessed lessons separate',()=>{
  const units=joinLessons(entries);
  assert.equal(units.length,277);
  const algorithms=units.filter((u:{course:string})=>u.course==='algorithms');
  assert.equal(algorithms.length,15);
  assert.ok(algorithms.every((u:{terms:Map<string,unknown>})=>u.terms.size>0));
  assert.equal(new Set(units.map((u:{course:string})=>u.course)).size,20);
  const html:string=renderMap();
  for(const [status,count] of Object.entries({'対応あり':277})){
    assert.equal(html.split('data-status="'+status+'"').length-1,count);
  }
  assert.equal(html.split('data-match="').length-1,497);
  const glossary=render(entries);
  const keys=new Set([...html.matchAll(/data-key="([^"]+)"/g)].map(m=>m[1]));
  assert.equal(keys.size,450);
  assert.deepEqual(keys,new Set([...glossary.matchAll(/glossary-lessons.html\?term=([^"]+)"/g)].map(m=>m[1])));
  for(const key of keys)assert.ok(glossary.includes('id="term-'+key+'"'));
  assert.throws(()=>joinLessons(entries,{}));
});

test('intro practice links require a matching lesson and evidence',()=>{
  const extra=JSON.parse(readFileSync(new URL('../glossary/supplement.json',import.meta.url),'utf8')) as string[];
  const units=joinLessons(entries);
  const html=renderMap();
  assert.equal(extra.length,42);
  assert.equal(html.split('data-transfer="yes"').length-1,42);
  for(const key of extra)assert.ok(html.includes('guides-editor/talk-lessons/#transfer-'+key.split('/')[1]+'"'));
  assert.throws(()=>supplement(units,extra.slice(1)),/再確認/);
  const first=units.find((u:{key:string})=>u.key===extra[0]);
  first.record.transfer.evidence='https://example.org/';
  assert.throws(()=>supplement(units,extra));
});

test('learning paths use the same revision as the published curriculum',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../glossary/curriculum.json',import.meta.url),'utf8'));
  const workflow=readFileSync(new URL('../.github/workflows/pages.yml',import.meta.url),'utf8');
  assert.ok(workflow.includes('ref: '+catalog.revision));
  assert.equal(catalog.paths.length,13);
  const html=renderMap();
  for(const path of catalog.paths){
    assert.equal(html.split('href="curriculum/#path-'+path.id+'"').length-1,path.lessons.length);
  }
});

test('both glossary pages carry the family header and its tabs',()=>{
  for(const [html,here] of [[render(entries),'page'],[renderMap(),'true']] as [string,string][]){
    assert.equal(html.split('<turbowarp-plus-header ').length,2);
    assert.ok(html.includes('section="learn"'));
    for(const tab of ['apps.html','develop.html','dashboard.html','extensions.html','kamishibai-works.html','courses.html','curriculum/index.html'])assert.ok(html.includes('<a href="'+tab+'">'),tab);
    assert.ok(html.includes('<a href="glossary.html" aria-current="'+here+'">'));
    assert.doesNotMatch(html,/@HERE@|<!--family-->/);
  }
});
