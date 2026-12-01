import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { loadCatalog } from '../scripts/lib/catalog.ts';
import { workspacePackages } from '../scripts/lib/workspace-packages.ts';

test('lists private workspace samples separately from standalone repositories', async () => {
  const catalog = await loadCatalog();
  const prefix = 'turbowarp-kamishibai-samples-';
  const repo = catalog.entries.find(({ repo }) => repo === 'turbowarp-kamishibai-samples')!;
  assert.equal(repo.npm, null);
  const standalone = catalog.entries.filter(({ repo }) => repo.startsWith(prefix));
  assert.deepEqual(standalone.map(entry => entry.repo), [prefix + 'earthquake', prefix + 'my-urashima']);
  assert(standalone.every(entry => entry.npm === null && entry.category === 'kamishibai'));
  assert.deepEqual(standalone.map(entry => new URL(entry.workPageUrl!).pathname), [
    '/turbowarp-kamishibai-samples/stories/tutorial/', '/turbowarp-kamishibai-samples/stories/my-urashima/',
  ]);
  const expected = ['lighthouse', 'manju-kowai', 'tekona', 'urashima-3', 'urashima-4'];
  const manifests = expected.map(id => ({
    path: id === 'manju-kowai' ? 'stories/manju-kowai/package.json' : `packages/${prefix}${id}/package.json`,
    text: JSON.stringify({ name: prefix + id, private: true }),
  }));
  const source = 'https://github.com/owner/samples/tree/revision/';
  const pages = 'https://example.org/samples/';
  const result = workspacePackages([
    ...manifests,
    { path: 'packages/new/package.json', text: JSON.stringify({ name: prefix + 'new', description: 'New work', private: true }) },
    { path: 'packages/other/package.json', text: JSON.stringify({ name: 'other', private: true }) },
    { path: 'packages/public/package.json', text: JSON.stringify({ name: prefix + 'public' }) },
    { path: 'packages/invalid/package.json', text: '{' },
  ], repo.workspacePackages!, source, pages);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.packages.map(p => p.name), [...expected, 'new'].sort().map(id => prefix + id));
  assert.equal(result.packages.find(p => p.name.endsWith('manju-kowai'))?.sourceUrl, source + 'stories/manju-kowai/');
  assert.equal(result.packages.find(p => p.name.endsWith('urashima-3'))?.pageUrl, pages + 'stories/urashima/#dsl32');
  assert.equal(result.packages.find(p => p.name.endsWith('urashima-4'))?.pageUrl, pages + 'stories/urashima/#dsl4');
  assert.equal(result.packages.find(p => p.name.endsWith('new'))?.title, 'New work');
  assert.equal(result.packages.find(p => p.name.endsWith('new'))?.pageUrl, undefined);
  const missing = workspacePackages(manifests.slice(1), repo.workspacePackages!, source);
  assert.deepEqual(missing.errors, ['private workspace package not found: ' + prefix + 'lighthouse']);
  assert(missing.packages.every(p => p.pageUrl === undefined));
});


test('renders workspaces within one repository row and includes names and titles in search', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-workspaces-'));
  try {
    for (const dir of ['scripts/lib', 'site', 'data']) await mkdir(join(root, dir), { recursive: true });
    for (const path of ['scripts/render.ts', 'scripts/lib/relationships.ts']) {
      await copyFile(new URL('../' + path, import.meta.url), join(root, path));
    }
    await writeFile(join(root, 'package.json'), '{"type":"module"}');
    await writeFile(join(root, 'data/dashboard.json'), JSON.stringify({
      generatedAt: '2026-12-02T00:00:00Z', owner: 'owner', scope: '@owner', site: {},
      categories: [{ id: 'kamishibai', title: 'Kamishibai' }],
      packages: [{
        repo: 'samples', label: 'samples', category: 'kamishibai', note: null, errors: [],
        workPageUrl: 'https://example.org/shared/',
        revision: { release: { url: 'https://example.org/releases/v0.1.0' } },
        workspacePackages: [{
          name: 'samples-urashima-4', title: 'Urashima Taro <4>', titleJa: '浦島太郎（4.0）',
          sourceUrl: 'https://example.org/source/', pageUrl: 'https://example.org/urashima/#dsl4',
        }],
      }],
    }));
    await promisify(execFile)(process.execPath, ['--import', 'tsx', join(root, 'scripts/render.ts')], { timeout: 10000 });
    const html = await readFile(join(root, 'site/index.html'), 'utf8');
    const rows = [...html.matchAll(/<tr data-search=[\s\S]*?<\/tr>/gu)].map(match => match[0]);
    assert.equal(rows.length, 1);
    assert.match(rows[0], /data-search="[^"]*samples-urashima-4[^"]*浦島太郎/);
    assert.match(rows[0], /href="https:\/\/example.org\/source\/"><code>samples-urashima-4<\/code>/);
    assert.match(rows[0], /href="https:\/\/example.org\/urashima\/#dsl4"/);
    assert.match(rows[0], /Urashima Taro &lt;4&gt;/);
    assert.match(rows[0], /class="work-page-link" href="https:\/\/example.org\/shared\/"/);
    assert.match(rows[0], /class="work-page-link" href="https:\/\/example.org\/releases\/v0.1.0"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
