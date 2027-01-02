// #453: choose the variable of a clone in the public Plus Editor, then edit its sprite and the variable.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {chromium, devices} from 'playwright';
import {catalogURL, fromCatalog} from './catalog.mjs';

const editor = process.env.PLUS_EDITOR_DIR ?? resolve(import.meta.dirname, '../../../turbowarp-plus-editor');
const Zip = createRequire(resolve(editor, 'package.json'))('@turbowarp/jszip');
const site = process.env.SITE ?? 'https://kubohiroya.github.io/turbowarp-plus-editor/';
const CLONES = 'kubohiroyaactors';
const VERSION = '0.0.3';
const MENU = CLONES + '_menu_variables';
const DELETED = '（削除された変数）';
const sha256 = data => createHash('sha256').update(data).digest('hex');
const get = async url => {
  const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
  assert.equal(response.status, 200, url);
  return Buffer.from(await response.arrayBuffer());
};

const catalog = JSON.parse(await get(catalogURL));
// A build that is not in the catalog yet stands in for the published one.
const local = process.env.CLONES_BUNDLE && await readFile(process.env.CLONES_BUNDLE);
const bundles = await Promise.all(['kubohiroyanamedvalues', 'kubohiroyaevents', CLONES].map(async id => {
  const entry = catalog.extensions.find(item => item.id === id);
  assert(entry, id);
  const replaced = local && id === CLONES;
  const code = replaced ? local : await get(entry.url);
  if (replaced) Object.assign(entry, {version: 'local', sha256: sha256(code)});
  else if (id === CLONES) assert.equal(entry.version, VERSION, 'Clones in the public catalog');
  assert.equal(sha256(code), entry.sha256, id);
  return {code, entry, spec: {id, sha256: entry.sha256}};
}));
const info = JSON.parse(await get(site + 'build-info.json'));
console.log('Plus Editor', info.siteRevision, 'catalog', catalog.generatedAt,
  bundles.map(({entry}) => entry.id + ' ' + entry.version));

const file = page => page.getByText('ファイル', {exact: true});
const region = (page, sprite) => page.getByRole('region', {name: sprite, exact: true});
const view = (page, sprite, name) => region(page, sprite).getByRole('tab', {name, exact: true}).click();
const listed = (page, sprite) => page.locator('[class*=sprite-selector-item]')
  .filter({has: page.getByText(sprite, {exact: true})}).first();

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

async function open(page, buffer) {
  await file(page).click();
  const opened = page.context().waitForEvent('page');
  const choosing = page.waitForEvent('filechooser');
  await page.getByText('SB3ファイルを開く…', {exact: true}).click();
  await (await choosing).setFiles({name: 'Variables.sb3', mimeType: 'application/octet-stream', buffer});
  const child = await opened;
  // All code is that of the catalog, so nothing has to be reviewed.
  await child.waitForFunction(id => globalThis.vm?.extensionManager.isExtensionLoaded(id) &&
    vm.runtime.targets.length > 1, CLONES);
  return child;
}

async function menuAction(page, sprite, action) {
  await listed(page, sprite).click({button: 'right'});
  await listed(page, sprite).getByRole('menuitem', {name: action, exact: true}).click();
}

/** What the block on the screen shows for its variable. */
const label = page => page.evaluate(type => {
  const blocks = ScratchBlocks.getMainWorkspace()?.getAllBlocks().filter(block => block.type === type) ?? [];
  return blocks.map(block => block.inputList.flatMap(input => input.fieldRow).find(field => field.getOptions).getText());
}, MENU);

async function shows(page, text) {
  const end = Date.now() + 5000;
  let found;
  do {
    found = await label(page);
    if (found.length === 1 && found[0] === text) return;
    await page.waitForTimeout(100);
  } while (Date.now() < end);
  assert.deepEqual(found, [text]);
}

const sprites = page => page.evaluate(() =>
  vm.runtime.targets.filter(target => target.isOriginal && !target.isStage).map(target => target.getName()));

async function added(page, before) {
  await page.waitForFunction(count =>
    vm.runtime.targets.filter(target => target.isOriginal && !target.isStage).length > count, before.length);
  const names = (await sprites(page)).filter(name => !before.includes(name));
  assert.equal(names.length, 1);
  return names[0];
}

