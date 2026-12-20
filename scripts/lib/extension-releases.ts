import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import semver from 'semver';
import {isExtensionPackage, type CatalogState, type EditorCatalog} from './extension-catalog.ts';
import {publishedBuilds, readTrustHistory, type TrustHistory} from './extension-trust.ts';
import {pool} from './github.ts';
import type {DashboardPackage} from './types.ts';

export interface ReleaseSnapshot {
  run: string;
  versions: Record<string, string | null>;
  catalogDigest: string;
  historyDigest: string;
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function snapshot(packages: DashboardPackage[], state: CatalogState, catalog: EditorCatalog,
  history: TrustHistory): ReleaseSnapshot {
  const versions: ReleaseSnapshot['versions'] = {};
  for (const pkg of packages) {
    const name = pkg.npm?.name;
    if (!name || !isExtensionPackage(pkg) || pkg.editorCatalogHold || pkg.github?.isArchived) continue;
    // A fallback must not acknowledge the release which the CDN failed to serve.
    // Intentional exclusions and revocations are re-evaluated by normal catalog builds.
    const selected = state.published.find(record => record.entry.package === name);
    versions[name] = selected?.entry.version ?? (state.failures[name] ? null : pkg.npm?.latest ?? null);
  }
  assert(Object.keys(versions).length, 'Missing official extension candidates');
  for (const entry of catalog.extensions) {
    assert.equal(versions[entry.package], entry.version, 'Release snapshot mismatch: ' + entry.package);
  }
  return {run: history.run, versions, catalogDigest: digest(catalog), historyDigest: digest(history)};
}

export function verifyDeployment(expected: ReleaseSnapshot, catalog: EditorCatalog, value: unknown) {
  const history = readTrustHistory(value, expected.run);
  const listed = new Map(history.extensions.map(build => [build.url, build]));
  const revoked = new Set(history.revoked.map(row => row.sha256));
  for (const {url, sha256, extensionId} of publishedBuilds(catalog, expected.run)) {
    const entry = listed.get(url);
    assert(entry && entry.sha256 === sha256 && entry.extensionId === extensionId && !revoked.has(sha256),
      'Unverified catalog build: ' + url);
  }
  assert.equal(digest(catalog), expected.catalogDigest, 'Stale or incomplete distribution catalog');
  assert.equal(digest(history), expected.historyDigest, 'Stale or incomplete trust history');
}

// Registry metadata can only request a fresh collection. It can never add a digest.
export async function changedReleases({versions}: ReleaseSnapshot, get = fetch) {
  const failures: string[] = [];
  const results = await pool(Object.entries(versions), 5, async ([name, previous]) => {
    assert(/^@kubohiroya\/turbowarp-[a-z0-9-]+$/.test(name), 'Unexpected official package: ' + name);
    try {
      const response = await get('https://registry.npmjs.org/' + name.replace('/', '%2f') + '/latest',
        {signal: AbortSignal.timeout(10000), cache: 'no-store'});
      if (response.status === 404 && previous === null) return;
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      assert(data.name === name && semver.valid(data.version) === data.version && typeof data.version === 'string',
        'Invalid published package');
      if (!data.deprecated && !semver.prerelease(data.version) && data.version !== previous) {
        return name + '@' + data.version;
      }
    } catch (error) {
      failures.push(name + ': ' + String(error));
    }
  });
  return {changes: results.filter(Boolean), failures};
}
