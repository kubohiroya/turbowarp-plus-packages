// Optional cross-repository integration test for #447. Run only with local, built packages.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {project, expected, keyed, roles, variable, list} from './project.mjs';

const keys = process.argv.includes('--keys');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.env.EPIC_442_DIR ?? resolve(here, '../../..'));
const editor = resolve(process.env.PLUS_EDITOR_DIR ?? resolve(root, '../turbowarp-plus-editor'));
const scaffolding = resolve(process.env.TW_PLUS_SCAFFOLDING_ROOT ?? resolve(editor, '.host/issue-4-artifacts/scaffolding'));
const gui = resolve(process.env.E2E_GUI_ROOT ?? resolve(editor, '.host/scratch-gui'));
const pins = JSON.parse(await readFile(resolve(editor, 'site/source.json')));
const info = JSON.parse(await readFile(resolve(scaffolding, 'build-info.json')));
assert.equal(info.packagerRevision, pins.packagerRevision);
assert.equal(info.vmSha256, createHash('sha256').update(await readFile(resolve(gui, 'node_modules/scratch-vm/src/virtual-machine.js'))).digest('hex'));
assert.ok((await readFile(resolve(gui, 'package.json'), 'utf8')).includes(pins.vmRevision));
const fromEditor = createRequire(resolve(editor, 'package.json'));
const fromValues = createRequire(resolve(root, 'named-values-public/package.json'));
const runtimeEntry = fromValues.resolve('@kubohiroya/turbowarp-plus-editor-test-runtime');
const {serveEditorRuntime} = await import(runtimeEntry);
const {chromium} = fromValues('@playwright/test');
const {build} = fromEditor('esbuild');
const JSZip = fromEditor('@turbowarp/jszip');
const Packager = fromEditor('@turbowarp/packager');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><circle r="1"/></svg>';
const assetId = createHash('md5').update(svg).digest('hex');
const archive = async json => new JSZip().file('project.json', JSON.stringify(json))
  .file(assetId + '.svg', svg).generateAsync({type: 'nodebuffer'});
