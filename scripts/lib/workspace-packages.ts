import type { DashboardWorkspacePackage, PackageManifest, WorkspacePackageCatalog } from './types.ts';

/** List private workspaces as children of their shared repository, not as release targets. */
export function workspacePackages(
  manifests: readonly { path: string; text: string }[],
  config: WorkspacePackageCatalog,
  sourceBase: string,
  pagesBase?: string,
): { packages: DashboardWorkspacePackage[]; errors: string[] } {
  const packages = new Map<string, DashboardWorkspacePackage>();
  const errors: string[] = [];
  for (const { path, text } of manifests) {
    let manifest: PackageManifest | null;
    try { manifest = JSON.parse(text); } catch { continue; }
    const name = manifest?.name;
    if (typeof name !== 'string' || !name.startsWith(config.prefix) || manifest?.private !== true) continue;
    if (packages.has(name)) {
      errors.push(`duplicate workspace package: ${name}`);
      continue;
    }
    const work = config.works?.[name];
    const fallback = typeof manifest.description === 'string' ? manifest.description : name;
    packages.set(name, {
      name,
      title: work?.title ?? fallback,
      titleJa: work?.titleJa ?? fallback,
      sourceUrl: new URL(path.replace(/package\.json$/u, ''), sourceBase).href,
      ...(work && pagesBase ? { pageUrl: new URL(work.pagePath, pagesBase).href } : {}),
    });
  }
  for (const name of Object.keys(config.works ?? {})) {
    if (!packages.has(name)) errors.push(`private workspace package not found: ${name}`);
  }
  return { packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name)), errors };
}
