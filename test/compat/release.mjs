// #442 / #447. Test either trusted local candidates or the public distribution.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadCatalog} from '../../scripts/lib/catalog.ts';
import {assembleEditorCatalog, officialExtensions, publishedExtension} from '../../scripts/lib/extension-catalog.ts';
import {withExtensionDisplay} from '../../scripts/lib/extension-display.ts';
import {catalogURL} from './catalog.mjs';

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
  return verifiedBundles(catalog, ids, id => local.get(id) ?? readFile(resolve(root, 'deps', id + '.js')));
}

export async function publishedCatalog() {
  const get = async url => {
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(30000)});
    assert.equal(response.status, 200, url);
    return Buffer.from(await response.arrayBuffer());
  };
  const data = await get(catalogURL);
  const catalog = JSON.parse(data);
  assert.equal(catalog.schemaVersion, 1);
  console.log('Published catalog', catalog.generatedAt, createHash('sha256').update(data).digest('hex'));
  const pins = new Map([
    [candidates.get('events'), ['events', '0.0.2']],
    [candidates.get('clones'), ['clones', '0.0.3']],
    [candidates.get('table'), ['table', '0.0.4']],
    [candidates.get('data-observer'), ['data-observer', '0.0.3']],
    [candidates.get('chat-ui'), ['chat-ui', '0.0.2']],
    [candidates.get('chat'), ['chat', '0.0.3']],
    ['kubohiroyanamedvalues', ['named-values', '0.11.2']],
    ['kubohiroyanamedfunctions', ['named-functions', '0.31.3']],
    ['kubohiroyastructureddata', ['structured-data', '0.19.3', 'structured-data']],
    ['kubohiroyanameddata', ['named-data', '0.10.1', 'named-data']],
    ['kubohiroyayamljson', ['yaml-json', '0.14.2']],
    ['kubohiroyadocumentdata', ['document-data', '0.10.5', 'document-data']]
  ]);
  const verified = await verifiedBundles(catalog, new Set(candidates.values()), (id, entry) => {
    assert(pins.has(id), 'Unexpected dependency ' + id);
    const [slug, version, file = 'turbowarp-' + slug] = pins.get(id);
    assert.equal(entry.version, version, id);
    const pkg = '@kubohiroya/turbowarp-' + slug + '@' + version;
    assert.equal(entry.url, 'https://cdn.jsdelivr.net/npm/' + pkg + '/dist/' + file + '.js', id);
    return get(entry.url);
  });
  assert.equal(verified.bundles.length, pins.size);
  return {...verified, published: true};
}

async function verifiedBundles(catalog, ids, readCode) {
  const entries = new Map(catalog.extensions.map(entry => [entry.id, entry]));
  assert.equal(entries.size, catalog.extensions.length);
  const bundles = [];
  const seen = new Set();
  const visiting = new Set();
  async function add(id) {
    if (seen.has(id)) return;
    assert(!visiting.has(id), 'Cyclic dependency ' + id);
    visiting.add(id);
    assert.match(id, /^[a-zA-Z0-9]+$/);
    const entry = entries.get(id);
    assert(entry, id);
    for (const dep of entry.dependencies) await add(dep);
    visiting.delete(id);
    assert(!catalog.revoked?.includes(entry.sha256), 'Revoked bundle ' + id);
    const code = await readCode(id, entry);
    assert.equal(createHash('sha256').update(code).digest('hex'), entry.sha256, id);
    bundles.push({code, entry, spec: {id, sha256: entry.sha256}});
    seen.add(id);
  }
  for (const id of ids) await add(id);
  console.log('Verified release catalog', entries.size, 'entries, project', [...seen]);
  return {catalog, bundles, ids};
}
