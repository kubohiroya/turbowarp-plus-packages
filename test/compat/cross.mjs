// #447. What published extensions do together when a project is edited, restored, incomplete or stopped. See cross.md.
import {isDeepStrictEqual} from 'node:util';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {ids, lists, missing, observe, stop} from './cross-project.mjs';

const site = process.env.SITE ?? 'https://kubohiroya.github.io/turbowarp-plus-editor/';
const packages = {nv: 'turbowarp-named-values', nf: 'turbowarp-named-functions', sd: 'structured-data', table: 'turbowarp-table',
  observer: 'turbowarp-data-observer', events: 'turbowarp-events', clones: 'turbowarp-clones'};
/** What the tests are for. VERSIONS="table=0.0.4" takes another one. */
const current = {nv: '0.11.4', nf: '0.35.0', sd: '0.19.8', table: '0.0.6', observer: '0.0.5', events: '0.0.3', clones: '0.0.4',
  ...Object.fromEntries(new URLSearchParams(process.env.VERSIONS ?? ''))};

/** LOCAL="table=/path/to/turbowarp-table.js" takes a build that is not published. */
const local = Object.fromEntries(new URLSearchParams(process.env.LOCAL ?? ''));

const work = await mkdtemp(resolve(tmpdir(), 'cross-'));
const bundles = new Map();
function bundle(key, version) {
  const name = key + '-' + version;
  if (!bundles.has(name)) bundles.set(name, (async () => {
    if (local[key] && version === current[key]) return readFile(local[key]);
    const pkg = packages[key] === 'structured-data' ? 'turbowarp-structured-data' : packages[key];
    const response = await fetch(`https://registry.npmjs.org/@kubohiroya%2f${pkg}/${version}`);
    if (!response.ok) throw new Error(name + ' ' + response.status);
    const info = await response.json(), archive = Buffer.from(await (await fetch(info.dist.tarball)).arrayBuffer());
    if ('sha512-' + createHash('sha512').update(archive).digest('base64') !== info.dist.integrity) throw new Error('Integrity of ' + name);
    const file = resolve(work, name + '.tgz');
    await writeFile(file, archive);
    return execFileSync('tar', ['-xzOf', file, `package/dist/${packages[key]}.js`], {maxBuffer: 1 << 26});
  })());
  return bundles.get(name);
}
const server = createServer(async (request, response) => {
  const known = /^\/bundle\/(\w+)-([\d.]+)\.js$/.exec(request.url);
  if (!known) return response.writeHead(404).end();
  response.writeHead(200, {'access-control-allow-origin': '*', 'content-type': 'text/javascript'}).end(await bundle(known[1], known[2]));
}).listen(8000);

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>';
const asset = createHash('md5').update(svg).digest('hex');
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']});

/** In the page. A script starts by its message in one target, and what it adds to the list `log` is its result. */
function install({svg, asset}) {
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const {runtime} = vm, {storage} = runtime;
  storage.builtinHelper._store(storage.AssetType.ImageVector, storage.DataFormat.SVG, new TextEncoder().encode(svg), asset);
  const log = () => runtime.getTargetForStage().variables['l-log'];
  globalThis.T = {
    wait,
    sprite: name => runtime.targets.find(target => target.isOriginal && target.getName() === name),
    load: async data => { await vm.loadProject(data); await wait(200); },
    saved: async () => (await vm.saveProjectSb3()).arrayBuffer(),
    taken: () => log().value.splice(0).map(value => typeof value === 'object' ? JSON.stringify(value) : String(value)),
    begin: (name, target) => runtime.startHats('event_whenbroadcastreceived', {BROADCAST_OPTION: name}, target),
    async run(name, target) {
      T.taken();
      const threads = T.begin(name, target);
      if (threads.length !== 1) return ['started ' + threads.length];
      for (let i = 0; i < 100 && threads.some(thread => runtime.threads.includes(thread)); i++) await wait(20);
      if (threads.some(thread => runtime.threads.includes(thread))) { runtime._stopThread(threads[0]); return [...T.taken(), 'STUCK']; }
      await wait(60);
      return T.taken();
    }
  };
}

