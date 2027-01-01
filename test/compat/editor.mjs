// #447 / #449: use the built Plus Editor and Packager without injecting any extension services.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {fromCatalog} from './catalog.mjs';
import {project, results, variable} from './project.mjs';

const root = resolve(process.env.EPIC_442_DIR ?? resolve(import.meta.dirname, '../../..'));
const editor = process.env.PLUS_EDITOR_DIR ?? resolve(root, 'turbowarp-plus-editor');
const published = process.argv.includes('--published');
const {chromium, devices} = published ? await import('playwright') :
  createRequire(resolve(root, 'named-values-public/package.json'))('@playwright/test');
const Zip = createRequire(resolve(editor, 'package.json'))('@turbowarp/jszip');
assert(process.env.EDITOR_SITE_DIR && process.env.EDITOR_REVISION, 'Set EDITOR_SITE_DIR and EDITOR_REVISION');
const fresh = process.argv.includes('--fresh');
const explicit = process.argv.includes('--explicit');
assert(!(fresh && explicit), 'Choose either --fresh or --explicit');
const dir = resolve(process.env.EDITOR_SITE_DIR);
const info = JSON.parse(await readFile(resolve(dir, 'build-info.json')));
const pins = JSON.parse(await readFile(resolve(editor, 'site/source.json')));
assert.equal(info.siteRevision, process.env.EDITOR_REVISION);
assert.equal(info.revision, pins.guiRevision);
assert.equal(info.extensionIntegration.vmRevision, pins.vmRevision);
assert.equal(info.extensionIntegration.packagerRevision, pins.packagerRevision);
const prefix = 'http://127.0.0.1:8744/turbowarp-plus-editor/';
const hash = (data, algorithm = 'sha256') => createHash(algorithm).update(data).digest('hex');
const rollbackDir = process.env.ROLLBACK_SITE_DIR && resolve(process.env.ROLLBACK_SITE_DIR);
const rollbackVersions = new Map([
  ['49b5df15a53657fdc47d1b1f6fa99a6338589dfd', '0.23.0'],
  ['845d6f806f987b0d049b7b863d07a9a97d18fe20', '0.22.0']
]);
let rollbackVersion;
if (rollbackDir) {
  assert(published, 'ROLLBACK_SITE_DIR requires --published');
  const previous = JSON.parse(await readFile(resolve(rollbackDir, 'build-info.json')));
  rollbackVersion = rollbackVersions.get(previous.siteRevision);
  assert(rollbackVersion, 'Unknown rollback revision');
  assert.equal(previous.extensionIntegration.loaderVersion, rollbackVersion);
  assert.equal(previous.revision, pins.guiRevision);
  assert.equal(previous.extensionIntegration.vmRevision, pins.vmRevision);
  assert.equal(previous.extensionIntegration.packagerRevision, pins.packagerRevision);
}
assert(process.argv.filter(arg => ['--catalog', '--release', '--published'].includes(arg)).length <= 1,
  'Choose one catalog source');
