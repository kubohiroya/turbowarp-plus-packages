import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {coordinateBump, enqueueBump} from '../scripts/lib/bump-requests.ts';
import {parseBuildDelay} from '../scripts/lib/release-delay.ts';
import {createDownstreamReleasePlan, createReleasePlan, type ReleasePlan} from '../scripts/lib/release-plan.ts';
import {executeReleasePlan, executionDigest, PHASES, type ExecutionConfig, type ReleaseDriver} from '../scripts/lib/release-execution.ts';
import {hash, readJson, writeJson} from '../scripts/lib/release-io.ts';
import {confirmExtension} from '../scripts/lib/release-pages.ts';
import type {Runner} from '../scripts/lib/release-driver.ts';
import {extendTrustHistory} from '../scripts/lib/extension-trust.ts';
import type {EditorCatalog} from '../scripts/lib/extension-catalog.ts';

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'bump-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return {dir, locks: join(dir, 'locks'), work: join(dir, 'work')};
}

function report(released = false) {
  return {owner: 'kubohiroya', scope: '@kubohiroya', generatedAt: '2026-12-20T00:00:00Z',
    packages: ['a', 'b', 'consumer', 'independent'].map((id, index) => {
      const repo = 'turbowarp-' + id;
      const name = '@kubohiroya/' + repo;
      const version = released && id === 'a' ? '1.1.0' : '1.0.0';
      const ahead = id !== 'consumer' && !(id === 'a' && released);
      const oid = String(index + 1).repeat(40);
      return {repo, label: repo, category: 'wraps', application: true, errors: [], note: null,
        ...(id === 'a' ? {extensionCatalog: true} : {}),
        manifest: {name, version, private: false, license: null}, npm: {name, latest: version, published: true, versions: [version]},
        revision: {state: ahead ? 'unreleased' : 'released', aheadBy: ahead ? 1 : 0, head: {oid, committedDate: null},
          tag: {name: 'v' + version, oid: ahead ? 'f'.repeat(40) : oid, committedDate: null}, release: null},
        dependencies: id === 'consumer' ? ['a','b'].map(key => ({name: '@kubohiroya/turbowarp-' + key,
          kind: 'prod', range: '1.0.0', family: true, local: false, stale: false})) : []};
    })};
}
const plan = createDownstreamReleasePlan(report(), 'turbowarp-a');
const other = createDownstreamReleasePlan(report(), 'turbowarp-b');
const config: ExecutionConfig = {schemaVersion: 1, repositories: Object.fromEntries(report().packages.map(({repo}) =>
  ['kubohiroya/' + repo, {install: [['npm','ci']], verify: [['npm','test']], publish: {mode: 'tag-workflow', workflow: 'release.yml'}}]))};
const digest = executionDigest(plan, config);
const refresh: Runner = async command => {
  assert(command[3].endsWith('/collect.ts'));
  await writeJson(command.at(-1)!, report(true));
  return '';
};

function driver(log: string[], hook = async (_event: string) => {}) {
  return Object.fromEntries(['preflight', ...PHASES.slice(1)].map(phase => [phase, async ({repo}: {repo: string}) => {
    const event = repo + ':' + phase;
    log.push(event);
    await hook(event);
  }])) as unknown as ReleaseDriver;
}

