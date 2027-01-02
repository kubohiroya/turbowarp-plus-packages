// #442 / #447. A project made entirely of built-ins must also select the Plus runtime.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium, devices} from 'playwright';
import {b, builder} from './blocks.mjs';

const site = new URL(process.env.SITE);
assert(['127.0.0.1', 'localhost'].includes(site.hostname), 'Serve the test build on loopback');
const Zip = createRequire(resolve(process.env.PLUS_EDITOR_DIR, 'package.json'))('@turbowarp/jszip');
const query = 'kubohiroyamessagequeries';
const info = 'kubohiroyaruntimeinfo';
const recorder = 'twplusrecorder';
const guide = 'kubohiroyaeditorguide';
const stage = 'plusstage';
const ids = [stage, query, info, recorder, guide];

function project(spriteName) {
  const {blocks, place} = builder();
  const variables = {};
  function set(name, VALUE) {
    const id = 'v-' + name;
    variables[id] = [name, ''];
    return b('data_setvariableto', {VALUE}, {VARIABLE: [name, id]});
  }
  place(b('event_whenflagclicked', {}, {}, {next: [
    set('mode', b(info + '_environment', {}, {FIELD: 'mode'})),
    set('unknown', b(query + '_unknownCount')),
    set('record', b(recorder + '_status')),
    b('control_if', {CONDITION: b('operator_equals', {
      OPERAND1: b(info + '_environment', {}, {FIELD: 'mode'}), OPERAND2: 'packaged'
    })}, {}, {body: [
      b(recorder + '_prepare', {}, {FORMAT: 'video', SOUND: 'silent'}),
      set('reason', b(recorder + '_reason')),
      set('supported', b(recorder + '_supported', {}, {FORMAT: 'video'}))
    ]}),
    set('visible', b(stage + '_visibleAvailable')),
    b(stage + '_fitOnce', {MARGIN: '8'}, {AREA: 'visible'}),
    set('layout', b(stage + '_layoutError')),
    b(stage + '_pin', {X: '-20', Y: '-20'}, {AREA: 'visible', ANCHOR: 'tr'}),
    set('pin', b(stage + '_pinned')),
    b(stage + '_unpin'),
    set('free', b(stage + '_pinned')),
    b(guide + '_stagePoint', {X: '50', Y: '20', MESSAGE: 'Hello'}, {SIDE: 'auto'}),
    set('shown', b(guide + '_stageVisible')),
    set('result', b(guide + '_stageResult')),
    b(guide + '_stageHide'),
    set('hidden', b(guide + '_stageVisible')),
    b(guide + '_stageSprite', {SUBJECT: spriteName, MESSAGE: 'Here'}, {SIDE: 'auto'}),
    set('sprite', b(guide + '_stageResult')),
    b(guide + '_stageHide'),
    set('done', 'yes')
  ]}), null);
  return {blocks, variables};
}

async function execute(page, mode, enabled) {
  await page.evaluate(on => {
    vm.setCompilerOptions({enabled: on});
    vm.runtime.getTargetForStage().variables['v-done'].value = '';
    window.hostCompiled = undefined;
    const observe = () => {
      const thread = vm.runtime.threads.find(t => t.target.blocks.getBlock(t.topBlock)?.opcode === 'event_whenflagclicked');
      if (!thread) return;
      window.hostCompiled = !!thread.isCompiled;
      vm.runtime.off('BEFORE_EXECUTE', observe);
    };
    vm.runtime.on('BEFORE_EXECUTE', observe);
  }, enabled);
  if (mode === 'packaged') await page.locator('#launch').click();
  else await page.evaluate(() => vm.greenFlag());
  await page.waitForFunction(() => vm.runtime.getTargetForStage().variables['v-done'].value === 'yes');
  const data = await page.evaluate(() => ({
    compiled: window.hostCompiled,
    ...Object.fromEntries(Object.values(vm.runtime.getTargetForStage().variables).map(v => [v.name, v.value]))
  }));
  console.log(mode, enabled, data);
  assert.deepEqual(data, {compiled: enabled, mode, unknown: 0, record: 'idle', visible: true,
    reason: mode === 'packaged' ? 'UNAVAILABLE' : '', supported: mode === 'packaged' ? false : '',
    sprite: 'shown', layout: '', pin: true, free: false, shown: true, result: 'shown', hidden: false, done: 'yes'});
}

async function save(page) {
  return Buffer.from(await page.evaluate(async () => {
    const blob = await vm.saveProjectSb3();
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }));
}

async function testEditor(context) {
  const page = await context.newPage();
  await page.goto(new URL('editor.html?lang=ja&twPlusStandardLayout=1', site).href);
  await page.waitForFunction(() => globalThis.vm?.runtime.targets.length > 1);
  const initial = await save(page);
  const zip = await Zip.loadAsync(initial);
  const data = JSON.parse(await zip.file('project.json').async('string'));
  data.targets.push({...data.targets[1], name: 'Key', x: 110, size: 42, layerOrder: 2});
  const {blocks, variables} = project('Key');
  data.targets.find(t => t.isStage).variables = variables;
  data.targets.find(t => !t.isStage).blocks = blocks;
  data.extensions = ids;
  delete data.turboWarpPlus;
  zip.file('project.json', JSON.stringify(data));
  let bytes = await zip.generateAsync({type: 'nodebuffer'});
  for (const on of [false, true]) {
    await page.evaluate(bytes => vm.loadProject(new Uint8Array(bytes)), [...bytes]);
    await page.waitForFunction(ids => ids.every(id => vm.extensionManager.isExtensionLoaded(id)), ids);
    await execute(page, 'editor', on);
    bytes = await save(page);
    const saved = JSON.parse(await (await Zip.loadAsync(bytes)).file('project.json').async('string'));
    assert.deepEqual(saved.extensions.toSorted(), ids.toSorted());
    assert.equal(saved.turboWarpPlus?.extensions?.length ?? 0, 0);
  }
  await page.close();
  return bytes;
}

async function testPlayer(context, bytes, dir) {
  const packager = await context.newPage();
  await packager.goto(new URL('plus-packager.html', site).href);
  await packager.getByTestId('plus-package-file').setInputFiles({name: 'Host.sb3',
    mimeType: 'application/x.scratch.sb3', buffer: bytes});
  await packager.getByTestId('plus-package-resources').check();
  await packager.getByTestId('plus-package-generate').click();
  const pending = packager.waitForEvent('download');
  await packager.getByTestId('plus-package-download').click();
  const path = resolve(dir, 'Host.html');
  await (await pending).saveAs(path);
  await packager.close();
  await context.setOffline(true);
  for (const on of [false, true]) {
    const page = await context.newPage();
    const requests = [];
    page.on('request', req => { if (/^https?:/.test(req.url())) requests.push(req.url()); });
    await page.goto(pathToFileURL(path).href);
    await page.waitForFunction(() => globalThis.vm?.runtime.getTargetForStage()?.variables['v-done']);
    await execute(page, 'packaged', on);
    assert.deepEqual(requests, []);
    await page.close();
  }
}

const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
const dir = await mkdtemp(resolve(tmpdir(), 'host-blocks-'));
try {
  const context = await browser.newContext({locale: 'ja-JP', userAgent: devices['Pixel 7'].userAgent,
    viewport: {width: 1280, height: 900}, serviceWorkers: 'block'});
  const errors = [];
  context.on('page', page => page.on('pageerror', error => { errors.push(error.message); console.error(error.message); }));
  const bytes = await testEditor(context);
  await testPlayer(context, bytes, dir);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await rm(dir, {recursive: true, force: true});
}
