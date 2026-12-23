/** Real Chromium acceptance check of the generated course directory (or published URL). */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const host = createServer(async (req,res)=>{
  try {
    const filename=req.url === '/courses.html' ? 'site/courses.html' : 'site/curriculum/v1/course-paths.json';
    res.writeHead(200, {'content-type':filename.endsWith('.html')?'text/html; charset=utf-8':'application/json'});
    res.end(await readFile(filename));
  } catch { res.writeHead(404).end(); }
});
await new Promise<void>(resolve=>host.listen(0,'127.0.0.1',resolve));
const addr=host.address();
assert.ok(addr && typeof addr!=='string');
const url=process.env.COURSES_URL || `http://127.0.0.1:${addr.port}/courses.html`;
const dataUrl=new URL('curriculum/v1/course-paths.json',url).href;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
try {
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport,locale:'ja-JP',colorScheme:viewport.width<500?'dark':'light'});
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    if(!process.env.COURSES_URL)await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1')?route.continue():route.abort());
    await page.goto(url,{waitUntil:'domcontentloaded'});
    const result=await page.request.get(dataUrl);
    assert.ok(result.ok());
    const snapshot=await result.json();
    const nodes=snapshot.groups.flatMap((g:any)=>g.courses);
    const expectedEdges=nodes.flatMap((n:any)=>n.after.map((p:string)=>p+'>'+n.id)).sort();
    const rows=page.locator('tr[data-course-id]');
    assert.equal(await rows.count(),nodes.length);
    assert.equal(await page.locator('[data-path-course]').count(),nodes.length);
    const edges=await page.locator('.course-edge').evaluateAll(els=>els.map(el=>(el as SVGElement).dataset.courseFrom+'>'+(el as SVGElement).dataset.courseTo).sort());
    assert.deepEqual(edges,expectedEdges);
    assert.equal(await page.locator('[data-path-course="programming"]').getAttribute('href'),'https://kubohiroya.github.io/turbowarp-plus-guides-intro/programming/');
    assert.equal(await page.locator('[data-course-id="programming"] .work-page-link').getAttribute('href'),'https://kubohiroya.github.io/turbowarp-plus-guides-intro/programming/');
    assert.equal(await page.locator('h1 [lang="ja"]').innerText(),'講座一覧');
    assert.ok(await page.locator('[data-course-node="programming"]').isVisible());
    assert.ok(await page.locator('.course-node').evaluateAll(els=>els.every(el=>{
      const label=el.querySelector('.course-node-label')!;
      return label.scrollHeight<=label.clientHeight+2 && label.scrollWidth<=label.clientWidth+2;
    })), 'graph cards fit Japanese labels');
    const visible=()=>page.locator('tr[data-course-id]:visible');
    await page.locator('#course-kind').selectOption('activity');
    const activities=nodes.filter((n:any)=>n.kind==='activity').map((n:any)=>n.id).sort();
    assert.deepEqual(await visible().evaluateAll(els=>els.map(el=>(el as HTMLElement).dataset.courseId).sort()),activities);
    assert.equal(await page.locator('.course-node.is-unmatched').count(),nodes.length-activities.length);
    if(activities.includes('tekona-workshop'))assert.equal(await page.locator('[data-course-id="tekona-workshop"] .work-page-link').getAttribute('href'),'https://kubohiroya.github.io/turbowarp-kamishibai-samples-tekona/ws40/');
    await page.locator('#course-reset').click();
    await page.locator('#course-group').selectOption('science');
    assert.equal(await visible().count(),snapshot.groups.find((g:any)=>g.id==='science').courses.length);
    await page.locator('#course-reset').click();
    await page.locator('#course-tag').selectOption('WebGPU');
    assert.ok(await page.locator('tr[data-course-id="parallel"]').isVisible());
    await page.locator('#course-reset').click();
    await page.locator('#course-level').selectOption('beginner');
    assert.equal(await visible().count(),nodes.filter((n:any)=>n.level==='beginner').length);
    await page.locator('#course-reset').click();
    await page.locator('#q').fill('WebGPU');
    assert.ok(await visible().count()>0);
    assert.ok(await page.locator('tr[data-course-id="parallel"]').isVisible());
    await page.locator('#q').fill('zz-not-a-course-zz');
    assert.equal(await visible().count(),0);
    await page.locator('#course-reset').click();
    await page.locator('#course-sort').selectOption('units-desc');
    const counts=await visible().evaluateAll(els=>els.map(el=>(el as HTMLElement).dataset.courseUnits).filter(Boolean).map(Number));
    assert.deepEqual(counts,[...counts].sort((a,b)=>b-a));
    assert.equal(await visible().last().getAttribute('data-course-kind'),'activity');
    await page.locator('#course-sort').selectOption('recommended');
    const ranks=await visible().evaluateAll(els=>els.map(el=>Number((el as HTMLElement).dataset.courseRank)));
    assert.deepEqual(ranks,[...ranks].sort((a,b)=>a-b));
    await page.evaluate(()=>document.dispatchEvent(new CustomEvent('turbowarp-plus:language',{detail:{lang:'en'}})));
    assert.equal(await page.locator('h1 [lang="en"]').innerText(),'Courses');
    assert.equal(await page.locator('#course-sort option:checked').innerText(),'Suggested order');
    assert.ok(await page.locator('.course-node').evaluateAll(els=>els.every(el=>{
      const label=el.querySelector('.course-node-label')!;
      return label.scrollHeight<=label.clientHeight+2 && label.scrollWidth<=label.clientWidth+2;
    })), 'graph cards fit English labels');
    await page.locator('#course-fit').click();
    assert.equal(await page.locator('#course-fit').getAttribute('aria-pressed'),'true');
    assert.ok(await page.locator('.course-graph-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    await page.locator('#course-fit').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'page does not overflow horizontally');
    assert.deepEqual(errors,[]);
    if(process.env.COURSES_SCREENSHOT)await page.screenshot({path:process.env.COURSES_SCREENSHOT+'-'+viewport.width+'.png',fullPage:false});
    await page.close();
    console.log(`${viewport.width}px: ${nodes.length} nodes, ${edges.length} arrows, metadata filtering, sorting, JA/EN, layout passed`);
  }
} finally { await browser.close(); host.close(); }
