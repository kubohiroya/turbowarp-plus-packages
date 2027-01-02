// #455. Published Named Values and Named Functions in one VM, in real editors. See closures.md.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {extname, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium, devices} from 'playwright';
import {expected, functionId, ids, partNeeds, shop} from './closures-project.mjs';

const plusURL = process.env.PLUS_EDITOR_URL ?? 'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html';
const stockDir = process.env.STOCK_GUI_DIR;
const packages = {nv: 'turbowarp-named-values', nf: 'turbowarp-named-functions', table: 'turbowarp-table', events: 'turbowarp-events'};
const current = {nv: '0.11.5', nf: '0.36.2', table: '0.0.6', events: '0.0.3'};
const report = process.argv.includes('--report');
for (const [key, version] of new URLSearchParams(process.env.VERSIONS ?? '')) {
  assert(key in current, 'Unknown package ' + key);
  // Without an extension some parts cannot give their result, so there is nothing to compare.
  assert(report || version !== 'none', 'Leaving out ' + key + ' requires --report');
  current[key] = version;
}
console.log('Versions', JSON.stringify(current));

const work = await mkdtemp(resolve(tmpdir(), 'closures-'));
const bundles = new Map();
async function bundle(key, version) {
  const name = key + '-' + version;
  if (!bundles.has(name)) bundles.set(name, (async () => {
    const info = await (await fetch(`https://registry.npmjs.org/@kubohiroya%2f${packages[key]}/${version}`)).json();
    const archive = Buffer.from(await (await fetch(info.dist.tarball)).arrayBuffer());
    assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), info.dist.integrity, name);
    const file = resolve(work, name + '.tgz');
    await writeFile(file, archive);
    return execFileSync('tar', ['-xzOf', file, `package/dist/${packages[key]}.js`], {maxBuffer: 1 << 26});
  })());
  return bundles.get(name);
}

