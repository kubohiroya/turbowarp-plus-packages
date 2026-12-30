import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import type { Catalog, CatalogEntry, RawCatalog } from './types.ts';

const DEFAULT_LOCAL_PROTOCOLS = ['file:', 'link:', 'workspace:', 'portal:', 'patch:'];

/**
 * Reads catalog.yaml and flattens it into the list of entries the collector
 * walks. The catalog is the only hand-maintained input: everything else is
 * derived from the GitHub and npm APIs.
 */
export async function loadCatalog(path = 'catalog.yaml'): Promise<Catalog> {
  const raw = parse(await readFile(path, 'utf8')) as RawCatalog;

  if (!raw?.owner) throw new Error(`${path}: "owner" is required`);
  if (!Array.isArray(raw.categories)) throw new Error(`${path}: "categories" must be a list`);

  const scope = raw.scope ?? `@${raw.owner}`;
  const overrides = raw.overrides ?? {};
  const entries: CatalogEntry[] = [];
  const seen = new Map<string, string>();

  for (const category of raw.categories) {
    if (!category.id) throw new Error(`${path}: every category needs an "id"`);
    for (const repo of category.packages ?? []) {
      if (seen.has(repo)) {
        throw new Error(`${path}: "${repo}" is listed in both "${seen.get(repo)}" and "${category.id}"`);
      }
      seen.set(repo, category.id);

      const override = overrides[repo] ?? {};
      if (override.dashboardGroup !== undefined &&
        !['extensions', 'infrastructure'].includes(override.dashboardGroup)) {
        throw new Error(`${path}: "dashboardGroup" for "${repo}" must be extensions or infrastructure`);
      }
      if (override.availability !== undefined && !['setup', 'unimplemented'].includes(override.availability)) {
        throw new Error(`${path}: "availability" for "${repo}" must be setup or unimplemented`);
      }
      if (override.startupLink !== undefined) {
        const {with: before, note, editorHold} = override.startupLink ?? {};
        if (override.availability !== 'setup' || !override.startupLink ||
          (before !== undefined && (!Array.isArray(before) || !before.length || before.some((name) => typeof name !== 'string'))) ||
          (editorHold !== undefined && (typeof editorHold !== 'string' || !editorHold.trim())) ||
          (note !== undefined && (typeof note?.en !== 'string' || !note.en.trim() || typeof note.ja !== 'string' || !note.ja.trim()))) {
          throw new Error(`${path}: "startupLink" for "${repo}" requires availability: setup, repository names and an English/Japanese note`);
        }
      }
      if (override.application !== undefined && override.application !== true) {
        throw new Error(`${path}: "application" for "${repo}" may only be true`);
      }
      if (override.buildSource && override.buildSource !== 'fixed-editor-gui') {
        throw new Error(`${path}: unsupported buildSource for "${repo}"`);
      }
      if (override.pages !== undefined && override.pages !== false) {
        throw new Error(`${path}: "pages" for "${repo}" may only be false`);
      }
      if (override.pagesUrl !== undefined) {
        const url = typeof override.pagesUrl === 'string' ? URL.parse(override.pagesUrl) : null;
        if (!override.application || override.pages === false || !url || url.username || url.password ||
          url.origin !== `https://${raw.owner.toLowerCase()}.github.io` || url.protocol !== 'https:') {
          throw new Error(`${path}: "pagesUrl" for "${repo}" requires an app with Pages enabled and an HTTPS URL on ${raw.owner}.github.io`);
        }
      }
      if (override.demoPath !== undefined && (typeof override.demoPath !== 'string' ||
        !/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.sb3$/.test(override.demoPath))) {
        throw new Error(`${path}: "demoPath" for "${repo}" must be a repository-relative SB3 path`);
      }
      if (override.demoUrl !== undefined) {
        const url = typeof override.demoUrl === 'string' ? URL.parse(override.demoUrl) : null;
        if (url?.protocol !== 'https:' || url.username || url.password || !url.pathname.endsWith('.sb3') || override.demoPath) {
          throw new Error(`${path}: "demoUrl" for "${repo}" must be a public HTTPS SB3 URL without demoPath`);
        }
      }
      if (override.editorCatalogHold !== undefined &&
        (typeof override.editorCatalogHold !== 'string' || !override.editorCatalogHold.trim())) {
        throw new Error(`${path}: "editorCatalogHold" for "${repo}" must say why it is held`);
      }
      if (override.releaseHold !== undefined &&
        (typeof override.releaseHold !== 'string' || !override.releaseHold.trim())) {
        throw new Error(`${path}: "releaseHold" for "${repo}" must say why it is held`);
      }
      if (override.testOnlyDependencies !== undefined && (!Array.isArray(override.testOnlyDependencies) ||
        !override.testOnlyDependencies.length ||
        override.testOnlyDependencies.some((name: unknown) => typeof name !== 'string' || !name.trim()))) {
        throw new Error(`${path}: "testOnlyDependencies" for "${repo}" must list package names`);
      }
      if (override.pinnedManifests !== undefined && (!override.pinnedManifests ||
        typeof override.pinnedManifests !== 'object' || Array.isArray(override.pinnedManifests) ||
        !Object.keys(override.pinnedManifests).length ||
        Object.entries(override.pinnedManifests).some(([file, reason]) =>
          !/^(?:[\w-][\w.-]*\/)+package\.json$/u.test(file) || typeof reason !== 'string' || !reason.trim()))) {
        throw new Error(`${path}: "pinnedManifests" for "${repo}" must map nested package.json paths to the reason they are pinned`);
      }
      if (override.npmReason !== undefined && (override.npm !== false ||
        !override.npmReason || typeof override.npmReason.en !== 'string' || !override.npmReason.en.trim() ||
        typeof override.npmReason.ja !== 'string' || !override.npmReason.ja.trim())) {
        throw new Error(`${path}: npmReason for "${repo}" requires npm: false and English/Japanese reasons`);
      }
      if (override.workPageUrl !== undefined) {
        const workPage = typeof override.workPageUrl === 'string' ? URL.parse(override.workPageUrl) : null;
        if (workPage?.protocol !== 'https:' || workPage.username || workPage.password) {
          throw new Error(`${path}: workPageUrl for "${repo}" must be a public HTTPS URL`);
        }
      }
      const workspace = override.workspacePackages;
      if (override.practiceFor !== undefined && (category.id !== 'kamishibai' || !override.workPageUrl ||
        !override.workTitle || !category.packages?.includes(override.practiceFor) ||
        !overrides[override.practiceFor]?.workPageUrl || overrides[override.practiceFor]?.practiceFor !== undefined)) {
        throw new Error(`${path}: practiceFor for "${repo}" must reference a top-level Kamishibai work`);
      }
      if (override.workTitle !== undefined && (!override.workPageUrl ||
        !override.workTitle || typeof override.workTitle.en !== 'string' || !override.workTitle.en.trim() ||
        typeof override.workTitle.ja !== 'string' || !override.workTitle.ja.trim())) {
        throw new Error(`${path}: workTitle for "${repo}" requires workPageUrl and English/Japanese titles`);
      }
      if (workspace !== undefined) {
        if (!workspace || typeof workspace.prefix !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*-$/u.test(workspace.prefix)) {
          throw new Error(`${path}: invalid workspace package prefix for "${repo}"`);
        }
        if (workspace.works !== undefined && (!workspace.works || typeof workspace.works !== 'object' ||
          Array.isArray(workspace.works) || Object.entries(workspace.works).some(([name, work]) =>
            !name.startsWith(workspace.prefix) || !/^[a-z0-9-]+$/u.test(name) || !work ||
            typeof work.title !== 'string' || !work.title.trim() ||
            typeof work.titleJa !== 'string' || !work.titleJa.trim() ||
            typeof work.pagePath !== 'string' || !/^(?:[a-z0-9-]+\/)+(?:#[a-z0-9-]+)?$/u.test(work.pagePath) ||
            (work.projectPath !== undefined && (typeof work.projectPath !== 'string' ||
              !/^(?:[a-z0-9-]+\/)+[a-z0-9][a-z0-9.-]*\.sb3$/u.test(work.projectPath)))))) {
          throw new Error(`${path}: invalid workspace work listing for "${repo}"`);
        }
      }
      entries.push({
        repo,
        category: category.id,
        ...(override.dashboardGroup ? { dashboardGroup: override.dashboardGroup } : {}),
        ...(override.availability ? { availability: override.availability } : {}),
        ...(override.startupLink ? { startupLink: override.startupLink } : {}),
        ...(override.application ? { application: true as const } : {}),
        npm: override.npm === false ? null : (override.npm ?? `${scope}/${repo}`),
        pages: override.pages !== false,
        ...(override.pagesUrl ? { pagesUrl: override.pagesUrl } : {}),
        ...(override.workPageUrl ? { workPageUrl: override.workPageUrl } : {}),
        ...(override.practiceFor ? { practiceFor: override.practiceFor } : {}),
        ...(override.workTitle ? { workTitle: override.workTitle } : {}),
        ...(workspace ? { workspacePackages: workspace } : {}),
        ...(override.demoPath ? { demoPath: override.demoPath } : {}),
        ...(override.demoUrl ? { demoUrl: override.demoUrl } : {}),
        ...(override.npmReason ? { npmReason: override.npmReason } : {}),
        note: override.note ?? null,
        label: override.label ?? repo,
        // Summaries are read from the repository's own READMEs; these only
        // exist for the cases where that text does not suit a table cell.
        description: override.description ?? null,
        descriptionJa: override.descriptionJa ?? null,
        ...(override.buildSource ? { buildSource: override.buildSource } : {}),
        ...(override.editorCatalogHold ? { editorCatalogHold: override.editorCatalogHold.trim() } : {}),
        ...(override.releaseHold ? { releaseHold: override.releaseHold.trim() } : {}),
        ...(override.pinnedManifests ? { pinnedManifests: { ...override.pinnedManifests } } : {}),
        ...(override.testOnlyDependencies ? { testOnlyDependencies: [...override.testOnlyDependencies] } : {}),
      });
    }
  }

  for (const [repo, { startupLink }] of Object.entries(overrides)) {
    const unknown = startupLink?.with?.find((name) => !seen.has(name));
    if (unknown) throw new Error(`${path}: "startupLink" for "${repo}" names "${unknown}", which is not listed`);
  }

  for (const repo of Object.keys(overrides)) {
    if (!seen.has(repo)) {
      throw new Error(`${path}: override for "${repo}" does not match any listed package`);
    }
  }

  return {
    owner: raw.owner,
    scope,
    site: raw.site ?? {},
    localProtocols: raw.localProtocols ?? DEFAULT_LOCAL_PROTOCOLS,
    categories: raw.categories.map(({ id, title, titleJa, description, descriptionJa }) => ({
      id,
      title,
      titleJa: titleJa ?? null,
      description: description ?? null,
      descriptionJa: descriptionJa ?? null,
    })),
    entries,
    /** npm package name -> repo name, for spotting in-family dependencies. */
    npmToRepo: new Map(entries.flatMap((e) => e.npm ? [[e.npm, e.repo] as const] : [])),
  };
}