test('concurrent overlapping executions drain pushes, save all roots, collect again and require new approval', async t => {
  const {dir, locks, work} = await setup(t);
  const log: string[] = [];
  const result = await coordinateBump(plan, digest, work, locks, async yieldRequested =>
    executeReleasePlan(plan, config, work, () => driver(log, async event => {
      if (event !== 'turbowarp-a:pushed') return;
      const submit = (i: number) => coordinateBump(other, executionDigest(other, config), join(dir, String(i)), locks,
        async () => assert.fail('a queued command executed'));
      const results = await Promise.all([submit(1), submit(2)]);
      assert(results.every(r => r.mode === 'queued'));
      await assert.rejects(enqueueBump({...other, patch: true}, locks), /方針/);
    }), digest, undefined, 2, {lockDir: locks, yieldRequested, confirmTrust: async () => 321}), refresh);
  assert('mode' in result && result.mode === 'replanned');
  const next: ReleasePlan = await readJson(result.plan);
  assert.deepEqual(next.targets, ['turbowarp-a','turbowarp-b']);
  assert.equal(next.steps.find(s => s.repo === 'turbowarp-a')?.action, 'none');
  assert.equal(next.steps.filter(s => s.repo === 'turbowarp-consumer').length, 1);
  assert.notEqual(executionDigest(next, config), digest);
  assert.equal((await readJson(join(work, 'bump-requests.json'))).requests.length, 2);
  assert(log.includes('turbowarp-a:complete'));
  assert(!log.includes('turbowarp-consumer:prepared'));
  await assert.rejects(coordinateBump(plan, digest, work, locks, async () => {}), /再計画済み/);
});

test('requests during preparation stop before push and survive a failed refresh', async t => {
  const {locks, work} = await setup(t);
  const log: string[] = [];
  const execute = (yieldRequested: () => Promise<boolean>) => executeReleasePlan(plan, config, work,
    () => driver(log, async event => {
      if (event === 'turbowarp-a:prepared') await enqueueBump(other, locks);
    }), digest, undefined, 1, {lockDir: locks, yieldRequested});
  await assert.rejects(coordinateBump(plan, digest, work, locks, execute, async () => { throw Error('offline'); }), /offline/);
  const retry = await coordinateBump(plan, digest, work, locks, execute, refresh);
  assert('mode' in retry && retry.mode === 'replanned');
  assert(!log.some(event => event.endsWith(':pushed')));
});

test('a late arrival during collection invalidates the first snapshot; independent work remains parallel', async t => {
  const {locks, work, dir} = await setup(t);
  let calls = 0;
  const isolated = createDownstreamReleasePlan(report(), 'turbowarp-independent');
  const third = createDownstreamReleasePlan(report(), 'turbowarp-consumer');
  const result = await coordinateBump(plan, digest, work, locks, async () => {
    const value = await coordinateBump(isolated, hash(isolated), join(dir, 'other'), locks, async () => 'parallel');
    assert.equal(value, 'parallel');
    return enqueueBump(other, locks);
  }, async command => {
    if (!calls++) await enqueueBump(third, locks);
    return refresh(command);
  });
  assert(result.mode === 'replanned');
  assert.equal(calls, 2);
  assert.deepEqual(result.roots, ['turbowarp-a','turbowarp-b','turbowarp-consumer']);
  assert.deepEqual(createReleasePlan(report(), ['turbowarp-consumer','turbowarp-b']).order,
    ['turbowarp-a','turbowarp-b','turbowarp-consumer']);
});

test('trust failure keeps the upstream published but incomplete; resume never publishes again', async t => {
  const {work, locks} = await setup(t);
  const log: string[] = [];
  let fail = true;
  const execute = () => executeReleasePlan(plan, config, work, () => driver(log), digest, undefined, 2,
    {lockDir: locks, confirmTrust: async () => { if (fail) throw Error('missing variant'); return 321; }});
  await assert.rejects(execute(), /missing variant/);
  assert.equal((await readJson(join(work, 'state.json'))).entries['turbowarp-a'].phase, 'published');
  assert(!log.includes('turbowarp-consumer:prepared'));
  fail = false;
  const state = await execute();
  assert.equal(state.entries['turbowarp-a'].trustRun, 321);
  assert.equal(log.filter(e => e === 'turbowarp-a:published').length, 1);
  assert.equal(state.entries['turbowarp-consumer'].phase, 'complete');
});