const bundle = await build({
  entryPoints: [resolve(here, 'wire.mjs')], alias: {
    packages: root,
    loader: resolve(process.env.LOADER_DIR ?? (keys ? resolve(root, 'turbowarp-extension-loader/dist/scratch-vm') :
      resolve(editor, 'node_modules/@kubohiroya/turbowarp-extension-loader/dist/scratch-vm'))),
    vm: resolve(gui, 'node_modules/scratch-vm/src')
  },
  platform: 'browser', format: 'iife', minify: true, bundle: true, write: false, globalName: 'Fixture'
});
const wiring = bundle.outputFiles[0].text;
// Test Runtime 0.3.6 embeds an older VM with its own thread port. Use the selected
// GUI's VM for key delivery so Loader can configure the port before any extension starts.
async function pinnedRuntime() {
  const src = resolve(dirname(runtimeEntry), '../src');
  const result = await build({
    entryPoints: [resolve(src, 'runtime.js')], inject: [resolve(src, 'buffer-shim.js')],
    nodePaths: [resolve(gui, 'node_modules'), resolve(editor, 'node_modules')],
    alias: {'scratch-vm': resolve(gui, 'node_modules/scratch-vm')},
    // This local fixture uses neither network storage nor sandboxed worker extensions.
    define: {global: 'globalThis'}, external: ['worker-loader*', './tw-load-script-as-plain-text!*'],
    loader: {'.woff2': 'dataurl', '.mp3': 'dataurl', '.vert': 'text', '.frag': 'text', '.svg': 'dataurl'},
    platform: 'browser', format: 'iife', bundle: true, write: false, globalName: 'EditorRuntime'
  });
  return {'runtime.js': result.outputFiles[0].text};
}
const server = await serveEditorRuntime({files: keys ? await pinnedRuntime() : {}});
let browser;
async function open() {
  const page = await browser.newPage();
  const errors = [];
  await page.route(/^https?:/, route => route.request().url().startsWith(server.url) ? route.continue() : route.abort());
  page.on('pageerror', error => errors.push(error.message));
  return {page, errors};
}
async function read(page) {
  await page.waitForFunction(() => {
    const v = globalThis.vm?.runtime.getTargetForStage()?.variables;
    return v?.phase && v.phase.value !== 'pending' && v.names.value !== 'pending' && v.life.value !== 'pending' && v.received.value !== 'pending' && v.deliveries.value > 0 &&
      (!v.directCount || v.directCount.value > 0) && vm.runtime.threads.length === 0;
  }, null, {timeout: 6000}).catch(async error => {
    const state = await page.evaluate(() => ({
      message: document.getElementById('error-message')?.textContent,
      variables: globalThis.vm?.runtime.getTargetForStage()?.variables &&
        Object.entries(vm.runtime.getTargetForStage().variables).map(([id, entry]) => [id, entry.value])
    }));
    throw new Error('Project failed to finish: ' + JSON.stringify(state), {cause: error});
  });
  return page.evaluate(() => {
    const v = globalThis.vm?.runtime.getTargetForStage()?.variables;
    if (!v) throw Error(document.getElementById('error-message')?.textContent || 'Project did not load');
    return Object.fromEntries(Object.entries(v).map(([id, entry]) => [id, entry.value]));
  });
}
async function check(page, errors, options, round, owners) {
  const result = await read(page);
  assert.deepEqual(errors, []);
  assert.deepEqual(result, keys ? keyed : expected);
  if (keys || owners) {
    const details = await page.evaluate(() => connection.inspect());
    const variables = [{ownerId: details.owner, variableId: 'hp', name: 'HP'}];
    if (keys) variables.push({ownerId: details.owner, variableId: 'role', name: 'actorName'});
    const snapshot = {health: {ok: true, value: 23}, hasHP: {ok: true, value: true}, variables: {ok: true, value: variables}};
    assert.deepEqual(details.menus.map(v => JSON.parse(v)), [variable, list].map(v => JSON.parse(v)));
    assert.equal(details.count, keys ? 3 : 1);
    assert.equal(details.original, 100);
    const {health, hasHP, variables: locals} = details;
    assert.deepEqual({health, hasHP, variables: locals}, snapshot);
    if (keys) {
      assert.equal(details.extension, options.language === 'ja' ? 'クローン' : 'Clones');
      assert.deepEqual(details.starts, [['kubohiroyaactors_whenAddressed', roles[1], options.enabled],
        ['kubohiroyaevents_whenReceived', 'stage', options.enabled]]);
      assert.deepEqual(details.keys, [roles[0], 'NOT_FOUND', roles[2]]);
      assert.deepEqual(details.invalidated, Array(owners?.size ? 3 : 0).fill({ok: false, code: 'STALE_REF'}));
      assert.equal(details.registered, true);
      assert.deepEqual(details.during, snapshot);
      assert.equal(details.released, true);
      assert.deepEqual(details.after, snapshot);
    }
    if (owners) {
      assert.ok(!owners.has(details.owner));
      owners.add(details.owner);
    }
  }
  console.log({...options, round, result});
}
async function roundtrip(options) {
  const {page, errors} = await open();
  await page.goto(server.url);
  assert.deepEqual(errors, []);
  await page.addScriptTag({content: wiring});
  await page.evaluate(async options => {
    const host = await EditorRuntime.start(document.getElementById('workspace'), {locale: options.language});
    globalThis.vm = host.vm;
    globalThis.connection = Fixture.install(vm, options);
  }, options);
  const source = project(assetId, keys);
  let bytes = await archive(source);
  const owners = new Set();
  for (let round = 0; round <= 2; round++) {
    const raw = await page.evaluate(async ({bytes, enabled}) => {
      await vm.loadProject(new Uint8Array(bytes).buffer);
      vm.setEditingTarget(vm.runtime.targets.find(t => !t.isStage).id);
      vm.setCompilerOptions({enabled});
      const file = await vm.saveProjectSb3();
      return [...new Uint8Array(await file.arrayBuffer())];
    }, {bytes: [...bytes], enabled: options.enabled});
    const zip = await JSZip.loadAsync(Buffer.from(raw));
    const json = await zip.file('project.json').async('string');
    const saved = await page.evaluate(json => connection.save(json), json);
    assert.ok(saved.extensions.includes('kubohiroyanamedvalues'));
    assert.equal(saved.targets[0].extensionStorage.kubohiroyanamedvalues.definitions[0].id, 'go');
    const sprite = saved.targets[1];
    assert.equal(sprite.extensionStorage?.kubohiroyanamedvalues?.publicVariables, undefined);
    const menu = Object.values(sprite.blocks).find(block => block.opcode === 'kubohiroyaactors_menu_variables');
    assert.equal(menu.fields.variables[0], variable);
    assert.ok(saved.extensions.includes('kubohiroyaactors'));
    const opcodes = target => Object.values(target.blocks).map(b => b.opcode).filter(op => op?.startsWith('kubohiroyaactors_')).sort();
    assert.deepEqual(opcodes(sprite), opcodes(source.targets[1]));
    await page.evaluate(() => vm.greenFlag());
    await check(page, errors, options, round, owners);
    if (round < 2) bytes = await zip.file('project.json', JSON.stringify(saved)).generateAsync({type: 'nodebuffer'});
  }
  await page.close();
  return bytes;
}

async function html(bytes, options) {
  const packager = new Packager.Packager();
  const plus = await readFile(resolve(scaffolding, 'scaffolding-full.js'));
  assert.equal(createHash('sha256').update(plus).digest('hex'), info.sourceHashes['scaffolding-full.js']);
  const fetchAsset = packager.fetchLargeAsset.bind(packager);
  packager.fetchLargeAsset = (name, type) => name === 'scaffolding' || name === 'scaffolding-min' ?
    plus.toString() : fetchAsset(name, type);
  packager.project = await Packager.loadProject(bytes);
  packager.options.compiler.enabled = options.enabled;
  packager.options.autoplay = true;
  packager.options.cloudVariables.mode = 'local';
  packager.options.custom.js = wiring + '\nglobalThis.connection = Fixture.install(window.vm, ' + JSON.stringify(options) + ');';
  const {data} = await packager.package();
  const {page, errors} = await open();
  await page.setContent(Buffer.from(data).toString(), {waitUntil: 'load'});
  await check(page, errors, options, 'html');
  await page.close();
}
try {
  browser = await chromium.launch({headless: true});
  for (const language of keys ? ['en', 'ja'] : ['en']) {
    for (const indexed of keys ? [false, true] : [false]) {
      for (const enabled of [false, true]) {
        const options = {keys, language, indexed, enabled};
        const bytes = await roundtrip(options);
        await html(bytes, options);
      }
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
