import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {isExtensionPackage, type CatalogState, type EditorCatalog} from './extension-catalog.ts';
import {publishedBuilds} from './extension-distribution.ts';

import type {DashboardPackage} from './types.ts';

export interface ReleaseSnapshot {
  run: string;
  versions: Record<string, string | null>;
  catalogDigest: string;
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function snapshot(packages: DashboardPackage[], state: CatalogState, catalog: EditorCatalog,
  run: string): ReleaseSnapshot {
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
  return {run, versions, catalogDigest: digest(catalog)};
}

export function verifyDeployment(expected: ReleaseSnapshot, catalog: EditorCatalog) {
  assert.equal(digest(catalog), expected.catalogDigest, 'Stale or incomplete distribution catalog');
  assert(Array.isArray(catalog.revoked) && catalog.revoked.every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)),
    'Invalid revocation policy');
  const denied = new Set(catalog.revoked);
  for (const {url, sha256} of publishedBuilds(catalog, expected.run)) {
    assert(!denied.has(sha256), 'Revoked extension build: ' + url);
  }
}

export async function readDeployment(run: string, get = fetch, retries = 4) {
  for (let attempt = 0; ; attempt++) {
    try {
      const read = async (file: string) => {
        const response = await get(`https://kubohiroya.github.io/turbowarp-plus-packages/${file}?run=${run}&attempt=${attempt}`,
          {cache: 'no-store', signal: AbortSignal.timeout(15000)});
        assert(response.ok, file + ': HTTP ' + response.status);
        return response.json();
      };
      const [snapshot, catalog]: [ReleaseSnapshot, EditorCatalog] =
        await Promise.all([read('extension-releases-v1.json'), read('extensions-v1.json')]);
      assert.equal(snapshot.run, run, 'Pages has not served the expected release yet');
      verifyDeployment(snapshot, catalog);
      return {snapshot, catalog};
    } catch (error) {
      if (attempt >= retries) throw error;
      await wait(15000);
    }
  }
}

export function verifyRelease({snapshot, catalog}: Awaited<ReturnType<typeof readDeployment>>, name: string, version: string) {
  assert.equal(snapshot.versions[name], version, name + ': 安定版が配信に反映されていません。');
  const entries = catalog.extensions.filter(item => item.package === name);
  assert(entries.length > 0 && entries.every(item => item.version === version),
    name + '@' + version + ': 公式拡張の掲載が見つかりません。');
}