test('an interrupted Pages dispatch is recovered once, and the exact version must be listed', async t => {
  const {dir} = await setup(t);
  let calls = 0, title = '';
  const step = plan.steps[0];
  const run: Runner = async cmd => {
    if (cmd[1] === 'workflow') {
      title = 'Dashboard ' + cmd.at(-1)!.split('=')[1];
      calls++;
      throw Error('connection lost');
    }
    if (cmd.at(-1)!.includes('status=success')) return JSON.stringify({workflow_runs: []});
    return JSON.stringify(cmd.at(-1)!.includes('workflow_dispatch') ? {workflow_runs: [
      {display_title: title, head_branch: 'main', id: 75, created_at: '9999-01-01T00:00:00Z'}]} :
      {status: 'completed', conclusion: 'success'});
  };
  let version = '1.0.0';
  const get: typeof fetch = async url => {
    const catalog: EditorCatalog = {schemaVersion: 1, generatedAt: 'now', extensions: [{
      id: 'a', name: 'a', package: step.name!, repository: step.repository, dependencies: [], version, sha256: 'a'.repeat(64),
      url: 'https://cdn.jsdelivr.net/npm/' + step.name + '@' + version + '/dist/a.js'}]};
    const history = extendTrustHistory(catalog, '75', [], []);
    const snapshot = {run: '75', versions: {[step.name!]: version}, catalogDigest: hash(catalog), historyDigest: hash(history)};
    return Response.json(String(url).includes('releases-v1') ? snapshot : String(url).includes('trust-v1') ? history : catalog);
  };
  const check = () => confirmExtension(step, dir, dir, digest, 0, run, get);
  await assert.rejects(check(), /connection lost/);
  await assert.rejects(check(), /安定版/);
  version = step.nextVersion!;
  assert.equal(await check(), 75);
  assert.equal(calls, 1);
  const reused = await confirmExtension(step, dir, dir, digest, 0, async cmd => {
    assert(cmd.at(-1)!.includes('status=success'));
    return JSON.stringify({workflow_runs: [{id: 75}]});
  }, get);
  assert.equal(reused, 75);
});

test('delay units and timer limits are validated before admission', () => {
  assert.deepEqual(parseBuildDelay(), {delayMs: 0});
  assert.deepEqual(parseBuildDelay('0s'), {delayMs: 0});
  assert.deepEqual(parseBuildDelay('30', '3m'), {delayMs: 30000, maxDelayMs: 180000});
  assert.deepEqual(parseBuildDelay('50ms', '1h'), {delayMs: 50, maxDelayMs: 3600000});
  for (const bad of ['-1', '1.5s', '2m30s', '', '2147483648ms', '1d']) {
    assert.throws(() => parseBuildDelay(bad), /--delay/);
  }
  assert.throws(() => parseBuildDelay('2m', '119s'), /--max-delay/);
});

test('one initial delay, no wait on resume or zero, and a duplicate resets the timer up to the cap', async t => {
  const {dir, work, locks} = await setup(t);
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const runs: number[] = [];
  const execute = async () => { runs.push(now); return 'done'; };
  const waits: number[] = [];
  const timing = parseBuildDelay('30s', '60s');
  const result = await coordinateBump(plan, digest, work, locks, execute, refresh, timing, async ms => {
    const wake = now + ms;
    waits.push(ms);
    if (waits.length <= 2) {
      now = waits.length * 20000;
      const duplicate = await coordinateBump(plan, digest, work, locks, execute);
      assert(typeof duplicate !== 'string' && duplicate.mode === 'queued');
      assert.equal(duplicate.waitUntil, Math.min(60000, now + 30000));
    }
    now = wake;
  });
  assert.equal(result, 'done');
  assert.deepEqual(waits, [30000, 20000, 10000]);
  assert.deepEqual(runs, [60000]);
  const noWait = async () => assert.fail('unexpected delay');
  await coordinateBump(plan, digest, work, locks, execute, refresh, timing, noWait);
  await coordinateBump(plan, digest, join(dir, 'zero'), locks, execute, refresh, parseBuildDelay('0'), noWait);
  assert.deepEqual(runs, [60000, 60000, 60000]);
});

