// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {compile,courses,base} from './course-glossary.mjs';

const root=fileURLToPath(new URL('../glossary/',import.meta.url));
const read=file=>readFileSync(join(root,file),'utf8');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const json=file=>JSON.parse(read(file));
const curriculum='https://github.com/kubohiroya/turbowarp-plus-curriculum';
const labels={'mext-jhs-d':'中学校 技術D','mext-i':'情報Ⅰ','mext-ii':'情報Ⅱ',j17:'J17-CS'};
const levels=['未確認','説明','利用・実装','比較・評価'];

export function project(data,revision){
  assert.match(revision,/^[a-f0-9]{40}$/);
  const units={},items={};
  const source=new Map(data.items.map(i=>[i.id,i]));
  for(const {course,id,title} of data.lessons) units[course+'/'+id]={title,links:[]};
  for(const {lesson,item,reason,level,status,evidence,sha} of data.mappings){
    const it=source.get(item);
    assert.ok(it && units[lesson] && Object.hasOwn(labels,it.standard),item);
    assert.ok(['unknown','partial','reviewed'].includes(status),status);
    if(status==='unknown'){units[lesson].pending=true;continue}
    assert.ok(level>0 && levels[level] && reason && evidence.includes('/blob/'+sha+'/'),lesson);
    assert.ok(evidence.startsWith('https://github.com/kubohiroya/turbowarp-plus-guides-'+lesson.split('/')[0]+'/'),lesson);
    const {standard,title,summary,url,kind,locator}=it;
    items[item]={standard,title,summary,url,kind,locator};
    units[lesson].links.push({item,status,level,reason,evidence});
  }
  return {revision,items,units};
}

export function joinLessons(entries,occurrences=json('occurrences.json'),catalog=json('curriculum.json'),titles=json('lesson-titles.json')){
  assert.match(catalog.revision,/^[a-f0-9]{40}$/);
  const refs=new Set(), units=new Map();
  for(const e of entries) for(const {course,id,path} of e.items){
    const ref=course+'/'+id;
    refs.add(ref);
    const paths=occurrences[ref];
    assert.ok(Array.isArray(paths) && (paths.length||path.startsWith('features/')),ref);
    for(const href of paths){
      const match=/^(?:talk-lessons|blocks)\/[\w/-]+\.html#([\w-]+?)--[\w-]+$/.exec(href);
      assert.ok(match && new URL(href,base(course)).href.startsWith(base(course)),href);
      const key=course+'/'+match[1];
      const record=catalog.units[key];
      const meta=titles[key];
      assert.ok(meta && (!record || record.title===meta.title),key+' 単元名を再確認してください');
      if(!units.has(key))units.set(key,{key,course,...meta,record,terms:new Map()});
      const terms=units.get(key).terms;
      if(!terms.has(e.key))terms.set(e.key,{key:e.key,name:e.name,kana:e.kana,aliases:e.aliases,href:base(course)+href});
    }
  }
  assert.deepEqual(new Set(Object.keys(occurrences)),refs);
  assert.deepEqual(new Set(Object.keys(titles)),new Set(units.keys()));
  for(const key of Object.keys(catalog.units))assert.ok(units.has(key),key);
  const order=Object.keys(courses);
  return [...units.values()].sort((a,b)=>order.indexOf(a.course)-order.indexOf(b.course)||a.number-b.number);
}

function renderUnit(u,items){
  const links=u.record?.links??[];
  const status=!u.record?'未収録':links.length?'対応あり':u.record.pending?'未確認':'対応未設定';
  const terms=[...u.terms.values()];
  const criteria=links.map(m=>{
    const it=items[m.item];
    assert.ok(it && it.url.startsWith('https://') && m.evidence.startsWith('https://github.com/'));
    return `<li data-match="${esc(m.item)} ${it.standard}"><b>${labels[it.standard]} · ${esc(it.title)}</b>　${m.status==='reviewed'?'確認済み':'部分対応'}（${levels[m.level]}）
      <p>${esc(it.summary??'')}${it.summary?'<br>':''}${esc(m.reason)}</p>
      <a href="${esc(m.evidence)}">判定に使った教材 ↗</a>　<a href="${esc(it.url)}">${esc(it.locator)} ↗</a></li>`;
  }).join('');
  const tags=terms.map(t=>`<span class="pair" data-key="${esc(t.key)}" data-name="${esc([t.name,t.kana,...t.aliases].join(' '))}"><a href="glossary.html#term-${esc(t.key)}">${esc(t.name)}</a><a class="speech" aria-label="${esc(t.name)}が登場する会話" href="${esc(t.href)}">会話 ↗</a></span>`).join('');
  return `<article id="lesson-${u.key.replace('/','--')}" data-course="${u.course}" data-items="${links.flatMap(l=>[l.item,items[l.item].standard]).join(' ')}" data-status="${status}">
    <small>${courses[u.course]}　／　第${u.number}単元</small><h3>${esc(u.title.replace(/^第\d+単元\s*/,''))}</h3>
    <div class="tags">${tags}</div>
    ${links.length?'<details><summary>単元に関連する基準と根拠</summary><ul>'+criteria+'</ul></details>':'<p class="aliases">'+status+' · '+(!u.record?'この単元は参照した対応表に含まれていません。':u.record.pending?'参照版では台本と評価課題の再確認が必要です。':'参照版では基準との対応が設定されていません。')+'</p>'}
  </article>`;
}
export function renderMap(entries=compile()){
  const data=json('curriculum.json');
  const units=joinLessons(entries);
  const options=o=>Object.entries(o).map(([id,title])=>`<option value="${esc(id)}">${esc(title)}</option>`).join('');
  const groups=Object.entries(labels).map(([id,name])=>`<optgroup label="${name}">${options({[id]:name+' すべて'})}${options(Object.fromEntries(Object.entries(data.items).filter(([,v])=>v.standard===id).map(([k,v])=>[k,v.title])))}</optgroup>`).join('');
  return read('lessons.html').replace('<!--style-->',()=>read('style.css')).replace('<!--script-->',()=>read('lessons.js'))
    .replace('<!--courses-->',()=>options(courses)).replace('<!--standards-->',()=>groups)
    .replace('<!--lessons-->',()=>units.map(u=>renderUnit(u,data.items)).join('\n'))
    .replace('@REV@',curriculum+'/tree/'+data.revision).replace('@SIZE@',String(units.length));
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  if(process.argv[2]==='--import'){
    const dir=process.argv[3];
    const revision=execFileSync('git',['-C',dir,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
    execFileSync('git',['-C',dir,'diff','--exit-code','HEAD','--','scripts','data']);
    execFileSync('python',['scripts/build.py'],{cwd:dir});
    const data=JSON.parse(readFileSync(join(dir,'build/curriculum.json'),'utf8'));
    writeFileSync(join(root,'curriculum.json'),JSON.stringify(project(data,revision),null,1)+'\n');
  } else writeFileSync(join(root,'../site/glossary-lessons.html'),renderMap());
}
