import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir, readdir, rm} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {defaultLockDir, hash, readJson, withLock, writeJson} from './release-io.ts';
import {createDownstreamReleasePlan, createReleasePlan, type ReleasePlan} from './release-plan.ts';
import {runCommand, type Runner} from './release-driver.ts';
import {deadline, sleepBeforeBuild, type BuildDelay, type Waiting} from './release-delay.ts';

interface Batch {
  waiting?: Waiting;
  workspace: string;
  digest: string;
  policy: string;
  roots: string[];
  repositories: string[];
  requests: string[];
  replan?: string;
}

function request(plan: ReleasePlan) {
  const {direction, reconcile, patch, keepDependencies, dependenciesOnly} = plan;
  const policy = hash({direction, reconcile, patch, keepDependencies, dependenciesOnly});
  return {policy, roots: plan.targets ?? [plan.target], repositories: plan.steps.map(s => s.repository)};
}

const journal = (workspace: string) => join(workspace, 'bump-requests.json');
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
async function readBatch(workspace: string): Promise<Batch | undefined> {
  try { return await readJson(journal(workspace)); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}

// Only admission and handoff are serialized. Independent releases can continue concurrently.
async function transaction<T>(dir: string, body: (active: string) => Promise<T>) {
  const active = join(dir, 'active-bumps');
  await mkdir(active, {recursive: true});
  return withLock(join(dir, 'bump-admission'), () => body(active));
}

async function submit(active: string, plan: ReleasePlan, workspace?: string, resuming = false) {
  const incoming = request(plan);
  const overlaps: Batch[] = [];
  const now = Date.now();
  let waiting: Batch | undefined;
  for (const file of await readdir(active)) {
    if (!file.endsWith('.json')) continue;
    const owner = await readJson(join(active, file));
    const batch = await readBatch(owner.workspace);
    assert(batch && owner.digest === batch.digest, '実行記録とbump要求が一致しません。');
    const accepting = batch.waiting && now < batch.waiting.until;
    assert(workspace !== batch.workspace || accepting, '同じworkspaceで実行中です。');
    if (workspace === batch.workspace || batch.repositories.some(repo => incoming.repositories.includes(repo))) overlaps.push(batch);
    else if (accepting && batch.policy === incoming.policy && !resuming) waiting = batch;
  }
  // Prefer the actual owner of a repository over a disjoint waiting group.
  if (!overlaps.length && waiting) overlaps.push(waiting);
  if (!overlaps.length) return;
  assert(!resuming || overlaps[0].workspace === workspace, '再開中の実行記録は別の実行に引き渡せません。先行処理の終了後に再開してください。');
  assert(overlaps.length === 1, '複数の実行にまたがる要求です。完了後に再計画してください。');
  const batch = overlaps[0];
  assert(batch.policy === incoming.policy, '方向または採番・依存更新の方針が異なるため統合できません。');
  const id = hash(plan);
  const added = !batch.requests.includes(id);
  if (added) {
    batch.roots = union(batch.roots, incoming.roots);
    batch.repositories = union(batch.repositories, incoming.repositories);
    batch.requests.push(id);
  }
  let waitUntil: number | undefined;
  if (batch.waiting && now < batch.waiting.until) {
    waitUntil = deadline(batch.waiting, batch.waiting.startedAt, now);
    batch.waiting.until = waitUntil;
  }
  if (added || waitUntil !== undefined) await writeJson(journal(batch.workspace), batch);
  return {mode: 'queued' as const, owner: batch.workspace, roots: batch.roots, request: id, waitUntil};
}

export async function enqueueBump(plan: ReleasePlan, dir = defaultLockDir) {
  assert(plan.ready, '未解決の計画は統合できません。');
  const queued = await transaction(dir, active => submit(active, plan));
  assert(queued, '重複する実行はありません。通常の計画を使用してください。');
  return queued;
}

export async function coordinateBump<T>(plan: ReleasePlan, digest: string, workspace: string, dir: string,
  execute: (yieldRequested: () => Promise<boolean>) => Promise<T>, run: Runner = runCommand,
  timing: BuildDelay = {delayMs: 0}, sleep = sleepBeforeBuild) {
  workspace = resolve(workspace);
  await mkdir(workspace, {recursive: true});
  const registration = (active: string) => join(active, hash(workspace) + '.json');
  let waiting = false;
  let replanOnly = false;
  const queued = await transaction(dir, async active => {
    const previous = await readBatch(workspace);
    assert(!previous?.replan, '再計画済みです。新しい計画を確認してください。' + previous?.replan);
    // A failed push or publication must finish under the original approval before replanning.
    const started = existsSync(join(workspace, 'state.json'));
    const submission = await submit(active, plan, workspace, started || Boolean(previous));
    if (submission) return submission;
    if (previous) {
      assert.equal(previous.digest, digest, '別の計画のworkspaceです。');
      replanOnly = !started && previous.requests.length > 1;
    }
    const batch: Batch = previous ?? {...request(plan), workspace, digest, requests: [hash(plan)]};
    // Delay a new build once. A resume must never stall a push, a release or a trust check.
    if (!previous && !started && timing.delayMs) {
      const startedAt = Date.now();
      batch.waiting = {...timing, startedAt, until: deadline(timing, startedAt, startedAt)};
    }
    waiting = Boolean(batch.waiting);
    if (!previous) await writeJson(journal(workspace), batch);
    await writeJson(registration(active), {workspace, digest});
  });
  if (queued) return queued;

  const current = async (): Promise<Batch> => {
    const batch = await readBatch(workspace);
    assert(batch && batch.digest === digest, 'bump要求の実行記録がありません。');
    return batch;
  };
  let closed = false;
  const close = async (active: string) => {
    await rm(registration(active));
    closed = true;
  };
  try {
    // Sleep outside the admission lock. Each arrival records its own deadline, so a
    // single timer can recheck at expiry without scanning the queue periodically.
    while (waiting) {
      const remaining = await transaction(dir, async () => {
        const batch = await current();
        assert(batch.waiting);
        const ms = batch.waiting.until - Date.now();
        if (ms > 0) return ms;
        delete batch.waiting;
        replanOnly = batch.requests.length > 1;
        await writeJson(journal(workspace), batch);
        return 0;
      });
      if (remaining === 0) break;
      await sleep(remaining);
    }
    const executed = replanOnly ? undefined : {result: await execute(async () => (await current()).requests.length > 1)};
    for (;;) {
      const batch = await transaction(dir, async active => {
        const saved = await current();
        if (saved.requests.length > 1) return saved;
        await close(active);
      });
      if (!batch) {
        assert(executed);
        return executed.result;
      }

      // Refresh after in-flight pushes have drained. An older preview authorizes no new work.
      const folder = join(workspace, 'replan');
      await mkdir(folder, {recursive: true});
      const file = join(folder, 'snapshot.json');
      await run([process.execPath, '--import', 'tsx', new URL('../collect.ts', import.meta.url).pathname, '--output', file]);
      const build = plan.direction === 'downstream' ? createDownstreamReleasePlan : createReleasePlan;
      const next = build(await readJson(file), batch.roots, plan);
      const output = join(folder, 'plan.json');
      const committed = await transaction(dir, async active => {
        if ((await current()).requests.length !== batch.requests.length) return false;
        await writeJson(output, {...next, supersedes: digest});
        await writeJson(journal(workspace), {...batch, replan: output});
        await close(active);
        return true;
      });
      if (committed) return {mode: 'replanned' as const, plan: output, roots: batch.roots, ready: next.ready};
    }
  } finally {
    // Keep the journal after failure. Resuming the original execution drains queued work.
    if (!closed) await transaction(dir, async active => {
      if (waiting) {
        const batch = await current();
        if (batch.waiting) {
          delete batch.waiting;
          await writeJson(journal(workspace), batch);
        }
      }
      await close(active);
    });
  }
}
