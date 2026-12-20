import { createHash } from 'node:crypto';
import { valid } from 'semver';
import type { WorkRuntimeVersions } from './types.ts';

const appRepository = 'https://github.com/kubohiroya/turbowarp-kamishibai-app';
const appPackage = '@kubohiroya/turbowarp-kamishibai-app';
const maximumArtifactBytes = 128 * 1024 * 1024;

type JsonRecord = Record<string, unknown>;
type Artifact = { path: string; sha256: string; size: number };

function record(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as JsonRecord : undefined;
}

function artifact(value: unknown): Artifact | undefined {
  const entry = record(value);
  if (typeof entry?.path !== 'string' || !/^(?:[\w.-]+\/)*[\w.-]+$/u.test(entry.path) ||
      entry.path.split('/').some(part => part === '.' || part === '..') ||
      typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(entry.sha256) ||
      typeof entry.size !== 'number' || !Number.isSafeInteger(entry.size) ||
      entry.size < 1 || entry.size > maximumArtifactBytes) return undefined;
  return { path: entry.path, sha256: entry.sha256, size: entry.size };
}

function runtimeVersion(runtime: unknown, builder?: unknown): string | undefined {
  const runtimeEntry = record(runtime);
  const builderEntry = record(builder);
  const version = runtimeEntry?.repository === appRepository ? runtimeEntry.version
    : runtime === undefined && builderEntry?.package === appPackage ? builderEntry.version : undefined;
  return typeof version === 'string' && valid(version) === version ? version : undefined;
}

async function json(url: URL, fetchImpl: typeof fetch) {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    return response.ok ? record(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

async function verified(url: URL, expected: Artifact, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(45_000), redirect: 'error' });
    if (!response.ok || !response.body) return false;
    const hash = createHash('sha256');
    const reader = response.body.getReader();
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > expected.size) return false;
        hash.update(value);
      }
      return size === expected.size && hash.digest('hex') === expected.sha256;
    } finally {
      await reader.cancel();
    }
  } catch {
    return false;
  }
}

/** Resolve published files against the generation records served beside them. */
export async function publishedWorkRuntime(projectUrl: string, fetchImpl = fetch): Promise<WorkRuntimeVersions> {
  const project = URL.parse(projectUrl);
  if (!project || project.protocol !== 'https:' || project.username || project.password ||
      project.search || project.hash || !project.pathname.endsWith('.sb3')) return {};
  const base = new URL('./', project);
  const filename = project.pathname.split('/').at(-1);
  const dsl4 = filename?.endsWith('-4.0.sb3') === true;
  const lock = await json(new URL(dsl4 ? 'dsl4-artifacts.lock.json' : 'artifacts.lock.json', base), fetchImpl);
  const manifest = lock ? undefined : await json(new URL('playback-manifest.json', base), fetchImpl);
  const generation = lock ?? manifest;
  if (!generation) return {};
  const legacyPlayer = record(record(lock?.profiles)?.player);
  const legacySb3 = record(legacyPlayer?.sb3);
  const entries = [manifest?.playback, lock?.output, ...Object.values(record(lock?.outputs) ?? {}),
    legacySb3 && { ...legacySb3, path: `${legacyPlayer?.outputName}.sb3` }];
  const sb3 = entries.map(artifact).find(entry => entry?.path === filename);
  const version = runtimeVersion(generation.runtime, lock?.builder);
  const bundledWeb = record(generation.web);
  const web = bundledWeb ?? (lock && dsl4
    ? await json(new URL('dsl4-web-artifacts.lock.json', base), fetchImpl)
    : undefined);
  const webArtifact = artifact(web?.output ?? web);
  const webInput = artifact(web?.input);
  const linkedWeb = webInput !== undefined && sb3 !== undefined &&
    webInput.path === sb3.path && webInput.sha256 === sb3.sha256 && webInput.size === sb3.size;
  const webVersion = runtimeVersion(web?.runtime) ??
    (linkedWeb || (bundledWeb === web && webInput === undefined && webArtifact) ? version : undefined);
  // A packaged Web player still refers to the original, hash-checked build input.
  const delivery = record(record(generation.deliveries)?.[filename ?? '']);
  const delivered = artifact(delivery);
  const download = generation.deliveries === undefined ? sb3 :
    delivered && delivered.path === filename && sb3 && delivery?.inputSha256 === sb3.sha256 ? delivered : undefined;
  const [sb3Verified, webVerified] = await Promise.all([
    download && version ? verified(project, download, fetchImpl) : false,
    webArtifact && webVersion && webArtifact.path.endsWith('/index.html')
      ? verified(new URL(webArtifact.path, base), webArtifact, fetchImpl) : false,
  ]);
  return {
    ...(sb3Verified && version ? { sb3: version } : {}),
    ...(webVerified && webVersion ? { web: webVersion } : {}),
  };
}