let release;
if (published) {
  const name = '@kubohiroya/turbowarp-extension-loader';
  const loaderVersion = '0.23.1';
  const lock = JSON.parse(await readFile(resolve(editor, 'package-lock.json'))).packages;
  const pkg = JSON.parse(await readFile(resolve(editor, 'package.json')));
  assert.equal(pkg.devDependencies[name], loaderVersion);
  assert.equal(lock[''].devDependencies[name], loaderVersion);
  assert.equal(lock['node_modules/' + name].version, loaderVersion);
  assert.equal(info.extensionIntegration.loaderSource, 'npm');
  assert.equal(info.extensionIntegration.loaderVersion, loaderVersion);
  assert.equal(info.extensionIntegration.loaderIntegrity, lock['node_modules/' + name].integrity);
  console.log('Plus Editor', info.siteRevision, 'Loader', info.extensionIntegration.loaderVersion);
  release = await (await import('./release.mjs')).publishedCatalog();
} else if (process.argv.includes('--release')) {
  release = await (await import('./release.mjs')).releaseCatalog(root);
}
const catalog = !!release || process.argv.includes('--catalog');
const files = process.argv.includes('--files');
const mode = catalog ? 'catalog' : 'delivery';
assert(!(catalog && (files || fresh || explicit)), 'Run --catalog by itself');
const packages = [
  ['named-values-public', 'kubohiroyanamedvalues'],
  ['turbowarp-events', 'kubohiroyaevents'],
  ['turbowarp-clones', 'kubohiroyaactors']
];
if (catalog) packages.push(
  ['turbowarp-data-observer/node_modules/@kubohiroya/turbowarp-structured-data', 'kubohiroyastructureddata'],
  ['turbowarp-table', 'kubohiroyatable'],
  ['turbowarp-data-observer', 'kubohiroyadataobserver'],
  ['turbowarp-chat-ui', 'kubohiroyachatui'],
  ['turbowarp-chat', 'kubohiroyachat']
);
const bundles = release?.bundles ?? await Promise.all(packages.map(async ([repo, id]) => {
  const dist = resolve(root, repo, 'dist');
  const pkg = JSON.parse(await readFile(resolve(dist, 'extension-package.json')));
  assert.equal(pkg.id, id);
  if (!catalog) assert.equal(pkg.execution, 'unsandboxed');
  else assert(['sandboxed', 'unsandboxed'].includes(pkg.execution));
  const code = await readFile(resolve(dist, pkg.bundle.file));
  assert.equal(hash(code), pkg.bundle.sha256);
  return {pkg, code, spec: {id, execution: pkg.execution, sha256: pkg.bundle.sha256,
    source: {type: 'embedded-file', path: 'extensions/' + id + '.js'}}};
}));
const definitions = [
  {kind: 'symbol', name: 'Jump', id: 'go', scope: 'global', use: 'event'},
  {kind: 'constant', name: 'Code', id: 'code', scope: 'global', use: 'general', value: '005', future: {unit: 'tag'}}
];

async function archive({keys, policy, reverse, constant}, properties, selected) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><circle r="1"/></svg>';
  const asset = hash(svg, 'md5');
  const json = project(asset, keys, mode);
  json.targets[0].extensionStorage.kubohiroyanamedvalues.definitions = definitions;
  if (constant) {
    const stage = json.targets[0];
    stage.variables.codeValue = ['codeValue', 'pending'];
    stage.blocks.inc.next = 'codeValue';
    stage.blocks.codeValue = {...stage.blocks.received, parent: 'inc', next: null,
      fields: {VARIABLE: ['codeValue', 'codeValue']}, inputs: {VALUE: [3, 'constant', [10, '']]}};
    stage.blocks.constant = {...stage.blocks.receivedValue, parent: 'codeValue',
      opcode: 'kubohiroyanamedvalues_symbolConstant', fields: {CONSTANT: ['code:Code', null]}};
  }
  if (properties) json.turboWarpPlusProject = properties;
  else if (policy !== 'absent') {
    json.turboWarpPlusProject = {schemaVersion: 1};
    if (typeof policy === 'boolean') json.turboWarpPlusProject.includeUnusedExtensions = policy;
  }
  const zip = new Zip().file(asset + '.svg', svg);
  const specs = selected ? [...selected] : bundles.map(item => item.spec);
  if (reverse) specs.reverse();
  json.extensions = specs.map(spec => spec.id);
  json.turboWarpPlus = {schemaVersion: 1, extensions: specs};
  for (const spec of specs) zip.file(spec.source.path, bundles.find(b => b.spec.id === spec.id).code);
  return zip.file('project.json', JSON.stringify(json)).generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
}

async function verify(bytes, policy) {
  const zip = await Zip.loadAsync(bytes);
  const saved = JSON.parse(await zip.file('project.json').async('string'));
  const stage = saved.targets.find(t => t.isStage);
  assert.deepEqual(stage.extensionStorage?.kubohiroyanamedvalues?.definitions, definitions);
  const owner = saved.targets.find(t => t.name === 'Villager');
  assert.deepEqual(owner.variables.hp, ['HP', 100]);
  const menus = Object.values(owner.blocks).filter(b => b.opcode === 'kubohiroyaactors_menu_variables');
  assert.deepEqual(menus.map(menu => menu.fields.variables[0]), [variable]);
  assert.equal(saved.turboWarpPlusProject?.includeUnusedExtensions, typeof policy === 'boolean' ? policy : undefined);
  for (const {spec} of bundles) {
    const matches = saved.turboWarpPlus.extensions.filter(s => s.id === spec.id);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].sha256, spec.sha256);
    assert.equal(hash(await zip.file(matches[0].source.path).async('nodebuffer')), spec.sha256);
  }
}

