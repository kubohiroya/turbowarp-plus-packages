// Cross-package integration for #467. Use the VM and built packages from the SB3 fixture.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {cpus, release} from 'node:os';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {setImmediate} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const root = resolve(process.env.EPIC_442_DIR ?? resolve(import.meta.dirname, '../../..'));
const editor = process.env.PLUS_EDITOR_DIR ?? resolve(root, '../turbowarp-plus-editor');
const gui = process.env.E2E_GUI_ROOT ?? resolve(editor, '.host/scratch-gui');
const pins = JSON.parse(await readFile(resolve(editor, 'site/source.json')));
assert.ok((await readFile(resolve(gui, 'package.json'), 'utf8')).includes(pins.vmRevision));
const source = createRequire(resolve(gui, 'node_modules/scratch-vm/package.json'));
const VM = source('./src/virtual-machine');
const Sprite = source('./src/sprites/sprite');
const Blocks = source('./src/engine/blocks');
const loader = process.env.LOADER_DIR ?? resolve(root, 'turbowarp-extension-loader/dist/scratch-vm');
const {installHostServices} = await import(pathToFileURL(resolve(loader, 'host-services.js')));
const load = name => import(pathToFileURL(resolve(root, name, 'lib-module/bundle-module.js')));
const values = await load('named-values-public');
const events = await load('turbowarp-events');
const clones = await load('turbowarp-clones');
const warmup = 10;
const rounds = 50;

function ok(result) {
  assert.equal(result.ok, true, result.code);
  return result.value;
}

function fixture(enabled, indexed) {
  const vm = new VM();
  const rt = vm.runtime;
  rt.setMaxListeners(24);
  vm.setCompilerOptions({enabled});
  installHostServices(vm, {indexedTargetMembership: indexed});
  function sprite(name) {
    const original = new Sprite(new Blocks(rt), rt);
    original.name = name;
    const owner = original.createClone();
    rt.addTarget(owner);
    return owner;
  }
  const owner = sprite('Cat');
  rt.setEditingTarget(owner);
  owner.extensionStorage = {kubohiroyanamedvalues: {version: 1, definitions: [
    {id: 'a', name: 'Hit', kind: 'symbol', scope: 'sprite', use: 'event'},
    {id: 'b', name: 'Edit', kind: 'symbol', scope: 'sprite', use: 'event'}
  ]}};
  const scratch = {
    vm, extensions: {unsandboxed: true},
    BlockType: source('./src/extension-support/block-type'),
    ArgumentType: source('./src/extension-support/argument-type'),
    Cast: source('./src/util/cast'),
    translate: Object.assign(message => message.default ?? message, {language: 'en'})
  };
  const extensions = [values, events, clones].map(module => {
    const extension = module.createExtension(scratch);
    const registration = vm.extensionManager._registerInternalExtension(extension);
    vm.extensionManager._loadedExtensions.set(extension.getInfo().id, registration);
    return extension;
  });
  function receiver(id, extension, hat, fields) {
    const opcode = extension.getInfo().id + '_';
    owner.createVariable(id, id, 'list', false);
    const add = (name, type, parent, next, fields, inputs = {}) => owner.blocks.createBlock({
      id: name, opcode: type, parent, next, fields, inputs, topLevel: !parent, shadow: false, x: 0, y: 0
    });
    add(id, opcode + hat, null, id + '-store', fields);
    add(id + '-store', 'data_addtolist', id, null,
      {LIST: {name: 'LIST', value: id, id, variableType: 'list'}},
      {ITEM: {name: 'ITEM', block: id + '-data', shadow: null}});
    add(id + '-data', opcode + 'eventData', id + '-store', null, {});
  }
  const [, eventsExtension, clonesExtension] = extensions;
  receiver('direct', clonesExtension, 'whenAddressed', {EVENT: {name: 'EVENT', value: 'a:Hit'}});
  receiver('ordinary', eventsExtension, 'whenReceived',
    {EVENT: {name: 'EVENT', value: 'a:Hit'}, N: {name: 'N', value: '1'}});
  rt.greenFlag();
  const service = clones.installClones(rt);
  function addClone(original, key) {
    const target = original.makeClone();
    rt.addTarget(target);
    ok(service.forTarget(target).registerKey(key));
    return target;
  }
  async function step() {
    // Flush admission, execution and asynchronous completion before the next send.
    for (let i = 0; i < 3; i++) {
      rt._step();
      await setImmediate();
    }
  }
  function dispose() {
    rt.stopAll();
    for (const extension of extensions.reverse()) extension.dispose?.();
    vm.quit();
  }
  return {rt, owner, sprite, service, addClone, step, dispose};
}

const hit = {symbolId: 'a'};
const inbox = target => target.variables.direct.value;
const ordinary = target => target.variables.ordinary.value;

