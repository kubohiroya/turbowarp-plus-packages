import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { executeReleasePlan, executionDigest, PHASES, runByDependencies } from '../scripts/lib/release-execution.ts';
import type { ExecutionConfig, ExecutionEntry, ReleaseDriver } from '../scripts/lib/release-execution.ts';
import type { ReleasePlan, PackagePlan } from '../scripts/lib/release-plan.ts';
import { releaseVersionsMatch } from '../scripts/lib/release-version.ts';

export function fixture(): { plan: ReleasePlan; config: ExecutionConfig } {
  const steps: PackagePlan[] = ['upstream', 'downstream'].map((repo, index) => ({
    repo, repository: `family/${repo}`, name: `@family/${repo}`, headSha: String(index + 1).repeat(40),
    currentVersion: '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.1.0', versionChange: 'minor',
    sourceChanges: 'ahead', action: 'publish', reasons: ['commits-ahead'], issues: [],
    dependencyUpdates: index ? [{ field: 'dependencies', name: '@family/upstream', upstreamRepo: 'upstream', from: '^1.0.0', to: '^1.1.0', targetVersion: '1.1.0', source: 'planned' }] : [],
  }));
  const plan: ReleasePlan = {
    schemaVersion: 1, mode: 'plan', target: 'downstream', ready: true, applyReady: true,
    snapshot: { generatedAt: '2026-10-26T00:00:00Z', sha256: 'a'.repeat(64) },
    order: steps.map(step => step.repo), steps,
    publishTargets: steps.map(step => ({ repository: step.repository, name: step.name!, version: '1.1.0', tag: 'v1.1.0', headSha: step.headSha! })),
  };
  const config: ExecutionConfig = { schemaVersion: 1, repositories: Object.fromEntries(steps.map(step => [step.repository, {
    install: [['npm', 'ci']], verify: [['npm', 'run', 'check']], publish: { mode: 'cli', provenance: false },
  }])) };
  return { plan, config };
}

function fakeDriver(events: string[], fail?: string): ReleaseDriver {
  const record = (phase: string) => async (step: PackagePlan, _profile: unknown, entry: ExecutionEntry) => {
    events.push(`${step.repo}:${phase}`);
    if (`${step.repo}:${phase}` === fail) throw new Error('injected failure');
    if (phase === 'prepared') entry.commit = 'a'.repeat(40);
  };
  return Object.fromEntries(['preflight', ...PHASES.slice(1)].map(phase => [phase, record(phase)])) as unknown as ReleaseDriver;
}

