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
  assert.equal(Object.keys(courses).length,14);
  assert.equal(refs.length,data.length);
  assert.equal(new Set(refs).size,data.length);
  const html=render(entries);
  assert.equal(html.match(/<article id=/g).length,entries.length);
  for(const [c,id,,,,path] of data){
    const base='https://kubohiroya.github.io/turbowarp-plus-guides-'+c+'/';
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
test('updates cannot silently change a reviewed definition or lose a course',()=>{
  const copy=structuredClone(data);
  copy.find(r=>r[0]==='git' && r[1]==='push')![4]+='変更';
  assert.throws(()=>compile(copy),/再確認/);
  assert.throws(()=>compile(data.filter(row=>row[0]!=='git')));
  assert.throws(()=>compile([...data,data[0]]));
  assert.throws(()=>extract('git','<h1>not a glossary</h1>'));
});
