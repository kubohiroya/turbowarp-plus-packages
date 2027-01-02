// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=name=>readFileSync(root+'glossary/'+name,'utf8');
export const courses={
  intro:'入門・機能ガイド',git:'Git',debugging:'デバッグ',events:'イベント・メッセージ',
  functions:'関数','state-design':'状態設計',remix:'リミックス',playtesting:'プレイテスト',
  distribution:'配布','pair-programming':'ペアプログラミング','extension-authoring':'機能拡張制作',
  'kamishibai-authoring':'紙芝居制作','vibe-coding':'バイブコーディング',parallel:'並列プログラミング',refactoring:'リファクタリング',algorithms:'アルゴリズムとデータ構造','component-design':'再利用のための部品づくり','programming-basics':'プログラミング入門',github:'GitHub活用'
};
export const repository=c=>'turbowarp-plus-guides-'+(c==='intro'?'editor':c);
export const base=c=>'https://kubohiroya.github.io/'+repository(c)+'/';
const decode=s=>s.replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
const digest=s=>createHash('sha256').update(s).digest('hex');
// Common-template courses publish a numbered glossary rather than article-level speech anchors.
const numberedUnits = {'programming-basics':[
 ['first-project','じっこうじゅんじょ'],['coordinates','ざひょう'],['input-events','いべんと'],['repeat','くりかえし'],
 ['forever','ずっと'],['conditions','じょうけんぶんき'],['variables','へんすう'],['logic-stop','ろんりえんざん'],
 ['messages','めっせーじ'],['lists','りすと'],['custom-blocks','ていぎぶろっく'],['arguments','ひきすう'],
 ['debug-test','でばっぐ'],['touching','あたりはんてい'],['ask-answer','こたえ'],
 ['random-costume','らんすう'],['plan','せっけい'],['build','じっそう'],['present','かいぜん']
],github:[
 ['github-repository','こうかいはんい'],['github-readme','りーどみー'],['github-license','らいせんす'],
 ['github-template','てんぷれーとりぽじとり'],['github-release','りりーす'],['github-pages','ぎっとはぶぺーじず'],
 ['github-wiki','うぃき'],['github-rules','るーるせっと'],['github-ssh','えすえすえいちかぎ'],
 ['github-education','ぎっとはぶえでゅけーしょん']
]};
export const isNumbered=course=>Object.hasOwn(numberedUnits,course);
function numberedGlossary(course,html){
  const list=numberedUnits[course];
  const matches=[...html.matchAll(/<dt id="term-([0-9]{2})">([^<]+)<\/dt><dd>([^<]+)　<a href="(talk-lessons\/index\.html#chapter-\1)">\1　([^<]+)<\/a><\/dd>/g)];
  assert.equal(matches.length,list.length,course+' glossary count');
  return matches.map((m,i)=>{
    const [,id,term,definition,path,title]=m;
    assert.equal(Number(id),i+1);
    const [unit,kana]=list[i];
    return {id,term:decode(term),definition:decode(definition),path,title:decode(title),unit,kana};
  });
}
export function extract(course,html){
  if(isNumbered(course))return numberedGlossary(course,html).map(x=>[course,x.id,x.term,x.kana,x.definition,x.path]);
  const articles=html.split('<article id="term-').slice(1);
  assert.ok(articles.length && (html.includes(articles.length+'語を探しています') || html.includes(articles.length+'語を収録しています')),course+' count mismatch');
  return articles.map(a=>{
    const m=/^([a-z0-9-]+)"><h3>([^<]+) <small>（([^<]+)）<\/small><\/h3><p>([^<]+)<\/p>/.exec(a);
    const first=/href="([^"]+)">(会話で読む|機能ガイドで読む)/.exec(a);
    assert.ok(m && first,course+' unexpected format '+a.slice(0,80));
    return [course,...m.slice(1).map(decode),decode(first[1])];
  });
}
// Keep the first reference for each term in each lesson. Guide-only terms have no lesson.
export function occurrencesIn(course,html){
  if(isNumbered(course))return Object.fromEntries(numberedGlossary(course,html).map(x=>[course+'/'+x.id,[x.path]]));
  const result={};
  for(const article of html.split('<article id="term-').slice(1)){
    const id=article.split('"')[0];
    const units=new Map();
    for(const [,path,unit] of article.matchAll(/href="((?:talk-lessons|blocks)\/[\w/-]+\.html#([\w-]+?)--[\w-]+)"/g)){
      if(!units.has(unit)) units.set(unit,path);
    }
    result[course+'/'+id]=[...units.values()];
  }
  return result;
}
export function titlesIn(course,html){
  if(isNumbered(course))return Object.fromEntries(numberedGlossary(course,html).map(x=>[course+'/'+x.unit,{number:Number(x.id),title:x.title}]));
  const titles={};
  for(const [,number,title,unit] of html.matchAll(/第(\d+(?:-\d+)?)単元「([^<]*?)」：<a href="[^"#]+#([\w-]+)--/g)){
    const key=course+'/'+unit;
    const meta={number:number.includes('-')?number:Number(number),title:decode(title)};
    if(titles[key]) assert.deepEqual(titles[key],meta,key);
    titles[key]=meta;
  }
  return titles;
}
async function refresh(dir){
  const titles={};
  const data=[];
  const occurrences={};
  for(const course of Object.keys(courses)){
    let html;
    if(dir) html=readFileSync(dir+'/'+course+'/glossary.html','utf8');
    else {
      const res=await fetch(base(course)+'glossary.html',{signal:AbortSignal.timeout(30000)});
      assert.ok(res.ok,course+' '+res.status);
      html=await res.text();
    }
    Object.assign(titles,titlesIn(course,html));
    data.push(...extract(course,html));
    Object.assign(occurrences,occurrencesIn(course,html));
  }
  writeFileSync(root+'glossary/lesson-titles.json',JSON.stringify(titles,null,1)+'\n');
  writeFileSync(root+'glossary/occurrences.json',JSON.stringify(occurrences,null,1)+'\n');
  writeFileSync(root+'glossary/sources.json' ,'[\n'+data.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
}

export function compile(rows=JSON.parse(read('sources.json')),policy=JSON.parse(read('review.json'))){
  const groups=new Map(), unique=new Set(), spelling=new Map();
  for(const row of rows){
    assert.equal(row.length,6);
    const [course,id,term,kana,definition,path]=row;
    assert.ok(Object.hasOwn(courses,course) && row.every(s=>typeof s==='string'&&s.trim()));
    assert.match(id,/^[a-z0-9-]+$/);
    const ref=course+'/'+id;
    assert.ok(!unique.has(ref),ref);
    unique.add(ref);
    assert.ok(/^(talk-lessons|blocks|features)\//.test(path) && new URL(path,base(course)).href.startsWith(base(course)) && (path.includes('#')||/^features\/[a-z-]+\/$/.test(path)),ref);
    const name=policy.senses[ref]??policy.aliases[term]??term;
    const g=groups.get(name)??[];
    g.push({course,id,term,kana,definition,path});
    groups.set(name,g);
    const norm=term.normalize('NFKC').toLowerCase().replace(/[\s・-]/gu,'');
    if(spelling.has(norm) && spelling.get(norm)!==name) assert.ok(policy.senses[ref],ref+' ambiguous spelling');
    spelling.set(norm,name);
  }
  assert.equal(new Set(rows.map(r=>r[0])).size,Object.keys(courses).length);
  for(const ref of Object.keys(policy.senses)) assert.ok(unique.has(ref),ref);
  for(const term of Object.keys(policy.aliases)) assert.ok(rows.some(r=>r[2]===term),term);
  for(const key of Object.keys(policy.entries)) assert.ok(groups.has(key),key);
  const entries=[];
  for(const [name,items] of groups){
    const rule=policy.entries[name];
    if(items.length>1 || items[0].term!==name) assert.ok(rule,'要照合 '+name);
    if(rule) assert.equal(rule.reviewed,digest(JSON.stringify(items.map(({course,id,term,kana,definition})=>[course,id,term,kana,definition]))),name+' 定義または表記が変更されました。再確認してください');
    const kana=rule?.kana??items[0].kana;
    const definition=rule?.definition??items[0].definition;
    const aliases=[...new Set([...items.flatMap(i=>[i.term,i.kana]),...(rule?.also??[])])].filter(s=>s!==name && s!==kana);
    assert.ok(definition.trim() && kana.trim(),name);
    const key=rule?.key??items[0].course+'-'+items[0].id;
    entries.push({name,kana,definition,aliases,items,key});
  }
  assert.equal(new Set(entries.map(e=>e.key)).size,entries.length);
  return entries.sort((a,b)=>a.kana.localeCompare(b.kana,'ja')||a.name.localeCompare(b.name,'ja'));
}
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]==='--refresh') await refresh(process.argv[3]);

const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const rows=['あいうえお','かきくけこ','さしすせそ','たちつてと','なにぬねの','はひふへほ','まみむめも','やゆよ','らりるれろ','わをん'];
function card(e,occurrences){
  const count=new Set(e.items.flatMap(i=>occurrences[i.course+'/'+i.id].map(path=>i.course+'/'+path.split('#')[1].split('--')[0]))).size;
  const names=[...new Set(e.items.map(i=>i.course))];
  const spellings=e.aliases.filter(a=>!/^([ぁ-ゖー]+)$/.test(a));
  const links=e.items.map(i=>{
    const source=base(i.course);
    const label=i.path.startsWith('features/')?'機能ガイド':'会話';
    return `<li data-course="${i.course}"><div><a class="lesson" href="${esc(source+i.path)}">${courses[i.course]}の${label} ↗</a>
      <a class="original" href="${source}glossary.html#term-${i.id}">講座索引 ↗</a></div>
      ${e.items.length>1?'<p><b>'+esc(i.term)+'</b>　'+esc(i.definition)+'</p>':''}</li>`;
  }).join('');
  return `<article id="term-${esc(e.key)}" data-terms="${esc([e.name,e.kana,...e.aliases].join(' '))}" data-courses="${names.join(' ')}">
    <div class="head"><h3><a href="#term-${esc(e.key)}">${esc(e.name)}</a></h3><small>${esc(e.kana)}</small></div>
    <p>${esc(e.definition)}</p>
    ${count?'<p><a href="glossary-lessons.html?term='+esc(e.key)+'">登場する単元（'+count+'）と関連基準</a></p>':''}
    ${spellings.length?'<p class="aliases">関連表記　'+spellings.map(esc).join(' ／ ')+'</p>':''}
    ${e.items.length>1?'<details><summary>'+names.length+'講座の説明を比較する　<span>'+names.map(n=>courses[n]).join('・')+'</span></summary><ul>'+links+'</ul></details>':'<ul>'+links+'</ul>'}
  </article>`;
}
export function render(entries){
  const occurrences=JSON.parse(read('occurrences.json'));
  const sections=rows.map(row=>({name:row[0]+'行',terms:[]}));
  for(const e of entries){
    const initial=e.kana.normalize('NFD')[0];
    const j=rows.findIndex(row=>row.includes(initial));
    assert.ok(j>=0,e.name+' '+e.kana);
    sections[j].terms.push(e);
  }
  const nav=sections.map((s,i)=>'<a href="#row-'+i+'">'+s.name[0]+'</a>').join('');
  const list=sections.map((s,i)=>`<section id="row-${i}"><h2>${s.name}</h2>${s.terms.map(e=>card(e,occurrences)).join('\n')}</section>`).join('\n');
  const options=Object.entries(courses).map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('');
  return read('page.html').replace('<!--family-->',()=>read('family.html').replace('@HERE@','page')).replace('<!--style-->',()=>read('style.css')).replace('<!--client-->',()=>read('client.js'))
    .replaceAll('@COUNT@',String(entries.length)).replaceAll('@COURSES@',String(Object.keys(courses).length))
    .replace('<!--options-->',()=>options).replace('<!--rows-->',()=>nav).replace('<!--entries-->',()=>list);
}
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]!=='--refresh'){
  const entries=compile();
  writeFileSync(root+'site/glossary.html',render(entries));
  console.log(entries.length+' glossary entries');
}

