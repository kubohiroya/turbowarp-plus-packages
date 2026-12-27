'use strict';
const $=s=>document.querySelector(s);
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const link=(url,text)=>'<a href="'+esc(url)+'">'+esc(text)+'</a>';
const issue=n=>link('https://github.com/kubohiroya/turbowarp-plus-packages/issues/'+n,'#'+n);
const read=async file=>{
  const r=await fetch('v1/'+file+'.json');
  if(!r.ok) throw Error(r.status);
  return r.json();
};
async function start(){
  const [d,a]=await Promise.all([read('curriculum'),read('audit')]);
  const byId=xs=>new Map(xs.map(x=>[x.id,x]));
  const items=byId(d.items), lessons=new Map(d.lessons.map(l=>[l.course+'/'+l.id,l]));
  const bindings=new Map();
  for(const m of d.mappings){
    if(!bindings.has(m.item)) bindings.set(m.item,[]);
    bindings.get(m.item).push(m);
  }
  const initial=a.initial, rows=a.rows.filter(r=>r.counted);
  const areas=new Map(Object.entries(a.schools));
  for(const i of d.items) if(i.kind==='area') areas.set(i.id.slice(4),i.id.slice(4)+'　'+i.title);
  const count=(xs,state)=>xs.filter(r=>r.state===state).length;
  const extra=xs=>xs.filter(r=>r.extra.length).length;
  const partial=xs=>count(xs,'部分対応');
  const before=xs=>xs.filter(r=>r.previous==='部分対応').length;
  const auditSummary=xs=>xs.length+'件中　確認済み '+count(xs,'確認済み')+' ／ 部分対応 '+partial(xs)+' ／ 未確認 '+count(xs,'未確認')+'　補足あり '+extra(xs);
  $('#summary').textContent=auditSummary(rows);
  $('#baseline').innerHTML=link('https://github.com/kubohiroya/turbowarp-plus-curriculum/tree/'+initial.revision,'初回 #275')+
    '（並列の計画分を除く）'+Object.keys(initial.courses).length+'講座・'+initial.lessons.length+'単元 → 今回 '+d.courses.length+'登録・'+d.lessons.length+'単元（テンプレートの見本を含む）。個別の部分対応 '+before(rows)+' → '+partial(rows)+' 件。';
  $('#versions').innerHTML=d.courses.map(c=>'<div>'+esc(c.id)+'　'+(initial.courses[c.id]?link(c.repo+'/tree/'+initial.courses[c.id],initial.courses[c.id].slice(0,7)):'新規')+' → '+link(c.repo+'/tree/'+c.sha,c.sha.slice(0,7))+'</div>').join('');
  const area=$('#area'), state=$('#state'), tier=$('#tier'), search=$('input');
  for(const [id,label] of areas){
    area.add(new Option(label,id));
    const xs=rows.filter(r=>r.area===id);
    const delta=partial(xs)-before(xs);
    $('tbody').insertAdjacentHTML('beforeend','<tr><th scope="row">'+link('#'+id,label)+'</th>'+
      [xs.length,before(xs),partial(xs),(delta>0?'+':'')+delta,count(xs,'確認済み'),count(xs,'未確認'),extra(xs),issue(xs[0].issue)].map(v=>'<td>'+v+'</td>').join('')+'</tr>');
  }
  for(const o of a.owners) area.add(new Option('#'+o.issue+' '+o.team,String(o.issue)));
  const normalize=s=>s.normalize('NFKC').toLowerCase();
  for(const r of rows){
    r.item=items.get(r.id);
    r.ms=bindings.get(r.id)||[];
    r.tier=r.item.details?.tier||'学習指導要領';
    r.text=normalize([r.id,r.focus,r.item.title,r.item.summary,r.gap,...r.extra.map(e=>e.task),
      ...r.ms.map(m=>[m.lesson,lessons.get(m.lesson).title,lessons.get(m.lesson).assessment,m.reason,...(m.assessments||[]).map(x=>x.id)].join(' '))].join(' '));
  }
  function evidence(m){
    const l=lessons.get(m.lesson);
    return '<details><summary>'+esc(l.title)+' ／ '+a.levels[m.level]+'</summary><p>'+esc(l.assessment)+'</p><p>'+esc(m.reason)+'</p>'+
      (m.assessments||[]).map(t=>'<p>'+esc(t.id)+' v'+esc(t.version)+' ／ '+esc(t.anchor)+'</p><p>条件　'+esc(t.condition)+'</p><p>成果物　'+esc(t.artifact)+'</p><p>不足　'+esc(t.gap||'記載なし')+'</p>').join('')+
      '<div class="actions">'+link(l.guide,'教材を読む')+link(l.editor,'作品を開く')+(m.evidence?link(m.evidence,'固定版の根拠'):'')+'</div></details>';
  }
  function card(r){
    const i=r.item;
    return '<article><small>'+esc(r.id)+' ／ '+esc(r.tier)+'</small><h2>'+esc(r.focus||i.title)+'</h2>'+
      '<p>'+esc(i.summary||i.locator)+'</p><p>要求　'+esc(a.levels[i.expected]||'告示の項目文で照合')+'<br>初回 '+r.previous+' → <b>'+r.state+'</b>　'+a.levels[r.level]+'</p><p>'+esc(r.gap)+'</p>'+
      '<p>教材の扱い　'+esc(r.category)+'　'+esc(r.reason)+'</p>'+
      (r.activity?'<p>'+link('school.html#'+r.id,'作品の課題と評価シート')+'</p>':'')+
      r.ms.map(evidence).join('')+r.extra.map(t=>'<p>'+link(t.url,'補足実習')+'　'+esc(t.task)+'</p>').join('')+
      '<p>'+link(i.url,'原典 '+i.version)+'　担当 '+issue(r.issue)+'</p></article>';
  }
  let matches=[],shown=0;
  function more(){
    $('#results').insertAdjacentHTML('beforeend',matches.slice(shown,shown+30).map(card).join(''));
    shown+=30;
    $('#more').hidden=shown>=matches.length;
  }
  function render(){
    const q=normalize(search.value.trim());
    const o=a.owners.find(o=>String(o.issue)===area.value||o.areas.includes(area.value));
    $('#owner').innerHTML=o?'<b>'+esc(o.team)+'</b>　'+link('#'+o.issue,'担当全体を表示')+'　'+issue(o.issue)+'<p>'+esc(o.scope)+'</p>':'';
    matches=rows.filter(r=>(!area.value||area.value===r.area||area.value===String(r.issue))&&
      (!$('#category').value||r.category===$('#category').value)&&
      (!tier.value||r.tier===tier.value)&&(!q||(exact?q===normalize(r.id):r.text.includes(q)))&&
      (!state.value||state.value===r.state||state.value==='補足あり'&&r.extra.length||
       state.value==='初回から変化'&&(r.previous!==r.state||r.level!==r.base)||
       state.value==='課題IDあり'&&r.ms.some(m=>m.assessments?.length)));
    $('#status').textContent=auditSummary(matches);
    $('#results').replaceChildren();
    shown=0;
    more();
  }
  let exact=false;
  function route(){
    if(exact)search.value='';
    exact=false;
    const target=rows.find(r=>r.id===location.hash.slice(1));
    if(target){
      exact=true;
      search.value=target.id;
      area.value=target.area;
      state.value=tier.value=$('#category').value='';
      render();
      return;
    }
    area.value=location.hash.slice(1);
    if(area.selectedIndex<0) area.value='';
    render();
  }
  $('#more').onclick=more;
  area.onchange=()=>{location.hash=area.value;render()};
  search.oninput=()=>{exact=false;render()};
  $('#category').onchange=state.onchange=tier.onchange=render;
  window.onhashchange=route;
  route();
}
start().catch(e=>{$('#summary').textContent='監査データの読み込みに失敗しました。再読み込みしてください。';console.error(e)});
