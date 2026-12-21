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

const digest = /^[a-f0-9]{64}$/;
const runId = /^(?:[1-9]\d*|local)$/;
const official = /^https:\/\/cdn\.jsdelivr\.net\/npm\/@kubohiroya\/turbowarp-[a-z0-9-]+@(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\/(?:[\w.-]+\/)*[\w.-]+\.js$/;

function checkBuild({extensionId, url, sha256, run}: Build) {
  if (typeof url !== 'string' || !official.test(url) || new URL(url).href !== url ||
      typeof extensionId !== 'string' || !/^[a-zA-Z0-9]+$/.test(extensionId) ||
      typeof sha256 !== 'string' || !digest.test(sha256) || typeof run !== 'string' || !runId.test(run)) {
    throw new Error(`Invalid official extension build: ${url}`);
  }
}

export function publishedBuilds(catalog: EditorCatalog, run: string): Build[] {
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.extensions)) throw new Error('Invalid distribution catalog');
  const seen = new Set<string>();
  return catalog.extensions.flatMap(entry => [entry, ...(entry.variants ?? [])].map(({url, sha256}) => {
    if (!url.startsWith(`https://cdn.jsdelivr.net/npm/${entry.package}@${entry.version}/`)) {
      throw new Error(`Build does not belong to the published package: ${url}`);
    }
    if (seen.has(url)) throw new Error('Duplicate extension URL: ' + url);
    seen.add(url);
    const build = {extensionId: entry.id, url, sha256, run};
    checkBuild(build);
    return build;
  }));
}

export function validateRevocations(rows: Revocation[]) {
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.sha256 !== 'string' ||
      !digest.test(row.sha256) || typeof row.reason !== 'string' || !row.reason.trim())) {
    throw new Error('A revocation requires a SHA-256 and a reason');
  }
  return new Set(rows.map(row => row.sha256));
}

// The library treats every installable item as trusted. Remove withdrawn code and
// packages that could no longer install all their dependencies before publication.
export function installableCatalog(catalog: EditorCatalog, revoked: Revocation[]): EditorCatalog {
  const denied = validateRevocations(revoked);
  let entries = catalog.extensions.filter(entry => !denied.has(entry.sha256));
  while (true) {
    const ids = new Set(entries.map(item => item.id));
    const kept = entries.filter(item => item.dependencies.every(id => ids.has(id)));
    if (kept.length === entries.length) break;
    entries = kept;
  }
  return {...catalog, revoked: [...denied].sort(), extensions: entries.map(entry => entry.variants ?
    {...entry, variants: entry.variants.filter(item => !denied.has(item.sha256))} : entry)};
}
