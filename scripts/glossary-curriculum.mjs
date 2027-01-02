// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {compile,courses,base,isNumbered,repository} from './course-glossary.mjs';

const root=fileURLToPath(new URL('../glossary/',import.meta.url));
const read=file=>readFileSync(join(root,file),'utf8');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const json=file=>JSON.parse(read(file));
const curriculum='https://github.com/kubohiroya/turbowarp-plus-curriculum';
const labels={'mext-jhs-d':'中学校 技術D','mext-i':'情報Ⅰ','mext-ii':'情報Ⅱ',j17:'J17-CS'};
const groupsByCourse={...courses,template:'観察実習（旧補助教材）'};
const levels=['未確認','説明','利用・実装','比較・評価'];

export function project(data,revision){
  assert.match(revision,/^[a-f0-9]{40}$/);
  const units={},items={};
  const source=new Map(data.items.map(i=>[i.id,i]));
  for(const {course,id,title,transfer} of data.lessons){
    const unit=units[course+'/'+id]={title,links:[]};
    if(transfer)unit.transfer=transfer;
  }
  for(const {lesson,item,reason,level,status,evidence,sha} of data.mappings){
    const it=source.get(item);
    assert.ok(it && units[lesson] && Object.hasOwn(labels,it.standard),item);
    assert.ok(['unknown','partial','reviewed'].includes(status),status);
    if(status==='unknown'){units[lesson].pending=true;continue}
    assert.ok(level>0 && levels[level] && reason && evidence.includes('/blob/'+sha+'/'),lesson);
    assert.ok(evidence.startsWith('https://github.com/kubohiroya/'+repository(lesson.split('/')[0])+'/'),lesson);
    const {standard,title,summary,url,kind,locator}=it;
    items[item]={standard,title,summary,url,kind,locator};
    units[lesson].links.push({item,status,level,reason,evidence});
  }
  return {revision,items,units,paths:data.paths.map(({id,title,lessons})=>({id,title,lessons}))};
}

// Unit 11-2 sits between 11 and 12.
const unitOrder=number=>{const [main,sub=0]=String(number).split('-').map(Number);return main*100+sub;};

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
      const chapter=isNumbered(course) && /^talk-lessons\/index\.html#chapter-([0-9]{2})$/.exec(href);
      assert.ok((match||chapter) && new URL(href,base(course)).href.startsWith(base(course)),href);
      const key=chapter?Object.keys(titles).find(k=>k.startsWith(course+'/')&&titles[k].number===Number(chapter[1])):course+'/'+match[1];
      assert.ok(key,href);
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
  // The two exercises are standalone templates with no glossary conversations.
  // Keep the course glossary's term and title inventories independent.
  const labs=['template/binary-search','template/bubble-sort'];
  for(const [key,record] of Object.entries(catalog.units)){
    if(labs.includes(key))units.set(key,{key,course:'template',number:labs.indexOf(key)+1,title:record.title,record,terms:new Map()});
    assert.ok(units.has(key),key);
  }
  const order=Object.keys(groupsByCourse);
  return [...units.values()].sort((a,b)=>order.indexOf(a.course)-order.indexOf(b.course)||unitOrder(a.number)-unitOrder(b.number));
}

