// #442 / #447. Use the production catalog reader on trusted local npm archives.
// No upload, registry lookup or substitution for a missing dependency.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadCatalog} from '../../scripts/lib/catalog.ts';
import {assembleEditorCatalog, officialExtensions, publishedExtension} from '../../scripts/lib/extension-catalog.ts';
import {withExtensionDisplay} from '../../scripts/lib/extension-display.ts';

const candidates = new Map([
  ['events', 'kubohiroyaevents'], ['clones', 'kubohiroyaactors'], ['table', 'kubohiroyatable'],
  ['data-observer', 'kubohiroyadataobserver'], ['chat-ui', 'kubohiroyachatui'], ['chat', 'kubohiroyachat']
]);

async function candidate(root, family, slug, id) {
  const repo = 'turbowarp-' + slug;
  const pkg = family.entries.find(item => item.repo === repo);
  assert(pkg, repo);
  const dir = resolve(root, 'artifacts', slug);
  const archives = (await readdir(dir)).filter(file => file.endsWith('.tgz'));
  assert.equal(archives.length, 1, repo);
  const archive = resolve(dir, archives[0]);
  const read = path => execFileSync('tar', ['-xzOf', archive, 'package/' + path]);
  const files = execFileSync('tar', ['-tzf', archive], {encoding: 'utf8'}).trim().split('\n')
    .map(path => ({name: path.slice('package'.length)}));
  const manifest = JSON.parse(read('package.json'));
  const dist = JSON.parse(read('dist/extension-package.json'));
  assert.equal(manifest.name, pkg.npm);
  assert(!manifest.private);
  assert.equal(manifest.publishConfig?.access, 'public');
  assert.equal(dist.package, manifest.name);
  assert.equal(dist.version, manifest.version);
  assert.equal(dist.id, id);
  const artifact = 'dist/' + dist.bundle.file;
  assert.equal(dist.bundle.file, repo + '.js');
  const shipped = ['dist/extension-manifest.json', 'dist/extension-package.json', artifact];
  assert.deepEqual(files.filter(f => f.name.startsWith('/dist/')).map(f => f.name.slice(1)).sort(), shipped);
  const zip = resolve(dir, 'turbowarp-extension.zip');
  const zipped = path => execFileSync('unzip', ['-p', zip, path]);
  for (const path of shipped) assert(zipped(path).equals(read(path)), repo + ' ' + path);
  const code = read(artifact);
  assert(zipped(dist.bundle.file).equals(code), repo);
  const base = manifest.name + '@' + manifest.version;
  const url = 'https://cdn.jsdelivr.net/npm/' + base + '/';
  // Only this sequential preflight uses the process-wide fetch stub. Restore it before starting Playwright.
  const fetch = globalThis.fetch;
  try {
    globalThis.fetch = async target => {
      if (target === url + 'package.json') return Response.json(manifest);
      if (target === url + artifact) return new Response(code);
      if (target === 'https://data.jsdelivr.com/v1/package/npm/' + base + '/flat') return Response.json({files});
      return new Response('No local artifact', {status: 404});
    };
    const record = await publishedExtension({...pkg, npm: {name: pkg.npm, latest: manifest.version},
      github: {url: 'https://github.com/' + family.owner + '/' + repo}});
    assert.equal(record.entry.id, id);
    assert.equal(record.entry.sha256, dist.bundle.sha256);
    assert.equal(record.entry.unsandboxed, dist.execution === 'unsandboxed' ? 'required' : 'optional');
    return {record, code};
  } finally {
    globalThis.fetch = fetch;
  }
}

export async function releaseCatalog(root) {
  const family = await loadCatalog(resolve(import.meta.dirname, '../../catalog.yaml'));
  const snapshot = JSON.parse(await readFile(resolve(root, 'catalog.json'), 'utf8'));
  assert.equal(snapshot.schemaVersion, 1);
  const ids = new Set(candidates.values());
  const records = snapshot.extensions.filter(entry => !ids.has(entry.id))
    .map(entry => ({entry, declaredDependencies: entry.dependencies, manifest: {}}));
  const local = new Map();
  for (const [slug, id] of candidates) {
    const {record, code} = await candidate(root, family, slug, id);
    local.set(id, code);
    records.push(record);
  }
  const built = assembleEditorCatalog(snapshot.generatedAt, records, new Set(), family.categories);
  const catalog = withExtensionDisplay({...built, official: officialExtensions(records), revoked: snapshot.revoked});
  const entries = new Map(catalog.extensions.map(entry => [entry.id, entry]));
  const bundles = [];
  const seen = new Set();
  async function add(id) {
    if (seen.has(id)) return;
    assert.match(id, /^[a-zA-Z0-9]+$/);
    const entry = entries.get(id);
    assert(entry, id);
    for (const dep of entry.dependencies) await add(dep);
    assert(!snapshot.revoked?.includes(entry.sha256), 'Revoked bundle ' + id);
    const code = local.get(id) ?? await readFile(resolve(root, 'deps', id + '.js'));
    assert.equal(createHash('sha256').update(code).digest('hex'), entry.sha256, id);
    bundles.push({code, entry, spec: {id, sha256: entry.sha256}});
    seen.add(id);
  }
  for (const id of ids) await add(id);
  console.log('Verified release catalog', entries.size, 'entries, project', [...seen]);
  return {catalog, bundles, ids};
}