async function lifecycle({rt, owner, sprite, service, addClone, step}) {
  const from = service.forTarget(owner);
  const recipient = {ownerId: owner.id};
  const send = (value, event = hit) => from.sendToKey(recipient, 'key', event, value);
  const otherOwner = sprite('Dog');
  const other = addClone(otherOwner, 'key');
  const first = addClone(owner, 'key');
  const sibling = addClone(owner, 'another');
  const ref = ok(from.getByKey(recipient, 'key'));
  assert.equal(ref, service.forTarget(first).self());
  assert.equal(ok(from.getByKey({ownerId: otherOwner.id}, 'key')), service.forTarget(other).self());
  assert.notEqual(ref, service.forTarget(other).self());
  assert.equal(ok(await send('first')), 1);
  await step();
  assert.deepEqual(inbox(first), ['first']);
  const change = value => owner.blocks.changeBlock({id: 'direct', element: 'field', name: 'EVENT', value});
  change('b:Edit');
  assert.equal(ok(await send('obsolete')), 0);
  assert.equal(ok(await send('edited', {symbolId: 'b'})), 1);
  await step();
  assert.deepEqual(inbox(first), ['first', 'edited']);
  change('a:Hit');
  await step();

  // Keep the ordinary sender alive while the targeted provider is disconnected.
  const descriptor = Object.getOwnPropertyDescriptor(rt, events.EVENTS_PORT);
  const sender = descriptor.value.forTarget(owner);
  const pending = sender.deliverTo(first, hit, 'detached');
  assert(Reflect.deleteProperty(rt, events.EVENTS_PORT));
  try {
    await pending;
    assert.equal((await sender.deliverTo(first, hit, 'cached')).code, 'UNAVAILABLE');
    assert.equal((await send('offline')).code, 'UNAVAILABLE');
    assert.equal(ok(await sender.send(hit, 'ordinary')).accepted, 3);
    await step();
    for (const target of [owner, first, sibling]) assert.deepEqual(ordinary(target), ['ordinary']);
    assert.deepEqual(inbox(first), ['first', 'edited']);
  } finally {
    Object.defineProperty(rt, events.EVENTS_PORT, descriptor);
  }
  await step();
  // Keep one receiver running and fill the 32 waiting slots without advancing the VM.
  for (let i = 0; i < 33; i++) assert.equal(ok(await send(i)), 1);
  const waiting = send('late');
  let admitted = false;
  void waiting.then(() => { admitted = true; });
  await setImmediate();
  assert.equal(admitted, false);
  rt.disposeTarget(first);
  assert.equal(ok(from.hasKey(recipient, 'key')), false);
  const replacement = addClone(owner, 'key');
  assert.equal((await waiting).code, 'STALE_REF');
  assert.equal((await from.sendTo(ref, hit, 'old')).code, 'STALE_REF');
  await step();
  assert.deepEqual(inbox(replacement), []);
  assert.equal(ok(await send('replacement')), 1);
  await step();
  assert.deepEqual(inbox(replacement), ['replacement']);
  for (const target of [owner, sibling]) {
    assert.deepEqual(inbox(target), []);
    assert.deepEqual(ordinary(target), ['ordinary']);
  }
  const last = ok(from.getByKey(recipient, 'key'));
  rt.stopAll();
  rt.greenFlag();
  const current = service.forTarget(owner);
  assert.equal(current.valid(last), false);
  assert.equal(ok(current.hasKey(recipient, 'key')), false);
  const restarted = addClone(owner, 'key');
  assert.equal((await current.sendTo(last, hit, 'invalid')).code, 'STALE_REF');
  assert.equal(ok(await current.sendToKey(recipient, 'key', hit, 'fresh')), 1);
  await step();
  assert.deepEqual(inbox(restarted), ['fresh']);
}

