import { isExtensionPackage } from './extension-catalog.ts';
import { APP_NAME, APP_REPO, assertAppPolicy, followsApp, isRuntimeWork, stablePatch } from './kamishibai-release.ts';
import { createHash } from 'node:crypto';
import semver from 'semver';
import { DEPENDENCY_KINDS } from './dependencies.ts';
import type { DashboardPackage, DashboardReport, Dependency } from './types.ts';

type DependencyField = keyof typeof DEPENDENCY_KINDS;
type VersionChange = 'none' | 'minor' | 'patch' | 'prerelease' | 'prepared' | 'initial';

export interface PlanIssue {
  severity: 'warning' | 'blocker';
  code: string;
  message: string;
  requiresReview?: boolean;
}

export interface DependencyUpdate {
  field: DependencyField;
  name: string;
  upstreamRepo: string;
  from: string;
  to: string | null;
  targetVersion: string;
  source: 'planned' | 'published';
  /**
   * The exact pin becomes a caret range because this library publishes anyway.
   * It is never a reason to publish by itself.
   */
  pinRelaxed?: true;
  /**
   * The dependency is declared test-only (`testOnlyDependencies`): updating it never changes the published
   * artifact, so a step with only such updates merges them without a release and its dependents do not follow it.
   */
  testOnly?: true;
}

/** A dependency whose current specification already accepts the upstream version, so it is left alone. */
export interface SatisfiedDependency {
  field: DependencyField;
  name: string;
  upstreamRepo: string;
  range: string;
  targetVersion: string;
  source: 'planned' | 'published';
}

export interface PackagePlan {
  officialExtension?: true;
  repo: string;
  repository: string;
  name: string | null;
  headSha: string | null;
  currentVersion: string | null;
  publishedVersion: string | null;
  nextVersion: string | null;
  versionChange: VersionChange;
  sourceChanges: 'none' | 'ahead' | 'unknown';
  action: 'none' | 'publish' | 'update-only' | 'blocked';
  reasons: string[];
  dependencyUpdates: DependencyUpdate[];
  /**
   * Upstream releases this step accepts without a change: the propagation stops here for them.
   * Only releases planned in this run are listed; already published versions are not news.
   * Plans saved before this field existed omit it.
   */
  satisfiedDependencies?: SatisfiedDependency[];
  issues: PlanIssue[];
}

export interface ReleasePlan {
  schemaVersion: 1;
  mode: 'plan';
  direction?: 'downstream';
  reconcile?: true;
  patch?: true;
  keepDependencies?: true;
  dependenciesOnly?: true;
  snapshot: { generatedAt: string; sha256: string };
  target: string;
  /** Present only when one downstream plan starts from several roots. */
  targets?: string[];
  /**
   * Repositories excluded by a catalog hold or the App series policy.
   * Their own dependents are reached only through other updated upstreams.
   */
  held?: { repo: string; reason: string }[];
  ready: boolean;
  applyReady: boolean;
  order: string[];
  steps: PackagePlan[];
  publishTargets: { repository: string; name: string; version: string; tag: string; headSha: string }[];
}

const FIELDS = Object.keys(DEPENDENCY_KINDS) as DependencyField[];
const KINDS = Object.values(DEPENDENCY_KINDS);
const STATES = ['empty', 'untagged', 'released', 'unreleased', 'fork'];
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const nullableText = (value: unknown) => value == null || text(value);

/**
 * The step is planned only for updates of test-only dependencies. Its artifact stays what the registry serves,
 * so the executor merges the updates without a release, and its dependents keep its published version.
 */
export function onlyTestUpdates(step: Pick<PackagePlan, 'reasons' | 'dependencyUpdates'>): boolean {
  return step.reasons.length > 0 && step.reasons.every((reason) => reason === 'dependency-update') &&
    step.dependencyUpdates.length > 0 && step.dependencyUpdates.every((update) => update.testOnly === true);
}