async function session(loaded, compiler, run, versions = {}) {
  const context = await browser.newContext({locale: 'ja-JP'}), problems = [];
  // Chromium asks before a public site reads from this computer.
  await context.grantPermissions(['local-network-access'], {origin: new URL(site).origin});
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(error.message));
  try {
    await page.goto(site + 'editor.html', {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => globalThis.vm?.runtime?.targets.length > 1, null, {timeout: 45000});
    const load = async key => {
      const version = versions[key] ?? current[key];
      await bundle(key, version);
      await page.evaluate(async url => {
        const manager = vm.extensionManager, known = new Set(manager._loadedExtensions.keys());
        await manager.loadExtensionURL(url);
        // Data Observer takes only what the Loader has registered, as its dialog and projects do. release.mjs goes that way.
        const {services} = vm.getHostParts().dispatch;
        for (const [id, name] of manager._loadedExtensions) {
          if (known.has(id)) continue;
          const provider = services[name];
          delete services[name];
          manager.getExtensionServicePort().set(name, provider);
        }
      }, `http://localhost:8000/bundle/${key}-${version}.js`);
    };
    for (const key of loaded) await load(key);
    await page.evaluate(install, {svg, asset});
    await page.evaluate(enabled => vm.setCompilerOptions({enabled}), compiler);
    return {...await run(page, load), problems};
  } finally {
    await context.close();
  }
}

let bad = 0;
function check(label, have, want) {
  const ok = isDeepStrictEqual(have, want);
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'DIFF', label, ok ? '' : JSON.stringify(have) + ' want ' + JSON.stringify(want));
}

/** A1. The same list ID can be in two sprites, and a copy has new ones. A table never writes to the list of another sprite. */
async function a1(compiler) {
  const found = await session(['nv', 'nf', 'table'], compiler, page => page.evaluate(async project => {
    const {runtime} = vm, result = {};
    await T.load(project);
    const rows = target => Object.values(target.variables).find(item => item.type === 'list' && item.name === 'rows').value.map(String);
    const all = () => Object.fromEntries(runtime.targets.filter(target => !target.isStage).map(target =>
      [target.isOriginal ? target.getName() : target.getName() + ' clone', rows(target)]));
    const added = async make => {
      const before = new Set(runtime.targets);
      await make();
      await T.wait(200);
      return runtime.targets.find(target => !before.has(target));
    };
    // Reads the sum, sets the first price to 100 and tells which lists changed.
    const use = async target => {
      const before = all(), sum = await T.run('sum', target), filter = await T.run('filter', target), write = await T.run('write', target), after = all();
      const changed = Object.keys(after).filter(name => JSON.stringify(after[name]) !== JSON.stringify(before[name]));
      await T.run('reset', target);
      return {sum, filter, write, changed};
    };
    const hero = T.sprite('Hero');
    result.alone = await use(hero);
    let shown;
    vm.on('workspaceUpdate', ({xml}) => { shown = xml; });
    const copy = await added(() => vm.duplicateSprite(hero.id));
    const own = Object.values(copy.variables).find(item => item.name === 'rows').id;
    result.shown = {own: shown.includes(`{&quot;listId&quot;:&quot;${own}`), old: shown.includes('{&quot;listId&quot;:&quot;l-rows')};
    copy.sprite.name = 'Copy';
    result.copy = await use(copy);
    result['original beside the copy'] = await use(hero);
    const clone = await added(() => runtime.addTarget(copy.makeClone()));
    result['clone of the copy'] = await use(clone);
    runtime.disposeTarget(clone);
    const file = await (await vm.exportSprite(hero.id)).arrayBuffer();
    const again = await added(() => vm.addSprite(file));
    again.sprite.name = 'Import';
    result.import = await use(again);
    result['original beside the import'] = await use(hero);
    await T.load(await T.saved());
    for (const name of ['Hero', 'Copy', 'Import']) result[name + ' after saving and opening'] = await use(T.sprite(name));
    // As an author would repair it: choose the sprite's own list in the menus again.
    for (const name of ['Copy', 'Import']) {
      const {variables, blocks} = T.sprite(name), list = Object.values(variables).find(item => item.name === 'rows');
      for (const {opcode, fields} of Object.values(blocks._blocks)) {
        if (opcode === 'kubohiroyatable_menu_lists') fields.lists.value = JSON.stringify({listId: list.id, scope: 'sprite'});
      }
      blocks.resetCache();
      result[name + ' after choosing its list again'] = await use(T.sprite(name));
    }
    return result;
  }, lists(asset)));
  const {problems, shown, ...uses} = found;
  const owner = {alone: 'Hero', copy: 'Copy', 'original beside the copy': 'Hero', 'clone of the copy': 'Copy clone', import: 'Import',
    'original beside the import': 'Hero'};
  for (const [name, {sum, filter, write, changed}] of Object.entries(uses)) {
    const own = owner[name] ?? name.split(' ')[0];
    check(`A1 ${name}: no list of another sprite changes`, changed.filter(target => target !== own), []);
    check(`A1 ${name}: reads and writes its own list`, {sum, filter, write, changed},
      {sum: ['30', ''], filter: ['[{"price":20}]', ''], write: ['120', ''], changed: [own]});
  }
  check('A1 copy: the editor shows its own list in the blocks', shown, {own: true, old: false});
  check('A1 page errors', problems, []);
}