async function edit(page, sprite) {
  // Duplicating or importing a sprite can already open its editor.
  if (!await region(page, sprite).isVisible()) await listed(page, sprite).dblclick();
  await page.waitForFunction(name => vm.editingTarget?.getName() === name, sprite);
  await view(page, sprite, '自由配置');
}

/** Gives a clone of each sprite its own value, and reads it with the block of that sprite. */
async function read(page, names) {
  const results = [];
  for (const [i, name] of names.entries()) {
    await edit(page, name);
    results.push(await page.evaluate(async ({name, value, opcode}) => {
      vm.start();
      const {runtime} = vm;
      const original = runtime.targets.find(target => target.isOriginal && target.getName() === name);
      const variable = Object.values(original.variables).find(item => item.name === 'MP');
      const clone = original.makeClone();
      runtime.addTarget(clone);
      clone.variables[variable.id].value = value;
      const blocks = original.blocks._blocks;
      const reader = Object.values(blocks).find(block => block.opcode === opcode);
      blocks[reader.inputs.REF.block].fields.TEXT.value =
        runtime[Symbol.for('@kubohiroya/turbowarp-actors/actors/v1')].forTarget(clone).self();
      original.blocks.resetCache();
      let listener;
      const reported = new Promise((done, fail) => {
        listener = report => { if (report.id === reader.id) done(report.value); };
        runtime.on('VISUAL_REPORT', listener);
        setTimeout(() => fail(Error('No report from ' + name)), 5000);
      });
      try {
        runtime.toggleScript(reader.id, {target: original, stackClick: true});
        return [name, String(await reported)];
      } finally {
        runtime.off('VISUAL_REPORT', listener);
        runtime.disposeTarget(clone);
      }
    }, {name, value: 7 + i, opcode: CLONES + '_readVariable'}));
  }
  assert.deepEqual(results, names.map((name, i) => [name, String(7 + i)]));
}

async function addVariable(page, sprite, name) {
  await page.getByRole('button', {name: '新しいスプライト変数を追加', exact: true}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').first().fill(name);
  await dialog.getByRole('button', {name: '作成', exact: true}).click();
  await dialog.waitFor({state: 'hidden'});
  await region(page, sprite).getByText(name, {exact: true}).first().waitFor();
}

const row = (page, sprite, variable) => region(page, sprite).getByRole('row')
  .filter({has: page.getByText(variable, {exact: true})});

/** The list of variables counts the blocks that read one, and keeps it while there are any. */
async function uses(page, sprite, variable, count) {
  await edit(page, sprite);
  await view(page, sprite, 'プロパティ');
  const found = row(page, sprite, variable);
  await found.hover();
  await found.getByText(String(count), {exact: true}).first().waitFor();
  const remove = found.getByRole('button', {name: '変数を削除'});
  await remove.waitFor();
  assert.equal(await remove.isDisabled(), count > 0, variable);
}

async function placeReader(page, sprite) {
  await view(page, sprite, '自由配置');
  await region(page, sprite).getByRole('button', {name: 'パレットのメニュー'}).or(page.getByTitle('パレットのメニュー')).first().click();
  await page.getByText('ブロックパレットを切り替える').hover();
  await page.getByText('機能拡張', {exact: true}).last().click();
  await region(page, sprite).getByRole('button', {name: 'クローン', exact: true}).click();
  await page.getByPlaceholder('ブロックを検索').fill('の変数');
  const block = page.locator('.blocklyFlyout .blocklyDraggable').filter({hasText: /の変数\s*$/}).first();
  await block.waitFor();
  const box = await block.boundingBox();
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 30, {steps: 5});
  await page.mouse.move(800, 450, {steps: 12});
  await page.mouse.up();
}

async function choose(page, text) {
  // Let Playwright wait for the dropdown to settle after switching tabs.
  const id = await page.evaluate(type => {
    const block = ScratchBlocks.getMainWorkspace().getAllBlocks().find(item => item.type === type);
    return CSS.escape(block.id);
  }, MENU);
  await page.locator(`[data-id="${id}"][data-argument-type="dropdown"]:visible`).click();
  await page.getByText(text, {exact: true}).and(page.locator('.goog-menuitem-content:visible')).click();
}