async function measure({rt, owner, service, addClone, step}, enabled, indexed, n) {
  const targets = Array.from({length: n}, (_, i) => addClone(owner, String(i)));
  const last = targets.at(-1);
  const from = service.forTarget(owner);
  const recipient = {ownerId: owner.id};
  const key = String(n - 1);
  const send = () => from.sendToKey(recipient, key, hit, 'value');
  const samples = [];
  for (let i = 0; i < warmup + rounds; i++) {
    const start = performance.now();
    const result = await send();
    const micros = 1000 * (performance.now() - start);
    if (i >= warmup) samples.push(micros);
    assert.equal(ok(result), 1);
    await step();
    assert.equal(inbox(last).length, i + 1);
  }

  // Count reads during one admission. Exclude VM steps and the script itself.
  const counts = {outside: 0, membership: 0, unrelated: 0, starts: 0, scripts: 0};
  const original = rt.targets;
  const engine = rt.getThreadExecutionPort();
  const getScripts = owner.blocks.getScripts;
  const getPort = rt.getThreadExecutionPort;
  let phase;
  const probe = {...engine, startScript(id, target) {
    counts.starts++;
    assert.equal(id, 'direct');
    assert.equal(target, last);
    phase = 'membership';
    try {
      const thread = engine.startScript(id, target);
      assert.equal(Boolean(thread.isCompiled), enabled);
      return thread;
    } finally {
      phase = 'outside';
    }
  }};
  rt.targets = new Proxy(original, {get(list, key, receiver) {
    if (phase && typeof key === 'string' && /^\d+$/.test(key)) {
      counts[phase]++;
      if (phase === 'outside' && list[key] !== owner && list[key] !== last) counts.unrelated++;
    }
    return Reflect.get(list, key, receiver);
  }});
  // Changing the array identity invalidates the indices. Rebuild before counting.
  assert.equal(ok(await send()), 1);
  await step();
  phase = 'outside';
  rt.getThreadExecutionPort = () => probe;
  owner.blocks.getScripts = function () {
    counts.scripts++;
    return getScripts.call(this);
  };
  try {
    assert.equal(ok(await send()), 1);
  } finally {
    rt.targets = original;
    rt.getThreadExecutionPort = getPort;
    owner.blocks.getScripts = getScripts;
  }
  assert.equal(counts.starts, 1);
  assert.equal(counts.scripts, 0);
  assert.equal(counts.membership, indexed ? 1 : n + 1);
  assert.equal(counts.unrelated, 0);
  assert(counts.outside > 0 && counts.outside <= 17, JSON.stringify(counts));
  await step();
  for (const target of [owner, ...targets]) {
    assert.deepEqual(inbox(target), target === last ? Array(warmup + rounds + 2).fill('value') : []);
    assert.deepEqual(ordinary(target), []);
  }
  const result = ok(await rt[events.EVENTS_PORT].forTarget(owner).send(hit, 'regular'));
  assert.equal(result.accepted, n + 1);
  await step();
  for (const target of [owner, ...targets]) assert.deepEqual(ordinary(target), ['regular']);
  console.log(JSON.stringify({enabled, indexed, n, ...counts, ...summary(samples)}));
}

// Use a new runtime per sample. Alternate the order to reduce systematic warm-up bias.
async function phases(enabled, n) {
  const series = [false, true].map(() => ({first: [], repeat: [], shifted: []}));
  for (let i = 0; i < warmup + rounds; i++) {
    for (const index of [i % 2, 1 - i % 2]) {
      await run(async ({rt, owner, service, addClone, step}) => {
        const targets = Array.from({length: n}, (_, j) => addClone(owner, String(j)));
        const last = targets.at(-1);
        const sender = service.forTarget(owner);
        const recipient = {ownerId: owner.id};
        const key = String(n - 1);
        const received = [];
        for (const phase of ['first', 'repeat', 'shifted']) {
          if (phase === 'shifted') {
            // The VM replaces its array. The same recipient now occupies a different slot.
            rt.disposeTarget(targets[0]);
            const replacement = addClone(owner, 'replacement');
            assert.equal(rt.targets[n - 1], last);
            assert.equal(rt.targets[n], replacement);
          }
          const start = performance.now();
          const result = await sender.sendToKey(recipient, key, hit, phase);
          const us = (performance.now() - start) * 1000;
          if (i >= warmup) series[index][phase].push(us);
          assert.equal(ok(result), 1);
          await step();
          received.push(phase);
          for (const target of rt.targets) {
            assert.deepEqual(inbox(target), target === last ? received : []);
            assert.deepEqual(ordinary(target), []);
          }
        }
      }, enabled, Boolean(index), n);
    }
  }
  for (const [index, durations] of series.entries()) {
    for (const [phase, samples] of Object.entries(durations)) {
      console.log(JSON.stringify({enabled, indexed: Boolean(index), n, phase, ...summary(samples)}));
    }
  }
}

function summary(samples) {
  assert.equal(samples.length, rounds);
  samples.sort((a, b) => a - b);
  const median = (samples[Math.floor((rounds - 1) / 2)] + samples[Math.floor(rounds / 2)]) / 2;
  const p95 = samples[Math.ceil(rounds * 0.95) - 1];
  return {medianUs: Number(median.toFixed(3)), p95Us: Number(p95.toFixed(3))};
}

async function run(test, enabled, indexed, n) {
  const host = fixture(enabled, indexed);
  try {
    await test(host, enabled, indexed, n);
  } finally {
    host.dispose();
  }
}

console.log(JSON.stringify({node: process.version, os: [process.platform, release(), process.arch],
  cpu: cpus()[0].model, vm: pins.vmRevision, rounds, warmup}));
for (const enabled of [false, true]) {
  if (process.argv.includes('--phases')) {
    for (const n of [10, 100, 250]) await phases(enabled, n);
    continue;
  }
  for (const indexed of [false, true]) {
    await run(lifecycle, enabled, indexed);
    console.log(JSON.stringify({enabled, indexed, lifecycle: 'ok'}));
    for (const n of [10, 100, 250]) await run(measure, enabled, indexed, n);
  }
}