// Reviewed lesson IDs guard against silently losing a task on re-import.
export function supplement(units,expected=json('supplement.json')){
  assert.deepEqual(units.filter(u=>u.record?.transfer).map(u=>u.key).sort(),[...expected].sort(),'応用課題の対象を再確認してください');
  for(const u of units){
    assert.ok(u.record?.links.length,u.key);
    const task=u.record.transfer;
    if(!task)continue;
    assert.ok(u.course==='intro' && task.task.trim() && task.record.trim(),u.key);
    assert.ok(u.record.links.some(m=>m.evidence===task.evidence),u.key);
    assert.match(task.evidence,/^https:\/\/github\.com\/kubohiroya\/turbowarp-plus-guides-editor\/blob\/[a-f0-9]{40}\/story\/transfer-checks\.json#L[1-9]\d*$/);
  }
  return units;
}

function renderUnit(u,items){
  const links=u.record?.links??[];
  const task=u.record.transfer;
  const terms=[...u.terms.values()];
  const criteria=links.map(m=>{
    const it=items[m.item];
    assert.ok(it && it.url.startsWith('https://') && m.evidence.startsWith('https://github.com/'));
    return `<li data-match="${esc(m.item)} ${it.standard}"><b>${labels[it.standard]} · ${esc(it.title)}</b>　${m.status==='reviewed'?'確認済み':'部分対応'}（${levels[m.level]}）
      <p>${esc(it.summary??'')}${it.summary?'<br>':''}${esc(m.reason)}</p>
      <a href="${esc(m.evidence)}">判定に使った教材 ↗</a>　<a href="${esc(it.url)}">${esc(it.locator)} ↗</a></li>`;
  }).join('');
  const exercise=task?`<p><b>応用課題（練習用コピー）</b>　${esc(task.task)}</p>
    <p><b>記録すること</b>　${esc(task.record)}</p>
    <p><a href="${base(u.course)}talk-lessons/#transfer-${esc(u.key.split('/')[1])}">入門講座で課題を開く ↗</a></p>`:'';
  const routes=u.paths.map(p=>`<a data-step="${p.step}" href="curriculum/#path-${p.id}">${esc(p.title)}（${p.step}/${p.total}）</a>`).join(' ／ ');
  const tags=terms.map(t=>`<span class="pair" data-key="${esc(t.key)}" data-name="${esc([t.name,t.kana,...t.aliases].join(' '))}"><a href="glossary.html#term-${esc(t.key)}">${esc(t.name)}</a><a class="speech" aria-label="${esc(t.name)}が登場する会話" href="${esc(t.href)}">会話 ↗</a></span>`).join('');
  const noTerms='<small>補助教材です。下の学習経路から作品を開けます。</small>';
  return `<article id="lesson-${u.key.replace('/','--')}" data-course="${u.course}" data-paths="${u.paths.map(p=>p.id).join(' ')}" data-items="${links.flatMap(l=>[l.item,items[l.item].standard]).join(' ')}" data-status="対応あり" data-transfer="${task?'yes':'no'}">
    <small>${groupsByCourse[u.course]}　／　第${u.number}単元</small><h3>${esc(u.title.replace(/^第\d+単元\s*/,''))}</h3>
    <div class="tags">${tags||noTerms}</div>
    ${routes?'<p class="aliases">学習経路　'+routes+'</p>':''}
    <details><summary>${task?'応用課題と関連する基準':'単元に関連する基準と根拠'}</summary>${exercise}<ul>${criteria}</ul></details>
  </article>`;
}
export function renderMap(entries=compile()){
  const data=json('curriculum.json');
  const units=supplement(joinLessons(entries));
  const byKey=new Map(units.map(u=>[u.key,{...u,paths:[]}]));
  const paths={};
  for(const {id,title,lessons} of data.paths){
    assert.match(id,/^[a-z][a-z0-9-]+$/);
    assert.ok(!Object.hasOwn(paths,id) && lessons.length && new Set(lessons).size===lessons.length);
    paths[id]=title;
    lessons.forEach((key,index)=>{
      assert.ok(byKey.has(key),key);
      byKey.get(key).paths.push({id,title,step:index+1,total:lessons.length});
    });
  }
  const options=o=>Object.entries(o).map(([id,title])=>`<option value="${esc(id)}">${esc(title)}</option>`).join('');
  const groups=Object.entries(labels).map(([id,name])=>`<optgroup label="${name}">${options({[id]:name+' すべて'})}${options(Object.fromEntries(Object.entries(data.items).filter(([,v])=>v.standard===id).map(([k,v])=>[k,v.title])))}</optgroup>`).join('');
  return read('lessons.html').replace('<!--family-->',()=>read('family.html').replace('@HERE@','true')).replace('<!--style-->',()=>read('style.css')).replace('<!--script-->',()=>read('lessons.js'))
    .replace('<!--paths-->',()=>options(paths)).replace('<!--courses-->',()=>options(groupsByCourse)).replace('<!--standards-->',()=>groups)
    .replace('<!--lessons-->',()=>[...byKey.values()].map(u=>renderUnit(u,data.items)).join('\n'))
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