const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
let page;
try {
  const context = await browser.newContext({userAgent: devices['Pixel 7'].userAgent, locale: 'ja-JP',
    viewport: {width: 1400, height: 900}, serviceWorkers: 'block'});
  context.setDefaultTimeout(15000);
  const errors = [];
  context.on('page', opened => opened.on('pageerror', error => errors.push(error.message)));
  const step = async (name, run) => { await run(); console.log('ok', name); };

  page = await context.newPage();
  await page.goto(site + 'editor.html?lang=ja&twPlusStandardLayout=1');
  await page.waitForFunction(() => globalThis.vm?.runtime.targets.length > 1);
  const [first] = await sprites(page);
  await fromCatalog(context, page, bundles, save, Zip, {published: !local, catalog, ids: [CLONES], bundles});
  if (local) {
    const headers = {'access-control-allow-origin': '*'};
    const {entry, code} = bundles.at(-1);
    await context.route(catalogURL, route => route.fulfill({headers, json: catalog}));
    await context.route(entry.url, route => route.fulfill({headers, contentType: 'application/javascript', body: code}));
  }

  await step('make two variables and choose the second', async () => {
    await view(page, first, 'プロパティ');
    await addVariable(page, first, 'HP');
    await addVariable(page, first, 'MP');
    await placeReader(page, first);
    await shows(page, first + ' / HP');
    await choose(page, first + ' / MP');
    await shows(page, first + ' / MP');
    await read(page, [first]);
  });
  await step('rename the sprite', async () => {
    await view(page, first, 'プロパティ');
    const input = page.getByRole('textbox', {name: 'スプライト名'});
    await input.fill('勇者');
    await input.press('Enter');
    await view(page, '勇者', '自由配置');
    await shows(page, '勇者 / MP');
  });
  let copy, imported;
  await step('duplicate the sprite', async () => {
    const before = await sprites(page);
    await menuAction(page, '勇者', '複製');
    copy = await added(page, before);
    await edit(page, copy);
    await shows(page, copy + ' / MP');
    await read(page, ['勇者', copy]);
  });
  await step('export the sprite and add it again', async () => {
    const before = await sprites(page);
    const [download] = await Promise.all([page.waitForEvent('download'), menuAction(page, '勇者', '書き出し')]);
    const buffer = await readFile(await download.path());
    await page.getByRole('button', {name: 'スプライトを追加する'}).hover();
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', {name: 'スプライトをアップロード'}).click();
    await (await choosing).setFiles({name: '勇者.sprite3', mimeType: 'application/x.scratch3.sprite', buffer});
    imported = await added(page, before);
    await edit(page, imported);
    // The file has the variable ids of the sprite that is still here.
    await shows(page, '勇者, ' + imported + ' / MP');
    await read(page, ['勇者', copy, imported]);
  });
  await step('save and open in another tab', async () => {
    page = await open(page, await save(page));
    await read(page, ['勇者', copy, imported]);
    await edit(page, copy);
    await shows(page, copy + ' / MP');
  });
  // The blocks of two sprites use the variable of one of them.
  await step('keep the variable while a block uses it', async () => {
    await edit(page, imported);
    await choose(page, copy + ' / MP');
    await shows(page, copy + ' / MP');
    await uses(page, copy, 'MP', 2);
    await edit(page, copy);
    await choose(page, copy + ' / HP');
    await uses(page, copy, 'MP', 1);
    await uses(page, copy, 'HP', 1);
    await edit(page, imported);
    await choose(page, copy + ' / HP');
    await uses(page, copy, 'HP', 2);
  });
  await step('delete the variable that no block uses any more', async () => {
    await uses(page, copy, 'MP', 0);
    await row(page, copy, 'MP').getByRole('button', {name: '変数を削除'}).click();
    await page.getByRole('dialog').getByRole('button', {name: '削除', exact: true}).click();
    await row(page, copy, 'MP').waitFor({state: 'detached'});
  });
  await step('delete the sprite with the variable', async () => {
    page.once('dialog', dialog => dialog.accept());
    await menuAction(page, copy, '削除');
    await page.waitForFunction(name => !vm.runtime.targets.some(target => target.getName() === name), copy);
    await edit(page, imported);
    await shows(page, DELETED);
    await read(page, ['勇者']);
  });
  assert.deepEqual(errors, []);
  console.log('Variable menu verified');
} catch (error) {
  if (process.env.SCREENSHOT) await page?.screenshot({path: process.env.SCREENSHOT});
  throw error;
} finally {
  await browser.close();
}