const file = page => page.getByText('ファイル', {exact: true});
async function open(page, bytes, ready = () => globalThis.vm?.runtime?.getTargetForStage()?.variables?.deliveries) {
  await file(page).click();
  const opened = page.context().waitForEvent('page');
  const choosing = page.waitForEvent('filechooser');
  await page.getByText('SB3ファイルを開く…', {exact: true}).click();
  await (await choosing).setFiles({name: 'Clones.sb3', mimeType: 'application/octet-stream', buffer: bytes});
  const child = await opened;
  const review = child.locator('.twextsec-review[data-mode="open"]');
  await review.waitFor();
  const individual = child.getByTestId('twextsec-individual');
  if (await individual.getAttribute('aria-expanded') === 'false') await individual.click();
  for (const {spec} of bundles) {
    const row = review.locator('.twextsec-row[data-key="' + spec.id + '"]');
    assert((await row.locator('.twextsec-digest').innerText()).includes(spec.sha256));
    await row.locator('button[data-execution="unsandboxed"]').click();
  }
  await child.getByTestId('twextsec-complete').click();
  await review.waitFor({state: 'hidden'});
  await child.waitForFunction(ready);
  return child;
}

async function save(page) {
  await file(page).click();
  await page.getByRole('button', {name: 'プロジェクトのコピーを保存…', exact: true}).click();
  const confirm = page.getByRole('dialog', {name: 'プロジェクトのコピーを保存'}).getByRole('button', {name: '保存', exact: true});
  await confirm.waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), confirm.click()]);
  const bytes = await readFile(await download.path());
  await page.getByRole('dialog', {name: 'コピーのダウンロードを開始しました'}).getByRole('button', {name: 'OK'}).click();
  return bytes;
}

async function check(page, {keys, constant}, enabled, {legacyLoader = false} = {}) {
  await page.evaluate(on => {
    vm.setCompilerOptions({enabled: on});
    const rt = vm.runtime;
    const observe = () => {
      const thread = rt.threads.find(t => t.target.blocks.getBlock(t.topBlock)?.opcode === 'event_whenflagclicked');
      if (!thread) return;
      window.flagCompiled = !!thread.isCompiled;
      rt.off('BEFORE_EXECUTE', observe);
    };
    rt.on('BEFORE_EXECUTE', observe);
  }, enabled);
  if (page.url().startsWith('file:')) await page.locator('#launch').click();
  else await page.evaluate(() => vm.greenFlag());
  await page.waitForFunction(() => vm.runtime.threads.length === 0 && vm.runtime.getTargetForStage().variables.deliveries.value > 0);
  const data = await page.evaluate(() => Object.fromEntries(
    Object.entries(vm.runtime.getTargetForStage().variables).map(([k, v]) => [k, v.value])));
  const expected = {...results(keys, mode)};
  if (constant) expected.codeValue = '005';
  assert.deepEqual(data, expected);
  if (release && !legacyLoader) assert(await page.evaluate(() =>
    typeof vm.extensionManager.getExtensionServicePort().getById('kubohiroyastructureddata')?.observe === 'function'
  ), 'Structured Data via Loader v1');
  assert.equal(await page.evaluate(() => window.flagCompiled), enabled, 'green flag compilation');
}

async function allow(page) {
  const pending = new Set(bundles.map(b => b.spec.sha256));
  while (pending.size) {
    const panel = page.getByTestId('tw-plus-permission');
    const sha = await panel.locator('[data-field="sha256"]').innerText();
    assert(pending.delete(sha), 'Unexpected or repeated code in permission prompt');
    await page.getByTestId('tw-plus-allow').click();
  }
}

