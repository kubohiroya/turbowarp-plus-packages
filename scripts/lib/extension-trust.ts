import type {EditorCatalog} from './extension-catalog.ts';

interface Build {
  extensionId: string;
  url: string;
  sha256: string;
  run: string;
}

interface Revocation {
  sha256: string;
  reason: string;
}

// The existing catalog reader requires unique IDs and caps variants per entry.
// Give each URL its own row. Only the trust reader sees these rows.
export interface TrustHistory {
  schemaVersion: 1;
  run: string;
  buildCount: number;
  extensions: (Build & {id: string})[];
  revoked: Revocation[];
}

const digest = /^[a-f0-9]{64}$/;
const runId = /^(?:[1-9]\d*|local)$/;
const official = /^https:\/\/cdn\.jsdelivr\.net\/npm\/@kubohiroya\/turbowarp-[a-z0-9-]+@\d+\.\d+\.\d+\/(?:[\w.-]+\/)*[\w.-]+\.js$/;

function checkBuild({extensionId, url, sha256, run}: Build) {
  if (typeof url !== 'string' || !official.test(url) || new URL(url).href !== url ||
      typeof extensionId !== 'string' || !/^[a-zA-Z0-9]+$/.test(extensionId) ||
      typeof sha256 !== 'string' || !digest.test(sha256) || typeof run !== 'string' || !runId.test(run)) {
    throw new Error(`Invalid official extension build: ${url}`);
  }
}

export function publishedBuilds(catalog: EditorCatalog, run: string): Build[] {
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.extensions)) throw new Error('Invalid distribution catalog');
  return catalog.extensions.flatMap(entry => [entry, ...(entry.variants ?? [])].map(({url, sha256}) => {
    if (!url.startsWith(`https://cdn.jsdelivr.net/npm/${entry.package}@${entry.version}/`)) {
      throw new Error(`Build does not belong to the published package: ${url}`);
    }
    const build = {extensionId: entry.id, url, sha256, run};
    checkBuild(build);
    return build;
  }));
}

export function readTrustHistory(value: unknown, expectedRun: string): TrustHistory {
  const history = value as TrustHistory;
  if (history?.schemaVersion !== 1 || history.run !== expectedRun || !Array.isArray(history.extensions) ||
      !Array.isArray(history.revoked) || history.buildCount !== history.extensions.length ||
      (!history.extensions.length && !history.revoked.length)) {
    throw new Error(`Missing or stale extension trust history for run ${expectedRun}`);
  }
  for (const build of history.extensions) {
    checkBuild(build);
    if (expectedRun !== 'local' && build.run === 'local') throw new Error('Local build in production history');
  }
  return history;
}

/** Carry forward independent of distribution holds, changing dependencies and the CDN fallback cache. */
export function extendTrustHistory(
  catalog: EditorCatalog, run: string, restored: Build[], revocations: Revocation[], previous?: TrustHistory,
): TrustHistory {
  if (typeof run !== 'string' || !runId.test(run) || !Array.isArray(restored) || !Array.isArray(revocations)) throw new Error('Invalid trust inputs');
  const revoked = new Map<string, Revocation>();
  for (const {sha256, reason} of [...(previous?.revoked ?? []), ...revocations]) {
    if (typeof sha256 !== 'string' || !digest.test(sha256) || typeof reason !== 'string' || !reason.trim()) {
      throw new Error('A revocation requires a SHA-256 and a reason');
    }
    revoked.set(sha256, {sha256, reason});
  }
  const builds = new Map<string, Build>();
  for (const build of [...restored, ...(previous?.extensions ?? []), ...publishedBuilds(catalog, run)]) {
    checkBuild(build);
    const {url, extensionId, sha256, run: source} = build;
    if (run !== 'local' && source === 'local') throw new Error('Local build in production history');
    const known = builds.get(url);
    if (known && (known.sha256 !== sha256 || known.extensionId !== extensionId)) {
      throw new Error(`Conflicting official extension build: ${url}`);
    }
    if (!known) builds.set(url, {url, extensionId, sha256, run: source});
  }
  const extensions = [...builds.values()].filter(build => !revoked.has(build.sha256))
    .map((build, index) => ({id: `build${index}`, ...build}));
  return {schemaVersion: 1, run, buildCount: extensions.length, extensions, revoked: [...revoked.values()]};
}

// The library treats every installable item as trusted. Remove withdrawn code and
// packages that could no longer install all their dependencies before publication.
export function installableCatalog(catalog: EditorCatalog, revoked: readonly Revocation[]): EditorCatalog {
  if (!revoked.length) return catalog;
  const denied = new Set(revoked.map(item => item.sha256));
  let entries = catalog.extensions.filter(entry => !denied.has(entry.sha256));
  while (true) {
    const ids = new Set(entries.map(item => item.id));
    const kept = entries.filter(item => item.dependencies.every(id => ids.has(id)));
    if (kept.length === entries.length) break;
    entries = kept;
  }
  return {...catalog, extensions: entries.map(entry => entry.variants ?
    {...entry, variants: entry.variants.filter(item => !denied.has(item.sha256))} : entry)};
}