test('upstream verification gates every downstream mutation; a failed publication resumes without preparing twice', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-state-'));
  try {
    const { plan, config } = fixture();
    const digest = executionDigest(plan, config);
    const events: string[] = [];
    await assert.rejects(executeReleasePlan(plan, config, root, () => fakeDriver(events, 'upstream:published'), digest), /injected/u);
    assert(!events.includes('downstream:prepared'));
    const saved = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    assert.equal(saved.entries.upstream.phase, 'released');
    assert.equal(saved.entries.upstream.error, 'injected failure');
    assert(!(await readdir(root)).includes('.execution-lock'));
    events.length = 0;
    const result = await executeReleasePlan(plan, config, root, () => fakeDriver(events), digest);
    assert(!events.includes('upstream:prepared'));
    assert(events.indexOf('upstream:complete') < events.indexOf('downstream:prepared'));
    assert.equal(result.entries.downstream.phase, 'complete');
    events.length = 0;
    await executeReleasePlan(plan, config, root, () => fakeDriver(events), digest);
    assert.deepEqual(events, ['upstream:preflight', 'downstream:preflight', 'upstream:complete', 'downstream:complete']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('all target preflights finish before the first prepare', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-preflight-'));
  try {
    const { plan, config } = fixture(); const events: string[] = [];
    await assert.rejects(executeReleasePlan(plan, config, root, () => fakeDriver(events, 'downstream:preflight'), executionDigest(plan, config)));
    assert.deepEqual(events, ['upstream:preflight', 'downstream:preflight']);
    const saved = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    assert.equal(saved.entries.downstream.error, 'injected failure');
  } finally { await rm(root, { recursive: true, force: true }); }
});

function splitDriver(events: string[], fail: string[] = [], timing?: { inFlight: number; max: number }): ReleaseDriver {
  const driver = fakeDriver(events) as unknown as Record<string, unknown>;
  const record = (phase: string) => async (step: PackagePlan) => {
    if (timing) { timing.inFlight++; timing.max = Math.max(timing.max, timing.inFlight); }
    await new Promise(done => setTimeout(done, 5));
    if (timing) timing.inFlight--;
    events.push(`${step.repo}:${phase}`);
    if (fail.includes(`${step.repo}:${phase}`)) throw new Error(`${step.repo}: injected ${phase} failure`);
  };
  driver.check = record('check');
  driver.checkout = record('checkout');
  driver.preflight = async () => { throw new Error('preflight must not run when check and checkout exist'); };
  return driver as unknown as ReleaseDriver;
}

function manyTargets(count: number) {
  const { plan, config } = fixture();
  const [template] = plan.steps;
  const steps = Array.from({ length: count }, (_, index) => ({ ...template, repo: `t${index}`, repository: `family/t${index}`,
    name: `@family/t${index}`, headSha: String(index % 10).repeat(40), dependencyUpdates: [] }));
  return {
    plan: { ...plan, steps, order: steps.map(step => step.repo),
      publishTargets: steps.map(step => ({ repository: step.repository, name: step.name, version: '1.1.0', tag: 'v1.1.0', headSha: step.headSha })) },
    config: { ...config, repositories: Object.fromEntries(steps.map(step => [step.repository, config.repositories['family/upstream']])) },
  };
}

test('every remote check runs, in parallel, before the first checkout is cloned', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-check-'));
  try {
    const { plan, config } = manyTargets(12);
    const events: string[] = []; const timing = { inFlight: 0, max: 0 };
    await executeReleasePlan(plan, config, root, () => splitDriver(events, [], timing), executionDigest(plan, config), undefined, 2);
    const lastCheck = events.map(e => e.endsWith(':check')).lastIndexOf(true);
    const firstCheckout = events.findIndex(e => e.endsWith(':checkout'));
    assert.equal(events.filter(e => e.endsWith(':check')).length, 12);
    assert(lastCheck < firstCheckout, 'no checkout before every check finished');
    assert(timing.max > 2, 'checks run more widely than the step concurrency');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('every failed check is reported at once and no checkout is cloned', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-check-fail-'));
  try {
    const { plan, config } = manyTargets(6);
    const events: string[] = [];
    await assert.rejects(executeReleasePlan(plan, config, root, () => splitDriver(events, ['t1:check', 't4:check']), executionDigest(plan, config)),
      (error: Error) => /2件の対象/u.test(error.message) && /t1: injected/u.test(error.message) && /t4: injected/u.test(error.message));
    assert.equal(events.filter(e => e.endsWith(':check')).length, 6, 'the other checks still ran');
    assert(!events.some(e => e.endsWith(':checkout')));
    const saved = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    assert.match(saved.entries.t1.error, /injected check/u);
    assert.match(saved.entries.t4.error, /injected check/u);
    assert.equal(saved.entries.t0.error, undefined);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a failed checkout stops further clones before any prepare', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-checkout-fail-'));
  try {
    const { plan, config } = manyTargets(6);
    const events: string[] = [];
    await assert.rejects(executeReleasePlan(plan, config, root, () => splitDriver(events, ['t0:checkout']), executionDigest(plan, config), undefined, 1),
      /t0: injected checkout/u);
    assert.deepEqual(events.filter(e => e.endsWith(':checkout')), ['t0:checkout']);
    assert(!events.some(e => e.endsWith(':prepared')));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('unconfirmed inputs, incomplete profiles and reversed dependency order never execute', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-input-'));
  try {
    const { plan, config } = fixture(); let created = false;
    await assert.rejects(executeReleasePlan(plan, config, root, () => { created = true; return fakeDriver([]); }, 'incorrect'), /digest/u);
    assert.equal(created, false);
    assert.deepEqual(await readdir(root), []);
    const changed = structuredClone(config); changed.repositories['family/upstream'].verify = [];
    assert.throws(() => executionDigest(plan, changed), /実行設定/u);
    const reversed = structuredClone(plan); reversed.steps.reverse(); reversed.order.reverse();
    assert.throws(() => executionDigest(reversed, config), /DFS/u);
    const tampered = structuredClone(plan); tampered.steps[0].repository = 'family/../oops';
    assert.throws(() => executionDigest(tampered, config), /不正/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('review decisions are scoped to repositories and bound into the confirmed digest', () => {
  const { plan, config } = fixture();
  plan.steps[0].issues.push({ severity: 'warning', code: 'peer', message: 'review', requiresReview: true });
  assert.throws(() => executionDigest(plan, config), /レビュー/u);
  config.reviewedRepositories = ['family/upstream'];
  const first = executionDigest(plan, config);
  config.repositories['family/upstream'].verify.push(['npm', 'run', 'test:browser']);
  assert.notEqual(executionDigest(plan, config), first);
});

test('a changed config cannot reuse an old journal and concurrent runs do not steal locks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-resume-'));
  try {
    const { plan, config } = fixture();
    await executeReleasePlan(plan, config, root, () => fakeDriver([]), executionDigest(plan, config));
    config.repositories['family/upstream'].verify.push(['npm', 'test']);
    await assert.rejects(executeReleasePlan(plan, config, root, () => fakeDriver([]), executionDigest(plan, config)), /再開記録/u);
    await import('node:fs/promises').then(fs => fs.mkdir(join(root, '.execution-lock')));
    await assert.rejects(executeReleasePlan(plan, config, root, () => fakeDriver([]), executionDigest(plan, config)), /進行中/u);
    assert((await readdir(root)).includes('.execution-lock'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('release tag comparison preserves RC identifiers and rejects arbitrary tag fragments', () => {
  assert.equal(releaseVersionsMatch('4.0.0-rc.58', 'v4.0.0-rc.58'), true);
  assert.equal(releaseVersionsMatch('4.0.0-rc.58', 'v4.0.0'), false);
  assert.equal(releaseVersionsMatch('0.17.0', 'v0.8.0'), false);
  assert.equal(releaseVersionsMatch('1.0.0', 'build-1.0.0-preview'), null);
});

test('release CLI dry-run prints approved actions and performs no writes or external commands', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-cli-'));
  try {
    const { plan, config } = fixture();
    const planFile = join(root, 'plan.json'), configFile = join(root, 'config.json'), workspace = join(root, 'execution');
    for (const profile of Object.values(config.repositories)) profile.publish = { mode: 'tag-workflow', workflow: 'release.yml' };
    config.trustedPublisherOnly = true;
    await writeFile(planFile, JSON.stringify(plan)); await writeFile(configFile, JSON.stringify(config));
    const args = ['--import', 'tsx', fileURLToPath(new URL('../scripts/release.ts', import.meta.url)), '--plan', planFile, '--config', configFile, '--workspace', workspace];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const preview = JSON.parse(result.stdout);
    assert.equal(preview.mode, 'dry-run'); assert.equal(preview.digest, executionDigest(plan, config));
    assert.deepEqual(preview.buildDelay, {delayMs: 0});
    const delayed = spawnSync(process.execPath, [...args, '--delay', '30s', '--max-delay', '180s'],
      {encoding: 'utf8', timeout: 10000});
    assert.equal(delayed.status, 0, delayed.stderr);
    assert.deepEqual(JSON.parse(delayed.stdout).buildDelay, {delayMs: 30000, maxDelayMs: 180000});
    assert.equal(JSON.parse(delayed.stdout).digest, preview.digest);
    const invalid = spawnSync(process.execPath, [...args, '--prepare', '--delay', '30s', '--max-delay', '1s'],
      {encoding: 'utf8', timeout: 10000});
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /--max-delay/);
    assert.deepEqual(preview.steps.map((step: { repository: string }) => step.repository), ['family/upstream', 'family/downstream']);
    assert.deepEqual((await readdir(root)).sort(), ['config.json', 'plan.json']);
    const rejected = spawnSync(process.execPath, [...args, '--execute', '--confirm', 'incorrect'], { encoding: 'utf8' });
    assert.equal(rejected.status, 1); assert.match(rejected.stderr, /digest/u);
    assert.deepEqual((await readdir(root)).sort(), ['config.json', 'plan.json']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

function diamond(): PackagePlan[] {
  // root <- left, right <- leaf ; lone has no dependency in the plan.
  const deps: Record<string, string[]> = { root: [], left: ['root'], right: ['root'], lone: [], leaf: ['left', 'right'] };
  return Object.entries(deps).map(([repo, upstream]) => ({ ...fixture().plan.steps[0], repo, repository: `family/${repo}`, name: `@family/${repo}`,
    dependencyUpdates: upstream.map(name => ({ field: 'dependencies', name: `@family/${name}`, upstreamRepo: name, from: '^1.0.0', to: '^1.1.0', targetVersion: '1.1.0', source: 'planned' })) }));
}

test('independent steps run together while every step waits for its upstream steps', async () => {
  const started: string[] = [];
  const finished = new Set<string>();
  let active = 0, peak = 0;
  const steps = diamond();
  await runByDependencies(steps, 3, async step => {
    for (const update of step.dependencyUpdates) assert(finished.has(update.upstreamRepo), `${step.repo} waits for ${update.upstreamRepo}`);
    started.push(step.repo); active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--; finished.add(step.repo);
  });
  assert.equal(finished.size, steps.length);
  assert.deepEqual(started.slice(0, 2).sort(), ['lone', 'root']);
  assert(peak <= 3 && peak >= 2);
  const serial: string[] = [];
  await runByDependencies(steps, 1, async step => { serial.push(step.repo); });
  assert.deepEqual(serial, ['root', 'left', 'right', 'lone', 'leaf']);
});

test('after a failure no new step starts, running steps finish and the first error is thrown', async () => {
  const started: string[] = [];
  let leftFinished = false;
  await assert.rejects(runByDependencies(diamond(), 3, async step => {
    started.push(step.repo);
    if (step.repo === 'right') throw new Error('right failed');
    if (step.repo === 'left') { await new Promise(resolve => setTimeout(resolve, 10)); leftFinished = true; }
  }), /right failed/u);
  assert(leftFinished);
  assert(!started.includes('leaf'));
});

test('concurrent execution keeps one consistent journal and resumes only unfinished steps', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-parallel-'));
  try {
    const { config: base } = fixture();
    const plan = { ...fixture().plan, steps: diamond() };
    plan.order = plan.steps.map(step => step.repo);
    plan.publishTargets = plan.steps.map(step => ({ repository: step.repository, name: step.name!, version: '1.1.0', tag: 'v1.1.0', headSha: step.headSha! }));
    const profile = Object.values(base.repositories)[0];
    const config: ExecutionConfig = { schemaVersion: 1, repositories: Object.fromEntries(plan.steps.map(step => [step.repository, profile])) };
    const digest = executionDigest(plan, config);
    const events: string[] = [];
    await assert.rejects(executeReleasePlan(plan, config, root, () => fakeDriver(events, 'right:merged'), digest, () => {}, 4), /injected/u);
    const saved = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'));
    assert.equal(saved.entries.right.phase, 'pushed');
    assert.equal(saved.entries.lone.phase, 'complete');
    assert.equal(saved.entries.left.phase, 'complete');
    assert.equal(saved.entries.leaf.phase, 'pending');
    events.length = 0;
    const result = await executeReleasePlan(plan, config, root, () => fakeDriver(events), digest, () => {}, 4);
    assert(Object.values(result.entries).every(entry => entry.phase === 'complete'));
    assert(!events.includes('left:prepared') && !events.includes('right:prepared'));
    assert(events.indexOf('right:complete') < events.indexOf('leaf:prepared'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a step found unnecessary stops before pushing, lets its downstream continue and stays cancelled on resume', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-cancel-'));
  try {
    const { plan, config } = fixture();
    const digest = executionDigest(plan, config);
    const events: string[] = [];
    const cancelling = (): ReleaseDriver => {
      const driver = fakeDriver(events);
      const prepared = driver.prepared;
      driver.prepared = async (step, profile, entry) => {
        await prepared(step, profile, entry);
        if (step.repo === 'upstream') entry.cancelled = 'unchanged';
      };
      return driver;
    };
    const result = await executeReleasePlan(plan, config, root, cancelling, digest);
    assert.equal(result.entries.upstream.cancelled, 'unchanged');
    assert(!events.includes('upstream:pushed'));
    assert(events.includes('downstream:complete'));
    events.length = 0;
    await executeReleasePlan(plan, config, root, () => fakeDriver(events), digest);
    assert.deepEqual(events, ['upstream:preflight', 'downstream:preflight', 'downstream:complete']);
  } finally { await rm(root, { recursive: true, force: true }); }
});