async function pack(context, bytes, scenario) {
  const page = await context.newPage();
  await page.goto(prefix + 'plus-packager.html');
  await page.getByTestId('plus-package-file').setInputFiles({name: 'Clones.sb3',
    mimeType: 'application/x.scratch.sb3', buffer: bytes});
  await page.getByTestId('plus-package-resources').check();
  await page.getByTestId('plus-package-generate').click();
  await allow(page);
  const pending = page.waitForEvent('download');
  await page.getByTestId('plus-package-download').click();
  const tmp = await mkdtemp(resolve(tmpdir(), 'epic447-html-'));
  try {
    const path = resolve(tmp, 'Clones.html');
    await (await pending).saveAs(path);
    await page.close();
    await context.setOffline(true);
    for (const enabled of [false, true]) {
      const html = await context.newPage();
      const external = [];
      html.on('request', req => { if (/^https?:/.test(req.url())) external.push(req.url()); });
      await html.goto(pathToFileURL(path).href);
      await allow(html);
      await check(html, scenario, enabled);
      assert.deepEqual(external, []);
      await html.close();
    }
  } finally {
    await context.setOffline(false);
    await rm(tmp, {recursive: true, force: true});
  }
}

// Stand in for the OS picker only. The Workbench still serializes and writes the file.
function inMemoryPicker() {
  window.showOpenFilePicker = undefined;
  window.writes = [];
  window.showSaveFilePicker = async ({suggestedName: name}) => ({
    name,
    async createWritable() {
      const parts = [];
      return {
        write(part) { parts.push(part); },
        close() { window.writes.push({name, blob: new Blob(parts)}); },
        abort() {}
      };
    }
  });
}

async function saveFiles(page, policy) {
  const title = 'プロジェクトを保存';
  const copy = 'プロジェクトのコピーを保存';
  const click = (parent, name) => parent.getByRole('button', {name, exact: true}).click();
  for (const [label, name] of [[title, '本体'], [copy, '写し']]) {
    await file(page).click();
    await click(page, label === copy ? label + '…' : label);
    const dialog = page.getByRole('dialog', {name: label, exact: true});
    await dialog.getByRole('textbox', {name: '名前'}).fill(name);
    await click(dialog, '保存先を選ぶ…');
    await dialog.waitFor({state: 'hidden'});
  }
  await click(page.getByRole('dialog', {name: copy + 'しました', exact: true}), '元のプロジェクトで続ける');
  await file(page).click();
  await click(page, title);
  await page.waitForFunction(() => window.writes.length === 3);
  assert.deepEqual(await page.evaluate(() => window.writes.map(w => w.name)), ['本体.sb3', '写し.sb3', '本体.sb3']);
  let bytes;
  for (let i = 0; i < 3; i++) {
    bytes = Buffer.from(await page.evaluate(async i => [...new Uint8Array(await window.writes[i].blob.arrayBuffer())], i));
    await verify(bytes, policy);
  }
  return bytes;
}

async function checkCopies(page) {
  const sprite = await page.evaluate(async () => {
    vm.stopAll();
    const owner = vm.runtime.targets.find(t => t.getName() === 'Villager');
    const data = await vm.exportSprite(owner.id, 'uint8array');
    await vm.duplicateSprite(owner.id);
    return [...data];
  });
  // Model a sprite imported from another project with a different local ID but the same name.
  const zip = await Zip.loadAsync(Buffer.from(sprite));
  const json = JSON.parse(await zip.file('sprite.json').async('string'));
  json.variables.otherHP = json.variables.hp;
  delete json.variables.hp;
  for (const block of Object.values(json.blocks)) {
    if (block.fields?.VARIABLE?.[1] === 'hp') block.fields.VARIABLE[1] = 'otherHP';
  }
  const data = await zip.file('sprite.json', JSON.stringify(json)).generateAsync({type: 'uint8array'});
  const copies = await page.evaluate(async bytes => {
    await vm.addSprite(bytes);
    const rt = vm.runtime;
    const service = rt[Symbol.for('@kubohiroya/turbowarp-actors/actors/v1')];
    const [owner, ...copies] = rt.targets.filter(t => !t.isStage && t.isOriginal);
    const caller = service.forTarget(owner);
    return copies.map((copy, i) => {
      const clone = copy.makeClone();
      rt.addTarget(clone);
      const ref = service.forTarget(clone).self();
      const id = Object.keys(copy.variables).find(id => copy.variables[id].name === 'HP');
      clone.variables[id].value = 31 + i;
      const read = (ownerId, variableId) => caller.readVariable(ref, {ownerId, variableId});
      return {changed: id !== 'hp', current: read(copy.id, id), wrong: read(owner.id, 'hp'),
        previous: read(copy.id, 'hp'), original: copy.variables[id].value};
    });
  }, data);
  assert.equal(copies.length, 2);
  const invalid = {ok: false, code: 'INVALID_VARIABLE'};
  for (const [i, copy] of copies.entries()) {
    assert.deepEqual(copy.current, {ok: true, value: 31 + i});
    assert.deepEqual(copy.wrong, invalid);
    assert.deepEqual(copy.previous, copy.changed ? invalid : copy.current);
    assert.equal(copy.original, 100);
  }
  assert(copies[1].changed);
  console.log({changedIDs: copies.map(copy => copy.changed)});
}