// Explicit online audit. Normal renders use the reviewed snapshot without network access.
export async function checkPublished(){
  const rows=JSON.parse(read('sources.json'));
  const occurrences=JSON.parse(read('occurrences.json'));
  const titles=JSON.parse(read('lesson-titles.json'));
  const subset=(o,c)=>Object.fromEntries(Object.entries(o).filter(([k])=>k.startsWith(c+'/')));
  const pages=new Map();
  for(const [course,id,,,,path] of rows){
    for(const link of ['glossary.html#term-'+id,path,...occurrences[course+'/'+id]]){
      const [url,fragment]=link.split('#');
      const key=base(course)+url;
      if(!pages.has(key)) pages.set(key,{course,anchors:new Set()});
      if(fragment)pages.get(key).anchors.add(decodeURIComponent(fragment));
    }
  }
  const tasks=pages.entries();
  await Promise.all(Array.from({length:4},async()=>{
    for(const [url,{course,anchors}] of tasks){
      const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
      assert.ok(response.ok,url);
      const html=await response.text();
      if(url.endsWith('/glossary.html')) assert.deepEqual(extract(course,html),rows.filter(r=>r[0]===course),course+' snapshot differs');
      if(url.endsWith('/glossary.html')){
        assert.deepEqual(occurrencesIn(course,html),subset(occurrences,course),course);
        assert.deepEqual(titlesIn(course,html),subset(titles,course),course);
      }
      const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
      for(const anchor of anchors) assert.ok(ids.has(anchor),url+'#'+anchor);
    }
  }));
  console.log(pages.size+' pages, '+rows.length+' verified terms');
}
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]==='--live') await checkPublished();
