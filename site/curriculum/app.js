'use strict';
const $ = s => document.querySelector(s);
const results = $('#results'), statusLine = $('#status'), search = $('input'), filter = $('select');
const esc = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link = (url,title) => '<a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(title)+' ↗</a>';
const level = ['未確認','説明','利用・実装','比較・評価'];
const stages = {L0:'創作入門',L1:'中学校',L2:'情報Ⅰ',L3:'情報Ⅱ',L4:'大学・専門'};
const plans = {
 'reusable-components':['関数・変数のスコープ、デバッグ・テストの必要な単元','二つの作品の要望を比較し、同一の部品を設計・移植・検証する。','得点部品の通常例・境界・NGを表で比較し、配布用sprite3の契約を記録する。'],
 'algorithms-foundations':['変数・リスト、条件分岐、反復','探索の停止条件と整列の交換回数を予想し、完成例の変更による結果を説明する。','紙に位置と値を書き、交換前後を比較する。'],
 'algorithms-structures':['探索と整列の基礎','スタック・キュー・木・グラフを比較し、再帰と計算量を説明する。独力実装は別課題。','実習コードを読み、同じ入力の手計算を行う。'],
 'array-inspection':['配列の添字、条件分岐、反復','入力を変えて予想と履歴を比べる。何回操作したかと、何秒かかったかを分けて考える。','紙の上で添字、候補範囲、交換前後の値を追う。'],
 story:['クリックと文字入力','作った場面を友達に見せ、切り替わる理由を説明する。','紙に描いた絵コンテで順序を確かめる。'],
 remix:['作品を開いて保存できる','借りた素材と自分の変更を分け、出典と利用条件を記録する。','配布許可のある練習素材を使う。'],
 design:['動く作品と協力者','案内を一つだけ変え、同じ条件で観察した反応を比べる。','協力者がいない時は観察計画まで。実施とは区別する。'],
 'debug-to-refactor':['変数とメッセージ','失敗を再現し、修正後に同じ検査をする。整理後も結果が変わらないことを示す。','停止できない環境では値を表に書き出す。'],
 teams:['分岐・反復を使える','運転役と観察役を交代し、原因と修正をそれぞれ説明する。','遠隔共有の代わりに1台を交代で使う。'],
 parallel:['緑の旗、反復、メッセージ','同じ結果を確認してから所要時間と応答性を比べ、端末差を述べる。','Worker・Wasm・WebGPUの非対応時は対応端末の班が記録した実験結果を読み、実測と区別する。'],
 'git-local':['SB3の保存と読み込み','変更を一つずつ記録し、過去の版と比較する。GitHub不要。','練習フォルダを使い、自分の作品を保護する。'],
 'git-applied':['Git後編、練習先の権限','紙芝居の結末を変え、別のコピーで再現し、レビューと検査を踏まえて公開の可否を判断する。','認証できないときは見本を比較し、共有・公開の実施とは区別する。'],
 'git-remote':['Git前編、GitHubアカウント、練習先の権限','変更を共有し、レビューを経て取り込んだ版を2人で照合する。','認証できない時は図解で手順を追い、実操作は未実施と記録する。']
};
const key = l=>l.course+'/'+l.id;
const index = rows=>new Map(rows.map(x=>[x.id,x]));
const normalize = s=>s.normalize('NFKC').toLowerCase();
async function start(){
 const res=await fetch('v1/curriculum.json');
 if(!res.ok) throw Error(res.status);
 const review=new Map((await (await fetch('v1/audit.json')).json()).rows.map(r=>[r.id,r]));
 const d=await res.json(), items=index(d.items), courses=index(d.courses), standards=index(d.standards);
 const lessons=new Map(d.lessons.map(l=>[key(l),l]));
 const byItem=new Map(), byLesson=new Map();
 for(const m of d.mappings){
   for(const [map,k] of [[byItem,m.item],[byLesson,m.lesson]]){
     if(!map.has(k)) map.set(k,[]);
     map.get(k).push(m);
   }
 }
 const targets=d.items.filter(i=>i.standard==='j17'?i.kind==='outcome':i.kind!=='section');
 const met=i=>(byItem.get(i.id)||[]).some(m=>m.status==='reviewed'&&m.level>=(i.expected||1));
 const related=i=>(byItem.get(i.id)||[]).some(m=>m.level>0);
 const state=i=>met(i)?'確認済み':related(i)?'部分対応':'対応根拠なし';
 const label=i=>standards.get(i.standard).title+' · '+i.locator;
 // Keep supplementary exercises distinct from the evidence for a lesson.
 const media=link('https://kubohiroya.github.io/turbowarp-plus-guides-distribution/media/','追加実習　紙芝居の案内を改善する');
 const observe=link('https://kubohiroya.github.io/turbowarp-plus-guides-state-design/algorithms/','追加実習　配列 A を観察する');
 const digital=link('https://kubohiroya.github.io/turbowarp-plus-guides-state-design/digital/','追加実習　0と1で何ができる？');
 const digitalTasks=new Map([
   ['mext-jhs-d-1-a','① 数を2で割った余りから4ビットの記録を作る。通信は別課題。'],
   ['mext-i-2-i-1','②③ 画質や音質と容量を比べ、用途に合う設定を提案する。'],
   ['mext-i-3-a-1','④⑤ 4ビットで表せる範囲と演算結果を説明する。'],
   ['mext-i-3-i-1','③⑤ 音の標本数と容量、レジスタ幅と桁上がりの関係を説明する。'],
   ['j17.MR.character-codes.outcome3','① UTF-8のバイト列を比較する。ほかの文字コードとの比較は別課題。'],
   ['j17.MR.sampling-quantization-and-compression.outcome3','②③ 非圧縮の白黒画像とモノラル音声の容量を計算する。'],
   ['j17.MR.sampling-quantization-and-compression.outcome4','③ 連長圧縮で大きくなる場合を、同じ値の連続回数から説明する。'],
   ['j17.AR.digital-logic-and-digital-systems.outcome3','④ 真理値表と論理式で全加算器を表す。順序回路の設計は別課題。'],
   ['j17.SF.state-and-state-machines.outcome2','④⑤ 入力だけで決まる加算と、直前の状態にも依存する命令実行を比べる。'],
   ['j17.SF.state-and-state-machines.outcome3','⑤ 固定4命令の前後でPC、R、Cとメモリの変化を記述する。']
 ]);
 const network=link('https://kubohiroya.github.io/turbowarp-plus-guides-events/network/','追加実習　上映会の案内所');
 const networkTasks=new Map([
   ['mext-jhs-d-2-a','作品内のメッセージと端末間の質問・返信の違いを示す。'],
   ['mext-jhs-d-2-i','案内を変更し、表示更新と切断後の再接続を相互に確認する。'],
   ['mext-i-4-a-1','Webページの読込とWebRTCの通信経路を区別し、相手を確認する理由を述べる。'],
   ['mext-i-4-i-1','校内LANの制約を調べ、ペアの接続方法と代替手順を選ぶ。'],
   ['mext-ii-4-a-1','質問を表すデータと接続情報を区別し、公開する範囲を決める。'],
   ['mext-ii-4-i-2','来場者と案内係に機能を分け、受信条件と待ち状態を照合する。'],
   ['j17.NC.introduction.outcome2','パケット、アドレス、経路を通信図に書き込む。'],
   ['j17.NC.networked-applications.outcome1','教材のホスト名とIPアドレスを区別し、DNSの役割を説明する。'],
   ['j17.IAS.principles-of-secure-design.outcome1','カメラ・マイクの権限が不要な理由を述べる。分離の設計は別課題。'],
   ['j17.IAS.principles-of-secure-design.outcome2','未定義の入力や待機していない応答を拒否する理由を説明する。']
 ]);
 const control=link('https://kubohiroya.github.io/turbowarp-plus-guides-state-design/control/','追加実習　上映会の照明と入場列');
 const controlTasks=new Map([
   ['mext-jhs-d-3-a','明るさの計測、判定、出力、再計測を図にし、模擬入力との違いを示す。'],
   ['mext-jhs-d-3-i','照明の切り替え回数を比べ、境界の幅と欠測時の動作を改善する。'],
   ['mext-i-3-a-3','入場列の長さを、到着人数と受付人数で表す仕組みを説明する。'],
   ['mext-i-3-i-3','到着の仮定と試行回数を変え、観測との差からモデルの改善案を考える。'],
   ['j17.CN.introduction-to-modeling-and-simulation.outcome1','受付をモデル化するときに省いた条件を挙げる。'],
   ['j17.CN.introduction-to-modeling-and-simulation.outcome3','毎分末の待ち人数を求める式を書き、12分間の推移を再現する。'],
   ['j17.CN.modeling-and-simulation.outcome6','試行を増やしても残る実測との差について、原因を考察する。'],
   ['j17.CN.modeling-and-simulation.outcome8','平均到着人数をそろえ、個別到着とペア到着で待ち人数が変わる理由を説明する。'],
   ['j17.SF.state-and-state-machines.outcome1','点灯・消灯の状態と状態が変わる条件を説明する。'],
   ['j17.SF.state-and-state-machines.outcome5','しきい値の前後と欠測時を含む照明の状態遷移図を描く。']
 ]);
 const library=link('https://kubohiroya.github.io/turbowarp-plus-guides-state-design/library/','追加実習　厚い本ほど返却が遅い？');
 const libraryTasks=new Map([
   ['mext-i-4-a-3','貸出記録の表記ゆれと欠損を区別し、平均・中央値・分散を比較する。'],
   ['mext-i-4-i-3','散布図で30日の記録を含めた場合と除いた場合を比べる。'],
   ['mext-ii-3-a-1','蔵書IDの空白と大小文字を統一し、照合できるようにする。'],
   ['mext-ii-3-i-2','回帰式を使って返却までの日数を予測し、相関と因果を区別する。'],
   ['mext-ii-3-i-3','短い本だけを選んだ標本の偏りと外挿の危険を説明する。'],
   ['j17.IM.relational-databases.outcome2','リストで貸出番号の重複と蔵書にない番号を探し、表示を分ける。'],
   ['j17.CN.interactive-visualization.outcome4','ページ数と貸出日数の関連を読み取り、別の説明を挙げる。'],
   ['j17.CN.interactive-visualization.outcome5','貸出番号の確認と傾向の比較に表と散布図を使い分ける。']
 ]);
 const pose=link('https://kubohiroya.github.io/turbowarp-plus-guides-playtesting/pose/','追加実習　ポーズ判定の評価');
 const poseTasks=new Map([
   ['mext-ii-1-a-3','ポーズで進む紙芝居が演じ手と作り手の表現をどう変えるか説明する。'],
   ['mext-ii-1-i-3','誤判定や撮影を望まない場合を踏まえ、ボタン操作を併用する意義を考える。'],
   ['mext-ii-3-a-2','腕の高さと背景から各クラスの中心を求め、近い中心を使って分類する。'],
   ['mext-ii-3-a-3','学習・比較・最終確認を分け、混同行列からクラス別の誤り率を求める。'],
   ['mext-ii-3-i-1','腕と正解を固定し、両方の背景を同数ずつ学習できるようにする。'],
   ['mext-ii-3-i-2','学習した分類器と人が決めたルールを、減らしたい誤りに即して選ぶ。'],
   ['mext-ii-3-i-3','背景変更で正解率が変わらなくても予測が変わる例を示し、適用限界を述べる。'],
   ['j17.IS.basic-machine-learning.outcome2','ポーズ判定で入力する二つの特徴量と予測対象を区別する。'],
   ['j17.IS.basic-machine-learning.outcome5','学習例からクラスの中心を計算し、別の例で分類の正解率を測る。'],
   ['j17.SP.privacy-and-civil-liberties.outcome5','撮影を伴う判定と架空データでの代替を比べ、保存・削除とプライバシーへの影響を評価する。']
 ]);
 const inquiry=link('https://kubohiroya.github.io/turbowarp-plus-guides-pair-programming/inquiry/','総合演習　「星」だけで本を探せる？');
 const inquiryTasks=new Map([
   ['mext-ii-4-a-2','蔵書検索の要件R1〜R3を設計、実装、試験、利用者評価の各記録と結ぶ。'],
   ['mext-ii-4-a-3','入力、部分一致、結果一覧を担当するブロックを作り、入出力を説明する。'],
   ['mext-ii-4-i-2','入力と検索の担当を分け、蔵書IDと書名が同じ行を指す条件を共有する。'],
   ['mext-ii-4-i-3','初版からの差分をレビューし、結合テストT1〜T5と修正後の結果を残す。'],
   ['mext-ii-5','図書室の利用者が探せなかった理由を調べ、改善の効果と次の課題を発表する。'],
   ['j17.SDF.development-methods.outcome5','ペアで検索条件と一覧の初期化を点検し、相手の指摘と対応を記録する。'],
   ['j17.SE.software-verification-and-validation.outcome5','複数一致、未発見、空欄、連続検索を結合・回帰テストに選んだ理由を述べる。'],
   ['j17.HCI.user-centered-design-and-testing.outcome2','検索画面を紙で試作し、相手の反応を記録して案内を見直す。'],
   ['j17.IM.information-management-concepts.outcome7','書名の一部を覚えている利用者と表紙だけを覚えている利用者に対する検索の限界を比べる。'],
   ['j17.SP.professional-communication.outcome3','3分の実演で課題、差分、試験、利用者の反応を根拠に改善を説明する。']
 ]);
 const mapLab=link('https://kubohiroya.github.io/turbowarp-plus-guides-functions/map/','発展実習　地図と幅優先探索・座標変換');
 const mapTasks=new Map([
   ['j17.DS.sets-relations-and-functions.outcome2','道を両方向の順序対で表し、隣接する地点の和集合と共通部分を求める。'],
   ['j17.DS.basic-logic.outcome2','道CDを外し、P⇒Qの真理値表から反例を指摘する。'],
   ['j17.DS.proof-techniques.outcome3','幅優先探索の最短距離を基底と帰納段階に分けて説明する。帰納法部分の練習。'],
   ['j17.DS.basics-of-counting.outcome3','5地点から異なる2地点を選び、順列20通りと組合せ10通りを区別する。'],
   ['j17.DS.discrete-probability.outcome1','直接結ぶ道の存在確率と100回の当たり回数の期待値を求める。'],
   ['j17.DS.graphs-and-trees.outcome1','道を切り替えて閉路、木、非連結の例を作る。'],
   ['j17.DS.graphs-and-trees.outcome5','最初の発見に使った道から連結グラフの全域木を構成する。'],
   ['j17.AL.fundamental-data-structures-and-algorithms.outcome8','幅優先探索の待ち行列と距離を追跡し、最短経路と停止性を説明する。深さ優先探索は別課題。'],
   ['j17.IS.basic-search-strategies.outcome1','地図の経路問題を初期状態A、目標E、隣接地点への移動で定式化する。'],
   ['j17.GV.basic-rendering.outcome5','2次元の回転と拡大で変換順序を比較する。行列の計算は補助内容。3次元は別課題。']
 ]);
 const systems=link('https://kubohiroya.github.io/turbowarp-plus-guides-parallel/systems.html','発展実習　上映会の受付とシステム実験室');
 const systemsTasks=new Map([
   ['j17.AR.assembly-level-machine-organization.outcome2','4命令の実行前後でPC、レジスタ、受付数が変化する時点を説明する。'],
   ['j17.AR.memory-system-organization-and-architecture.outcome6','キャッシュの枠数を変え、6参照の平均アクセス時間を検算する。'],
   ['j17.SF.proximity.outcome3','0番地と2番地の競合から、容量、ヒット率、平均時間の関係を説明する。'],
   ['j17.OS.memory-management.outcome3','ページ番号と位置を求め、LRUで交換したページと物理番地を追う。'],
   ['j17.OS.scheduling-and-dispatch.outcome1','先着順とラウンドロビンで初回実行までの時間と切替回数を比較する。'],
   ['j17.OS.concurrency.outcome2','二つの窓口が同じ値を控える順序で、更新が失われることを示す。'],
   ['j17.OS.concurrency.outcome6','読み始めから書き終わりまで排他する必要を説明する。同期手法の一例。'],
   ['j17.PD.parallelism-fundamentals.outcome1','同一端末で部分和を並列に計算する目的と、共有する受付数の同期を区別する。'],
   ['j17.PD.distributed-systems.outcome1','要求・応答の消失と受信側停止を比較し、期限切れだけでは原因が分からない理由を述べる。'],
   ['j17.NC.reliable-data-delivery.outcome2','片道遅延と再送期限を比べ、要求数、確認時刻、重複排除の必要性を説明する。']
 ]);
 const theory=link('https://kubohiroya.github.io/turbowarp-plus-guides-algorithms/theory.html','発展実習　計算と式の実験室');
 const theoryTasks=new Map([
   ['j17.AL.algorithmic-strategies.outcome3','行列の指数を半減し、一度求めた積を再利用する理由を述べる。'],
   ['j17.AL.algorithmic-strategies.outcome5','階段の各段への訪問数から重複を見つけ、動的計画法の表を作る。'],
   ['j17.AL.algorithmic-strategies.outcome6','全段と最終段だけの場合で、計算時間と記憶量を基に解法を選ぶ。'],
   ['j17.AL.basic-automata-computability-and-complexity.outcome2','1の個数の偶奇を覚える有限オートマトンの遷移と受理を説明する。'],
   ['j17.AL.basic-automata-computability-and-complexity.outcome4','状態数の制約と停止問題を区別し、万能な判定器の仮定から矛盾を導く。'],
   ['j17.DS.proof-techniques.outcome3','階段の初期値を確認し、より小さい段での正しさから次の段の正しさを示す。'],
   ['j17.DS.basics-of-counting.outcome7','最後の一歩を場合分けして漸化式を立てる。'],
   ['j17.PL.program-representation.outcome2','構文木とブロックの入れ子を対応させ、内外の変数の参照を追う。'],
   ['j17.PL.syntax-analysis.outcome3','括弧の有無で演算の優先順位と木がどう変わるかを示す。'],
   ['j17.PL.basic-type-systems.outcome3','真偽値と数の加算に対する型エラーと実行時のゼロ除算を区別する。']
 ]);
 const projection=link('https://kubohiroya.github.io/turbowarp-plus-guides-playtesting/media/','発展実習　いちばん高い塔はどれ？');
 const projectionTasks=new Map([
   ['j17.GV.fundamental-concepts.outcome2','コア1　同じ図を異なる解像度で描き、斜線が画素の集まりで表現されることを説明する。'],
   ['j17.GV.fundamental-concepts.outcome3','コア1　塔の輪郭や文字の読みやすさを比較し、表示サイズを考慮して解像度を選ぶ。'],
   ['j17.MR.sampling-quantization-and-compression.outcome3','コア2　RGBA各8ビットで描画幅を4倍にすると非圧縮容量が16倍になる理由を示す。'],
   ['j17.GV.basic-rendering.outcome4','専門選択　相似な三角形から透視投影した塔の高さを求め、平行投影と比較する。'],
   ['j17.GV.basic-rendering.outcome5','専門選択　灯りを拡大・回転・平行移動し、操作順の違いを座標で示す。'],
   ['j17.GV.visualization.outcome2','専門選択　高さの順位の正確さと画素読出しを含む描画負荷を分けて比較する。'],
   ['j17.GV.visualization.outcome4','専門選択　高さ当ての正答割合と時間を基に、比較に適した投影を判断する。'],
   ['j17.HCI.user-centered-design-and-testing.outcome4','専門選択　観察・聞き取り・回答時間を組み合わせ、変更前後を同じ端末で評価する。'],
   ['j17.PBD.introduction.outcome4','専門選択　入力方法、権限、描画性能の制約に応じた代替手段と代償を説明する。'],
   ['j17.PBD.mobile-platforms.outcome2','専門選択　タッチ端末で数字キーやカメラが使えない場合の操作を検証する。']
 ]);
 const practice=new Map([
   ...['extension-authoring/extension-authoring-contract','playtesting/playtesting-iterate'].map(k=>[k,projection]),
   ...['algorithms/recursion','algorithms/merge-sort','algorithms/complexity','functions/functions-role'].map(k=>[k,theory]),
   ...['parallel/parallel-04','parallel/parallel-05','parallel/parallel-08','parallel/parallel-09','parallel/parallel-10','parallel/parallel-12'].map(k=>[k,systems]),
   ...['functions/functions-inputs','functions/functions-refactor','template/binary-search'].map(k=>[k,mapLab]),
   ...['pair-programming/pair-programming-goal','pair-programming/pair-programming-switch','git/git-diff',
       'functions/functions-cohesion','debugging/debugging-repair','refactoring/refactoring-baseline',
       'vibe-coding/vibe-project-folder','distribution/distribution-fresh-open'].map(k=>[k,inquiry]),
   ['kamishibai-authoring/block-pose',pose],
   ...['playtesting/playtesting-change','playtesting/playtesting-again'].map(k=>[k,pose+projection]),
   ...['state-design/state-design-scope','debugging/debugging-find'].map(k=>[k,library]),
   ...['state-design/state-design-owners','debugging/debugging-reproduce','debugging/debugging-regression'].map(k=>[k,control]),
   ...['events/events-message','events/events-guard','events/events-ownership'].map(k=>[k,network]),
   ...['state-design/state-design-model','state-design/state-design-reset'].map(k=>[k,digital]),
   ['state-design/state-design-lists',observe+library],
   ...['functions/functions-testing','functions/functions-effects'].map(k=>[k,observe]),
   ...['remix/remix-permission','kamishibai-authoring/kamishibai-authoring-navigate',
       'playtesting/playtesting-observe','vibe-coding/vibe-testing','distribution/distribution-instructions',
       'distribution/distribution-showcase'].map(k=>[k,media])
 ]);
 const actions=l=>'<div class="actions">'+link(l.editor,'作品を開く')+link(l.guide,'解説')+link(l.url,l.course==='template'?'観察条件と期待値':'固定版の台本')+link('../glossary-lessons.html#lesson-'+l.course+'--'+l.id,l.course==='template'?'学習基準との対応':'この単元の用語')+(l.prepared||[]).map((url,i)=>link(url,i?'8を探す（未発見）':'9を探す（発見）')).join('')+(practice.get(key(l))||'')+'</div>';
 const transfer=l=>l.transfer?'<p><b>応用課題（練習用コピー）</b>　'+esc(l.transfer.task)+'</p><p><b>記録すること</b>　'+esc(l.transfer.record)+'</p>'+link(l.transfer.evidence,'応用課題の出典'):'';
 const learningLabels={beginner:'入門',foundation:'基礎',intermediate:'実践',advanced:'専門'};
 const learningNames=(kind,ids)=>ids.map(id=>d.learningMetadata?.[kind]?.[id]?.ja||id).join('、');
 const learningInfo=l=>l.learning?'<p><b>学習段階</b>　'+esc(learningLabels[l.learning.stage])+'</p><p><b>先に理解しておくとよい知識（修了必須ではない）</b>　'+esc(learningNames('skills',l.learning.priorSkills)||'特になし')+'</p><p><b>実習環境・条件</b>　'+esc(learningNames('environments',l.learning.environments))+'</p>'+
   (l.learning.recommendedUnits.length?'<p><b>講座内の推奨先行単元</b>　'+l.learning.recommendedUnits.map(id=>{const prior=lessons.get(l.course+'/'+id);return prior?.guide?link(prior.guide,prior.title):esc(id);}).join('、')+'</p>':''):'';
 const info=l=>'<small>'+esc(key(l))+'</small>'+learningInfo(l)+'<p>'+esc(l.activities?.join(' '))+'</p><p>'+esc(l.goals?.join(' '))+'</p><small>'+esc(l.environment||'ブラウザで実習。外部サービスの要否は講座解説を確認。')+'</small><p><b>確認課題</b>　'+esc(l.assessment)+'</p>'+actions(l)+transfer(l);
 const evidence=m=>'<p>'+esc(level[m.level])+' · '+esc(m.reason)+(m.evidence?'　'+link(m.evidence,'固定版の根拠'):'')+'</p>'+
   (m.assessments||[]).map(a=>'<section><b>'+link(m.evidence,a.id+' v'+a.version)+'</b>　'+esc(a.anchor)+
     '<p>実施条件　'+esc(a.condition)+'</p><p>確認する成果　'+esc(a.artifact)+'</p>'+
     (a.gap?'<p>残る課題　'+esc(a.gap)+'</p>':'')+'</section>').join('');
 const standardLinks=l=>(byLesson.get(key(l))||[]).map(m=>{
   const i=items.get(m.item);
   return '<details><summary>'+esc(label(i))+'</summary>'+esc(i.summary||i.title)+evidence(m)+link(i.url,'原典')+'</details>';
 }).join('')||'<p>'+esc(l.notes)+'</p>';
 const unit=l=>'<article><small>'+esc(courses.get(l.course).title)+'</small><h2>'+esc(l.title)+'</h2>'+info(l)+standardLinks(l)+'</article>';
 const item=i=>'<article><small>'+esc(label(i))+'</small><h2>'+esc(i.title)+'</h2><b>'+state(i)+'</b> '+esc(i.details?.tier||'')+' '+esc(level[i.expected]||'')+
 '<p>'+esc(i.summary||(i.kind==='outcome'?'目標の内容は原典の該当番号で確認してください。':''))+'</p>'+
 (i.details?.activity||items.get(i.parent)?.details?.activity?'<p>活動例　'+esc(i.details?.activity||items.get(i.parent).details.activity)+'</p>':'')+
 (review.get(i.id)?.activity?'<p>'+link('school.html#'+i.id,'作品の課題と評価シート')+'</p>':review.get(i.id)?.category==='C'?'<p>'+link('audit.html#'+i.id,'教員用の参照項目')+'</p>':'')+
 (projectionTasks.has(i.id)?'<p>'+projection+'　'+esc(projectionTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (theoryTasks.has(i.id)?'<p>'+theory+'　'+esc(theoryTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (systemsTasks.has(i.id)?'<p>'+systems+'　'+esc(systemsTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (mapTasks.has(i.id)?'<p>'+mapLab+'　'+esc(mapTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (inquiryTasks.has(i.id)?'<p>'+inquiry+'　'+esc(inquiryTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (poseTasks.has(i.id)?'<p>'+pose+'　'+esc(poseTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (libraryTasks.has(i.id)?'<p>'+library+'　'+esc(libraryTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (controlTasks.has(i.id)?'<p>'+control+'　'+esc(controlTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (networkTasks.has(i.id)?'<p>'+network+'　'+esc(networkTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (digitalTasks.has(i.id)?'<p>'+digital+'　'+esc(digitalTasks.get(i.id))+'（補足課題。達成集計の対象外）</p>':'')+
 (byItem.get(i.id)||[]).map(m=>{const l=lessons.get(m.lesson);return '<details><summary>'+esc(l.title)+'</summary>'+evidence(m)+info(l)+'</details>';}).join('')+link(i.url,'原典')+'</article>';
 const path=p=>{
   const [pre,task,alt]=plans[p.id];
   return '<article id="path-'+esc(p.id)+'"><small>'+esc(stages[p.stage])+'　'+p.lessons.length+'単元 · '+(p.estimated?'約':'')+p.minutes+'分</small><h2>'+esc(p.title)+'</h2><p>'+esc(task)+'</p>'+(['remix','design'].includes(p.id)?'<p>'+media+'（別枠で50分×2）</p>':'')+'<p><b>前提</b>　'+esc(pre)+'</p><p><b>代替・準備</b>　'+esc(alt)+'</p><details><summary>実習と評価課題を見る</summary><p>予想を記録し、順に試して結果を説明します。記録には変更箇所、観察した事実、次の改善を残します。</p>'+
   p.lessons.map((k,n)=>{const l=lessons.get(k);return '<details><summary>'+(n+1)+'　'+esc(l.title)+'</summary>'+info(l)+standardLinks(l)+'</details>';}).join('')+'</details></article>';
 };
 let mode,limit,arriving=true;
 function refresh(){
   const q=normalize(search.value.trim()), group=filter.value;
   const matches=parts=>!q||normalize(parts.join(' ')).includes(q);
   let rows, render, note='';
   if(mode==='paths'){
     rows=d.paths;render=path;note='標準時間が未設定の単元は15分で概算。複数経路を通した実習は重複を除いて約'+[...new Set(rows.flatMap(p=>p.lessons))].reduce((n,k)=>n+(lessons.get(k).minutes||15),0)+'分。';
   }else if(mode==='lessons'){
     rows=d.lessons.filter(l=>(!group||l.course===group)&&matches([key(l),courses.get(l.course).title,l.title,l.assessment,l.transfer?.task,l.transfer?.record,...l.goals,...(byLesson.get(key(l))||[]).map(m=>m.item)])); render=unit;
   }else{
     const scoped=i=>!group||i.standard===group;
     const pool=targets.filter(scoped), done=pool.filter(met).length, partial=pool.filter(i=>!met(i)&&related(i)).length;
     note='対象全体で確認済み '+done+' / '+pool.length+'、部分対応 '+partial+'、対応根拠なし '+(pool.length-done-partial)+'。下位目標を各1回集計し、未調査も含みます。エリアの関連付けは達成に含めません。';
     rows=(mode==='gaps'?targets.filter(i=>!met(i)):d.items.filter(i=>i.kind!=='topic'&&i.kind!=='unit'&&i.kind!=='section')).filter(i=>scoped(i)&&matches([i.id,i.title,i.summary,projectionTasks.get(i.id),theoryTasks.get(i.id),systemsTasks.get(i.id),mapTasks.get(i.id),inquiryTasks.get(i.id),poseTasks.get(i.id),libraryTasks.get(i.id),controlTasks.get(i.id),networkTasks.get(i.id),digitalTasks.get(i.id),label(i),i.details?.tier,items.get(i.parent)?.title,...(byItem.get(i.id)||[]).map(m=>lessons.get(m.lesson).title)])); render=item;
   }
   statusLine.textContent=rows.length+'件　'+note;
   results.innerHTML=rows.slice(0,limit).map(render).join('')+(rows.length>limit?'<button class="wide">さらに表示</button>':'');
   const more=results.querySelector('button');
   if(more)more.onclick=()=>{const n=limit;limit+=40;refresh();const el=results.children[n];el.tabIndex=-1;el.focus()};
 }
 function reset(){
   const [tab,id]=location.hash.slice(1).split('/');
   mode=['items','lessons','gaps'].includes(tab)?tab:'paths';
   for(const a of document.querySelectorAll('#tabs a')){
     if(a.hash==='#'+mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
   }
   $('#filters').hidden=mode==='paths';
   filter.replaceChildren(new Option('すべて',''),...[...(mode==='lessons'?courses:standards).values()].map(x=>new Option(x.title,x.id)));
   if(id&&Array.from(filter.options).some(x=>x.value===id))filter.value=id;
   limit=40;search.value='';refresh();
   if(mode==='paths' && tab.startsWith('path-'))document.getElementById(tab)?.scrollIntoView();
   // A link from another page names a view; bring it into sight. The tabs themselves stay put.
   else if(arriving && ['paths','items','lessons','gaps'].includes(tab))$('#finder').scrollIntoView();
   arriving=false;
 }
 search.oninput=filter.onchange=()=>{limit=40;refresh()};
 window.onhashchange=()=>{if(!['#finder','#labs','#sheets'].includes(location.hash))reset();};
 reset();
 if(['#labs','#sheets'].includes(location.hash))document.querySelector(location.hash).scrollIntoView();
}
start().catch(e=>{statusLine.textContent='読み込みに失敗しました。上の全講座一覧からも教材を開けます。';console.error(e)});
