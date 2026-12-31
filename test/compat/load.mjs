// Cross-package admission test for #467. Run alone, outside a test-runner process.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {cpus, release} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate} from 'node:timers/promises';

const root = resolve(process.env.EPIC_442_DIR ?? resolve(import.meta.dirname, '../../..'));
function extension(name) {
  return resolve(root, 'turbowarp-' + name);
}
function revision(name) {
  const git = (...args) => execFileSync('git', args, {cwd: extension(name), encoding: 'utf8'}).trim();
  return git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--', 'lib-module') ? '+dirty' : '');
}
const load = name => import(pathToFileURL(resolve(extension(name), 'lib-module/bundle-module.js')));
const {installEvents} = await load('events');
const {installClones} = await load('clones');
const sizes = [10, 100, 1000];
const rounds = 100, warmup = 20;
const event = {symbolId: 'hit'};
const receiverIds = ['first', 'after-edit'];
const R = receiverIds.length;
const symbols = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const unwrap = result => {
  if (!result.ok) throw Error(result.code);
  return result.value;
};

// Count collection visits before filtering, including entries that would never be started.
// Instrument only the observation pass in this standalone process, never the timing loop.
async function visits(action) {
  let count = 0;
  const restore = [];
  try {
    for (const type of [Map, Set]) {
      const iterator = Object.getPrototypeOf(new type().values());
      const {next} = iterator;
      const {forEach} = type.prototype;
      restore.push(() => { iterator.next = next; type.prototype.forEach = forEach; });
      iterator.next = function () {
        const item = next.call(this);
        if (!item.done) count++;
        return item;
      };
      type.prototype.forEach = function (fn, self) {
        return forEach.call(this, (...args) => { count++; fn.apply(self, args); });
      };
    }
    await action();
    return count;
  } finally {
    for (const reset of restore) reset();
  }
}

function fixture(n, m, counts) {
  const sprite = {name: 'Cast'};
  const owner = {id: 'owner', sprite, isOriginal: true};
  const address = {ownerId: owner.id};
  // Independent block lists let us vary the number of registrations separately from N.
  const scripts = Array.from({length: n}, () => []);
  const last = scripts.at(-1);
  last.push('first', 'before-edit');
  // Reserve one normal receiver. Split other direct hats across wrong targets and symbols.
  for (let i = 1; i < m; i++) {
    if (i % 2) scripts[i % (n - 1)].push('peer' + i);
    else last.push('other' + i);
  }
  const targets = scripts.map((ids, index) => ({
    sprite, id: 'clone' + index, isOriginal: false,
    blocks: {
      getScripts() {
        if (counts) counts.scriptLists++;
        return ids;
      },
      getBlock(id) {
        if (counts) counts.blocks++;
        const value = id.startsWith('other') ? 'miss' : 'hit';
        return {opcode: 'whenAddressed', fields: {EVENT: {value}}};
      }
    }
  }));
  const destination = targets.at(-1);
  const all = [owner, ...targets];
  const threads = [];
  let broadcasts = 0;
  const engine = {startScript(id, target) {
    if (counts) counts.starts++;
    const thread = {id, target};
    threads.push(thread);
    return thread;
  }};
  const host = Object.assign(new EventEmitter(), {
    threads, getThreadExecutionPort: () => engine,
    targets: !counts ? all : new Proxy(all, {
      get(list, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          counts.targetReads++;
          if (list[key] !== owner && list[key] !== destination) counts.peerReads++;
        }
        return Reflect.get(list, key, receiver);
      }
    }),
    [symbols]: {resolveFor(value, {use}) {
      if (counts) counts.resolutions++;
      return {ok: true, value: {kind: 'symbol', use, id: value.$symbol ?? value}};
    }}
  });
  const step = () => { host.emit('AFTER_EXECUTE'); host.emit('BEFORE_EXECUTE'); };
  let events, clones, sender, accepted;
  return {
    init() {
      events = installEvents(host);
      unwrap(events.forTarget(owner).receive(event, 'normal', () => { broadcasts++; }));
      clones = installClones(host, {projectOpcode: id => id});
      for (const target of targets) unwrap(clones.forTarget(target).registerKey(target.id));
      sender = clones.forTarget(owner);
      step();
    },
    update() {
      last[1] = 'after-edit';
      unwrap(clones.forTarget(destination).registerKey('seat'));
      host.emit('PROJECT_CHANGED');
      step();
    },
    idle: step,
    async send() {
      accepted = unwrap(await sender.sendToKey(address, 'seat', event, 'ticket'));
      if (counts) counts.accepted = accepted;
    },
    inspect() {
      const port = events.forTarget(owner);
      const receivers = [...unwrap(port.receivers(event)), ...unwrap(port.receivers({symbolId: 'miss'}))];
      assert.equal(receivers.length, m + R);
      assert.equal(unwrap(sender.hasKey(address, destination.id)), false);
    },
    verify() {
      assert.equal(accepted, R);
      assert.equal(broadcasts, 0);
      assert.deepEqual(threads.map(t => t.id), receiverIds);
      for (const thread of threads) {
        assert.equal(thread.target, destination);
        assert.equal(events.contextFor(thread).data, 'ticket');
      }
    },
    finish() {
      threads.length = 0;
      step();
      return setImmediate();
    },
    dispose() {
      clones.dispose();
      events.dispose();
    }
  };
}

