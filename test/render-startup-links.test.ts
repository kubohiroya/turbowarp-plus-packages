import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadCatalog } from '../scripts/lib/catalog.ts';

const project = fileURLToPath(new URL('..', import.meta.url));
const cdn = (repo: string, file: string) => `https://cdn.jsdelivr.net/npm/@kubohiroya/${repo}@1.2.3/dist/${file}.js`;

test('extensions that need setup link to the published build with their blocks on', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-startup-'));
  try {
    const catalog = await loadCatalog(join(project, 'catalog.yaml'));
    const linked = catalog.entries.filter((entry) => entry.startupLink);
    assert.deepEqual(linked.map((entry) => entry.repo).sort(), ['turbowarp-binary-data', 'turbowarp-document-data',
      'turbowarp-realtime-motion-capture', 'turbowarp-time-space-sync', 'turbowarp-webrtc-qrcode-pairing']);
    const packages = catalog.entries.map((entry) => ({
      repo: entry.repo, label: entry.label, category: entry.category, dashboardGroup: entry.dashboardGroup,
      availability: entry.availability, startupLink: entry.startupLink, note: null, errors: [],
      npm: {name: entry.npm, published: true, latest: '1.2.3'},
    }));
    const extensions = catalog.entries.filter((entry) => entry.npm).map((entry) => ({
      id: entry.repo, package: entry.npm, version: '1.2.3', url: cdn(entry.repo, 'main'), dependencies: [],
      // A release without the build must not leave a dead link.
      ...(entry.availability === 'setup' && entry.repo !== 'turbowarp-binary-data'
        ? {variants: [{url: cdn(entry.repo, 'main.startup-flags'), sha256: ''}]} : {}),
    }));
    for (const directory of ['scripts/lib', 'data', 'site']) await mkdir(join(root, directory), {recursive: true});
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await symlink(join(project, 'node_modules'), join(root, 'node_modules'));
    for (const file of ['render.ts', 'lib/relationships.ts', 'lib/resource-display.ts']) {
      await copyFile(join(project, 'scripts', file), join(root, 'scripts', file));
    }
    await writeFile(join(root, 'site/extensions-v1.json'), JSON.stringify({schemaVersion: 1, extensions}));
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify({
      owner: catalog.owner, scope: catalog.scope, generatedAt: '2026-12-25', site: {}, categories: catalog.categories, packages,
    }));
    const result = spawnSync(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], {
      cwd: project, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    const html = await readFile(join(root, 'site/extensions.html'), 'utf8');
    const row = (repo: string) => html.split(`data-repo="${repo}"`)[1]!.split('</tr>')[0]!;
    const opened = (repo: string) => {
      const href = row(repo).match(/class="startup-link" href="([^"]+)"/)?.[1];
      return href ? new URL(href.replaceAll('&amp;', '&')).searchParams.getAll('extension') : null;
    };
    assert.deepEqual(opened('turbowarp-document-data'), [cdn('turbowarp-document-data', 'main.startup-flags')]);
    assert.deepEqual(opened('turbowarp-webrtc-qrcode-pairing'), [cdn('turbowarp-webrtc', 'main'),
      cdn('turbowarp-camera-source', 'main'), cdn('turbowarp-zxing', 'main'),
      cdn('turbowarp-webrtc-qrcode-pairing', 'main.startup-flags')]);
    assert.match(row('turbowarp-time-space-sync'), /時刻のずれを調べる機能だけです/);
    assert.deepEqual(opened('turbowarp-realtime-motion-capture'), [cdn('turbowarp-camera-source', 'main'),
      cdn('turbowarp-realtime-motion-capture', 'main.startup-flags')]);
    for (const repo of ['turbowarp-binary-data', 'turbowarp-named-data']) {
      assert.equal(opened(repo), null, repo);
      assert.match(row(repo), /使い方の説明を見て/);
    }
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
