import { APP_REPO, appPreparation, assertAppPolicy, unversionedCourse } from './kamishibai-release.ts';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import semver from 'semver';
import { requiresDistribution, confirmExtension } from './release-pages.ts';
import { defaultLockDir, lockRepositories } from './release-io.ts';
import type { PackagePlan, ReleasePlan } from './release-plan.ts';

export type Command = string[];
export interface ReleaseProfile {
  install: Command[];
  prepare?: Command[];
  verify: Command[];
  artifacts?: string[];
  publish: { mode: 'cli'; provenance: boolean } |
    { mode: 'tag-workflow' | 'dispatch-workflow'; workflow: string; inputs?: Record<string, string>;
      /**
       * Branches whose push also publishes, so merging the release PR there needs no dispatch and, for a tag workflow
       * (recorded only when the job creates the tag itself), no tag from the executor.
       */
      pushBranches?: string[] };
  npm?: Command;
  /**
   * `none`: no workflow runs on the release PR, so the executor's own install/prepare/verify of the candidate stands in
   * for PR CI. Discovery sets it from `.github/workflows`; an exception may declare it for a PR workflow that never runs.
   */
  pullRequestChecks?: 'none';
}
export interface ExecutionConfig {
  schemaVersion: 1;
  repositories: Record<string, ReleaseProfile>;
  reviewedRepositories?: string[];
  workflowTimeoutSeconds?: number;
  trustedPublisherOnly?: boolean;
  contracts?: { repository: string; sha: string; files: Record<string, string> }[];
}
export const PHASES = ['pending', 'prepared', 'pushed', 'merged', 'tagged', 'released', 'published', 'complete'] as const;
export type Phase = typeof PHASES[number];
export interface ExecutionEntry {
  phase: Phase;
  base?: string;
  branch?: string;
  commit?: string;
  mergeCommit?: string;
  pr?: number;
  prUrl?: string;
  releaseUrl?: string;
  workflowRun?: number;
  dispatchStartedAt?: string;
  publishStartedAt?: string;
  pushStarted?: true;
  distributionRun?: number;
  publishAccepted?: boolean;
  extraArtifacts?: { path: string; sha256: string }[];
  dispatchHeadSha?: string;
  /** Why the step turned out to be unnecessary; it then stops without pushing, tagging or publishing. */
  cancelled?: string;
  /** For a cancelled step: the published version its dependents keep using instead of the cancelled release. */
  keptVersion?: string;
  /**
   * Why the step merges its dependency updates without a release: its artifact equals the published version, or
   * it updates test-only dependencies only. The version stays, nothing is tagged, released or published, and its
   * dependents keep `keptVersion`. The merge commit is titled so that the next collection does not count it as a
   * change of the package's own.
   */
  withoutRelease?: string;
  /** For a step that only follows dependency updates: how its artifact differs from the published version. */
  artifactDifferences?: string[];
  /** Set when no CI ran on the candidate and the executor's own verification was accepted in its place. */
  localVerification?: string;
  error?: string;
  publication?: { title: string; body: string; releaseBody: string };
}
export interface ExecutionState {
  schemaVersion: 1;
  digest: string;
  entries: Record<string, ExecutionEntry>;
  effectiveConfig?: ExecutionConfig;
  approvalRequired?: boolean;
}
export interface ReleaseDriver {
  preflight(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  /**
   * preflight split in two. When both are present, every target's remote check runs (in parallel) before any
   * checkout is cloned, so a target overtaken since planning stops the run without cloning the others first.
   */
  check?(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  checkout?(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  prepared(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  pushed(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  merged(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  tagged(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  released(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  published(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
  complete(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void>;
}

const repositoryPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/u;
const shaPattern = /^[a-f0-9]{40}$/u;
const validCommand = (value: unknown): value is Command => Array.isArray(value) && value.length > 0 &&
  value.every(part => typeof part === 'string' && !part.includes('\0')) && Boolean(value[0]);
const relativeFile = (file: string) => file.length > 0 && !file.startsWith('/') && !file.includes('\\') &&
  file.split('/').every(part => part !== '..' && part !== '' && part !== '.git');

/** Validate the entire approved input before any target is changed. */
export function validateExecution(plan: ReleasePlan, config: ExecutionConfig): void {
  if (plan.schemaVersion !== 1 || plan.mode !== 'plan' || plan.ready !== true || !Array.isArray(plan.steps) ||
      !Array.isArray(plan.order) || config.schemaVersion !== 1 || !config.repositories ||
      !plan.snapshot || !/^[a-f0-9]{64}$/u.test(plan.snapshot.sha256) || !Number.isFinite(Date.parse(plan.snapshot.generatedAt)) ||
      !plan.steps.length || new Set(plan.order).size !== plan.order.length ||
      JSON.stringify(plan.order) !== JSON.stringify(plan.steps.map(step => step.repo))) {
    throw new Error('不正または未解決のリリース計画です。');
  }
  if (config.workflowTimeoutSeconds !== undefined && (!Number.isInteger(config.workflowTimeoutSeconds) ||
      config.workflowTimeoutSeconds < 1 || config.workflowTimeoutSeconds > 86400)) throw new Error('workflow timeoutが不正です。');
  for (const [index, step] of plan.steps.entries()) {
    assertAppPolicy(step);
    const course = unversionedCourse(step);
    if (!repositoryPattern.test(step.repository) || step.repository.split('/')[1] !== step.repo ||
        ['.', '..'].includes(step.repo) || !step.headSha || !shaPattern.test(step.headSha) ||
        !['none', 'publish', 'update-only'].includes(step.action) || (!course && !semver.valid(step.currentVersion)) ||
        !step.name || !/^(@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/u.test(step.name) ||
        (!course && step.action !== 'none' && !semver.valid(step.nextVersion)) ||
        step.issues.some(issue => issue.severity === 'blocker')) throw new Error(`${step.repo}: 計画が不正です。`);
    if (step.issues.some(issue => issue.requiresReview) && !config.reviewedRepositories?.includes(step.repository)) {
      throw new Error(`${step.repo}: peer/Git/RC等の変更案について reviewedRepositories で明示レビューが必要です。`);
    }
    const changes = new Set<string>();
    for (const update of step.dependencyUpdates) {
      const key = `${update.field}:${update.name}`;
      if (changes.has(key) || !['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].includes(update.field) ||
          !update.to || !semver.valid(update.targetVersion)) throw new Error(`${step.repo}: 依存更新が不正です。`);
      changes.add(key);
      if (update.source === 'planned') {
        const upstream = plan.steps.findIndex(item => item.repo === update.upstreamRepo);
        if (upstream < 0 || upstream >= index || plan.steps[upstream].action !== 'publish' ||
            plan.steps[upstream].nextVersion !== update.targetVersion || plan.steps[upstream].name !== update.name) {
          throw new Error(`${step.repo}: 依存先が先行するDFS順ではありません。`);
        }
      }
    }
    const profile = config.repositories[step.repository];
    if (!profile || !Array.isArray(profile.install) || !profile.install.length ||
        !Array.isArray(profile.verify) || !profile.verify.length ||
        ![...profile.install, ...(profile.prepare ?? []), ...profile.verify].every(validCommand) ||
        (profile.npm && !validCommand(profile.npm)) ||
        (profile.artifacts && !profile.artifacts.every(file => typeof file === 'string' && relativeFile(file))) ||
        !profile.publish || !['cli', 'tag-workflow', 'dispatch-workflow'].includes(profile.publish.mode)) {
      throw new Error(`${step.repo}: install/verify/publishを含む実行設定が必要です。`);
    }
    if (step.repo === APP_REPO && step.action === 'publish' &&
        JSON.stringify(profile.prepare?.[0]) !== JSON.stringify(appPreparation)) {
      throw new Error('紙芝居 App の安定版準備手順が必要です。--discover で計画を作り直してください。');
    }
    if (profile.publish.mode === 'cli') {
      if (config.trustedPublisherOnly) throw new Error(`${step.repo}: Trusted Publisher方式が必要です。`);
      if (typeof profile.publish.provenance !== 'boolean') throw new Error(`${step.repo}: provenance方針を明示してください。`);
    } else if (!/^[a-zA-Z0-9_.-]+\.ya?ml$/u.test(profile.publish.workflow) ||
        (profile.publish.inputs && Object.values(profile.publish.inputs).some(value => typeof value !== 'string'))) {
      throw new Error(`${step.repo}: workflow設定が不正です。`);
    }
    if (config.trustedPublisherOnly && profile.publish.mode !== 'cli' && profile.publish.workflow !== 'release.yml') {
      throw new Error(`${step.repo}: workflowはrelease.ymlが必要です。`);
    }
  }
  const targets = plan.steps.flatMap(step => step.action === 'publish' ? [{
    repository: step.repository, name: step.name, version: step.nextVersion, tag: `v${step.nextVersion}`, headSha: step.headSha,
  }] : []);
  if (!Array.isArray(plan.publishTargets) || targets.length !== plan.publishTargets.length || targets.some((target, index) =>
    Object.entries(target).some(([key, value]) => plan.publishTargets[index][key as keyof typeof target] !== value))) {
    throw new Error('公開対象がstepsと一致しません。');
  }
}

export function executionDigest(plan: ReleasePlan, config: ExecutionConfig): string {
  validateExecution(plan, config);
  return createHash('sha256').update(JSON.stringify({ plan, config })).digest('hex');
}

export async function saveExecutionState(directory: string, state: ExecutionState): Promise<void> {
  const temporary = join(directory, `.state-${randomUUID()}.json`);
  try {
    await writeFile(temporary, JSON.stringify(state, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temporary, join(directory, 'state.json'));
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Persist every boundary; re-check completed upstreams before continuing a resumed batch. */
/**
 * Run each step once every upstream step in the plan has finished, at most `concurrency` at a time.
 * After a failure no new step starts; the running ones finish and the first error is thrown.
 */
export async function runByDependencies(
  steps: PackagePlan[], concurrency: number, run: (step: PackagePlan) => Promise<void>,
): Promise<void> {
  const inPlan = new Set(steps.map(step => step.repo));
  const upstream = new Map(steps.map(step => [step.repo,
    new Set(step.dependencyUpdates.map(update => update.upstreamRepo).filter(repo => inPlan.has(repo) && repo !== step.repo))]));
  const done = new Set<string>();
  const waiting = [...steps];
  const running = new Set<Promise<void>>();
  let failure: { error: unknown } | undefined;
  while (waiting.length || running.size) {
    while (!failure && running.size < concurrency) {
      const index = waiting.findIndex(step => [...upstream.get(step.repo)!].every(repo => done.has(repo)));
      if (index < 0) break;
      const [step] = waiting.splice(index, 1);
      const task: Promise<void> = run(step).then(
        () => { done.add(step.repo); },
        error => { failure ??= { error }; },
      ).finally(() => running.delete(task));
      running.add(task);
    }
    if (!running.size) break;
    await Promise.race(running);
  }
  if (failure) throw failure.error;
  if (waiting.length) throw new Error(`依存先が終わらないため実行できません: ${waiting.map(step => step.repo).join(', ')}`);
}

/** Remote checks are a few GitHub API calls and npm views each: run this many at once. */
const PREFLIGHT_CHECK_CONCURRENCY = 8;

/** Run `task` over `items` with at most `limit` at once, in order; stop starting new ones once `stop()` is true. */
async function eachLimited<T>(items: readonly T[], limit: number, stop: () => boolean, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function executeReleasePlan(
  plan: ReleasePlan, config: ExecutionConfig, workspace: string,
  createDriver: (save: () => Promise<void>, state: ExecutionState) => ReleaseDriver,
  confirmation: string,
  progress: (repository: string, phase: string) => void = () => {},
  concurrency = 1,
  options: { prepareOnly?: boolean; selected?: string[]; lockDir?: string; beforeRun?: () => Promise<void>;
    yieldRequested?: () => Promise<boolean>; confirmDistribution?: typeof confirmExtension } = {},
): Promise<ExecutionState> {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('並列数は1以上の整数が必要です。');
  const digest = executionDigest(plan, config);
  if (confirmation !== digest) throw new Error('dry-runで表示した実行digestと確認値が一致しません。');
  const directory = resolve(workspace);
  await mkdir(directory, { recursive: true });
  const lock = join(directory, '.execution-lock');
  await mkdir(lock).catch(() => { throw new Error('同じworkspaceの実行が進行中です。停止状態を確認するまでlockを削除しないでください。'); });
  let unlock = async () => {};
  try {
    if (options.lockDir) unlock = await lockRepositories(options.lockDir, plan.steps.map(s => s.repository), directory);
    if (options.beforeRun) await options.beforeRun();
    let state: ExecutionState;
    try {
      state = JSON.parse(await readFile(join(directory, 'state.json'), 'utf8')) as ExecutionState;
      if (state.schemaVersion !== 1 || state.digest !== digest || !state.entries ||
          Object.keys(state.entries).some(repo => !plan.order.includes(repo)) ||
          Object.values(state.entries).some(entry => !PHASES.includes(entry.phase))) {
        throw new Error('再開記録とplan/configが一致しません。');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      state = { schemaVersion: 1, digest, entries: Object.create(null) as Record<string, ExecutionEntry>, effectiveConfig: config };
    }
    // Steps run concurrently, so writes of the shared state are serialized.
    if (options.prepareOnly) state.approvalRequired = true;
    if (state.approvalRequired && !options.prepareOnly && !options.selected) throw new Error('候補の承認には--candidatesが必要です。');
    let saving: Promise<void> = Promise.resolve();
    const save = () => (saving = saving.catch(() => {}).then(() => saveExecutionState(directory, state)));
    const driver = createDriver(save, state);
    for (const step of plan.steps) {
      const entry = Object.hasOwn(state.entries, step.repo) ? state.entries[step.repo] : { phase: 'pending' as const };
      Object.defineProperty(state.entries, step.repo, { value: entry, enumerable: true, writable: true, configurable: true });
    }
    const mayYield = (entry: ExecutionEntry) => !entry.pushStarted && !entry.pr &&
      (entry.phase === 'pending' || entry.phase === 'prepared');
    const preflightStage = async (phase: string, limit: number, stopEarly: boolean,
      check: (step: ReleasePlan['steps'][number], profile: ReleaseProfile, entry: ExecutionEntry) => Promise<void>) => {
      const failures: string[] = [];
      await eachLimited(plan.steps, limit, () => stopEarly && failures.length > 0, async step => {
        const entry = state.entries[step.repo];
        if (mayYield(entry) && await options.yieldRequested?.()) return;
        progress(step.repository, phase);
        try {
          await check(step, config.repositories[step.repository], entry);
          delete entry.error;
        } catch (error) {
          entry.error = error instanceof Error ? error.message : String(error);
          failures.push(entry.error);
        }
      });
      if (failures.length) {
        await save();
        // Every failed check is reported at once, so a single re-plan can address all of them.
        throw new Error(failures.length === 1 ? failures[0] : `${failures.length}件の対象がpreflightで止まりました。\n${failures.join('\n')}`);
      }
    };
    if (driver.check && driver.checkout) {
      const check = driver.check.bind(driver), checkout = driver.checkout.bind(driver);
      await preflightStage('preflight', PREFLIGHT_CHECK_CONCURRENCY, false, check);
      await preflightStage('checkout', concurrency, true, checkout);
    } else await preflightStage('preflight', 1, true, driver.preflight.bind(driver));
    await save();
    if (options.prepareOnly || options.selected) {
      for (const step of plan.steps) if (state.entries[step.repo].phase === 'complete' && !state.entries[step.repo].cancelled) {
        try { await driver.complete(step, config.repositories[step.repository], state.entries[step.repo]); }
        catch (error) {
          state.entries[step.repo].error = error instanceof Error ? error.message : String(error);
          await save();
          throw error;
        }
      }
      for (const step of plan.steps) if (step.action === 'none' && state.entries[step.repo].phase !== 'complete') {
        if (await options.yieldRequested?.()) continue;
        await driver.complete(step, config.repositories[step.repository], state.entries[step.repo]);
        state.entries[step.repo].phase = 'complete';
        await save();
      }
    }
    const eligible = plan.steps.filter(step => !options.selected || options.selected.includes(step.repo));
    if (options.selected && options.selected.some(repo => !plan.steps.some(s => s.repo === repo))) throw new Error('不明な対象です。');
    const frontier = eligible.filter(step => step.dependencyUpdates.every(update => {
      const entry = state.entries[update.upstreamRepo];
      return !entry || entry.phase === 'complete' || Boolean(entry.cancelled);
    }));
    if (options.selected && frontier.length !== eligible.length) throw new Error('依存先が完了するまで選択対象を実行できません。');
    await runByDependencies(options.prepareOnly ? frontier : eligible, concurrency, async step => {
      const entry = state.entries[step.repo];
      const profile = config.repositories[step.repository];
      try {
        if (entry.cancelled) {
          progress(step.repository, 'cancelled');
          return;
        }
        if (entry.phase === 'complete') {
          progress(step.repository, 'recheck');
          await driver.complete(step, profile, entry);
          delete entry.error;
          await save();
        }
        else for (const phase of PHASES.slice(PHASES.indexOf(entry.phase) + 1)) {
          if (options.prepareOnly && PHASES.indexOf(phase) > 1) break;
          if (phase === 'pending') continue;
          if (mayYield(entry) && await options.yieldRequested?.()) return;
          if (phase === 'pushed' && step.action !== 'none') {
            // After this point even an uncertain push must be reconciled by this execution.
            entry.pushStarted = true;
            await save();
          }
          progress(step.repository, phase);
          await driver[phase](step, profile, entry);
          delete entry.error;
          if (entry.cancelled) {
            progress(step.repository, 'cancelled');
            await save();
            break;
          }
          if (phase === 'complete' && requiresDistribution(step) && !entry.withoutRelease) {
            progress(step.repository, 'extension-distribution');
            const locks = options.lockDir ?? defaultLockDir;
            await mkdir(locks, {recursive: true});
            entry.distributionRun = await (options.confirmDistribution ?? confirmExtension)(
              step, directory, locks, digest, config.workflowTimeoutSeconds);
          }
          entry.phase = phase;
          await save();
        }
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error);
        await save();
        throw error;
      }
    });
    if (await options.yieldRequested?.()) {
      const started = Object.values(state.entries).some(e => !e.cancelled && e.phase !== 'complete' && !mayYield(e));
      if (started) throw new Error('公開開始済みの対象を元の承認で完了してから再計画します。');
    }
    return state;
  } finally {
    try { await unlock(); }
    finally { await rm(lock, { recursive: true }); }
  }
}
