import semver from 'semver';
import type { DeclaredDependency, PackageManifest, RangeVerdict } from './types.ts';

export const DEPENDENCY_KINDS = {
  dependencies: 'prod',
  peerDependencies: 'peer',
  optionalDependencies: 'optional',
  devDependencies: 'dev',
} as const;

const UNRESOLVABLE = /^(git(\+|:)|github:|npm:|https?:|file$)/;

/**
 * A range that points somewhere on this machine rather than at the registry.
 * These are fine while developing and wrong once published, so they get a 💀.
 */
export function isLocalRange(range: string | null | undefined, localProtocols: readonly string[]) {
  if (!range) return false;
  if (localProtocols.some((protocol) => range.startsWith(protocol))) return true;
  return range.startsWith('./') || range.startsWith('../') || range.startsWith('/');
}

/**
 * Decides what to say about one declared range, given every version the
 * registry has for that package.
 *
 * `versions` is null when the package is not on the registry at all.
 * Returns { local, stale, unresolvable, missing, latest, wanted, behind }.
 */
export function evaluateRange({ range, versions, localProtocols = [] }: {
  range: string;
  versions: string[] | null;
  localProtocols?: readonly string[];
}): RangeVerdict {
  if (isLocalRange(range, localProtocols)) {
    return { local: true, stale: false };
  }

  if (UNRESOLVABLE.test(range) || !semver.validRange(range, { loose: true })) {
    return { local: false, stale: false, unresolvable: true };
  }

  if (!versions) {
    return { local: false, stale: false, missing: true };
  }

  const stable = versions.filter((v) => !semver.prerelease(v));
  let latest =
    semver.maxSatisfying(stable.length ? stable : versions, '*', { includePrerelease: true }) ?? null;
  const wanted = semver.maxSatisfying(versions, range, { loose: true }) ?? null;

  // Some vendors use a prerelease-shaped name for newer production artifacts.
  // Never call a selected newer version stale relative to an older stable release.
  if (latest && wanted && semver.gt(wanted, latest)) latest = wanted;

  if (!latest) return { local: false, stale: false, missing: true };

  const stale = !semver.satisfies(latest, range, { loose: true });
  return {
    local: false,
    stale,
    latest,
    wanted,
    behind: stale && wanted ? semver.diff(wanted, latest) : null,
  };
}

/**
 * Picks the dependencies worth showing out of a package.json.
 *
 * Dev dependencies only make the list when they are one of our own packages:
 * that is how the build tooling shows up as an upstream of every extension,
 * without dragging in every linter and test runner.
 */
export function declaredDependencies(
  manifest: PackageManifest | null,
  isFamily: (name: string) => boolean,
  catalogTestOnly: readonly string[] = [],
): DeclaredDependency[] {
  const declared: DeclaredDependency[] = [];
  const testOnly = new Set([...testOnlyDependencyNames(manifest), ...catalogTestOnly]);
  for (const field of Object.keys(DEPENDENCY_KINDS) as (keyof typeof DEPENDENCY_KINDS)[]) {
    const kind = DEPENDENCY_KINDS[field];
    for (const [name, range] of Object.entries(manifest?.[field] ?? {})) {
      const family = isFamily(name);
      if (kind === 'dev' && !family) continue;
      declared.push({ name, range, kind, family, ...(kind === 'dev' && testOnly.has(name) ? { testOnly: true as const } : {}) });
    }
  }
  return declared;
}

function testOnlyDependencyNames(manifest: PackageManifest | null): string[] {
  const names = manifest?.turbowarpPlus?.testOnlyDependencies;
  return Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : [];
}

/**
 * Mistakes in a test-only declaration: package.json `turbowarpPlus.testOnlyDependencies`, or the
 * repository's `testOnlyDependencies` in catalog.yaml. A name that is not a devDependency would be
 * silently ignored, so it is reported instead: the planner would keep republishing for it.
 */
export function testOnlyDependencyProblems(manifest: PackageManifest | null, catalogTestOnly: readonly string[] = []): string[] {
  const declared = manifest?.turbowarpPlus?.testOnlyDependencies;
  if (declared !== undefined && (!Array.isArray(declared) || declared.some(name => typeof name !== 'string'))) {
    return ['package.json: turbowarpPlus.testOnlyDependencies must be an array of package names'];
  }
  const problems: string[] = [];
  const sources: [string, readonly string[]][] = [
    ['package.json: turbowarpPlus.testOnlyDependencies', declared ?? []],
    ['catalog.yaml: testOnlyDependencies', catalogTestOnly],
  ];
  for (const [source, names] of sources) for (const name of names) {
    if (!Object.hasOwn(manifest?.devDependencies ?? {}, name)) {
      problems.push(`${source} names ${name}, which is not a devDependency`);
    }
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
      if (Object.hasOwn(manifest?.[field] ?? {}, name)) {
        problems.push(`${source}: ${name} is test-only but also listed in ${field}`);
      }
    }
  }
  return problems;
}

/** package.json files below the repository root that are part of the repository's own source. */
export function nestedManifestPaths(paths: readonly string[]): string[] {
  return paths.filter((path) => path.endsWith('/package.json') &&
    !/(^|\/)(node_modules|fixtures?|test|tests|__fixtures__)\//u.test(path));
}

/**
 * Family dependencies declared outside the root package.json.
 *
 * The release plan reads only the root manifest, so a family version pinned in a nested
 * manifest is never updated by a dependency release and silently stays old. Each one is
 * reported, so it is moved to the root instead of being missed. A manifest that pins its
 * versions on purpose, such as a template learners copy, is listed with the reason under
 * `pinnedManifests` in catalog.yaml; a listed path that no longer exists is reported.
 */
export function nestedFamilyDependencies(
  manifests: readonly { path: string; text: string }[],
  isFamily: (name: string) => boolean,
  pinned: Readonly<Record<string, string>> = {},
): string[] {
  const problems: string[] = Object.keys(pinned)
    .filter((path) => !manifests.some((manifest) => manifest.path === path))
    .map((path) => `catalog.yaml: pinnedManifests names ${path}, which is not in the repository`);
  for (const { path, text } of manifests) {
    let manifest: PackageManifest;
    try { manifest = JSON.parse(text); } catch { problems.push(`${path}: package.json is not valid JSON`); continue; }
    if (Object.hasOwn(pinned, path)) continue;
    const names = declaredDependencies(manifest, isFamily).filter((entry) => entry.family)
      .map((entry) => `${entry.name}@${entry.range}`);
    if (names.length) problems.push(`${path}: family dependencies outside the root package.json are not updated by dependency releases; declare them at the root: ${names.join(', ')}`);
  }
  return problems;
}