/** A2. Going back to a state is not an operation on the data, and the observation goes on. */
async function a2(compiler) {
  const {problems, ...found} = await session(['nv', 'nf', 'sd', 'events', 'observer'], compiler, page => page.evaluate(async project => {
    const result = {}, {runtime} = vm;
    await T.load(project);
    for (const way of ['record', 'text']) {
      for (const who of ['original', 'clone']) {
        vm.stopAll();
        await T.wait(100);
        const hero = T.sprite('Hero');
        let target = hero;
        if (who === 'clone') runtime.addTarget(target = hero.makeClone());
        const steps = [await T.run('begin', target), await T.run('add', target), await T.run('count', target)];
        steps.push(await T.run('keep by ' + way, hero));
        steps.push(await T.run('add', target), await T.run('count', target));
        steps.push(await T.run('back by ' + way, hero));
        // The sprite gets new clones.
        if (who === 'clone') target = hero.sprite.clones.find(item => !item.isOriginal);
        steps.push(await T.run('count', target), await T.run('add', target), await T.run('count', target));
        result[way + ', ' + who] = steps;
        if (who === 'clone') runtime.disposeTarget(target);
      }
    }
    return result;
  }, observe(asset)));
  // The hat of the observer starts in the target that observes, and the one of Events in all of them: here the original and its clone.
  for (const [name, steps] of Object.entries(found)) {
    const original = name.endsWith('original'), told = original ? ['changed', 'event'] : ['changed', 'event', 'event'];
    const start = [[''], told, ['1', 'true', '[1,1]', ''], ['true'], told, ['2', 'true', '[1,1,1]', ''], ['true']];
    check('A2 ' + name, steps.map((step, i) => [1, 4, 8].includes(i) ? step.toSorted() : step), original ?
      // The data is not in the state, so it stays as it is too.
      [...start, ['2', 'true', '[1,1,1]', ''], told, ['3', 'true', '[1,1,1,1]', '']] :
      // The clone that was observed is gone. The new one starts without an observation and without data.
      [...start, ['', 'false', '', ''], [], ['', 'false', '', '']]);
  }
  check('A2 page errors', problems, []);
}

