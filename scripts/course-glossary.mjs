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
  'kamishibai-authoring':'紙芝居制作','vibe-coding':'バイブコーディング',parallel:'並列プログラミング'
};
export const base=c=>'https://kubohiroya.github.io/turbowarp-plus-guides-'+c+'/';
const decode=s=>s.replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
const digest=s=>createHash('sha256').update(s).digest('hex');
export function extract(course,html){
  const articles=html.split('<article id="term-').slice(1);
  assert.ok(articles.length && html.includes(articles.length+'語を探しています'),course+' count mismatch');
  return articles.map(a=>{
    const m=/^([a-z0-9-]+)"><h3>([^<]+) <small>（([^<]+)）<\/small><\/h3><p>([^<]+)<\/p>/.exec(a);
    const first=/href="([^"]+)">(会話で読む|機能ガイドで読む)/.exec(a);
    assert.ok(m && first,course+' unexpected format '+a.slice(0,80));
    return [course,...m.slice(1).map(decode),decode(first[1])];
  });
}
async function refresh(dir){
  const data=[];
  for(const course of Object.keys(courses)){
    let html;
    if(dir) html=readFileSync(dir+'/'+course+'/glossary.html','utf8');
    else {
      const res=await fetch(base(course)+'glossary.html',{signal:AbortSignal.timeout(30000)});
      assert.ok(res.ok,course+' '+res.status);
      html=await res.text();
    }
    data.push(...extract(course,html));
  }
  writeFileSync(root+'glossary/sources.json','[\n'+data.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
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
    assert.ok(/^(talk-lessons|blocks|features)\//.test(path) && new URL(path,base(course)).href.startsWith(base(course)) && path.includes('#'),ref);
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
function card(e){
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
    ${spellings.length?'<p class="aliases">関連表記　'+spellings.map(esc).join(' ／ ')+'</p>':''}
    ${e.items.length>1?'<details><summary>'+names.length+'講座の説明を比較する　<span>'+names.map(n=>courses[n]).join('・')+'</span></summary><ul>'+links+'</ul></details>':'<ul>'+links+'</ul>'}
  </article>`;
}
export function render(entries){
  const sections=rows.map(row=>({name:row[0]+'行',terms:[]}));
  for(const e of entries){
    const initial=e.kana.normalize('NFD')[0];
    const j=rows.findIndex(row=>row.includes(initial));
    assert.ok(j>=0,e.name+' '+e.kana);
    sections[j].terms.push(e);
  }
  const nav=sections.map((s,i)=>'<a href="#row-'+i+'">'+s.name[0]+'</a>').join('');
  const list=sections.map((s,i)=>`<section id="row-${i}"><h2>${s.name}</h2>${s.terms.map(card).join('\n')}</section>`).join('\n');
  const options=Object.entries(courses).map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('');
  return read('page.html').replace('<!--style-->',()=>read('style.css')).replace('<!--client-->',()=>read('client.js'))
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
  const pages=new Map();
  for(const [course,id,,,,path] of rows){
    for(const link of ['glossary.html#term-'+id,path]){
      const [url,fragment]=link.split('#');
      const key=base(course)+url;
      if(!pages.has(key)) pages.set(key,{course,anchors:new Set()});
      pages.get(key).anchors.add(decodeURIComponent(fragment));
    }
  }
  const tasks=pages.entries();
  await Promise.all(Array.from({length:4},async()=>{
    for(const [url,{course,anchors}] of tasks){
      const response=await fetch(url,{signal:AbortSignal.timeout(30000)});
      assert.ok(response.ok,url);
      const html=await response.text();
      if(url.endsWith('/glossary.html')) assert.deepEqual(extract(course,html),rows.filter(r=>r[0]===course),course+' snapshot differs');
      const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
      for(const anchor of anchors) assert.ok(ids.has(anchor),url+'#'+anchor);
    }
  }));
  console.log(pages.size+' pages, '+rows.length+' verified terms');
}
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]==='--live') await checkPublished();