async function checkDisconnected(page, bytes) {
  const zip = await Zip.loadAsync(bytes);
  const {meta, targets: [stage]} = JSON.parse(await zip.file('project.json').async('string'));
  stage.blocks = {};
  delete stage.extensionStorage;
  const plain = new Zip().file('project.json', JSON.stringify({meta, targets: [stage], monitors: [], extensions: []}));
  for (const costume of stage.costumes) plain.file(costume.md5ext, await zip.file(costume.md5ext).async('nodebuffer'));
  const result = await page.evaluate(async plain => {
    const rt = vm.runtime;
    const owner = rt.targets.find(t => t.isOriginal && !t.isStage);
    const clones = rt[Symbol.for('@kubohiroya/turbowarp-actors/actors/v1')].forTarget(owner);
    const key = Symbol.for('@kubohiroya/turbowarp-events/events/v1');
    const provider = Object.getOwnPropertyDescriptor(rt, key);
    const events = provider.value.forTarget(owner);
    const target = rt.targets.find(t => !t.isOriginal && t.variables.role.value === '亀');
    const hit = {symbolId: 'go'};
    const cached = () => events.deliverTo(target, hit, 'cached');
    const send = () => clones.sendToKey({ownerId: owner.id}, '亀', hit, 'detached');
    const start = rt.startHats;
    let broadcasts = 0;
    rt.startHats = function(opcode, ...args) {
      if (opcode === 'event_whenbroadcastreceived') broadcasts++;
      return start.call(this, opcode, ...args);
    };
    try {
      let detached;
      if (!Reflect.deleteProperty(rt, key)) throw Error('Cannot disconnect Events');
      try {
        detached = [await cached(), await send()];
        await new Promise(resolve => rt.once('AFTER_EXECUTE', resolve));
      } finally {
        Object.defineProperty(rt, key, provider);
      }
      const {deliveries, directCount} = rt.getTargetForStage().variables;
      const counts = [deliveries.value, directCount.value];
      await vm.loadProject(plain);
      const switched = [await cached(), await send()];
      await new Promise(resolve => rt.once('AFTER_EXECUTE', resolve));
      return {detached, switched, counts, broadcasts, current: rt.getTargetForStage().variables.deliveries.value};
    } finally {
      rt.startHats = start;
    }
  }, await plain.generateAsync({type: 'uint8array'}));
  assert.deepEqual(result.detached.map(item => item.code), ['UNAVAILABLE', 'UNAVAILABLE']);
  assert.deepEqual(result.counts, [1, 1]);
  assert.equal(result.broadcasts, 0);
  assert.equal(result.current, 0);
  assert.deepEqual(result.switched.map(item => item.code), ['NO_TARGET', 'NO_TARGET']);
  console.log({switched: result.switched.map(item => item.code)});
}

async function newProjectInfo(page) {
  const before = await page.evaluate(() => vm.runtime.getTargetForStage().id);
  await file(page).click();
  await page.getByRole('button', {name: '新しいプロジェクトを作成…', exact: true}).click();
  const form = page.locator('[data-new-project-form]');
  await form.getByRole('radio', {name: 'メモリ上の SB3'}).check();
  const plus = form.getByRole('radio', {name: 'TurboWarp Plus', exact: true});
  if (await plus.isVisible()) await plus.check();
  await form.getByRole('button', {name: '作成', exact: true}).click();
  await form.waitFor({state: 'hidden'});
  await page.waitForFunction(id => {
    const stage = vm.runtime.getTargetForStage();
    return stage && stage.id !== id;
  }, before);
  const info = await page.evaluate(() => JSON.parse(vm.toJSON()).turboWarpPlusProject);
  assert.equal(info?.includeUnusedExtensions, false);
  return info;
}

