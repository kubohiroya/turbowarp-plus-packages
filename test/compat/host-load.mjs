// #447 / #461. Only a dedicated, encrypted loopback relay and a headless tab.
import assert from 'node:assert/strict';
import {publishedCatalog} from './release.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {b, builder} from './blocks.mjs';
import {openArchive, save} from './archive.mjs';
import {fromCatalog} from './catalog.mjs';
const Zip = createRequire(resolve(process.env.PLUS_EDITOR_DIR, 'package.json'))('@turbowarp/jszip');
const {chromium, devices} = createRequire(resolve(process.env.PLUS_EDITOR_DIR, 'package.json'))('playwright');

const site = new URL(process.env.SITE);
assert.equal(site.hostname, '127.0.0.1');
const {startRelay} = await import(pathToFileURL(resolve(process.env.PLUS_CHAT_DIR, 'demo/server.js')));
const {catalog, bundles: files, ids} = await publishedCatalog();

const errors = [];
async function open(browser) {
  const context = await browser.newContext({viewport: {width: 1500, height: 960}, userAgent: devices['Pixel 7'].userAgent, locale: 'ja-JP', serviceWorkers: 'block'});
  context.setDefaultTimeout(30000);
  context.on('page', p => p.on('pageerror', error => { errors.push(error.message); console.error(error.message); }));
  let page = await context.newPage();
  await page.goto(new URL('editor.html?lang=ja&twPlusStandardLayout=1', site).href, {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => globalThis.vm?.runtime.targets.length > 1);
  let bytes;
  await fromCatalog(page.context(), page, files, async p => (bytes = await save(p)), Zip, {catalog, ids});
  const zip = await Zip.loadAsync(bytes);
  const project = JSON.parse(await zip.file('project.json').async('string'));
  const definition = {id: 'feed', name: 'feed', kind: 'symbol', scope: 'global', use: 'event'};
  project.targets[0].extensionStorage = {kubohiroyanamedvalues: {version: 1, definitions: [definition]}};
  project.extensions = [...files.map(f => f.entry.id), 'twplusrecorder'];
  const {place, blocks} = builder();
  for (const opcode of ['twplusrecorder_status', 'kubohiroyachat_inRoom', 'kubohiroyadataobserver_active', 'kubohiroyachatui_count']) {
    place(b(opcode), null);
  }
  project.turboWarpPlusProject = {...project.turboWarpPlusProject, includeUnusedExtensions: true};
  project.targets[1].blocks = blocks;
  zip.file('project.json', JSON.stringify(project));
  const child = await openArchive(page, await zip.generateAsync({type: 'nodebuffer'}),
    () => !!(globalThis.vm?.runtime?._primitives.twplusrecorder_status && vm.runtime._primitives.kubohiroyachat_create),
    files, {name: 'Concurrent.sb3', reviewed: true});
  await page.close();
  page = child;
  await page.evaluate(() => {
    const rt = vm.runtime;
    const util = {target: rt.getTargetForStage(), thread: {}};
    window.run = (opcode, args = {}) => rt._primitives[opcode](args, util);
    window.chat = (op, args) => window.run('kubohiroyachat_' + op, args);
    window.rec = (op, args) => window.run('twplusrecorder_' + op, args);
    window.observe = (op, args) => window.run('kubohiroyadataobserver_' + op, {NAME: 'A', ...args});
    window.endpoint = () => rt[Symbol.for('@kubohiroya/turbowarp-events/events/v1')].forTarget(util.target);
    window.ref = {symbolId: 'feed'};
    window.historyText = () => JSON.parse(window.chat('history')).map(p => p.text);
  });
  return page;
}

const click = (page, name) => page.getByRole('button', {name, exact: true}).click();
async function review(page, name, invitation) {
  await page.evaluate(create => {
    window.entered = create ? chat('create', {TITLE: 'Integration'}) : chat('join');
  }, !invitation);
  const [popup] = await Promise.all([page.waitForEvent('popup'), click(page, '作品用チャットを確認')]);
  await popup.getByText('ws://127.0.0.1:8964', {exact: true}).waitFor();
  await popup.getByLabel('表示名').fill(name);
  if (invitation) await popup.getByLabel('招待コード').fill(invitation);
  await click(popup, '同意して接続');
  return popup;
}

async function test(browser) {
  const [a, guestPage] = await Promise.all([open(browser), open(browser)]);
  const owner = await review(a, 'Host');
  await a.evaluate(async () => { await entered; chat('showInvitation'); });
  const code = await owner.locator('output').innerText();
  assert.ok(code.startsWith('tw-project-v1:'));
  await click(owner, '招待コードを隠す');
  const guest = await review(guestPage, 'Guest', code);
  await click(owner, '承認');
  assert.equal(await guestPage.evaluate(async () => { await entered; return chat('inRoom'); }), true);
  await a.bringToFront();
  await click(a, '実行画面の開き方');
  await a.getByRole('menuitem', {name: '引出しで表示', exact: true}).click();
  await a.locator('[data-gui-stage] canvas').first().waitFor();
  const bindings = await a.evaluate(() => {
    const port = window.port = endpoint();
    const EVENT = 'feed:feed';
    window.started = 0;
    const receiver = port.receive(ref, 'slow', () => new Promise(resolve => {
      window.started++;
      window.release = resolve;
    }), {concurrency: 1, capacity: 0, waiters: 0});
    if (!receiver.ok) throw Error(receiver.code);
    window.remove = receiver.value;
    observe('start', {MODE: 'history'});
    observe('bind', {EVENT});
    chat('bindRoomEvent', {KIND: 'message', EVENT});
    for (const KIND of ['started', 'ready']) rec('notify', {KIND, EVENT});
    return {sources: port.sources(ref).value.length, observer: observe('lastError'), chat: chat('lastError'),
      recorder: rec('reason'), available: rec('supported', {FORMAT: 'video'})};
  });
  console.log('bindings', bindings);
  assert.deepEqual(bindings, {sources: 4, observer: '', chat: '', recorder: '', available: true});
  await a.evaluate(() => { window.prepared = rec('prepare', {FORMAT: 'video', SOUND: 'silent'}); });
  await click(a, 'ステージの録画を許可');
  const status = await a.evaluate(async () => { await prepared; rec('start'); return [rec('status'), rec('reason')]; });
  console.log('capture', status);
  assert.equal(status[0], 'recording');
  await a.waitForFunction(() => started === 1);
  for (const popup of [owner, guest]) await popup.getByText(/録画中です/).waitFor();
  await a.evaluate(() => {
    window.view = (op, extra) => run('kubohiroyachatui_' + op, {VIEW: 'room', SPEAKER: 'guest', ...extra});
    view('createView');
    view('setSpeaker', {NAME: 'Guest', SIDE: 'left'});
    view('showView', {AREA: 'full'});
  });
  const messages = ['one', 'two', 'three'];
  for (const TEXT of messages) {
    await Promise.all([
      guestPage.evaluate(TEXT => chat('send', {TEXT}), TEXT),
      a.evaluate(() => {
        for (let i = 0; i < 100; i++) run('kubohiroyastructureddata_parseJson', {NAME: 'A', TEXT: JSON.stringify([i])});
      })
    ]);
    await a.waitForFunction(text => historyText().includes(text), TEXT);
    await a.evaluate(() => view('say', {TEXT: historyText().at(-1)}));
  }
  await a.waitForFunction(() => rec('seconds') >= 1);
  const results = await a.evaluate(async () => {
    await rec('stop');
    return {writes: observe('count', {OP: 'write'}), missed: observe('stats', {STAT: 'undelivered'}),
      history: historyText(), displayed: view('count'), accepted: started, status: rec('status'), format: rec('format')};
  });
  console.log('at capacity', results);
  const {format, ...values} = results;
  assert.match(format, /^(mp4|webm)$/);
  assert.deepEqual(values, {writes: 300, missed: 300, history: messages, displayed: 3, accepted: 1, status: 'ready'});
  const reset = await a.evaluate(() => {
    release();
    remove();
    observe('unbind');
    chat('leave');
    const remaining = port.sources(ref).value.length;
    vm.stopAll();
    return [remaining, port.sources(ref).ok, endpoint().sources(ref).value.length, chat('phase'), rec('status')];
  });
  console.log('stop', reset);
  assert.deepEqual(reset, [2, false, 0, 'out', 'idle']);
  const restarted = await a.evaluate(async () => {
    vm.greenFlag();
    const next = endpoint();
    let deliveries = 0;
    const receipt = next.receive(ref, 'resumed', () => { deliveries++; });
    if (!receipt.ok) throw Error(receipt.code);
    observe('start', {MODE: 'counts'});
    observe('bind', {EVENT: 'feed:feed'});
    rec('notify', {KIND: 'started', EVENT: 'feed:feed'});
    const sources = next.sources(ref).value.length;
    run('kubohiroyastructureddata_parseJson', {NAME: 'A', TEXT: '[1000]'});
    await new Promise(resolve => vm.runtime.once('AFTER_EXECUTE', resolve));
    await new Promise(resolve => vm.runtime.once('AFTER_EXECUTE', resolve));
    receipt.value();
    vm.stopAll();
    return {sources, deliveries, remaining: endpoint().sources(ref).value.length};
  });
  console.log('restart', restarted);
  assert.deepEqual(restarted, {sources: 2, deliveries: 1, remaining: 0});
  assert.deepEqual(errors, []);
}

const {relay} = await startRelay(site.origin, 8964, 'required');
try {
  const browser = await chromium.launch({headless: true, channel: 'chromium',
    args: ['--auto-accept-this-tab-capture', '--enable-unsafe-swiftshader']});
  try { await test(browser); } finally { await browser.close(); }
} finally {
  await relay.dispose();
}