/** A3. Blocks whose provider is missing or too old tell so, and the script goes on. */
async function a3(compiler) {
  const cases = [
    // loaded, older versions, what each script tells
    [['clones'], {}, {clones: ['23', 'true', '', 'false', 'UNAVAILABLE', 'after']}],
    [['clones', 'events'], {}, {clones: ['23', 'true', '', 'false', 'UNAVAILABLE', 'after'], events: ['UNAVAILABLE', 'UNAVAILABLE', '', 'UNAVAILABLE', 'after']}],
    [['events', 'nv'], {}, {events: ['', '', '', 'UNAVAILABLE', 'after']}],
    [['events', 'nv', 'nf'], {nv: '0.10.0'}, {events: ['UNAVAILABLE', 'UNAVAILABLE', '', 'UNAVAILABLE', 'after']}],
    [['table'], {}, {table: ['30', '', '', 'UNAVAILABLE', 'after']}],
    [['table', 'nf'], {nf: '0.29.1'}, {table: ['30', '', '', 'UNAVAILABLE', 'after']}],
    [['observer'], {}, {observer: ['false', 'UNAVAILABLE', 'false', '', 'after']}],
    [['observer', 'sd'], {}, {observer: ['true', '', 'true', '0', 'after']}]
  ];
  for (const [loaded, versions, wanted] of cases) {
    const label = 'A3 ' + loaded.map(key => key + (versions[key] ? ' ' + versions[key] : '')).join(' + ');
    const {problems, ...found} = await session(loaded, compiler, (page, load) => page.evaluate(async ({project, names}) => {
      await T.load(project);
      const result = {};
      // Only a clone has a reference to itself.
      const run = name => {
        const hero = T.sprite('Hero'), clone = name === 'clones' && hero.makeClone();
        if (clone) vm.runtime.addTarget(clone);
        return T.run(name, clone || hero);
      };
      for (const name of names) result[name] = await run(name);
      await T.load(await T.saved());
      for (const name of names) result[name + ' after saving and opening'] = await run(name);
      return result;
    }, {project: missing(asset, loaded), names: Object.keys(wanted)}), versions);
    for (const [name, have] of Object.entries(found)) check(`${label}: ${name}`, have, wanted[name.split(' ')[0]]);
    check(label + ': page errors', problems, []);
  }
  // The provider comes after the extension that needs it.
  const {problems, ...late} = await session(['observer', 'table', 'events'], compiler, async (page, load) => {
    const names = ['observer', 'table', 'events'];
    await page.evaluate(project => T.load(project), missing(asset, names));
    const run = () => page.evaluate(async names => Object.fromEntries(await (async () => {
      const all = [];
      for (const name of names) all.push([name, await T.run(name, T.sprite('Hero'))]);
      return all;
    })()), names);
    const before = await run();
    for (const key of ['nf', 'sd', 'nv']) await load(key);
    await page.evaluate(project => T.load(project), missing(asset, [...names, 'nf', 'sd', 'nv']));
    return {before, after: await run()};
  });
  check('A3 providers added later: before', late.before, {observer: ['false', 'UNAVAILABLE', 'false', '', 'after'],
    table: ['30', '', '', 'UNAVAILABLE', 'after'], events: ['UNAVAILABLE', 'UNAVAILABLE', '', 'UNAVAILABLE', 'after']});
  check('A3 providers added later: after', late.after, {observer: ['true', '', 'true', '0', 'after'],
    table: ['30', '', '', 'NOT_FOUND', 'after'], events: ['', '', '', 'NOT_FOUND', 'after']});
  check('A3 providers added later: page errors', problems, []);
}