async function editorContext(browser, site, errors) {
  // Use the download and file-input routes, avoiding native desktop dialogs.
  const context = await browser.newContext({userAgent: files ? undefined : devices['Pixel 7'].userAgent, locale: 'ja-JP',
    viewport: {width: 1280, height: 900}, serviceWorkers: 'block'});
  if (files) await context.addInitScript(inMemoryPicker);
  context.setDefaultTimeout(30000);
  context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
  await context.route(/^https?:/, async route => {
    const url = route.request().url();
    if (!url.startsWith(prefix)) return route.abort();
    const path = resolve(site, decodeURIComponent(url.slice(prefix.length).split('?')[0]));
    if (!path.startsWith(site + sep)) return route.abort();
    try { await route.fulfill({path}); } catch { await route.abort().catch(() => {}); }
  });
  return context;
}

async function startEditor(context) {
  const page = await context.newPage();
  await page.goto(prefix + 'editor.html?lang=ja&twPlusStandardLayout=1');
  await page.waitForFunction(() => globalThis.vm?.runtime.targets.length > 0);
  return page;
}

// Read the same SB3 in a fresh context. Do not save it with the old Loader.
async function checkRollback(browser, bytes, scenario) {
  const errors = [];
  const context = await editorContext(browser, rollbackDir, errors);
  try {
    const page = await startEditor(context);
    const child = await open(page, bytes);
    await check(child, scenario, true, {legacyLoader: rollbackVersion === '0.22.0'});
    assert.deepEqual(errors, []);
    console.log({...scenario, rollback: rollbackVersion, sha256: hash(bytes)});
  } finally {
    await context.close();
  }
}

async function exercise(browser, scenario) {
  const errors = [];
  const context = await editorContext(browser, dir, errors);
  try {
    let page = await startEditor(context);
    const properties = scenario.fresh ? await newProjectInfo(page) : undefined;
    const selected = catalog ? await fromCatalog(context, page, bundles, save, Zip, release) : undefined;
    if (scenario.palette) {
      const {palette} = await import('./palette.mjs');
      await palette(page, release.ids, save, open, Zip);
      assert.deepEqual(errors, []);
      return;
    }
    let bytes = await archive(scenario, properties, selected);
    for (let round = 0; round < 3; round++) {
      const child = await open(page, bytes);
      await page.close();
      page = child;
      // Save before running to keep initial values independent of the previous round.
      if (round < 2) {
        if (files) bytes = await saveFiles(page, scenario.policy);
        else {
          bytes = await save(page);
          await verify(bytes, scenario.policy);
        }
      }
      await check(page, scenario, round === 1);
      console.log({...scenario, round});
    }
    if (files) await checkCopies(page);
    else if (scenario.keys) await checkDisconnected(page, bytes);
    await page.close();
    await pack(context, bytes, scenario);
    assert.deepEqual(errors, []);
    console.log({...scenario, offline: 'ok'});
    if (rollbackDir) await checkRollback(browser, bytes, scenario);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({headless: true});
try {
  if (process.argv.includes('--palette')) {
    assert(release && !rollbackDir, 'Use --palette with --published or --release and no rollback');
    await exercise(browser, {fresh: true, palette: true});
  } else {
    for (const scenario of [
      {keys: true, policy: false, fresh: true},
      {keys: true, policy: 'absent', constant: true},
      {keys: true, policy: 'absent'},
      {keys: true, policy: 'unset', reverse: true},
      {keys: true, policy: false},
      {keys: true, policy: true, reverse: true},
      {keys: false, policy: 'absent'}
    ]) {
      if (catalog && (scenario.fresh || typeof scenario.policy !== 'boolean')) continue;
      if (fresh && !scenario.fresh) continue;
      if (explicit && (scenario.fresh || typeof scenario.policy !== 'boolean')) continue;
      await exercise(browser, scenario);
    }
  }
} finally {
  await browser.close();
}