// TurboWarp runs extensions of this address without a sandbox.
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm'};
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const known = /^\/bundle\/(\w+)-([\d.]+)\.js$/.exec(path);
  const headers = {'access-control-allow-origin': '*', 'content-type': types[extname(path)] ?? 'application/octet-stream'};
  try {
    if (known) return response.writeHead(200, headers).end(await bundle(known[1], known[2]));
    const file = stockDir && resolve(stockDir, '.' + path);
    if (!file?.startsWith(resolve(stockDir)) || !(await stat(file)).isFile()) throw new Error(path);
    response.writeHead(200, headers);
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(8000);

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>';
const asset = createHash('md5').update(svg).digest('hex');
const browser = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']});

async function run(url, order, versions, compiler, names, edits = false) {
  const context = await browser.newContext({locale: 'ja-JP'});
  // Chromium asks before a public site reads from this computer.
  await context.grantPermissions(['local-network-access'], {origin: new URL(url).origin});
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  try {
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => globalThis.vm?.runtime?.targets.length > 1, null, {timeout: 45000});
    for (const key of order) {
      await bundle(key, versions[key]);
      await page.evaluate(src => vm.extensionManager.loadExtensionURL(src), `http://localhost:8000/bundle/${key}-${versions[key]}.js`);
    }
    return await page.evaluate(async ({project, svg, asset, compiler, lists, ids, functionId, edits}) => {
      const storage = vm.runtime.storage;
      storage.builtinHelper._store(storage.AssetType.ImageVector, storage.DataFormat.SVG, new TextEncoder().encode(svg), asset);
      vm.setCompilerOptions({enabled: compiler});
      const wait = ms => new Promise(done => setTimeout(done, ms));
      let compiled;
      vm.runtime.on('BEFORE_EXECUTE', () => vm.runtime.threads.forEach(thread => { if (thread.target.blocks.getBlock(thread.topBlock)?.opcode === 'event_whenflagclicked') compiled = Boolean(thread.isCompiled); }));
      const play = async data => {
        await vm.loadProject(data);
        await wait(300);
        // The editor writes its blocks back into the VM, as after a change of a sprite. Nothing may be lost.
        vm.refreshWorkspace();
        await wait(300);
        // The function value that was saved with the project, before anything makes a new one.
        const saved = vm.runtime.getTargetForStage().lookupVariableByNameAndType('expensive', '').value;
        const kept = await vm.runtime[Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1')]?.callResult?.(saved, [{price: 150}], vm.runtime.targets.find(target => !target.isStage).id);
        // A saved project also has the results of the run before.
        for (const name of lists) vm.runtime.getTargetForStage().lookupVariableByNameAndType(name, 'list').value = [];
        vm.greenFlag();
        let settled = false;
        for (let i = 0; i < 100 && !settled; i++) {
          await wait(50);
          settled = i > 4 && vm.runtime.threads.length === 0;
        }
        const stage = vm.runtime.getTargetForStage(), shop = vm.runtime.targets.find(target => !target.isStage);
        const found = Object.fromEntries(lists.map(name => [name, stage.lookupVariableByNameAndType(name, 'list').value.map(value => typeof value === 'object' ? JSON.stringify(value) : String(value))]));
        const calls = vm.runtime[Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1')];
        const gone = await calls?.callResult?.('{"$function":"#no-such-block","sprite":"Shop"}', {}, shop.id);
        return {found, settled, compiled, gone: gone?.code, kept: kept?.ok ? kept.value : kept?.code, targets: vm.runtime.targets.length,
          error: vm.runtime['ext_' + ids.nv]?.lastEventError?.()};
      };
      const first = await play(project);
      const saved = await (await vm.saveProjectSb3()).arrayBuffer();
      const again = await play(saved);
      if (edits) {
        // Keep a value of each anonymous function. Then delete a block, save and open again and again, and see what the values stand for.
        const shopNow = () => vm.runtime.targets.find(target => !target.isStage), blocks = () => shopNow().blocks;
        const reopen = async () => vm.loadProject(await (await vm.saveProjectSb3()).arrayBuffer());
        // What a block says, without ids.
        const read = id => {
          const block = blocks().getBlock(id);
          return block ? [block.opcode, Object.values(block.fields).map(field => field.value), Object.entries(block.inputs).map(([name, input]) => [name, read(input.block)]), read(block.next)] : null;
        };
        const script = block => JSON.stringify(Object.entries(block.inputs).map(([name, input]) => [name, read(input.block)]));
        await reopen();
        // Up to 0.30.0 a value had the id of the block.
        const functions = Object.values(blocks()._blocks).filter(block => block.opcode.endsWith('_anonymousFunction'))
          .map(block => ({value: JSON.stringify({$function: '#' + (block.mutation?.functionid ?? block.id), sprite: 'Shop'}), script: script(block)}));
        const count = {functions: functions.length, same: 0, other: 0, gone: 0};
        for (let edit = 0; edit < 12; edit++) {
          const flag = Object.values(blocks()._blocks).find(block => block.opcode === 'event_whenflagclicked');
          const first = blocks().getBlock(flag.next);
          flag.next = first.next;
          blocks().getBlock(first.next).parent = flag.id;
          first.next = null;
          blocks().deleteBlock(first.id);
          await reopen();
          for (const {value, script: before} of functions) {
            const found = vm.runtime[Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1')].resolve(value, shopNow().id);
            count[!found ? 'gone' : script(blocks().getBlock(found.blockId)) === before ? 'same' : 'other']++;
          }
        }
        return count;
      }
      // Functions that are deleted while the project is open.
      const shop = vm.runtime.targets.find(target => !target.isStage), calls = vm.runtime[Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1')];
      const kept = vm.runtime.getTargetForStage().lookupVariableByNameAndType('expensive', '').value;
      const withId = Object.values(shop.blocks._blocks).find(block => block.opcode.endsWith('_defineFunctionWithArguments'));
      const both = async () => {
        const results = [await calls?.callResult?.(kept, [{price: 150}], shop.id), await calls?.callResult?.(JSON.stringify({$function: functionId + ':any', sprite: 'Shop'}), {price: 150}, shop.id)];
        return results.map(result => result?.ok ? result.value : result?.code);
      };
      const deleted = [...await both()];
      if (calls && kept) for (const id of [calls.resolve(kept, shop.id).blockId, withId.id]) shop.blocks.deleteBlock(id);
      deleted.push(...await both());
      return {first, again, deleted};
    }, {project: shop(asset, {names, loaded: order}), svg, asset, compiler, lists: Object.keys(expected), ids, functionId, edits}).then(result => ({...result, problems}));
  } finally {
    await context.close();
  }
}

const normal = ['nv', 'nf', 'table', 'events'];
const editors = [...(process.env.ONLY_STOCK ? [] : [['Plus', plusURL]]), ...(stockDir ? [['TurboWarp', 'http://localhost:8000/editor.html']] : [])];
try {
  if (process.argv.includes('--edits')) await edits();
  else if (report) {
    // For versions that are known to differ: tell what each part gives instead of failing.
    const order = normal.filter(key => current[key] !== 'none');
    for (const [editor, url] of editors) {
      const parts = Object.keys(expected).filter(name => partNeeds[name].every(key => order.includes(key)));
      const results = [];
      while (parts.length) results.push(...await Promise.all(parts.splice(0, 4).map(async name => [name, await run(url, order, current, true, [name])])));
      for (const [name, {first: {found, settled, error}, problems}] of results) {
        const wanted = name === 'deleted' ? [''] : expected[name];
        const have = name === 'clones' ? found[name].toSorted() : found[name];
        console.log(editor, name, JSON.stringify(have) === JSON.stringify(wanted) && settled ? 'ok' : JSON.stringify({have, settled, error, problems}));
      }
    }
  } else if (process.argv.includes('--files')) await files();
  else await compare();
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
  await rm(work, {recursive: true, force: true});
}

async function compare() {
  const jobs = editors.flatMap(([editor, url]) => [normal, [...normal].reverse()].flatMap((order, reversed) => [true, false].map(compiler => ({editor, url, order, reversed, compiler}))));
  await Promise.all(normal.map(key => bundle(key, current[key])));
  const results = [];
  while (jobs.length) results.push(...await Promise.all(jobs.splice(0, 4).map(async job => ({...job, result: await run(job.url, job.order, current, job.compiler)}))));
  let bad = 0;
  for (const {editor, reversed, compiler, result: {first, again, deleted, problems}} of results) {
    if (JSON.stringify(deleted) !== '[true,true,"NOT_FOUND","NOT_FOUND"]') { bad++; console.log('  DIFF deleted while open', JSON.stringify(deleted)); }
    for (const [time, result] of Object.entries({first, again})) {
      const label = `${editor}, ${reversed ? 'reversed' : 'normal'}, compiler ${compiler}, ${time}`;
      if (!result.settled || result.targets !== 2 || result.kept !== (time === 'again' || 'NOT_FOUND') || result.error || problems.length) bad++;
      console.log(label, JSON.stringify({...result, found: undefined, problems}));
      for (const [name, want] of Object.entries(expected)) {
        const have = name === 'deleted' ? [...result.found.deleted, result.gone] : name === 'clones' ? result.found.clones.toSorted() : result.found[name];
        try { assert.deepEqual(have, want); } catch { bad++; console.log('  DIFF', name, JSON.stringify(have), 'want', JSON.stringify(want)); }
      }
    }
  }
  console.log('bad', bad);
  process.exitCode = bad ? 1 : 0;
}

/** A value left in a variable calls the same function after edits and saves. */
async function edits() {
  for (const [editor, url] of editors) {
    const {problems, ...count} = await run(url, normal, current, true, undefined, true);
    const ok = count.functions > 0 && count.same === count.functions * 12 && problems.length === 0;
    console.log(editor, current.nf, JSON.stringify(count), ok ? 'ok' : 'NG', ...problems);
    if (!ok) process.exitCode = 1;
  }
}

/** Opens the project with the screens of the published Plus Editor, saves it, and plays its single HTML file offline. */
async function files() {
  for (const order of [normal, [...normal].reverse()]) {
    // A phone's user agent: the editor then uses file inputs and downloads, not native dialogs.
    const context = await browser.newContext({userAgent: devices['Pixel 7'].userAgent, locale: 'ja-JP', viewport: {width: 1280, height: 900}});
    context.setDefaultTimeout(30000);
    try {
      const specs = [], dir = await mkdtemp(resolve(work, 'sb3-'));
      await mkdir(resolve(dir, 'extensions'));
      for (const key of order) {
        const code = await bundle(key, current[key]), path = `extensions/${ids[key]}.js`;
        await writeFile(resolve(dir, path), code);
        specs.push({id: ids[key], execution: 'unsandboxed', sha256: createHash('sha256').update(code).digest('hex'), source: {type: 'embedded-file', path}});
      }
      await writeFile(resolve(dir, asset + '.svg'), svg);
      await writeFile(resolve(dir, 'project.json'), JSON.stringify({...shop(asset, {loaded: order}), turboWarpPlus: {schemaVersion: 1, extensions: specs}}));
      execFileSync('zip', ['-qr', 'shop.sb3', 'project.json', asset + '.svg', 'extensions'], {cwd: dir});
      let bytes = await readFile(resolve(dir, 'shop.sb3'));
      let page = await context.newPage();
      await page.goto(plusURL + '?lang=ja&twPlusStandardLayout=1');
      await page.waitForFunction(() => globalThis.vm?.runtime.targets.length > 0);
      for (const time of ['opened', 'saved once', 'saved twice']) {
        page = await open(page, bytes, specs);
        await verify(page, `${order[0]} first, ${time}`, true);
        bytes = await save(page);
      }
      await pack(context, bytes, specs, order[0]);
    } finally {
      await context.close();
    }
  }
}

function menu(page) {
  return page.getByText('ファイル', {exact: true});
}
async function open(page, buffer, specs) {
  await menu(page).click();
  const opened = page.context().waitForEvent('page'), choosing = page.waitForEvent('filechooser');
  await page.getByText('SB3ファイルを開く…', {exact: true}).click();
  await (await choosing).setFiles({name: 'shop.sb3', mimeType: 'application/octet-stream', buffer});
  const child = await opened;
  const review = child.locator('.twextsec-review[data-mode="open"]');
  // Nothing is asked when the catalog has the very same code of every extension.
  const ready = child.waitForFunction(() => globalThis.vm?.runtime?.getTargetForStage()?.variables?.['l-events']);
  const asked = await Promise.race([review.waitFor().then(() => true, () => false), ready.then(() => false)]);
  console.log(asked ? 'asked before opening' : 'opened without asking');
  if (asked) {
    const individual = child.getByTestId('twextsec-individual');
    if (await individual.getAttribute('aria-expanded') === 'false') await individual.click();
    for (const {id, sha256} of specs) {
      const row = review.locator(`.twextsec-row[data-key="${id}"]`);
      assert((await row.locator('.twextsec-digest').innerText()).includes(sha256), id);
      // A version that is the one in the catalog has no choice: it runs as the catalog says.
      const choice = row.locator('button[data-execution="unsandboxed"]');
      if (await choice.count()) await choice.click();
    }
    await child.getByTestId('twextsec-complete').click();
  }
  await ready;
  return child;
}

async function save(page) {
  await menu(page).click();
  await page.getByRole('button', {name: 'プロジェクトのコピーを保存…', exact: true}).click();
  const confirm = page.getByRole('dialog', {name: 'プロジェクトのコピーを保存'}).getByRole('button', {name: '保存', exact: true});
  const [download] = await Promise.all([page.waitForEvent('download'), confirm.click()]);
  const bytes = await readFile(await download.path());
  await page.getByRole('dialog', {name: 'コピーのダウンロードを開始しました'}).getByRole('button', {name: 'OK'}).click();
  return bytes;
}

async function verify(page, label, compiler, start = () => page.evaluate(() => vm.greenFlag())) {
  await page.evaluate(({enabled, names}) => {
    vm.setCompilerOptions({enabled});
    globalThis.flagCompiled = undefined;
    // A saved project also has the results of the run before.
    for (const name of names) vm.runtime.getTargetForStage().variables['l-' + name].value = [];
    vm.runtime.on('BEFORE_EXECUTE', () => vm.runtime.threads.forEach(thread => { if (thread.target.blocks.getBlock(thread.topBlock)?.opcode === 'event_whenflagclicked') globalThis.flagCompiled = Boolean(thread.isCompiled); }));
  }, {enabled: compiler, names: Object.keys(expected)});
  await start();
  await page.waitForFunction(() => globalThis.flagCompiled !== undefined && vm.runtime.threads.length === 0 && vm.runtime.getTargetForStage().variables['l-valuesOnly'].value.length === 3);
  const found = await page.evaluate(names => Object.fromEntries(names.map(name => [name, vm.runtime.getTargetForStage().variables['l-' + name].value.map(value => typeof value === 'object' ? JSON.stringify(value) : String(value))])), Object.keys(expected));
  found.clones.sort();
  assert.deepEqual(found, {...expected, deleted: ['']}, label);
  assert.equal(await page.evaluate(() => globalThis.flagCompiled), compiler, label);
  console.log(label, 'ok');
}

/** Answers what is asked until `done` is there. Code that the catalog has is not asked about. */
async function allow(page, specs, done) {
  const pending = new Set(specs.map(({sha256}) => sha256)), digest = page.getByTestId('tw-plus-permission').locator('[data-field="sha256"]');
  while (await Promise.race([digest.waitFor().then(() => true, () => false), done.waitFor().then(() => false)])) {
    assert(pending.delete(await digest.innerText()), 'Unexpected code');
    await page.getByTestId('tw-plus-allow').click();
  }
  return specs.length - pending.size;
}

async function pack(context, buffer, specs, label) {
  const page = await context.newPage();
  await page.goto(new URL('plus-packager.html', plusURL).href);
  await page.getByTestId('plus-package-file').setInputFiles({name: 'shop.sb3', mimeType: 'application/x.scratch.sb3', buffer});
  await page.getByTestId('plus-package-resources').check();
  await page.getByTestId('plus-package-generate').click();
  const download = page.getByTestId('plus-package-download');
  await allow(page, specs, download);
  const pending = page.waitForEvent('download');
  await download.click();
  const path = resolve(work, label + '.html');
  await (await pending).saveAs(path);
  await context.setOffline(true);
  for (const compiler of [true, false]) {
    const html = await context.newPage(), requests = [];
    html.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    await html.goto(pathToFileURL(path).href);
    console.log('asked about', await allow(html, specs, html.locator('#launch')), 'extensions');
    await verify(html, `${label} first, HTML, compiler ${compiler}`, compiler, () => html.locator('#launch').click());
    assert.deepEqual(requests, []);
    await html.close();
  }
  await context.setOffline(false);
}