/** Validate the fields consumed by the planner; leave dashboard-only fields alone. */
function snapshot(value: unknown): DashboardReport {
  if (!object(value) || !text(value.owner) || !text(value.scope) ||
      !text(value.generatedAt) || !Number.isFinite(Date.parse(value.generatedAt)) ||
      !Array.isArray(value.packages)) {
    throw new Error('解析JSONには owner・scope・generatedAt・packages が必要です。');
  }
  for (const pkg of value.packages) {
    const invalid = () => new Error(`解析JSONのパッケージ情報が不正です: ${object(pkg) ? pkg.repo : '?'}`);
    if (!object(pkg) || !text(pkg.repo) || !strings(pkg.errors)) throw invalid();
    if (pkg.releaseHold !== undefined && !text(pkg.releaseHold)) throw invalid();
    if (pkg.manifest != null && (!object(pkg.manifest) ||
        !nullableText(pkg.manifest.name) || !nullableText(pkg.manifest.version) ||
        typeof pkg.manifest.private !== 'boolean')) throw invalid();
    if (pkg.npm != null && (!object(pkg.npm) || !nullableText(pkg.npm.name) ||
        typeof pkg.npm.published !== 'boolean' || !nullableText(pkg.npm.latest) ||
        (pkg.npm.notAPackage !== undefined && typeof pkg.npm.notAPackage !== 'boolean') ||
        (pkg.npm.versions !== undefined && !strings(pkg.npm.versions)))) throw invalid();
    if (pkg.revision != null && (!object(pkg.revision) || !STATES.includes(String(pkg.revision.state)) ||
        (pkg.revision.aheadBy != null && (!Number.isInteger(pkg.revision.aheadBy) || Number(pkg.revision.aheadBy) < 0)) ||
        (pkg.revision.dependencyMergesAhead != null && (!Number.isInteger(pkg.revision.dependencyMergesAhead) ||
          Number(pkg.revision.dependencyMergesAhead) < 0)) ||
        (pkg.revision.head != null && (!object(pkg.revision.head) || !text(pkg.revision.head.oid))) ||
        (pkg.revision.tag != null && (!object(pkg.revision.tag) || !text(pkg.revision.tag.name) ||
          !nullableText(pkg.revision.tag.oid))))) throw invalid();
    if (pkg.dependencies !== undefined && (!Array.isArray(pkg.dependencies) ||
        pkg.dependencies.some((dep: unknown) => !object(dep) || !text(dep.name) ||
          !text(dep.range) || !KINDS.includes(dep.kind as Dependency['kind']) ||
          typeof dep.family !== 'boolean' || (dep.testOnly !== undefined && (dep.testOnly !== true || dep.kind !== 'dev'))))) throw invalid();
    if (pkg.github != null && (!object(pkg.github) ||
        typeof pkg.github.isArchived !== 'boolean')) throw invalid();
  }
  return value as unknown as DashboardReport;
}

function packageName(pkg: DashboardPackage): string | null {
  return pkg.npm?.name ?? pkg.manifest?.name ?? null;
}

function isPublishable(pkg: DashboardPackage): boolean {
  return Boolean(pkg.npm?.name && !pkg.npm.notAPackage && !pkg.manifest?.private);
}

/** Only replace Git references that identify the recorded upstream repository. */
/**
 * Deployed apps and editor distributions keep exact pins: they decide which versions ship.
 * Libraries declare the range they are compatible with; the apps' lockfiles choose versions.
 */
export function keepsExactPins(pkg: Pick<DashboardPackage, 'application' | 'category'>): boolean {
  return pkg.application === true || pkg.category === 'apps' || pkg.category === 'foundation';
}

/** Turn a publishing library's exact family pins into caret ranges in the same edit. */
function relaxExactPins(pkg: DashboardPackage, step: PackagePlan, names: Map<string, DashboardPackage>): void {
  for (const dep of (pkg.dependencies ?? []).filter((dep) => dep.family && !dep.local && dep.kind !== 'peer')) {
    const field = FIELDS.find((field) => DEPENDENCY_KINDS[field] === dep.kind)!;
    if (dep.name === APP_NAME || names.get(dep.name)?.repo === APP_REPO) continue;
    const existing = step.dependencyUpdates.find((update) => update.field === field && update.name === dep.name);
    if (existing) {
      // A prerelease pin stays exact: a caret on it would also admit later prereleases.
      if (existing.to && semver.valid(existing.to) && !semver.prerelease(existing.to)) {
        existing.to = `^${existing.to}`;
        existing.pinRelaxed = true;
      }
      continue;
    }
    const range = dep.range.trim();
    const upstream = names.get(dep.name);
    if (!upstream || !semver.valid(range) || semver.prerelease(range) || semver.clean(range) !== range) continue;
    step.dependencyUpdates.push({
      field, name: dep.name, upstreamRepo: upstream.repo, from: dep.range, to: `^${range}`,
      targetVersion: range, source: 'published', pinRelaxed: true,
    });
  }
}

