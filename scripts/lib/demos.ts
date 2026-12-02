import type { DashboardWorkspacePackage, DemoProject, PagesStatus, WorkspacePackageCatalog } from './types.ts';
import { publishedWorkRuntime } from './work-runtime.ts';

const TIMEOUT_MS = 15_000;

export async function publishedProject(projectUrl: string, title: string): Promise<DemoProject | null> {
  const url = URL.parse(projectUrl);
  if (url?.protocol !== 'https:' || url.username || url.password) return null;
  try {
    const response = await fetch(projectUrl, {
      headers: { 'user-agent': 'turbowarp-plus-packages', range: 'bytes=0-3' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A 200 HTML fallback is not a project, and the Editor needs CORS access.
    const signature = Buffer.from(await response.arrayBuffer()).subarray(0, 4);
    if (response.ok && response.headers.get('access-control-allow-origin') === '*' &&
        signature.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      return { projectUrl, title };
    }
  } catch {
    // A network failure should not block dashboard collection.
  }
  return null;
}

export async function publishedKamishibaiWorkDemo(projectUrl: string, title: string): Promise<DemoProject | null> {
  const demo = await publishedProject(projectUrl, title);
  return demo ? { ...demo, workRuntime: await publishedWorkRuntime(projectUrl) } : null;
}

/** Use the same public revision the dashboard reports for the repository. */
export async function publishedRepositoryDemo(
  owner: string, repo: string, revision: string | undefined, path: string, title: string,
): Promise<DemoProject | null> {
  if (!revision || !/^[a-f0-9]{40}$/.test(revision)) return null;
  const file = path.split('/').map(encodeURIComponent).join('/');
  const projectUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${revision}/${file}`;
  return publishedProject(projectUrl, title);
}

/** Select the first declared sample that is already downloadable from Pages. */
export async function publishedDemo(manifestText: string | null | undefined, pages: PagesStatus): Promise<DemoProject | null> {
  if (!manifestText || !pages.enabled || !pages.url || pages.live === false) return null;
  let base: URL;
  let samples: unknown;
  try {
    base = new URL(pages.url);
    if (base.protocol !== 'https:') return null;
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    base.search = '';
    base.hash = '';
    samples = JSON.parse(manifestText)?.samples;
  } catch {
    return null;
  }
  if (!Array.isArray(samples)) return null;

  for (const sample of samples) {
    if (!sample || typeof sample.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sample.name)) continue;
    const projectUrl = new URL(`samples/${sample.name}.sb3`, base).href;
    const title = typeof sample.title === 'string' && sample.title.trim() ? sample.title : sample.name;
    const demo = await publishedProject(projectUrl, title);
    if (demo) return demo;
  }
  return null;
}

/** Verify each declared work independently instead of borrowing the collection's demo. */
export async function publishedWorkspaceDemos(
  packages: readonly DashboardWorkspacePackage[], config: WorkspacePackageCatalog, pages: PagesStatus,
): Promise<DashboardWorkspacePackage[]> {
  const base = pages.url ? URL.parse(pages.url) : null;
  if (base && !base.pathname.endsWith('/')) base.pathname += '/';
  return Promise.all(packages.map(async (work) => {
    const path = config.works?.[work.name]?.projectPath;
    const projectUrl = path && pages.enabled && pages.live === true && base?.protocol === 'https:' && !base.username && !base.password
      ? new URL(path, base).href : null;
    return {...work, demo: projectUrl ? await publishedKamishibaiWorkDemo(projectUrl, work.title) : null};
  }));
}
