const form=document.querySelector('form');
const {q,course,path}=form.elements;
const item=form.elements.namedItem('item');
const fold=s=>s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[\s・ー_-]/g,'');
const cards=[...document.querySelectorAll('article')].map(el=>{
  const terms=[...el.querySelectorAll('.pair')].map(pair=>({pair,text:fold(pair.dataset.name)}));
  return {el,terms,text:fold(el.querySelector('h3').textContent)+' '+terms.map(t=>t.text).join(' '),
    criteria:el.dataset.items.split(' '),details:el.querySelector('details')};
});
const params=new URLSearchParams(location.search);
for(const field of [q,course,item,path])field.value=params.get(field.name)||'';
// Keep bookmarks for the former set of 26 pending lessons useful.
if(params.get('item')==='対応未設定')item.value='transfer';
let key=params.get('term');
if(key){
  const term=cards.flatMap(c=>c.terms).find(t=>t.pair.dataset.key===key);
  if(term)q.value=term.pair.firstChild.textContent;
  else key=null;
}
const container=document.querySelector('main');
let activePath='';
function apply(){
  if(activePath!==path.value){
    activePath=path.value;
    const order=el=>Number(el.querySelector('a[href="curriculum/#path-'+activePath+'"]')?.dataset.step||Infinity);
    const ordered=activePath?[...cards].sort((a,b)=>order(a.el)-order(b.el)):cards;
    for(const {el} of ordered)container.append(el);
  }
  const words=q.value.trim().split(/\s+/).map(fold).filter(Boolean);
  let count=0;
  for(const {el,terms,text,criteria,details} of cards){
    const criterion=item.value && criteria.includes(item.value);
    el.hidden=!!((path.value && !el.dataset.paths.split(' ').includes(path.value)) || (course.value && course.value!==el.dataset.course) ||
      (item.value==='transfer'?el.dataset.transfer!=='yes':item.value && !criterion && item.value!==el.dataset.status) ||
      (key?!terms.some(t=>t.pair.dataset.key===key):!words.every(w=>text.includes(w))));
    if(el.hidden)continue;
    count++;
    for(const t of terms)t.pair.classList.toggle('hit',key?t.pair.dataset.key===key:words.some(w=>t.text.includes(w)));
    if(details){
      details.open=!!criterion || item.value==='transfer';
      for(const li of details.querySelectorAll('li'))li.hidden=!!criterion && !li.dataset.match.split(' ').includes(item.value);
    }
  }
  document.querySelector('output').textContent=(key?'「'+q.value+'」の登場単元　':'')+count+'件 ／ 全'+cards.length+'単元';
  document.querySelector('#empty').hidden=count!==0;
  const next=new URL(location.href);
  next.search='';
  if(key)next.searchParams.set('term',key);
  for(const field of [course,item,path,q])if(field.value && !(key && field===q))next.searchParams.set(field.name,field.value);
  if(next.href!==location.href)history.replaceState(null,'',next);
}
form.addEventListener('submit',e=>e.preventDefault());
form.addEventListener('input',e=>{if(e.target===q)key=null;apply()});
form.addEventListener('reset',()=>{key=null;queueMicrotask(apply)});
form.hidden=false;
apply();