test('waiting joins distinct roots, including disjoint steps, before any build and refreshes once', async t => {
  const {dir, work, locks} = await setup(t);
  const file = join(dir, 'plan.json');
  await writeJson(file, plan);
  const status = () => {
    const out = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/release-status.ts',
      '--workspace', work, '--plan', file], {encoding: 'utf8'});
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  let now = 0, refreshes = 0;
  t.mock.method(Date, 'now', () => now);
  const isolated = createDownstreamReleasePlan(report(), 'turbowarp-independent');
  const never = async () => assert.fail('old plan started');
  const result = await coordinateBump(plan, digest, work, locks, never, async command => {
    refreshes++;
    return refresh(command);
  }, parseBuildDelay('30s', '180s'), async ms => {
    const wake = now + ms;
    if (now === 0) {
      now = 20000;
      const next = await coordinateBump(other, executionDigest(other, config), work, locks, never);
      assert(next.mode === 'queued');
      assert.equal(next.waitUntil, 50000);
    } else if (now === 30000) {
      now = 40000;
      const added = await coordinateBump(isolated, hash(isolated), join(dir, 'other'), locks, never);
      assert(added.mode === 'queued');
      assert.equal(added.waitUntil, 70000);
      const pending = status();
      assert.equal(pending.status, 'waiting');
      assert.equal(pending.requests.waiting.until, 70000);
      now = 45000;
      await assert.rejects(enqueueBump({...plan, patch: true}, locks), /方針/);
    }
    now = wake;
  });
  assert.equal(now, 70000);
  assert.equal(status().status, 'replanned');
  assert.equal(refreshes, 1);
  assert(result.mode === 'replanned');
  const next = await readJson(result.plan);
  assert.deepEqual(next.targets, ['turbowarp-a','turbowarp-b','turbowarp-independent']);
  assert.equal(next.supersedes, digest);
});

test('interrupted wait releases admission and preserves requests for immediate replan on resume', async t => {
  const {work, locks} = await setup(t);
  const never = async () => assert.fail('old plan started');
  const timing = parseBuildDelay('30s');
  await assert.rejects(coordinateBump(plan, digest, work, locks, never, refresh, timing, async () => {
    await enqueueBump(other, locks);
    throw Error('cancelled');
  }), /cancelled/);
  assert.equal((await readJson(join(work, 'bump-requests.json'))).waiting, undefined);
  await assert.rejects(enqueueBump(plan, locks), /重複する実行はありません/);
  await assert.rejects(coordinateBump(other, hash(other), work, locks, never), /別の計画/);
  const result = await coordinateBump(plan, digest, work, locks, never, refresh, timing, never);
  assert(result.mode === 'replanned');
  assert.deepEqual(result.roots, ['turbowarp-a','turbowarp-b']);
});

test('a queued retry completes a failed trust check without delay before replanning', async t => {
  const {work, locks} = await setup(t);
  const log: string[] = [];
  let checks = 0;
  const execute = (yieldRequested: () => Promise<boolean>) => executeReleasePlan(plan, config, work,
    () => driver(log), digest, undefined, 1, {lockDir: locks, yieldRequested, confirmTrust: async () => {
      if (++checks === 1) {
        await enqueueBump(other, locks);
        throw Error('missing variant');
      }
      return 321;
    }});
  await assert.rejects(coordinateBump(plan, digest, work, locks, execute, refresh), /missing variant/);
  const result = await coordinateBump(plan, digest, work, locks, execute, refresh, parseBuildDelay('30s'),
    async () => assert.fail('delayed trust check'));
  assert('mode' in result && result.mode === 'replanned');
  assert.equal(checks, 2);
  assert.equal(log.filter(e => e === 'turbowarp-a:published').length, 1);
});
