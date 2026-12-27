'use strict';
const get=id=>document.getElementById(id);
const records=new Map();
const fields=['mode','memo','mark1','mark2'];
const prompts={
  IM:'入力の違いが結果にどう現れたかな？　元の記録から結果を確かめよう。',
  IS:'入力と出力を書こう。条件を一つ変えたとき、同じ考え方がどこまで通用するかな？',
  IAS:'誰の、何を守るのかな？　対策後にも残る心配と、その確認方法を一つずつ書こう。',
  SDF:'入力を一つ変えるとどうなるかな？　実行する前に予想と理由を書こう。',
  SE:'この判断をあとで確かめる人には、どの版のどの記録を渡すとよいかな？',
  network:'質問と返事を一往復させよう。届かなかったら、どの地点まで確認できた？',
  control:'最初の二つの入力で出力を予想しよう。境界の値を変えても同じ動きかな？',
  digital:'先に紙の上で計算しよう。画面の結果と違ったら、どの単位から見直す？',
  media:'説明を足す前に、受け手の立場で試してみよう。どこで迷うと思う？',
  library:'元の表を残そう。条件を一つだけ変えたら、同じ結論になるかな？',
  pose:'結果を見る前に、困る誤りを一つ決めよう。その例だけを集めて確かめられる？',
  inquiry:'成功と判断する条件を先に書こう。別の人が同じ結果を出せる記録になった？',
  history:'どの版を見れば変更理由が伝わるかな？',
  code:'入力を先に決めて答えを手で求めよう。完成例は閉じて、新しい作品で試そう。'
};
function link(parent,url,text){
  const a=document.createElement('a');
  a.href=url;a.textContent=text;a.target='_blank';a.rel='noopener';
  get(parent).append(a,' ');
}
function paragraph(text){
  const p=document.createElement('p');
  p.textContent=text;
  get('sources').append(p);
}
function update(){
  const {mode,memo,mark1,mark2}=Object.fromEntries(fields.map(k=>[k,get(k).value]));
  records.set(get('item').value,{mode,memo,mark1,mark2});
  get('note').textContent=memo;
  const missing=[mark1,mark2].flatMap((v,i)=>v!=='2'?[i+1]:[]);
  get('feedback').textContent=mode!=='full'?'指定条件での評価は保留。未実施の操作と代替した部分を記録しよう。':
    !mark1||!mark2?'未観察の観点があります。':!memo.trim()?'点数の根拠を記録しよう。':
    (Number(mark1)+Number(mark2))+' / 4 点　'+(missing.length?'観点 '+missing.join('・')+' の根拠を補おう。':'次は別の条件でも確かめよう。');
}
function checkBookings(checkGuest){
  let total=0;
  const errors=[];
  const occupants=['空','P','Q'];
  for(const a of occupants)for(const b of occupants){
    if(a!=='空'&&a===b)continue;
    const before=[a,b];
    for(const guest of ['P','Q'])for(const seat of [0,1]){
      total++;
      if(before[seat]!=='空'||(checkGuest&&before.includes(guest)))continue;
      const after=before.slice();
      after[seat]=guest;
      if(after[0]===after[1])errors.push(before.join('・')+' に '+guest+' が席'+'AB'[seat]+'を申込み → '+after.join('・'));
    }
  }
  get('result').textContent=total+'通り中、違反 '+errors.length+' 件。'+
    (errors.length?'席A・Bの順で表示。'+errors.join(' ／ '):'この範囲で違反は見つかりません。');
}
async function start(){
  get('bad').onclick=()=>checkBookings(false);
  get('good').onclick=()=>checkBookings(true);
  const tables=await Promise.all(['school','development','security','intelligence','management'].map(async name=>{
    const res=await fetch('v1/'+name+'.json');
    if(!res.ok)throw Error(res.status);
    return Object.values(await res.json());
  }));
  const rows=tables.flat();
  setupBayes();
  for(const id of ['mark1','mark2']){
    for(const [v,label] of [['','未観察'],['0','0　根拠なし'],['1','1　一部'],['2','2　全体']])
      get(id).add(new Option(label,v));
  }
  for(const id of fields)get(id).oninput=update;
  function render(){
    const hash=location.hash.slice(1);
    if(/^(j17[.]|mext-)/.test(hash)&&!rows.some(x=>x.item===hash||x.standard===hash)){
      location.replace('audit.html#'+hash);
      return;
    }
    const r=rows.find(x=>x.item===hash)||rows.find(x=>x.standard===hash)||rows[0];
    const isDev=r.item.startsWith('j17.');
    get('case').hidden=!(r.id==='work-formal-methods'||(r.category==='A'&&['SDF','SE'].includes(r.standard)&&/予約|受付|空席|取消/.test(r.task)));
    get('lab').hidden=r.id!=='work-formal-methods';
    get('lab').open=!get('lab').hidden;
    get('guideAI').hidden=r.id!=='work-reasoning-under-uncertainty';
    get('bayes').open=!get('guideAI').hidden;
    get('result').textContent='';
    get('subject').value=r.standard;
    const options=rows.filter(x=>x.standard===r.standard).filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i);
    get('item').replaceChildren(...options.map((x,i)=>new Option((i+1)+'　'+x.title,x.item)));
    get('item').value=options.find(x=>x.id===r.id).item;
    get('status').textContent=r.category==='B'?'作品で試せる範囲の課題です。関連する目標全体の達成は判定しません。':'既存の作品と提出物を使って確認します。';
    for(const [id,value] of Object.entries({
      id:r.id+'　v'+r.version+' ／ '+r.edition+(isDev?' J17-CS　':'年告示　')+r.locator,
      name:r.title,goal:isDev?r.titleLesson:r.goal,task:r.task,prompt:prompts[r.kind],condition:r.condition,
      artifact:r.artifact,first:'① '+r.criteria[0],second:'② '+r.criteria[1]
    }))get(id).textContent=value;
    get('links').replaceChildren();
    get('sources').replaceChildren();
    for(const [label,url] of r.sources)link(label==='実習の固定版'?'sources':'links',url,label);
    link('links',r.guide,'先に学ぶ　'+r.titleLesson);
    link('links',r.editor,'練習作品を開く');
    for(const key of r.related)link('sources','audit.html#'+key,key);
    if(r.kind==='code'||r.kind==='SDF')link('links','https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja&screen=editor','新しい作品で実装');
    link('sources',r.source,isDev?'J17-CS 原典':'学習指導要領');
    link('sources',r.pin,'前提単元の固定版');
    link('sources','audit.html#'+r.standard,'科目の監査結果');
    paragraph('参照項目　'+r.item+' ／ '+r.goal+' ／ 単元の判定　'+r.decision);
    paragraph('前提単元の確認課題　'+r.practice);
    paragraph(r.evidence.length?'単元の個別根拠あり。詳細は次の記録を参照。':'単元単独の直接根拠は未確認。前提単元と追加課題を分けて採点する。');
    for(const e of r.evidence){
      link('sources',e.url,e.lesson);
      paragraph(e.reason);
    }
    paragraph('今回追加するのは上の提出物と二つの観点です。既存実習の記録で確認できる部分は再提出不要です。');
    get('sourceInfo').open=false;
    const record=records.get(get('item').value)||{};
    for(const id of fields)get(id).value=record[id]??'';
    update();
    document.title=r.title+'｜プラとモコの課題と評価';
  }
  get('filters').hidden=false;
  get('sheet').hidden=false;
  get('sheet').style.removeProperty('display');
  get('subject').onchange=()=>{location.hash=rows.find(r=>r.standard===get('subject').value).item};
  get('item').onchange=()=>{location.hash=get('item').value};
  window.onhashchange=render;
  get('clear').onclick=()=>{
    if(fields.some(k=>get(k).value)&&!confirm('この項目の記録を消しますか？'))return;
    records.delete(get('item').value);
    render();
  };
  get('print').onclick=()=>window.print();
  render();
}
start().catch(e=>{get('status').textContent='課題を読み込めませんでした。再読み込みしてください。';console.error(e)});

function setupBayes(){
  const prior=get('prior');
  for(let n=0;n<=100;n+=10)prior.add(new Option(n+' 回',n));
  prior.value='10';
  function show(reveal){
    const n=Number(prior.value);
    const tp=n*8/10,fp=(100-n)/10;
    get('tp').textContent=tp;
    get('fn').textContent=n-tp;
    get('fp').textContent=fp;
    get('tn').textContent=100-n-fp;
    get('posterior').textContent=reveal?
      '判定ありの '+(tp+fp)+' 回中、実際に合図があったのは '+tp+' 回。'+
      tp+' ÷ ('+tp+' + '+fp+') ≈ '+(100*tp/(tp+fp)).toFixed(1)+'%。':
      '黄色の列の合計を分母にしてみよう。';
  }
  prior.onchange=()=>show(false);
  get('reveal').onclick=()=>show(true);
  show(false);
}
