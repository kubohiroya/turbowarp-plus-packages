const form=document.querySelector('form');
const search=form.querySelector('[type=search]'), select=form.querySelector('select'), multi=form.querySelector('[type=checkbox]');
const fold=s=>s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[\s・ー_-]/g,'');
const cards=[...document.querySelectorAll('article')].map(el=>({el,text:fold(el.dataset.terms),courses:new Set(el.dataset.courses.split(' '))}));
const sections=[...document.querySelectorAll('section')];
function apply(){
  const words=search.value.trim().split(/\s+/).map(fold);
  let count=0;
  for(const {el,text,courses} of cards){
    el.hidden=(multi.checked && courses.size<2)||(select.value && !courses.has(select.value))||!words.every(w=>text.includes(w));
    if(!el.hidden) count++;
    for(const li of el.querySelectorAll('li')) li.classList.toggle('selected',li.dataset.course===select.value);
  }
  for(const section of sections){
    section.hidden=!section.querySelector('article:not([hidden])');
    document.querySelector('.rows a[href="#'+section.id+'"]').hidden=section.hidden;
  }
  document.querySelector('output').textContent=count+'件 ／ 全'+cards.length+'項目';
  document.getElementById('empty').hidden=count!==0;
}
function update(){
  const p=new URLSearchParams();
  if(search.value) p.set('q',search.value);
  if(select.value) p.set('course',select.value);
  if(multi.checked) p.set('shared','1');
  history.replaceState(null,'',location.pathname+(p.size?'?'+p:''));
  apply();
}
function restore(){
  const p=new URLSearchParams(location.search);
  search.value=p.get('q')||'';
  select.value=p.get('course')||'';
  if(select.selectedIndex<0)select.selectedIndex=0;
  multi.checked=p.get('shared')==='1';
  apply();
  const target=document.getElementById(location.hash.slice(1));
  if(target?.hidden){search.value="";select.value="";multi.checked=false;apply();history.replaceState(null,"",location.pathname+location.hash);target.scrollIntoView()}
}
form.hidden=false;
form.addEventListener('input',update);
form.addEventListener('submit',e=>{e.preventDefault();update()});
form.addEventListener('reset',()=>setTimeout(()=>{update();search.focus()},0));
addEventListener('popstate',restore);
restore();
