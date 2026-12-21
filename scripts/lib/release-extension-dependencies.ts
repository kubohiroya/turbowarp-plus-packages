import { declaredDependencyIds, OFFICIAL_EXTENSION_CATALOG_URL, readKnownExtensions, unknownDependencyIds,
  type KnownExtensions } from './extension-catalog.ts';
import type { ReleasePlan } from './release-plan.ts';

/** Reads a file of a repository at a commit, as the release dry-run does. */
type ReadSource = (repository: string, sha: string, file: string) => string;

/** One step that publishes a package declaring the extension IDs its extensions need. */
export interface DeclaredDependencies {
  repo: string;
  name: string | null;
  ids: string[];
}

/**
 * The declared extension dependencies of every package this plan publishes, read from
 * `package.json` at the plan's input SHA. Steps that do not publish are left out: what they
 * merge reaches npm only through a later plan, which checks it then.
 */
export function plannedDependencyDeclarations(plan: ReleasePlan, read: ReadSource): DeclaredDependencies[] {
  const declarations: DeclaredDependencies[] = [];
  const errors: string[] = [];
  for (const step of plan.steps) {
    if (step.action !== 'publish' || !step.headSha) continue;
    try {
      const ids = declaredDependencyIds(JSON.parse(read(step.repository, step.headSha, 'package.json')));
      if (ids.length) declarations.push({ repo: step.repo, name: step.name, ids });
    } catch (error) { errors.push(`${step.repo}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (errors.length) throw new Error(`拡張の依存宣言を読めません。公開は開始しません。\n${errors.join('\n')}`);
  return declarations;
}

/**
 * Stop a plan before anything is published when a package declares an extension ID that the
 * official catalog does not list, nor will once this plan is published.
 *
 * Extensions the plan republishes are already in the catalog. An extension published for the
 * first time has no ID there yet, and its ID is only in its built header, so it is named with
 * `newExtensionIds`. That is accepted only when the plan publishes a package the catalog does not
 * list yet, or a typo could be waved through the same way.
 */
export function checkDeclaredDependencies(declarations: DeclaredDependencies[], known: KnownExtensions,
  plan: ReleasePlan, newExtensionIds: readonly string[] = []): void {
  const extra = newExtensionIds.filter(id => !known.ids.has(id));
  const newPackages = plan.steps.filter(step => step.action === 'publish' && step.name && !known.packages.has(step.name));
  if (extra.length && !newPackages.length) {
    throw new Error(`--new-extension-id ${extra.join(', ')} は、公式カタログにまだない拡張パッケージを公開する計画でだけ指定できます。`);
  }
  const ids = new Set([...known.ids, ...extra]);
  const problems = declarations.flatMap(({ repo, ids: declared }) =>
    unknownDependencyIds(declared, ids).map(id => `${repo}: ${id}`));
  if (problems.length) {
    throw new Error('公式カタログにない拡張IDを依存として宣言しています（turbowarpExtension.catalog[].dependencies）。' +
      `公開は開始しません。\n${problems.join('\n')}`);
  }
}

/** What the dry-run reports of the check. */
export interface DependencyCheckSummary {
  catalog: string;
  /** Repositories whose declared dependencies were checked; empty when the plan publishes none. */
  checked: string[];
  newExtensionIds?: string[];
}

/**
 * Read the declarations at the input SHAs and check them against the official catalog. The
 * catalog is fetched only when some published package declares dependencies.
 */
export async function verifyExtensionDependencies(plan: ReleasePlan, read: ReadSource, {
  catalog = OFFICIAL_EXTENSION_CATALOG_URL, newExtensionIds = [], load = readKnownExtensions,
}: { catalog?: string; newExtensionIds?: string[]; load?: (source: string) => Promise<KnownExtensions> } = {}): Promise<DependencyCheckSummary> {
  const declarations = plannedDependencyDeclarations(plan, read);
  if (declarations.length) {
    let known: KnownExtensions;
    try { known = await load(catalog); } catch (error) {
      throw new Error(`拡張の依存宣言を照合する公式カタログを読めません。公開は開始しません。${error instanceof Error ? error.message : String(error)}`);
    }
    checkDeclaredDependencies(declarations, known, plan, newExtensionIds);
  }
  return { catalog, checked: declarations.map(({ repo }) => repo), ...(newExtensionIds.length ? { newExtensionIds } : {}) };
}