const phases = ['init', 'update', 'idle', 'send'];
function stats(values) {
  values.sort((a, b) => a - b);
  const us = t => Number((t * 1000).toFixed(3));
  const middle = Math.floor(values.length / 2);
  return {
    medianUs: us((values[middle] + values[values.length - middle - 1]) / 2),
    p95Us: us(values[Math.ceil(values.length * 0.95) - 1])
  };
}

async function measure(n, m) {
  const samples = Object.fromEntries(phases.map(phase => [phase, []]));
  for (let i = -warmup; i < rounds; i++) {
    const vm = fixture(n, m);
    for (const phase of ['init', 'update']) {
      const start = performance.now();
      vm[phase]();
      if (i >= 0) samples[phase].push(performance.now() - start);
    }
    vm.dispose();
  }
  // Reuse one populated VM and drain each run outside the measured interval.
  const vm = fixture(n, m);
  vm.init();
  vm.update();
  for (let i = -warmup; i < rounds; i++) {
    const start = performance.now();
    vm.idle();
    const ready = performance.now();
    await vm.send();
    if (i >= 0) {
      samples.send.push(performance.now() - ready);
      samples.idle.push(ready - start);
    }
    vm.verify();
    await vm.finish();
  }
  vm.dispose();
  return Object.fromEntries(phases.map(phase => [phase, stats(samples[phase])]));
}

async function observe(n, m, report) {
  const counts = {};
  const vm = fixture(n, m, counts);
  for (const phase of phases) {
    if (phase === 'idle') {
      await vm.send();
      vm.verify();
      await vm.finish();
    }
    Object.assign(counts, {
      targetReads: 0, peerReads: 0, resolutions: 0, scriptLists: 0, blocks: 0, starts: 0, accepted: 0
    });
    const enumerated = await visits(phase === 'idle' ? () => {
      for (let i = 0; i < rounds; i++) vm.idle();
    } : vm[phase]);
    Object.assign(report[phase], counts, {enumerated});
    assert.equal(counts.starts, phase === 'send' ? R : 0);
  }
  vm.verify();
  // Positive control: inspecting all receivers must be visible to the same probe.
  assert.ok(await visits(vm.inspect) >= m + R);
  await vm.finish();
  vm.dispose();
  const {send, idle} = report;
  assert.equal(send.enumerated, R);
  assert.equal(send.peerReads + send.scriptLists + send.blocks, 0);
  assert.equal(idle.enumerated + idle.targetReads + idle.scriptLists + idle.blocks + idle.resolutions, 0);
}

console.log(JSON.stringify({
  node: process.version, os: [process.platform, release(), process.arch], cpu: cpus()[0].model,
  events: revision('events'), clones: revision('clones'), rounds, warmup, R
}));
const reports = [];
for (const n of sizes) {
  for (const m of sizes) reports.push({n, m, ...await measure(n, m)});
}
for (const report of reports) {
  await observe(report.n, report.m, report);
  assert.equal(report.send.targetReads, reports[0].send.targetReads);
  assert.equal(report.send.resolutions, reports[0].send.resolutions);
  console.log(JSON.stringify(report));
}