/** A4. Nothing that waited, listened or was bound before a stop, a new start or another project acts afterwards. */
async function a4(compiler) {
  const {problems, ...found} = await session(['nv', 'nf', 'sd', 'events', 'clones', 'observer'], compiler, page => page.evaluate(async project => {
    const result = {}, {runtime} = vm;
    const events = () => runtime[Symbol.for('@kubohiroya/turbowarp-events/events/v1')];
    const listeners = () => Object.fromEntries(runtime.eventNames().map(name => [String(name), runtime.listenerCount(name)]));
    const ends = {
      // Shows that the others would be seen.
      nothing: () => undefined,
      stop: () => vm.stopAll(),
      'green flag': () => vm.greenFlag(),
      'another project': () => T.load(project),
      'the same project, saved': async () => T.load(await T.saved())
    };
    for (const [name, end] of Object.entries(ends)) {
      await T.load(project);
      let hero = T.sprite('Hero');
      const open = value => { runtime.getTargetForStage().variables['v-open'].value = value; };
      open(0);
      T.taken();
      // The receivers wait for `open`. One message is at work and two wait, in both event systems and for one clone.
      await T.run('subscribe', hero);
      await T.run('observe', hero);
      const clone = hero.makeClone();
      runtime.addTarget(clone);
      const source = {}, port = events().forTarget(hero);
      const bound = port.bind(source, {symbolId: 'sold'}).ok;
      for (const message of ['send and wait', 'send', 'send', 'native send and wait', 'direct', 'direct']) {
        T.begin(message, message === 'direct' ? clone : hero);
        await T.wait(40);
      }
      await T.wait(100);
      const before = T.taken().toSorted(), waiting = runtime.threads.length > 0, accepted = port.tryEmit(source, 'external');
      const old = {handle: runtime.getTargetForStage().variables['v-handle'].value, sold: port.subscriptions({symbolId: 'sold'}).value?.length};
      await end();
      await T.wait(200);
      const threads = runtime.threads.length;
      open(1);
      await T.wait(300);
      const late = T.taken();
      const emitted = port.tryEmit(source, 'late');
      await T.wait(150);
      const afterEmit = T.taken();
      const clones = runtime.targets.filter(target => !target.isOriginal).length;
      hero = T.sprite('Hero');
      const now = events().forTarget(hero);
      const again = {
        again: (await T.run('send and wait', hero)).toSorted(), nativeAgain: (await T.run('native send and wait', hero)).toSorted()};
      const other = hero.makeClone();
      runtime.addTarget(other);
      again.directAgain = await T.run('direct', other);
      runtime.disposeTarget(other);
      result[name] = {before, waiting, clones, bound, accepted: accepted.accepted + accepted.full > 0, subscribed: old.sold, threads, late, emitted, afterEmit,
        subscriptions: now.subscriptions({symbolId: 'sold'}).value?.length, sources: now.sources({symbolId: 'sold'}).value?.length,
        observing: await T.run('observing', hero), ...again};
    }
    await T.load(project);
    // Nothing is added to the VM each time a project is opened.
    const one = listeners();
    for (let i = 0; i < 4; i++) await T.load(project);
    const five = listeners();
    result.listeners = Object.keys(five).filter(name => five[name] !== one[name]).map(name => [name, one[name] ?? 0, five[name]]);
    return result;
  }, stop(asset)));
  const {listeners, ...ends} = found;
  const {nothing, ...rest} = ends;
  // Data Observer is a source too.
  check('A4 nothing ends: what waited goes on', {threads: nothing.threads > 0, emitted: nothing.emitted.unavailable, subscriptions: nothing.subscriptions,
    sources: nothing.sources, observing: nothing.observing, late: [...new Set(nothing.late)].toSorted()}, {threads: true, emitted: 0, subscriptions: 1, sources: 2,
    observing: ['true'], late: ['direct end', 'direct start', 'function end', 'function start', 'hat end', 'hat start', 'native end', 'native sent', 'sent']});
  for (const [name, have] of Object.entries(rest)) check('A4 ' + name, have, {
    before: ['direct start', 'function start', 'hat start', 'hat start', 'native start', 'native start'], waiting: true, clones: 0, bound: true, accepted: true, subscribed: 1,
    threads: 0, late: [], emitted: {accepted: 0, full: 0, unavailable: 1}, afterEmit: [], subscriptions: 0, sources: 0,
    observing: ['false'], again: ['hat end', 'hat start', 'sent'], nativeAgain: ['native end', 'native sent', 'native start'], directAgain: ['direct start', 'direct end']
  });
  check('A4 listeners of the VM after opening four more projects', listeners, []);
  check('A4 page errors', problems, []);
}

const tests = {a1, a2, a3, a4}, chosen = process.argv.slice(2);
try {
  const names = chosen.length ? chosen : Object.keys(tests);
  for (const name of names) if (!tests[name]) throw new Error('Unknown test ' + name);
  console.log('Versions', JSON.stringify({...current, ...local}), 'site', (await (await fetch(site + 'build-info.json')).json()).siteRevision);
  for (const compiler of [true, false]) {
    console.log('--- compiler', compiler);
    await Promise.all(names.map(name => tests[name](compiler)));
  }
  console.log('bad', bad);
  process.exitCode = bad ? 1 : 0;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
  await rm(work, {recursive: true, force: true});
}