function familyGitReference(range: string, owner: string, repo: string): boolean {
  try {
    const url = new URL(range.replace(/^git\+/, ''));
    return ['https:', 'ssh:', 'git:'].includes(url.protocol) && url.hostname === 'github.com' &&
      url.pathname.replace(/^\//, '').replace(/\.git$/, '') === `${owner}/${repo}` && !url.search;
  } catch {
    return false;
  }
}

/** Pure snapshot planning: no API requests, repository writes or release commands. */
export function createReleasePlan(input: unknown, target: string | readonly string[], options: PlanOptions = {}): ReleasePlan {
  return createPlan(input, typeof target === 'string' ? [target] : target, false, options.reconcile ?? false, options.patch ?? false, options.keepDependencies ?? false,
    options.dependenciesOnly ?? false);
}

/**
 * Discover dependents first, then plan their updates in dependency order.
 * Several roots share one plan, so a consumer of more than one root is updated and released once.
 */
export function createDownstreamReleasePlan(
  input: unknown, target: string | readonly string[], options: PlanOptions = {},
): ReleasePlan {
  return createPlan(input, typeof target === 'string' ? [target] : target, true, options.reconcile ?? false, options.patch ?? false,
    options.keepDependencies ?? false, options.dependenciesOnly ?? false);
}

/**
 * keepDependencies releases only the given packages, each on the dependencies it already has: no
 * dependency specification changes and no dependent is added. For a change of the packages' own
 * that their dependents need not follow, such as documentation.
 */
/**
 * dependenciesOnly releases a package only for its dependency updates (or a prepared version), never for
 * unreleased commits alone, roots included. A root left unreleased is still a dependency source: its
 * dependents follow its published version. For a family-wide dependency update that must not turn
 * unrelated unreleased commits, such as a CI-only change, into releases.
 */
export interface PlanOptions { reconcile?: boolean; patch?: boolean; keepDependencies?: boolean; dependenciesOnly?: boolean }

function createPlan(input: unknown, targets: readonly string[], downstream: boolean, reconcile: boolean, patch: boolean,
  keepDependencies = false, dependenciesOnly = false): ReleasePlan {
  const report = snapshot(input);
  const repos = new Map<string, DashboardPackage>();
  const names = new Map<string, DashboardPackage>();
  for (const pkg of report.packages) {
    if (repos.has(pkg.repo)) throw new Error(`リポジトリが重複しています: ${pkg.repo}`);
    repos.set(pkg.repo, pkg);
    for (const name of new Set([pkg.npm?.name, pkg.manifest?.name].filter(text))) {
      if (names.has(name) && names.get(name) !== pkg) throw new Error(`npm名が重複しています: ${name}`);
      names.set(name, pkg);
    }
  }
  if (targets.length === 0) throw new Error('起点のパッケージを指定してください。');
  const roots: DashboardPackage[] = [];
  for (const target of targets) {
    const matches = new Set([repos.get(target), names.get(target)].filter((p) => p !== undefined));
    if (matches.size !== 1) throw new Error(`パッケージ名が不明または曖昧です: ${target}`);
    const root = [...matches][0];
    if (roots.includes(root)) throw new Error(`起点が重複しています: ${target}`);
    roots.push(root);
  }
  // A work's runtime is selected by its author. Remove just this dependency from
  // traversal and version planning, keeping the original snapshot for its digest.
  const runtimePins = new Map<string, string>();
  const protectedWorks = new Map<string, string>();
  const isApp = (dep: Dependency) => dep.name === APP_NAME || names.get(dep.name)?.repo === APP_REPO;
  for (const pkg of report.packages) {
    for (const dep of pkg.dependencies ?? []) {
      if (!isApp(dep)) continue;
      if (isRuntimeWork(pkg.repo) && stablePatch(dep.range)) runtimePins.set(pkg.repo, dep.range);
      else if (isRuntimeWork(pkg.repo) || !followsApp(dep.range)) {
        protectedWorks.set(pkg.repo, `紙芝居 App ${dep.range} の作品は版と依存を維持します。`);
      }
    }
  }
  function dependenciesOf(pkg: DashboardPackage) {
    const deps = pkg.dependencies ?? [];
    return runtimePins.has(pkg.repo) ? deps.filter(dep => !isApp(dep)) : deps;
  }
  const affected = downstream || keepDependencies ?
    new Set(roots.map(root => root.repo).filter(repo => !protectedWorks.has(repo))) : undefined;
  const held = new Map<string, string>();
  if (affected && !keepDependencies) {
    const dependents = new Map<string, Set<string>>();
    for (const pkg of report.packages) {
      if (!pkg.dependencies) throw new Error(`${pkg.repo}: 依存一覧がなく、依存元を確定できません。`);
      for (const dep of dependenciesOf(pkg).filter((dep) => dep.family)) {
        const upstream = names.get(dep.name);
        if (!upstream) continue; // The ordered traversal rejects missing selected upstreams.
        const entries = dependents.get(upstream.repo) ?? new Set<string>();
        entries.add(pkg.repo);
        dependents.set(upstream.repo, entries);
      }
    }
    for (const repo of affected) {
      for (const dependent of dependents.get(repo) ?? []) {
        // A dependency release does not bump a held repository; it stays on its published version.
        const reason = protectedWorks.get(dependent) ?? repos.get(dependent)!.releaseHold;
        if (reason) held.set(dependent, reason);
        else affected.add(dependent);
      }
    }
  }
  if (downstream && !keepDependencies && affected?.has(APP_REPO)) {
    for (const [repo, version] of runtimePins) {
      if (!affected.has(repo) && !held.has(repo)) held.set(repo, `紙芝居 App ${version} を維持します。変更には pin:kamishibai を使います。`);
    }
  }
  const ordered: DashboardPackage[] = [];
  const done = new Set<string>();
  const path: string[] = [];
  const testOnlyBaselines = new Map<string, Map<string, string>>();
  function dependsOn(pkg: DashboardPackage, target: string, seen = new Set<string>()): boolean {
    if (pkg.repo === target) return true;
    if (seen.has(pkg.repo)) return false;
    seen.add(pkg.repo);
    return dependenciesOf(pkg).some((dep) => {
      const upstream = dep.family ? names.get(dep.name) : undefined;
      return upstream ? dependsOn(upstream, target, seen) : false;
    });
  }
  function publishedTestBaseline(pkg: DashboardPackage, dep: Dependency, upstream: DashboardPackage): string | null {
    // A published fixture can break release ordering without changing the dependency graph. The fixture follows
    // the newest stable release like any other dependency; only the release planned in this run is out of reach.
    if (!dep.testOnly || dep.kind !== 'dev' || dep.local || pkg.repo === upstream.repo || upstream.errors.length ||
        !upstream.npm?.published || upstream.npm.name !== dep.name || !upstream.npm.versions ||
        !semver.validRange(dep.range) ||
        !dependsOn(upstream, pkg.repo)) return null;
    const stable = upstream.npm.versions.filter((version) => semver.valid(version) && !semver.prerelease(version));
    const latest = upstream.npm.latest;
    if (latest && stable.includes(latest)) return latest;
    return stable.sort(semver.rcompare)[0] ?? null;
  }
  function visit(pkg: DashboardPackage): void {
    if (done.has(pkg.repo)) return;
    const reason = protectedWorks.get(pkg.repo);
    if (reason) {
      held.set(pkg.repo, reason);
      return;
    }
    if (path.includes(pkg.repo)) {
      throw new Error(`循環依存: ${[...path.slice(path.indexOf(pkg.repo)), pkg.repo].join(' → ')}`);
    }
    path.push(pkg.repo);
    const dependencies = dependenciesOf(pkg).filter((dep) => dep.family)
      .sort((a, b) => compare(a.name, b.name) || compare(a.kind, b.kind));
    for (const dep of dependencies) {
      const upstream = names.get(dep.name);
      if (!upstream) throw new Error(`${pkg.repo}: 解析JSONに上流パッケージがありません: ${dep.name}`);
      const baseline = publishedTestBaseline(pkg, dep, upstream);
      if (baseline) {
        const entries = testOnlyBaselines.get(pkg.repo) ?? new Map<string, string>();
        entries.set(dep.name, baseline);
        testOnlyBaselines.set(pkg.repo, entries);
        continue;
      }
      visit(upstream);
    }
    path.pop();
    done.add(pkg.repo);
    ordered.push(runtimePins.has(pkg.repo) ? {...pkg, dependencies: dependenciesOf(pkg)} : pkg);
  }
  for (const root of roots) visit(root);
  if (affected) {
    for (const repo of [...affected].sort(compare)) visit(repos.get(repo)!);
  }

  const planned = new Map<string, PackagePlan>();
  for (const pkg of ordered) {
    const step = planPackage(report.owner, pkg, names, planned, affected, reconcile, patch, testOnlyBaselines.get(pkg.repo), keepDependencies,
      dependenciesOnly);
    planned.set(pkg.repo, step);
  }
  const steps = [...planned.values()].filter((step) => (!affected || affected.has(step.repo)) &&
    !(step.action === 'none' && !step.currentVersion && step.repo.startsWith('turbowarp-plus-guides-')));
  return {
    schemaVersion: 1,
    mode: 'plan',
    ...(reconcile ? { reconcile: true as const } : {}),
    ...(patch ? { patch: true as const } : {}),
    ...(keepDependencies ? { keepDependencies: true as const } : {}),
    ...(dependenciesOnly ? { dependenciesOnly: true as const } : {}),
    ...(downstream ? { direction: 'downstream' as const } : {}),
    snapshot: {
      generatedAt: report.generatedAt,
      sha256: createHash('sha256').update(JSON.stringify(report)).digest('hex'),
    },
    target: roots.map((root) => root.repo).join(', '),
    ...(roots.length > 1 ? { targets: roots.map((root) => root.repo) } : {}),
    ...(held.size ? { held: [...held.keys()].sort(compare).map(repo => ({ repo, reason: held.get(repo)! })) } : {}),
    ready: steps.every((step) => step.action !== 'blocked'),
    applyReady: steps.every((step) => step.action !== 'blocked' && !step.issues.some(issue => issue.requiresReview)),
    order: steps.map((step) => step.repo),
    steps,
    publishTargets: steps.flatMap((step) => step.action === 'publish' && step.name &&
      step.nextVersion && step.headSha ? [{
        repository: step.repository, name: step.name, version: step.nextVersion,
        tag: `v${step.nextVersion}`, headSha: step.headSha,
      }] : []),
  };
}

function planPackage(
  owner: string,
  pkg: DashboardPackage,
  names: Map<string, DashboardPackage>,
  planned: Map<string, PackagePlan>,
  affected?: ReadonlySet<string>,
  reconcile = false,
  patch = false,
  testOnlyBaselines: ReadonlyMap<string, string> = new Map(),
  keepDependencies = false,
  dependenciesOnly = false,
): PackagePlan {
  const referenceOnly = affected !== undefined && !affected.has(pkg.repo);
  const step: PackagePlan = {
    ...(isExtensionPackage(pkg) && !pkg.editorCatalogHold && !pkg.github?.isArchived ? {officialExtension: true} : {}),
    repo: pkg.repo, repository: `${owner}/${pkg.repo}`, name: packageName(pkg),
    headSha: pkg.revision?.head?.oid ?? null,
    currentVersion: pkg.manifest?.version ?? null,
    publishedVersion: pkg.npm?.published ? pkg.npm.latest ?? null : null,
    nextVersion: null, versionChange: 'none', sourceChanges: 'unknown', action: 'none',
    reasons: [], dependencyUpdates: [], satisfiedDependencies: [], issues: [],
  };
  const issue = (code: string, message: string, severity: PlanIssue['severity'] = 'blocker') =>
    step.issues.push({ severity, code, message });
  const review = (code: string, message: string) =>
    step.issues.push({ severity: 'warning', code, message, requiresReview: true });
  for (const error of pkg.errors) issue('collection-error', error);
  if (!pkg.npm || !pkg.dependencies || !pkg.revision) issue('incomplete-snapshot', '公開状態・依存一覧・リビジョンの収集結果が不足しています。');
  if (pkg.npm && ((!pkg.npm.name && !pkg.npm.notAPackage) ||
      (pkg.npm.published && pkg.npm.notAPackage))) issue('inconsistent-npm-status', 'npm名と公開状態の収集結果が矛盾しています。');
  if (!step.headSha) issue('missing-head', '対象コミットのSHAがありません。');
  if (pkg.npm?.name && pkg.manifest?.name !== pkg.npm.name) issue('name-mismatch', 'manifestとnpmのパッケージ名が一致しません。');
  if (isPublishable(pkg) && !pkg.manifest) issue('missing-manifest', 'package.jsonの収集結果がありません。');
  if (pkg.npm?.published && !semver.valid(step.publishedVersion)) issue('invalid-published-version', 'npm公開バージョンが不明または不正です。');
  if (step.currentVersion && !semver.valid(step.currentVersion)) issue('invalid-version', 'package.jsonのバージョンが不正です。');
  if (isPublishable(pkg) && !step.currentVersion) issue('missing-version', 'package.jsonのバージョンがありません。');

  const current = semver.valid(step.currentVersion);
  const published = semver.valid(step.publishedVersion);
  const versions = pkg.npm?.versions ?? [];
  const tag = pkg.revision?.tag;
  // A coercible fragment in an arbitrary tag does not identify an npm release.
  const tagVersion = semver.valid(tag?.name);
  const tagMatchesPublication = Boolean(published && tagVersion === published && tag?.oid);
  const canAssessSource = !isPublishable(pkg) || !pkg.npm?.published || tagMatchesPublication;
  if (!canAssessSource) {
    issue('publication-baseline',
      'npm公開版に対応するタグのSHAがなく、ソース変更は未判定です。既存npm版を利用し、先行コミットを根拠としたbumpは計画しません。',
      'warning');
    // Releasing a new version establishes a verified baseline without inventing old tags.
    if (reconcile && !referenceOnly) step.reasons.push('github-registration');
  } else if (step.headSha && tag?.oid === step.headSha) {
    step.sourceChanges = 'none';
  } else if (pkg.revision?.state === 'unreleased') {
    // Commits that only merged dependency updates without a release (the executor's own, its artifact proven
    // equal to the published one) are not changes of the package's own.
    if (pkg.revision.aheadBy != null && pkg.revision.aheadBy > 0 && pkg.revision.dependencyMergesAhead === pkg.revision.aheadBy) {
      step.sourceChanges = 'none';
    } else if (pkg.revision.aheadBy != null && pkg.revision.aheadBy > 0) {
      step.sourceChanges = 'ahead';
    } else issue('revision-review', 'タグとHEADが異なりますが、先行コミット数が不明なためソース変更は未判定です。', 'warning');
  }

  for (const dep of (pkg.dependencies ?? []).filter((dep) => dep.family && !keepDependencies)) {
    const upstream = names.get(dep.name)!;
    const baseline = testOnlyBaselines.get(dep.name);
    const upstreamPlan = planned.get(upstream.repo);
    if (baseline) issue('test-only-cycle-baseline', `${dep.name}: 循環するテスト専用依存は公開済みの最新版 ${baseline} を使い、この計画の公開予定版へは伝播しません。`, 'warning');
    if (!baseline && upstreamPlan?.action === 'blocked') issue('upstream-blocked', `${dep.name}: 上流の計画に未解決事項があります。`);
    // An upstream that only merges test-only updates keeps serving its published version.
    const plannedRelease = !baseline && isPublishable(upstream) && upstreamPlan !== undefined && upstreamPlan.versionChange !== 'none' &&
      !onlyTestUpdates(upstreamPlan);
    const version = baseline ?? (plannedRelease ? upstreamPlan?.nextVersion :
      upstreamPlan ? upstreamPlan.publishedVersion : upstream.npm?.published ? upstream.npm.latest : null);
    if (!version || !semver.valid(version)) {
      issue('upstream-unavailable', `${dep.name}: 利用できる公開版または公開予定版がありません。`);
      continue;
    }
    if (referenceOnly || (affected && !affected.has(upstream.repo))) continue;
    const range = dep.range.trim();
    const field = FIELDS.find((field) => DEPENDENCY_KINDS[field] === dep.kind)!;
    const source = plannedRelease ? 'planned' as const : 'published' as const;
    // A range that already accepts the upstream version is a compatibility promise, not a stale pin.
    // Raising its lower bound would make this package release only to repeat what the range says.
    const accept = () => {
      if (plannedRelease) step.satisfiedDependencies!.push({ field, name: dep.name, upstreamRepo: upstream.repo, range, targetVersion: version, source });
    };
    if (dep.kind === 'peer' && semver.satisfies(version, range)) { accept(); continue; }
    const match = /^(\^|~)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/.exec(range);
    const simple = match && semver.valid(match[2]) ? match : null;
    if (simple && semver.gt(simple[2], version)) {
      issue('dependency-ahead', `${dep.name}: 依存指定 ${range} が解析結果の ${version} より新しいため下げられません。`);
      continue;
    }
    if (simple && range === `${simple[1] ?? ''}${version}`) continue;
    // The App checks the lower bound against each extension embedded in its frozen runtime.
    if (pkg.repo !== APP_REPO && simple?.[1] && semver.satisfies(version, range)) { accept(); continue; }
    if (!simple && dep.kind !== 'peer' && semver.validRange(range) && semver.satisfies(version, range)) { accept(); continue; }
    let to = simple ? `${simple[1] ?? ''}${version}` : null;
    if (dep.kind === 'peer' && (simple || semver.validRange(range))) {
      // Replace the range rather than append `|| <version>`: an enumeration hides which versions were verified.
      to ??= `^${version}`;
      review('peer-compatibility', `${dep.name}: ${range} → ${to} を提案します。対象版との互換性は未検証です。`);
    } else if (to === null && upstream.npm?.published && familyGitReference(range, owner, upstream.repo)) {
      to = version;
      review('git-to-npm', `${dep.name}: Git参照をnpm版 ${version} に置換する案です。Git固有の変更・配布内容の同等性は未検証です。`);
    }
    const update = { field, name: dep.name, upstreamRepo: upstream.repo, from: dep.range, to, targetVersion: version, source,
      ...(dep.testOnly ? { testOnly: true as const } : {}) };
    if (to === null) issue('range-review', `${dep.name}: ${dep.kind === 'peer' ? 'peer互換性' : '依存指定'} ${range} → ${version} の変更方法を確認してください。`);
    step.dependencyUpdates.push(update);
  }
  if (step.dependencyUpdates.length) step.reasons.push('dependency-update');
  // Unreleased commits ride along with a dependency release; under dependenciesOnly they never start one.
  if (!referenceOnly && step.sourceChanges === 'ahead' && (!dependenciesOnly || step.dependencyUpdates.length)) {
    step.reasons.push('commits-ahead');
  }
  if (!referenceOnly && isPublishable(pkg) && pkg.npm?.published === false) step.reasons.push('unpublished');

  if (pkg.npm?.published && !pkg.npm.versions) {
    issue('incomplete-version-list', '公開済みバージョン一覧がなく、予定バージョンの未使用を確認できません。');
  }
  if (published && pkg.npm?.versions && !versions.includes(published)) {
    issue('inconsistent-registry', 'npm公開版が公開済みバージョン一覧にありません。');
  }
  const prepared = Boolean(current && published && semver.gt(current, published) && !versions.includes(current));
  if (prepared && !referenceOnly) {
    step.reasons.push('prepared-version');
  }

  if (step.reasons.length && current) {
    const base = published && semver.gt(published, current) ? published : current;
    if (prepared) {
      step.nextVersion = current;
      step.versionChange = 'prepared';
    } else if (!pkg.npm?.published && isPublishable(pkg)) {
      step.nextVersion = current;
      step.versionChange = 'initial';
    } else {
      // A release whose only change is a dependency specification is compatible for its own users,
      // unless it changes a peer range they must satisfy themselves. An unknown source baseline may
      // hide changes of its own, so only a confirmed unchanged source qualifies.
      const dependencyOnly = step.sourceChanges === 'none' &&
        step.reasons.every((reason) => reason === 'dependency-update') &&
        !step.dependencyUpdates.some((update) => update.field === 'peerDependencies');
      const increment = semver.prerelease(base) ? 'prerelease' : pkg.repo === APP_REPO || patch || dependencyOnly ? 'patch' : 'minor';
      // Do not implicitly promote an older RC manifest beyond a stable registry version.
      const implicitPromotion = Boolean(semver.prerelease(current) && !semver.prerelease(base));
      let next = implicitPromotion ? null : semver.inc(base, increment);
      while (next && semver.valid(next) && versions.includes(next)) next = semver.inc(next, increment);
      if (next && semver.valid(next)) {
        step.nextVersion = next;
        step.versionChange = increment;
      } else if (implicitPromotion) issue('prerelease-series', 'RC系列より新しい通常版が公開済みのため、同じ系列での更新を計画できません。');
      else issue('version-overflow', `${increment}バージョンを採番できません。`);
    }
    if (step.nextVersion && (semver.prerelease(current) || (published && semver.prerelease(published)))) {
      review('prerelease-channel', `${step.nextVersion} を提案します。プレリリース系列・配布先dist-tagの確認が必要です。`);
    }
  }
  // Relaxing pins is a dependency change too; keepDependencies leaves them for the next dependency release.
  // A step with only test-only updates is no release, so its pins wait for the next one.
  if (step.nextVersion && isPublishable(pkg) && !keepsExactPins(pkg) && !keepDependencies && !onlyTestUpdates(step)) {
    relaxExactPins(pkg, step, names);
  }
  if (pkg.github?.isArchived && step.nextVersion) issue('archived', 'アーカイブ済みrepoの変更・公開は計画できません。');
  if (step.issues.some((entry) => entry.severity === 'blocker')) step.action = 'blocked';
  else if (step.nextVersion || step.dependencyUpdates.length) step.action = isPublishable(pkg) ? 'publish' : 'update-only';
  if (step.action === 'blocked') {
    if (pkg.repo === APP_REPO) {
      step.nextVersion = null;
      step.versionChange = 'none';
    }
    return step;
  }
  try {
    assertAppPolicy(step);
  } catch (error) {
    issue('kamishibai-series', String(error));
    step.action = 'blocked';
    step.nextVersion = null;
    step.versionChange = 'none';
  }
  return step;
}

/** Human-readable preview; JSON output contains the complete machine-readable plan. */
export function formatReleasePlan(plan: ReleasePlan): string {
  const sourceLabels = { none: '変更なし', ahead: '公開版から先行', unknown: '未判定' };
  const lines = [
    `リリース計画: ${plan.target}（${plan.direction === 'downstream' ? '依存元へ伝播・' : ''}計画のみ）`,
    `解析日時: ${plan.snapshot.generatedAt}`,
    `解析SHA-256: ${plan.snapshot.sha256}`,
    `処理順: ${plan.order.join(' → ')}`,
    ...(plan.held ?? []).map((entry) => `保留: ${entry.repo}（${entry.reason}）`),
    '',
  ];
  for (const [index, step] of plan.steps.entries()) {
    lines.push(`${index + 1}. ${step.repository} [${step.action}]`,
      `   SHA: ${step.headSha ?? '不明'}`,
      `   ソース変更: ${sourceLabels[step.sourceChanges]}`,
      `   version: ${step.currentVersion ?? 'なし'} → ${step.nextVersion ?? step.currentVersion ?? 'なし'} (${step.versionChange}) / npm: ${step.publishedVersion ?? '未公開・対象外'}`,
      `   理由: ${step.reasons.join(', ') || '計画上の変更なし'}`);
    if (onlyTestUpdates(step)) lines.push('   テスト専用の依存の更新だけ: 版を上げずにmergeし、公開しません。依存元は公開済みの版のまま');
    for (const update of step.dependencyUpdates) {
      lines.push(`   ${update.field}.${update.name}: ${update.from} → ${update.to ?? '要確認'} (対象 ${update.targetVersion}, ${update.source}${update.pinRelaxed ? ', 固定を範囲へ' : ''})`);
    }
    for (const entry of step.satisfiedDependencies ?? []) {
      lines.push(`   範囲内: ${entry.field}.${entry.name} ${entry.range} が ${entry.targetVersion} を満たすため更新しません`);
    }
    for (const entry of step.issues) lines.push(`   ${entry.severity} [${entry.code}]: ${entry.message}`);
  }
  lines.push('', `公開対象: ${plan.publishTargets.length}件`);
  for (const target of plan.publishTargets) lines.push(`  ${target.name}@${target.version} (${target.repository}, ${target.tag})`);
  const warnings = plan.steps.reduce((count, step) => count + step.issues.filter(issue => issue.severity === 'warning').length, 0);
  if (warnings) lines.push(`警告: ${warnings}件。ソース変更が未判定のrepoは、変更なしと確認されたものではありません。`);
  const reviews = plan.steps.flatMap(step => step.issues).filter(issue => issue.requiresReview).length;
  if (reviews) lines.push(`レビュー必要: ${reviews}件。変更先は計画済みですが、ローカル自動適用は停止します。`);
  lines.push(plan.ready ? '計画生成完了。実行時には現状の再確認・検証・承認が必要です。' : '未解決事項があります。公開対象を含む計画全体の実行を保留してください。');
  return lines.join('\n');
}
