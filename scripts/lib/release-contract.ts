import { APP_REPO, APP_NAME, appPreparation, stablePatch, unversionedCourse } from './kamishibai-release.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { parseDocument } from 'yaml';
import type { ExecutionConfig, ReleaseProfile } from './release-execution.ts';
import type { ReleasePlan } from './release-plan.ts';

export interface ContractSource { repository: string; sha: string; files: Record<string, string> }
export interface ResolvedConfig extends ExecutionConfig {
  trustedPublisherOnly: true;
  contracts: ContractSource[];
}
/** Reads a file at a commit; `list` names the files of a directory there, when the source can enumerate them. */
type ReadSource = ((repository: string, sha: string, file: string) => string) & { list?: (repository: string, sha: string, directory: string) => string[] };
export interface ContractOverrides {
  repositories: Record<string, Partial<ReleaseProfile>>;
  reviewedRepositories?: string[];
  workflowTimeoutSeconds?: number;
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
/** Prove event exclusion only for a small conjunction grammar, never by substring matching. */
function constrainedEvents(condition: unknown): Set<string> | undefined {
  if (condition === false) return new Set();
  if (typeof condition !== 'string') return undefined;
  let expression = condition.trim();
  if (expression.startsWith('${{') && expression.endsWith('}}')) expression = expression.slice(3, -2).trim();
  let events: Set<string> | undefined;
  for (const clause of expression.split('&&')) {
    const match = /^github\.(event_name|ref)\s*==\s*(['"])([A-Za-z0-9_./:-]+)\2$/u.exec(clause.trim());
    if (!match) return undefined;
    if (match[1] === 'event_name') {
      events = events === undefined ? new Set([match[3]]) : new Set([...events].filter(event => event === match[3]));
    }
  }
  return events;
}
/** A step that creates the release tag on GitHub, by `git push` or through the refs API. */
const CREATES_TAG = /\bgit push origin ["']?refs\/tags\/|\bgh api\b[^\n]*\/git\/refs\b[^\n]*refs\/tags\//u;
const createsTag = (name: string, jobs: Record<string, any>, seen = new Set<string>()): boolean => {
  const job = jobs[name];
  if (!job || seen.has(name)) return false;
  seen.add(name);
  return (Array.isArray(job.steps) && job.steps.some((step: any) => typeof step.run === 'string' && CREATES_TAG.test(step.run))) ||
    [job.needs ?? []].flat().some((needed: string) => createsTag(needed, jobs, seen));
};
const object = (value: unknown): Record<string, any> => {
  assert(value && typeof value === 'object' && !Array.isArray(value), 'リリース契約にobjectが必要です。');
  return value as Record<string, any>;
};

/** Read immutable Git objects; do not fetch, checkout, or use dirty working files. */
export function localContractReader(directory: string): ReadSource {
  const checkout = (repository: string, sha: string) => {
    const name = repository.split('/')[1];
    assert(/^[A-Za-z0-9_.-]+$/u.test(name) && !['.', '..'].includes(name));
    assert(/^[a-f0-9]{40}$/u.test(sha));
    return join(resolve(directory), name);
  };
  const read: ReadSource = (repository, sha, file) => {
    const cwd = checkout(repository, sha);
    try {
      execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      throw new Error(`入力SHA ${sha}をローカルで読めません。GitHub側の不足とは判定しません。fetchまたは再計画が必要です。`);
    }
    try {
      return execFileSync('git', ['show', `${sha}:${file}`], {
        cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
      });
    } catch {
      throw new Error(`入力SHA ${sha}に${file}がありません。GitHub最新版の状態は未判定です。最新データから再計画してください。`);
    }
  };
  read.list = (repository, sha, dir) => {
    const cwd = checkout(repository, sha);
    let output: string;
    try {
      output = execFileSync('git', ['ls-tree', '--name-only', `${sha}:${dir}`], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch { return []; }
    return output.split('\n').filter(Boolean).map(name => `${dir}/${name}`);
  };
  return read;
}

/** The release branch the executor pushes (`codex/release/<repo>-<version>-<digest>`), as a push filter sees it. */
const RELEASE_BRANCH = 'codex/release/repo-1.0.0-00000000';
/** GitHub's branch filter glob: `**` crosses `/`, `*` does not. Negated patterns are not evaluated here. */
const globMatches = (pattern: string, ref: string) => new RegExp('^' + pattern.split(/(\*\*|\*|\?)/u).map(part =>
  part === '**' ? '.*' : part === '*' ? '[^/]*' : part === '?' ? '[^/]' : part.replace(/[.+^${}()|[\]\\]/gu, '\\$&')).join('') + '$', 'u').test(ref);
/**
 * Whether a workflow can run on the release PR's head commit: any `pull_request`/`pull_request_target` trigger, or a
 * push trigger whose branch filter admits the release branch. Path filters, job conditions and negated patterns are
 * not evaluated; those count as running, so an unsure case keeps waiting for checks as before.
 */
export function workflowRunsOnReleasePullRequest(text: string): boolean {
  const doc = parseDocument(text, { uniqueKeys: false });
  if (doc.errors.length) return true;
  const workflow = doc.toJS();
  const on: unknown = workflow?.on;
  const names = typeof on === 'string' ? [on] : Array.isArray(on) ? on : on && typeof on === 'object' ? Object.keys(on) : [];
  if (!names.length) return true;
  if (names.some(name => name === 'pull_request' || name === 'pull_request_target')) return true;
  if (!names.includes('push')) return false;
  const push = on && typeof on === 'object' && !Array.isArray(on) ? (on as Record<string, any>).push : null;
  if (!push || typeof push !== 'object') return true;
  if (Array.isArray(push['branches-ignore'])) return !push['branches-ignore'].some((pattern: unknown) => typeof pattern === 'string' && globMatches(pattern, RELEASE_BRANCH));
  if (Array.isArray(push.branches)) {
    if (push.branches.some((pattern: unknown) => typeof pattern !== 'string' || pattern.startsWith('!'))) return true;
    return push.branches.some((pattern: string) => globMatches(pattern, RELEASE_BRANCH));
  }
  // A push filtered by tags alone never runs on a branch push.
  return !Array.isArray(push.tags) && !Array.isArray(push['tags-ignore']);
}

/** Lines for the dry-run that name each repository whose release PR is verified by the executor alone. */
export function pullRequestCheckNotices(config: ExecutionConfig): string[] {
  return Object.entries(config.repositories).filter(([, profile]) => profile.pullRequestChecks === 'none').map(([repository]) =>
    `${repository}: PR CIがありません。executorの install/prepare/verify を PR の検証として扱い、baseが入力SHAのままであることを確かめてmergeします。`);
}

/** Infer existing scripts and generic OIDC jobs; extra repository declarations are optional. */
export function profileFromContract(manifestText: string, workflowText: string, exception: Partial<ReleaseProfile> = {}, unpublished = false): ReleaseProfile {
  const manifest = object(JSON.parse(manifestText));
  const contract = manifest.turbowarpRelease === undefined ? {} : object(manifest.turbowarpRelease);
  if (manifest.turbowarpRelease !== undefined) assert.equal(contract.schemaVersion, 1, 'turbowarpRelease.schemaVersionは1が必要です。');
  const scripts = manifest.scripts ?? {};
  const has = (name: string) => typeof scripts[name] === 'string' && scripts[name].trim();
  const manager = /^(npm|pnpm)@(\d+\.\d+\.\d+)(?:\+.*)?$/u.exec(manifest.packageManager ?? '');
  // Existing npm workflows do not need a new packageManager declaration.
  assert(manager || /\bnpm ci\b/u.test(workflowText) || exception.install?.length, '既存のinstall手順を特定できません。install例外を指定してください。');
  const command = manager?.[1] === 'pnpm' ? ['corepack', 'pnpm'] : ['npx', '--yes', `npm@${manager?.[2] ?? '11.21.0'}`];
  const prepareName = ['release:prepare', 'prepare:release'].find(has);
  const verifyName = ['release:verify', 'verify:release', 'verify:full', 'check', 'verify'].find(has);
  const verify = verifyName ? [command.concat('run', verifyName)] : ['typecheck', 'lint', 'test', 'build'].filter(has).map(name => command.concat('run', name));
  assert(verify.length || exception.verify?.length, '既存の検証手順を特定できません。verify例外を指定してください。');
  const commands = {
    install: manager?.[1] === 'pnpm'
      ? [command.concat('install', '--lockfile-only'), command.concat('install', '--frozen-lockfile')]
      // npm runs the package's own prepare script even for a lockfile-only install, before any dependency is in
      // place, so a prepare that builds would fail there or use whatever tool is on PATH. npm ci runs it later.
      : [command.concat('install', '--package-lock-only', '--ignore-scripts'), command.concat('ci')],
    // Sample SB3s embed the built extension, and the family's checks reject stale samples (samples:check).
    prepare: prepareName ? [command.concat('run', prepareName)] : ['docs', 'build', 'samples:build'].filter(has).map(name => command.concat('run', name)),
    verify, artifacts: contract.artifacts ?? [],
  };
  assert(exception.pullRequestChecks === undefined || exception.pullRequestChecks === 'none', 'pullRequestChecks例外は"none"だけを指定できます。');
  if (exception.publish) assert(exception.publish.mode !== 'cli' && exception.publish.workflow === 'release.yml', '例外もTrusted Publisher・release.ymlが必須です。');
  // Private packages and update-only steps never publish, so they need no publishing workflow.
  if (manifest.private === true || unpublished) return { ...commands, ...exception, publish: { mode: 'tag-workflow', workflow: 'release.yml' } };
  const doc = parseDocument(workflowText, { uniqueKeys: true });
  assert(!doc.errors.length, `release.ymlが不正です: ${doc.errors.map(error => error.message).join(', ')}`);
  const workflow = object(doc.toJS());
  const events = object(workflow.on);
  const hint = exception.publish ?? contract.publish;
  if (hint) {
    assert.equal(hint.workflow, 'release.yml', 'workflowはrelease.ymlに統一します。');
    assert(['tag-workflow', 'dispatch-workflow'].includes(hint.mode), '公開はTrusted Publisher方式のみです。');
  }
  const jobs = Object.entries(object(workflow.jobs));
  const candidates: { job: string; mode: 'tag-workflow' | 'dispatch-workflow'; pushBranches?: string[] }[] = [];
  const publishingJobs: { name: string; condition: unknown }[] = [];
  const problems: string[] = [];
  for (const [name, raw] of jobs) {
    const job = object(raw);
    if (!Array.isArray(job.steps) || !job.steps.some((step: any) => typeof step.run === 'string' && /(?:^|\n)\s*(?:npm|pnpm) publish(?:\s|$)/u.test(step.run))) continue;
    publishingJobs.push({ name, condition: job.if });
    if (contract.publish?.job && contract.publish.job !== name) continue;
    const run = job.steps.filter((step: any) => typeof step.run === 'string').map((step: any) => step.run).join('\n');
    const condition = String(job.if ?? '');
    if (/\d+\.\d+\.\d+/u.test(condition) || /(?:npm|pnpm) publish[^\n]*(?:\d+\.\d+\.\d+|--dry-run)/u.test(run) || /gh release download\s+['"]?v\d+\.\d+\.\d+/u.test(run)) {
      problems.push(`${name}: 固定版・dry-run専用の公開job`); continue;
    }
    if ((job.permissions ?? workflow.permissions)?.['id-token'] !== 'write') { problems.push(`${name}: id-token: writeがない`); continue; }
    if (/(?:NODE_AUTH_TOKEN|NPM_TOKEN)/u.test(JSON.stringify([workflow.env, job]))) { problems.push(`${name}: 長期npm tokenを使用`); continue; }
    const eventConstraint = constrainedEvents(job.if);
    const tag = Array.isArray(events.push?.tags) && events.push.tags.includes('v*') &&
      (!eventConstraint || eventConstraint.has('push')) && !condition.includes('refs/heads/');
    const dispatch = Object.hasOwn(events, 'workflow_dispatch') &&
      (!eventConstraint || eventConstraint.has('workflow_dispatch')) && !condition.includes('refs/tags/');
    // A job that also runs on a push to a branch publishes on its own when the release PR merges there.
    const branches = Array.isArray(events.push?.branches) && events.push.branches.every((branch: unknown) => typeof branch === 'string') &&
      (!eventConstraint || eventConstraint.has('push')) && !condition.includes('refs/tags/') ? events.push.branches as string[] : [];
    if (hint?.mode === 'tag-workflow' ? tag : !hint && tag) {
      // Only a workflow that creates the release tag itself, in this job or one it waits for, can finish from the
      // branch push; any other still needs the executor's tag.
      candidates.push({ job: name, mode: 'tag-workflow', ...(branches.length && createsTag(name, object(workflow.jobs)) ? { pushBranches: branches } : {}) });
    } else if (dispatch && (!hint || hint.mode === 'dispatch-workflow')) {
      candidates.push({ job: name, mode: 'dispatch-workflow', ...(branches.length ? { pushBranches: branches } : {}) });
    }
  }
  assert(candidates.length === 1, `汎用OIDC公開jobを一意に特定できません。${problems.join(' / ')}`);
  const selected = candidates[0];
  const selectedEvent = selected.mode === 'tag-workflow' ? 'push' : 'workflow_dispatch';
  for (const job of publishingJobs) {
    if (job.name === selected.job) continue;
    const eventConstraint = constrainedEvents(job.condition);
    assert(eventConstraint && !eventConstraint.has(selectedEvent),
      `${job.name}: 他の公開jobが${selectedEvent}で停止すると証明できません。workflow全体の公開を許可しません。`);
  }
  let inputs: Record<string, string> | undefined = hint?.inputs;
  if (selected.mode === 'dispatch-workflow') {
    const declared = events.workflow_dispatch?.inputs ?? {};
    if (inputs === undefined) {
      inputs = {};
      // The workflow publishes from its own checkout; no tarball hash is handed to it.
      for (const [name, placeholder] of Object.entries({ version: '{version}', tag: '{tag}' })) {
        if (Object.hasOwn(declared, name)) inputs[name] = placeholder;
      }
    }
    assert(Object.values(object(inputs)).every(value => typeof value === 'string'), 'workflow inputsが不正です。');
    assert(Object.values(object(inputs)).every(value => !(value as string).includes('{shasum}')), 'tarballのハッシュはworkflowへ渡しません。{shasum}を使わない公開手順にしてください。');
    assert(Object.keys(inputs).every(key => Object.hasOwn(declared, key)), '未定義のworkflow inputがあります。');
    assert(Object.entries(declared).every(([key, value]: [string, any]) => !value.required || value.default !== undefined || Object.hasOwn(inputs!, key)), '必須workflow inputを推定できません。publish.inputs例外を指定してください。');
  }
  return { ...commands, ...exception, publish: { mode: selected.mode, workflow: 'release.yml', ...(inputs ? { inputs } : {}),
    ...(selected.pushBranches ? { pushBranches: selected.pushBranches } : {}) } };
}

/** Exception precedence: explicit fields replace standard fields; publishing cannot be downgraded. */
export function resolveContracts(plan: ReleasePlan, read: ReadSource, overrides?: ContractOverrides): ResolvedConfig {
  const result: ResolvedConfig = {
    schemaVersion: 1, trustedPublisherOnly: true, contracts: [], repositories: {},
    reviewedRepositories: overrides?.reviewedRepositories ?? [], workflowTimeoutSeconds: overrides?.workflowTimeoutSeconds ?? 3600,
  };
  const errors: string[] = [];
  for (const step of plan.steps) {
    try {
      const manifest = read(step.repository, step.headSha!, 'package.json');
      const metadata = JSON.parse(manifest);
      const unpublished = metadata.private === true || step.action === 'update-only';
      const workflow = unpublished ? '' : read(step.repository, step.headSha!, '.github/workflows/release.yml');
      const override = overrides?.repositories[step.repository];
      let defaults: Partial<ReleaseProfile> = {};
      if (unversionedCourse(step)) {
        assert(metadata.private && stablePatch(metadata.dependencies?.[APP_NAME]), '講座の非公開設定と紙芝居 App の完全固定が必要です。');
        const checks = ['check:talk', 'check:dsl', 'check:example'].filter(name => metadata.scripts?.[name]);
        assert(metadata.scripts?.['prepare:app'] && metadata.scripts.build &&
          metadata.scripts['check:talk'] && metadata.scripts['check:dsl'], '講座の生成・検証手順が不足しています。');
        defaults = {
          install: [['npm', 'install', '--package-lock-only', '--ignore-scripts'], ['npm', 'ci', '--ignore-scripts']],
          prepare: [['npm', 'run', 'prepare:app'], ['npm', 'run', 'build']],
          verify: checks.map(name => ['npm', 'run', name]),
        };
      }
      const profile = profileFromContract(manifest, workflow, { ...defaults, ...override }, unpublished);
      if (step.repo === APP_REPO && step.action === 'publish') {
        assert.equal(metadata.name, APP_NAME);
        profile.prepare = [appPreparation, ...(profile.prepare ?? [])];
      }
      if (!profile.pullRequestChecks && read.list) {
        const workflows = read.list(step.repository, step.headSha!, '.github/workflows').filter(file => /\.ya?ml$/u.test(file));
        if (!workflows.some(file => workflowRunsOnReleasePullRequest(read(step.repository, step.headSha!, file)))) profile.pullRequestChecks = 'none';
      }
      assert.equal(metadata.name, step.name, '計画とpackage名が異なります。');
      assert.equal(metadata.version ?? null, step.currentVersion, '計画とpackage版が異なります。');
      result.repositories[step.repository] = profile;
      result.contracts.push({ repository: step.repository, sha: step.headSha!, files: {
        'package.json': hash(manifest), ...(workflow ? { '.github/workflows/release.yml': hash(workflow) } : {}),
      } });
    } catch (error) { errors.push(`${step.repo}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  assert(!errors.length, `リリース手順を確定できません。公開は開始しません。\n${errors.join('\n')}`);
  return result;
}

/** Apply this policy to explicit configs too; legacy CLI configs require migration. */
export function trustedConfig(config: ExecutionConfig): ExecutionConfig {
  for (const [repository, profile] of Object.entries(config.repositories)) {
    assert(profile.publish.mode !== 'cli' && profile.publish.workflow === 'release.yml', `${repository}: Trusted Publisher・release.ymlへの移行が必要です。`);
  }
  return { ...config, trustedPublisherOnly: true };
}
