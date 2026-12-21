import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import semver from 'semver';
import { hash, readJson, writeJson, withLock } from './release-io.ts';
import { readDeployment, verifyRelease } from './extension-releases.ts';
import { runCommand, type Runner } from './release-driver.ts';
import type { PackagePlan } from './release-plan.ts';

export const repository = 'kubohiroya/turbowarp-plus-packages';
interface Deployment {
  digest: string;
  startedAt: string;
  run?: number;
  complete?: boolean;
}

export async function pagesRun(path: string, digest: string, run: Runner, timeoutSeconds = 0) {
  let record: Deployment;
  try { record = await readJson(path); assert.equal(record.digest, digest); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    record = {digest, startedAt: new Date().toISOString()};
    // Save intent before dispatch. An ambiguous response must never cause a second publication.
    await writeJson(path, record);
    await run(['gh', 'workflow', 'run', 'pages.yml', '--repo', repository, '--ref', 'main', '-f', `release_id=${digest}`]);
  }
  const deadline = Date.now() + timeoutSeconds * 1000;
  const api = async (suffix: string) => JSON.parse(await run(['gh', 'api', '--method', 'GET',
    `repos/${repository}/actions/${suffix}`]));
  while (!record.run) {
    const response = await api('workflows/pages.yml/runs?event=workflow_dispatch&per_page=100');
    const runs = response.workflow_runs.filter((r: any) => r.display_title === `Dashboard ${digest}` &&
      Date.parse(r.created_at) >= Math.floor(Date.parse(record.startedAt) / 1000) * 1000 && r.head_branch === 'main');
    if (!runs.length && Date.now() < deadline) { await wait(5000); continue; }
    assert.equal(runs.length, 1, 'Pages runを一意に特定できません。再dispatchせず記録を確認してください。');
    record.run = runs[0].id;
    assert(Number.isSafeInteger(record.run) && record.run! > 0);
    await writeJson(path, record);
  }
  for (;;) {
    const result = await api('runs/' + record.run);
    if (result.status === 'completed' && result.conclusion === 'success') return record;
    assert(result.status !== 'completed' && Date.now() < deadline,
      `Pagesは未完了または失敗です。run ${record.run} を確認して再開してください。`);
    await wait(15000);
  }
}

export function requiresDistribution(step: PackagePlan) {
  return Boolean(step.officialExtension && step.action === 'publish' && step.nextVersion && !semver.prerelease(step.nextVersion));
}

/** Serialize Pages requests across independent family releases, including parallel siblings. */
export async function confirmExtension(step: PackagePlan, workspace: string, lockDir: string, digest: string,
  timeoutSeconds = 3600, run: Runner = runCommand, get = fetch) {
  const id = hash({digest, repository: step.repository, version: step.nextVersion});
  const path = join(workspace, 'pages-' + step.repo + '.json');
  return withLock(join(lockDir, 'pages-publication'), async () => {
    // A sibling may have published this exact build while we waited for the lock.
    // A later successful deployment can also recover a stale CDN fallback on resume.
    const latest = JSON.parse(await run(['gh', 'api', '--method', 'GET',
      `repos/${repository}/actions/workflows/pages.yml/runs?branch=main&status=success&per_page=1`]));
    const previous = latest.workflow_runs[0]?.id;
    if (Number.isSafeInteger(previous)) {
      const live = await readDeployment(String(previous), get, 0);
      if (live.snapshot.versions[step.name!] === step.nextVersion &&
          live.catalog.extensions.some(item => item.package === step.name)) {
        verifyRelease(live, step.name!, step.nextVersion!);
        return previous as number;
      }
    }
    const record = await pagesRun(path, id, run, timeoutSeconds);
    const deployment = await readDeployment(String(record.run), get);
    verifyRelease(deployment, step.name!, step.nextVersion!);
    await writeJson(path, {...record, complete: true});
    return record.run!;
  }, timeoutSeconds * 1000);
}
