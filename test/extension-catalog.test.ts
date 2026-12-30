import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { extensionHeader, extensionDocsURL, extensionAuthor, extensionDisplayName, catalogEntryPresentation, assembleEditorCatalog, publishedExtension, publishedExtensions, collectEditorCatalog, excludeIncompatible, isExtensionPackage, knownExtensions, unknownDependencyIds, declaredDependencyWarnings, type CatalogState, type EditorExtension } from '../scripts/lib/extension-catalog.ts';
import type {DashboardPackage, DashboardReport} from '../scripts/lib/types.ts';
const entry = (id: string): EditorExtension => ({id, name: id, package: `@owner/${id}`, version: '1.2.3', url: `https://cdn.test/${id}.js`, sha256: '0'.repeat(64), repository: 'https://github.com/owner/repo', dependencies: []});

test('family display names use a single TurboWarp prefix and hyphen-separated words, retaining product spelling', () => {
  for (const [name, expected] of [
    ['TurboWarp Title Menu', 'TurboWarp-Title-Menu'],
    ['Runtime Expression', 'TurboWarp-Runtime-Expression'],
    ['Named Data', 'TurboWarp-Named-Data'],
    ['WebUSB PaSoRi', 'TurboWarp-WebUSB-PaSoRi'],
    ['ZXing', 'TurboWarp-ZXing'],
    ['WebRTC Manual Pairing', 'TurboWarp-WebRTC-Manual-Pairing'],
    ['TurboWarp YAML/JSON', 'TurboWarp-YAML-JSON'],
    ['TurboWarp-A-Frame', 'TurboWarp-A-Frame'],
    ['TurboWarp-Sesame', 'TurboWarp-Sesame'],
    ['TurboWarp-WebRTC-QRCode-Pairing', 'TurboWarp-WebRTC-QRCode-Pairing'],
    ['TurboWarp-UUID', 'TurboWarp-UUID'],
    ['  TurboWarp  OpenAI Realtime API  ', 'TurboWarp-OpenAI-Realtime-API'],
  ]) {
    assert.equal(extensionDisplayName(name, '@kubohiroya/turbowarp-example'), expected);
    assert.equal(extensionDisplayName(expected, '@kubohiroya/turbowarp-example'), expected);
  }
});

test('display normalization does not rename third-party packages and exceptions require a recorded reason', () => {
  assert.equal(extensionDisplayName('Third Party Name', '@someone/turbowarp-example'), 'Third Party Name');
  assert.equal(extensionDisplayName('A Tool', '@kubohiroya/a-tool'), 'A Tool');
  assert.equal(extensionDisplayName('TurboWarp', '@kubohiroya/turbowarp-example', {
    '@kubohiroya/turbowarp-example': {name: 'Intentional Product Name', reason: 'Contractually fixed product spelling'},
  }), 'Intentional Product Name');
  assert.throws(() => extensionDisplayName('Example', '@kubohiroya/turbowarp-example', {
    '@kubohiroya/turbowarp-example': {name: 'Other Name', reason: ' '},
  }), /requires a name and reason/);
  assert.throws(() => extensionDisplayName('TurboWarp', '@kubohiroya/turbowarp-example'), /Missing extension display name/);
});

test('catalog display formatting preserves executable identity, immutable source and dependency edges', () => {
  const base = {...entry('base'), name: 'Named Data', package: '@kubohiroya/turbowarp-named-data'};
  const parent = {...entry('parent'), name: 'Runtime Expression', package: '@kubohiroya/turbowarp-runtime-expression'};
  const original = structuredClone([base, parent]);
  const catalog = assembleEditorCatalog('fixed-time', [
    {entry: base, manifest: {}},
    {entry: parent, manifest: {dependencies: {'@kubohiroya/turbowarp-named-data': '^1.0.0'}}},
  ]);
  assert.deepEqual(catalog.extensions.map(e => e.name), ['TurboWarp-Named-Data', 'TurboWarp-Runtime-Expression']);
  assert.deepEqual(catalog.extensions.map(({name, ...rest}) => rest), [
    {...base, dependencies: []}, {...parent, dependencies: ['base']},
  ].map(({name, ...rest}) => rest));
  assert.deepEqual([base, parent], original);
});

test('curated display icons replace only maintained family artwork and leave pinned JavaScript intact', () => {
  const original = {...entry('uuid'), package: '@kubohiroya/turbowarp-uuid', name: 'TurboWarp-UUID',
    banner: 'https://cdn.test/uuid@1.2.3/assets/block-icon.svg',
    url: 'https://cdn.test/uuid@1.2.3/dist/uuid.js'};
  const result = catalogEntryPresentation(original);
  assert.equal(result.banner, 'https://kubohiroya.github.io/turbowarp-plus-packages/assets/extension-icons/turbowarp-uuid.svg');
  assert.deepEqual({...result, banner: original.banner}, original);
  assert.deepEqual(catalogEntryPresentation({...original, package: '@other/turbowarp-uuid'}),
    {...original, package: '@other/turbowarp-uuid'});
});
test('published headers preserve the parent and translations without executing source', () => {
  const result=extensionHeader('// Name: Parent\n// ID: parent\n// Description[ja]: 日本語\n// Bundled extensions:\n// ID: child\nthrow Error("never execute");');
  assert.equal(result.id,'parent');assert.equal(result['description[ja]'],'日本語');
  assert.deepEqual(extensionHeader('const x=1;\n// ID: hidden'),{});
});
test('catalog carries extension-only runtime and peer edges from published manifests', () => {
  const result=assembleEditorCatalog('now',[
    {entry:entry('a'),manifest:{dependencies:{'@owner/b':'^1.0.0',react:'*'},peerDependencies:{'@owner/c':'^1.0.0'}}},
    {entry:entry('b'),manifest:{dependencies:{'@owner/c':'^1.0.0'}}},
    {entry:entry('c'),manifest:{}},
  ]);
  assert.deepEqual(result.extensions.map(e=>e.dependencies),[['b','c'],['c'],[]]);
  assert.equal(result.schemaVersion,1);
});
test('duplicates, incompatible versions and cycles fail the catalog build', () => {
  assert.throws(()=>assembleEditorCatalog('now',[{entry:entry('a'),manifest:{}},{entry:entry('a'),manifest:{}}]),/Duplicate/);
  assert.throws(()=>assembleEditorCatalog('now',[{entry:entry('a'),manifest:{dependencies:{'@owner/b':'^2.0.0'}}},{entry:entry('b'),manifest:{}}]),/Incompatible/);
  assert.throws(()=>assembleEditorCatalog('now',[{entry:entry('a'),manifest:{dependencies:{'@owner/b':'*'}}},{entry:entry('b'),manifest:{dependencies:{'@owner/a':'*'}}}]),/Cyclic/);
});

test('unavailable known extensions fail closed, while build-only libraries are excluded', () => {
  const records = [{entry: entry('a'), manifest: {dependencies: {'@owner/missing': '*'}}}];
  assert.throws(() => assembleEditorCatalog('now', records, new Set(['@owner/missing'])), /Missing extension dependency/);
  assert.deepEqual(assembleEditorCatalog('now', records).extensions[0].dependencies, []);
});

test('both runtime and peer constraints must hold, with one edge per extension', () => {
  const records = [{entry: entry('a'), manifest: {dependencies: {'@owner/b': '^1.0.0'}, peerDependencies: {'@owner/b': '^1.0.0'}}},
    {entry: entry('b'), manifest: {}}];
  assert.deepEqual(assembleEditorCatalog('now', records).extensions[0].dependencies, ['b']);
  assert.deepEqual(records[0].entry.dependencies, []);
  records[0].manifest.dependencies!['@owner/b'] = '^2.0.0';
  assert.throws(() => assembleEditorCatalog('now', records), /Incompatible/);
});

test('published artifact discovery uses exact versions, localized README and packaged banner', async t => {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3';
  const calls: string[] = [];
  const responses: Record<string, unknown> = {
    [`${base}/package.json`]: {name: '@owner/a', version: '1.2.3', jsdelivr: './dist/primary.js',
      author: {name: 'Published Author', url: 'http://author.example/'}},
    'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat': {files: [
      {name: '/dist/a.js'}, {name: '/dist/primary.js'}, {name: '/assets/block-icon.svg'}, {name: '/README.ja.md'},
    ]},
    [`${base}/dist/primary.js`]: '// ID: a\n// Name: A\n// By: Header Author\nthrow new Error("must not execute");',
    [`${base}/README.ja.md`]: '# A\n\nこれは日本語の説明です。',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    assert.ok(Object.hasOwn(responses, url), `Unexpected request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const pkg = {repo: 'a', category: 'data', npm: {name: '@owner/a', latest: '1.2.3'}, github: {url: 'https://github.com/owner/a'},
    pages: {enabled: true, url: 'https://owner.github.io/a/', live: true, httpStatus: 200}} as DashboardPackage;
  const result = await publishedExtension(pkg);
  assert.equal(result.entry.url, `${base}/dist/primary.js`);
  assert.equal(result.entry.banner, `${base}/assets/block-icon.svg`);
  assert.equal(result.entry.unsandboxed, 'unknown');
  assert.equal(result.entry.category, 'data');
  assert.equal(result.entry.docsURL, 'https://owner.github.io/a/');
  assert.equal(result.entry.package, '@owner/a');
  assert.equal(result.entry.author, 'Published Author');
  assert.equal(result.entry.authorURL, 'http://author.example/');
  assert.equal(result.entry.descriptions!.ja, 'これは日本語の説明です。');
  assert.ok(!calls.includes(`${base}/dist/a.js`));
});

test('documentation URLs use the verified Pages URL rather than an arbitrary repository homepage', () => {
  const pkg = {github: {homepageUrl: 'https://www.npmjs.com/package/@owner/a'},
    pages: {enabled: true, url: 'https://owner.github.io/a/', live: true, httpStatus: 200}} as DashboardPackage;
  assert.equal(extensionDocsURL(pkg), 'https://owner.github.io/a/');
});

test('documentation URLs are omitted when Pages is unavailable, unverified or not HTTPS', () => {
  const healthy = {enabled: true, url: 'https://owner.github.io/a/', live: true, httpStatus: 200};
  const pagesCases = [undefined, {...healthy, enabled: false}, {...healthy, live: false}, {...healthy, live: undefined},
    {...healthy, httpStatus: 404}, {...healthy, httpStatus: undefined}, {...healthy, url: undefined},
    {...healthy, url: 'http://owner.github.io/a/'}, {...healthy, url: 'https://user:password@owner.github.io/a/'},
    {...healthy, url: 'javascript:alert(1)'}, {...healthy, url: '/a/'}];
  for (const pages of pagesCases) {
    assert.equal(extensionDocsURL({pages, github: {homepageUrl: 'https://owner.github.io/a/'}} as DashboardPackage), undefined);
  }
});

test('published manifest author name and URL take priority over declaration headers', () => {
  for (const key of ['Author URL', 'Author-URL']) {
    const metadata = extensionHeader(`// Author: Header Author\n// By: Other Author\n// ${key}: https://author.example/profile\n`);
    assert.deepEqual(extensionAuthor(metadata, {author: {name: 'Manifest Author', url: 'https://manifest.example/'}}),
      {author: 'Manifest Author', authorURL: 'https://manifest.example/'});
    assert.deepEqual(extensionAuthor(metadata, {}), {author: 'Header Author'});
  }
});

test('author names fall back to headers while links use only the manifest author object', () => {
  const manifest = {author: {name: ' Manifest Author ', url: 'https://author.example/'}};
  assert.deepEqual(extensionAuthor({by: 'Manifest Author'}, manifest), {author: 'Manifest Author', authorURL: 'https://author.example/'});
  assert.deepEqual(extensionAuthor({}, manifest), {author: 'Manifest Author', authorURL: 'https://author.example/'});
  assert.deepEqual(extensionAuthor({author: 'Someone Else'}, manifest), {author: 'Manifest Author', authorURL: 'https://author.example/'});
  assert.deepEqual(extensionAuthor({}, {author: 'Named Person <person@example.test>'}), {author: 'Named Person'});
  assert.deepEqual(extensionAuthor({by: 'Header Person'}, {author: {url: 'http://author.example/'}}),
    {author: 'Header Person', authorURL: 'http://author.example/'});
  assert.deepEqual(extensionAuthor({}, {author: 'Named Person <person@example.test> (https://author.example/)'}), {author: 'Named Person'});
});

test('missing and unsafe author URLs never produce inferred profile links', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,author', '/profile', 'https://user:pass@author.example/']) {
    assert.deepEqual(extensionAuthor({by: 'Person', 'author-url': url}, {}), {author: 'Person'});
    assert.deepEqual(extensionAuthor({by: 'Person'}, {author: {name: 'Person', url}}), {author: 'Person'});
  }
  assert.deepEqual(extensionAuthor({by: 'Person'}, {}), {author: 'Person'});
  assert.deepEqual(extensionAuthor({}, {author: {url: 'https://author.example/'}}), {authorURL: 'https://author.example/'});
  assert.deepEqual(extensionAuthor({}, {}), {});
});

test('category definitions retain source order and headings without changing extensions or dependencies', () => {
  const categories = [
    {id: 'second', title: 'Second', titleJa: '二つ目'},
    {id: 'empty', title: 'Empty'},
    {id: 'first', title: 'First', titleJa: '一つ目'},
  ];
  const records = [
    {entry: {...entry('a'), category: 'first'}, manifest: {dependencies: {'@owner/b': '*'}}},
    {entry: {...entry('b'), category: 'second'}, manifest: {}},
  ];
  const catalog = assembleEditorCatalog('now', records, new Set(), categories);
  assert.deepEqual(catalog.categories, categories);
  assert.deepEqual(catalog.extensions.map(({id, category, dependencies}) => ({id, category, dependencies})), [
    {id: 'a', category: 'first', dependencies: ['b']}, {id: 'b', category: 'second', dependencies: []},
  ]);
  assert.equal(catalog.schemaVersion, 1);
  assert.notEqual(catalog.categories, categories);
  assert.notEqual(catalog.categories![0], categories[0]);
});

test('category-aware catalogs reject duplicate definitions, invalid headings and missing references', () => {
  const category = {id: 'data', title: 'Data'};
  const record = {entry: {...entry('a'), category: 'data'}, manifest: {}};
  assert.throws(() => assembleEditorCatalog('now', [record], new Set(), [category, category]), /Duplicate extension category/);
  assert.throws(() => assembleEditorCatalog('now', [record], new Set(), [{id: '', title: 'Data'}]), /Invalid extension category/);
  for (const id of [' data', 'data ', '-data', '_data', 'data.name', 'データ']) {
    assert.throws(() => assembleEditorCatalog('now', [], new Set(), [{id, title: 'Data'}]), /Invalid extension category/);
  }
  assert.throws(() => assembleEditorCatalog('now', [record], new Set(), [{id: 'data', title: ' '}]), /Invalid extension category/);
  for (const titleJa of ['', '   ']) {
    assert.throws(() => assembleEditorCatalog('now', [record], new Set(), [{id: 'data', title: 'Data', titleJa}]), /Invalid extension category/);
  }
  assert.throws(() => assembleEditorCatalog('now', [record], new Set(), []), /Unknown extension category/);
  assert.throws(() => assembleEditorCatalog('now', [{entry: entry('a'), manifest: {}}], new Set(), [category]), /Unknown extension category/);
});

test('legacy assembly without category definitions preserves entries without a category', () => {
  const catalog = assembleEditorCatalog('now', [{entry: entry('a'), manifest: {}}]);
  assert.ok(!Object.hasOwn(catalog, 'categories'));
  assert.ok(!Object.hasOwn(catalog.extensions[0], 'category'));
});

test('collection carries dashboard category order and localized headings into the generated JSON', async t => {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3';
  const responses: Record<string, unknown> = {
    [`${base}/package.json`]: {name: '@owner/a', version: '1.2.3'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat': {files: [{name: '/dist/a.js'}]},
    [`${base}/dist/a.js`]: '// ID: a\n// Name: A\n',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(Object.hasOwn(responses, url), `Unexpected request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const report = {
    generatedAt: 'now', categories: [
      {id: 'empty', title: 'Empty', titleJa: null, description: 'Not emitted'},
      {id: 'data', title: 'Data', titleJa: 'データ', description: 'Not emitted'},
    ], packages: [{repo: 'a', category: 'data', unsandboxed: 'unknown',
      npm: {name: '@owner/a', latest: '1.2.3', published: true}, github: {url: 'https://github.com/owner/a'}}],
  } as DashboardReport;
  const {catalog: result} = await collectEditorCatalog(report);
  assert.deepEqual(result.categories, [{id: 'empty', title: 'Empty'}, {id: 'data', title: 'Data', titleJa: 'データ'}]);
  assert.equal(result.extensions[0].category, 'data');
  assert.deepEqual(result.extensions[0].dependencies, []);
});

test('published manifest mismatch and failed artifact requests stop generation', async t => {
  const pkg = {repo: 'a', npm: {name: '@owner/a', latest: '1.2.3'}} as DashboardPackage;
  t.mock.method(globalThis, 'fetch', async (url: string) => new Response(JSON.stringify(
    url.endsWith('/flat') ? {files: []} : {name: '@owner/a', version: '9.9.9'})));
  await assert.rejects(publishedExtension(pkg), /manifest mismatch/);
  t.mock.method(globalThis, 'fetch', async () => new Response('unavailable', {status: 503}));
  await assert.rejects(publishedExtension(pkg), /HTTP 503/);
});

test('repository artifact stays ahead of generic variants when manifest hints are unavailable', async t => {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/turbowarp-example@1.2.3';
  const responses: Record<string, unknown> = {
    [`${base}/package.json`]: {name: '@owner/turbowarp-example', version: '1.2.3', jsdelivr: './dist/missing.js', unpkg: './dist/also-missing.js'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/turbowarp-example@1.2.3/flat': {files: [
      {name: '/dist/aaa-variant.js'}, {name: '/dist/turbowarp-example.js'},
    ]},
    [`${base}/dist/turbowarp-example.js`]: '// ID: example\n// Name: Primary\n',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(Object.hasOwn(responses, url), `Unexpected variant request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const pkg = {repo: 'turbowarp-example', npm: {name: '@owner/turbowarp-example', latest: '1.2.3'},
    github: {url: 'https://github.com/owner/turbowarp-example'}} as DashboardPackage;
  assert.equal((await publishedExtension(pkg)).entry.url, `${base}/dist/turbowarp-example.js`);
});

test('published license uses the extension declaration before the package manifest fallback', async t => {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3';
  let declaration = '';
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === `${base}/package.json`) return new Response(JSON.stringify({name:'@owner/a',version:'1.2.3',license:'MPL-2.0'}));
    if (url.endsWith('/flat')) return new Response(JSON.stringify({files:[{name:'/dist/a.js'}]}));
    assert.equal(url,`${base}/dist/a.js`);
    return new Response(`// ID: a\n// Name: A\n${declaration}`);
  });
  const pkg = {repo:'a',npm:{name:'@owner/a',latest:'1.2.3'},github:{url:'https://github.com/owner/a'}} as DashboardPackage;
  const first = (await publishedExtension(pkg)).entry;
  assert.equal(first.license,'MPL-2.0');
  // The digest covers the exact served bytes, so an Editor can recognize an embedded copy.
  assert.equal(first.sha256, createHash('sha256').update('// ID: a\n// Name: A\n').digest('hex'));
  declaration = '// License: See the bundled extension notices below.\n';
  assert.equal((await publishedExtension(pkg)).entry.license,'See the bundled extension notices below.');
});

test('a prerelease latest selects the newest earlier non-deprecated stable artifact by default', async t => {
  const name = '@owner/a';
  const registryURL = `https://registry.npmjs.org/${name}`;
  const base = `https://cdn.jsdelivr.net/npm/${name}@1.3.0`;
  const responses: Record<string, unknown> = {
    [registryURL]: {versions: {
      '1.2.0': {}, '1.3.0': {}, '1.3.1': {deprecated: 'Withdrawn'},
      '1.4.0-rc.0': {}, '1.4.0': {}, '2.0.0': {}, invalid: {},
    }},
    [`${base}/package.json`]: {name, version: '1.3.0'},
    [`https://data.jsdelivr.com/v1/package/npm/${name}@1.3.0/flat`]: {files: [{name: '/dist/a.js'}]},
    [`${base}/dist/a.js`]: '// ID: a\n// Name: A\n',
  };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    assert.ok(Object.hasOwn(responses, url), `Unexpected request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const pkg = {repo: 'a', category: 'data', npm: {name, latest: '1.4.0-rc.1'},
    github: {url: 'https://github.com/owner/a'}} as DashboardPackage;
  const result = await publishedExtension(pkg);
  assert.equal(result.entry.version, '1.3.0');
  assert.equal(result.entry.url, `${base}/dist/a.js`);
  assert.equal(pkg.npm!.latest, '1.4.0-rc.1');
  assert.ok(!calls.some(url => url.includes('@1.4.0-rc.1/')));
});

test('prerelease collection requires opt-in and still uses an immutable exact artifact', async t => {
  const name = '@owner/a';
  const version = '1.4.0-rc.1';
  const base = `https://cdn.jsdelivr.net/npm/${name}@${version}`;
  const pkg = {repo: 'a', category: 'data', npm: {name, latest: version, published: true},
    unsandboxed: 'required', github: {url: 'https://github.com/owner/a'}} as DashboardPackage;
  const report = {generatedAt: 'now', categories: [{id: 'data', title: 'Data'}], packages: [pkg]} as DashboardReport;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === `https://registry.npmjs.org/${name}`) return new Response(JSON.stringify({versions: {
      [version]: {}, '1.3.0': {deprecated: 'Withdrawn'},
    }}));
    if (url === `${base}/package.json`) return new Response(JSON.stringify({name, version}));
    if (url === `https://data.jsdelivr.com/v1/package/npm/${name}@${version}/flat`) {
      return new Response(JSON.stringify({files: [{name: '/dist/a.js'}]}));
    }
    assert.equal(url, `${base}/dist/a.js`);
    return new Response('// ID: a\n// Name: A\n');
  });
  await assert.rejects(collectEditorCatalog(report), /No non-deprecated stable version/);
  const {catalog: result} = await collectEditorCatalog(report, {allowPrerelease: true});
  assert.equal(result.extensions[0].version, version);
  assert.equal(result.extensions[0].url, `${base}/dist/a.js`);
});

test('a refused connection is retried, and the retry still yields the published artifact', async t => {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3';
  const tree = 'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat';
  const responses: Record<string, unknown> = {
    [`${base}/package.json`]: {name: '@owner/a', version: '1.2.3'},
    [tree]: {files: [{name: '/dist/a.js'}]},
    [`${base}/dist/a.js`]: '// ID: a\n// Name: A\nthrow new Error("must not execute");',
  };
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    // The failure that cost us a dashboard build: the connection never opened.
    if (url === tree && calls.filter(call => call === tree).length === 1) {
      throw new TypeError('fetch failed');
    }
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const pkg = {repo: 'a', category: 'data', npm: {name: '@owner/a', latest: '1.2.3'},
    github: {url: 'https://github.com/owner/a'}} as DashboardPackage;
  assert.equal((await publishedExtension(pkg)).entry.url, `${base}/dist/a.js`);
  assert.equal(calls.filter(call => call === tree).length, 2);
});

test('a missing file is asked for once, while an unreachable host is named after the last attempt', async t => {
  const pkg = {repo: 'a', npm: {name: '@owner/a', latest: '1.2.3'}} as DashboardPackage;

  const missing: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    missing.push(url);
    return new Response('missing', {status: 404});
  });
  await assert.rejects(publishedExtension(pkg), /HTTP 404/);
  assert.deepEqual(missing.map(url => missing.filter(call => call === url).length), [1, 1]);

  const refused: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    refused.push(url);
    throw new TypeError('fetch failed');
  });
  await assert.rejects(publishedExtension(pkg), /cdn\.jsdelivr\.net.*: unreachable/);
  assert.equal(refused.filter(url => url.endsWith('/package.json')).length, 3);
});

test('a sibling request is abandoned once its partner has failed for good', async t => {
  const pkg = {repo: 'a', npm: {name: '@owner/a', latest: '1.2.3'}} as DashboardPackage;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith('/package.json')) return new Response('missing', {status: 404});
    // The file tree never answers by itself: only the abort can end this wait,
    // and a retried request would show up as a second call below.
    return new Promise<Response>((_resolve, reject) =>
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), {once: true}));
  });
  await assert.rejects(publishedExtension(pkg), /HTTP 404/);
  assert.equal(calls.filter(url => url.endsWith('/flat')).length, 1);
});

test('an already aborted caller stops before the first retry', async t => {
  const pkg = {repo: 'a', npm: {name: '@owner/a', latest: '1.2.3'}} as DashboardPackage;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push(url);
    init!.signal!.throwIfAborted();
    throw new TypeError('fetch failed');
  });
  await assert.rejects(publishedExtension(pkg, {signal: AbortSignal.abort()}));
  // The pair starts together, and neither reaches a second attempt.
  assert.equal(calls.length, 2);
});

/** One working package that depends on one the CDN refuses to serve. */
function dependentPair(): {report: DashboardReport; carried: CatalogState['published'][number]} {
  return {
    report: {
      generatedAt: 'now',
      categories: [{id: 'data', title: 'Data', titleJa: 'データ', description: 'Not emitted'}],
      packages: [
        {repo: 'a', category: 'data', unsandboxed: 'unknown', npm: {name: '@owner/a', latest: '1.2.3', published: true},
          github: {url: 'https://github.com/owner/a'}},
        {repo: 'b', category: 'data', unsandboxed: 'unknown', npm: {name: '@owner/b', latest: '1.0.0', published: true},
          github: {url: 'https://github.com/owner/b'}},
      ],
    } as DashboardReport,
    carried: {
      entry: {id: 'b', name: 'B', package: '@owner/b', version: '1.0.0', sha256: '1'.repeat(64),
        url: 'https://cdn.jsdelivr.net/npm/@owner/b@1.0.0/dist/b.js', repository: 'https://github.com/owner/b',
        // Both are re-read from the report when the entry is carried over.
        category: 'moved-away', docsURL: 'https://owner.github.io/b/', dependencies: []},
      manifest: {name: '@owner/b', version: '1.0.0'},
    },
  };
}

function mockPairFetch(t: TestContext) {
  const base = 'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3';
  const responses: Record<string, unknown> = {
    [`${base}/package.json`]: {name: '@owner/a', version: '1.2.3', dependencies: {'@owner/b': '^1.0.0'}},
    'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat': {files: [{name: '/dist/a.js'}]},
    [`${base}/dist/a.js`]: '// ID: a\n// Name: A\n',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (!Object.hasOwn(responses, url)) return new Response('missing', {status: 404});
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
}

test('an unreadable package keeps its previous entry, with local fields re-read', async t => {
  const {report, carried} = dependentPair();
  mockPairFetch(t);
  const {catalog, state, carriedOver} = await collectEditorCatalog(report, {
    previous: {schemaVersion: 1, savedAt: 'before', published: [carried], failures: {}},
  });
  // Dropping @owner/b instead would make assembling @owner/a fail outright.
  assert.deepEqual(catalog.extensions.map(extension => extension.id), ['a', 'b']);
  assert.deepEqual(catalog.extensions[0].dependencies, ['b']);
  assert.equal(catalog.extensions[1].version, '1.0.0');
  assert.equal(catalog.extensions[1].category, 'data');
  assert.equal(catalog.extensions[1].docsURL, undefined);
  assert.deepEqual(carriedOver.map(({package: name, attempts}) => [name, attempts]), [['@owner/b', 1]]);
  assert.equal(state.failures['@owner/b'].attempts, 1);
  assert.equal(state.failures['@owner/b'].since, state.savedAt);
  assert.equal(state.published.length, 2);
});

test('the fallback is a grace period, not a permanent cover-up', async t => {
  const {report, carried} = dependentPair();
  mockPairFetch(t);
  const failures = {'@owner/b': {attempts: 3, error: 'HTTP 404', since: 'three runs ago'}};
  await assert.rejects(
    collectEditorCatalog(report, {previous: {schemaVersion: 1, savedAt: 'before', published: [carried], failures}}),
    /@owner\/b.*4 consecutive runs have failed since three runs ago/s,
  );

  // The same run succeeds while the package is still inside the grace period.
  const {carriedOver} = await collectEditorCatalog(report, {
    previous: {schemaVersion: 1, savedAt: 'before', published: [carried], failures},
    maxAttempts: 4,
  });
  assert.deepEqual(carriedOver.map(({attempts}) => attempts), [4]);
});

test('a package with nothing published before it fails has no fallback', async t => {
  const {report} = dependentPair();
  mockPairFetch(t);
  await assert.rejects(
    collectEditorCatalog(report, {previous: {schemaVersion: 1, savedAt: 'before', published: [], failures: {}}}),
    /@owner\/b.*nothing published previously/s,
  );
  await assert.rejects(collectEditorCatalog(report), /@owner\/b.*nothing published previously/s);
});

test('a recovered package clears its failure record', async t => {
  const {report, carried} = dependentPair();
  const base = 'https://cdn.jsdelivr.net/npm/@owner/b@1.0.0';
  const responses: Record<string, unknown> = {
    'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3/package.json': {name: '@owner/a', version: '1.2.3'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat': {files: [{name: '/dist/a.js'}]},
    'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3/dist/a.js': '// ID: a\n// Name: A\n',
    [`${base}/package.json`]: {name: '@owner/b', version: '1.0.0'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/b@1.0.0/flat': {files: [{name: '/dist/b.js'}]},
    [`${base}/dist/b.js`]: '// ID: b\n// Name: B\n',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(Object.hasOwn(responses, url), `Unexpected request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const {state, carriedOver} = await collectEditorCatalog(report, {
    previous: {schemaVersion: 1, savedAt: 'before', published: [carried],
      failures: {'@owner/b': {attempts: 2, error: 'HTTP 404', since: 'two runs ago'}}},
  });
  assert.deepEqual(carriedOver, []);
  assert.deepEqual(state.failures, {});
});

test('an extension outside its dependency range is left out with everything depending on it', () => {
  const record = (name: string, version: string, dependencies: Record<string, string> = {}, peerDependencies?: Record<string, string>) => ({
    entry: {id: name, name, package: `@owner/${name}`, version, sha256: '1'.repeat(64),
      url: `https://cdn.jsdelivr.net/npm/@owner/${name}@${version}/dist/${name}.js`, repository: `https://github.com/owner/${name}`, dependencies: []},
    manifest: {name: `@owner/${name}`, version, dependencies, ...(peerDependencies ? {peerDependencies} : {})},
  });
  // A release in progress: source moved to 2.0.0, its direct dependent still asks for ^1.0.0.
  const records = [
    record('source', '2.0.0'),
    record('stale', '1.0.0', {'@owner/source': '^1.0.0'}),
    record('fresh', '1.0.0', {'@owner/source': '^2.0.0'}),
    record('downstream', '1.0.0', {}, {'@owner/stale': '^1.0.0'}),
    record('unrelated', '1.0.0', {'left-pad': '^1.0.0'}),
  ];
  const {kept, excluded} = excludeIncompatible(records);
  assert.deepEqual(kept.map(({entry}) => entry.id), ['source', 'fresh', 'unrelated']);
  assert.deepEqual(excluded, [
    {package: '@owner/stale', version: '1.0.0', reason: 'requires @owner/source@^1.0.0, the catalog has 2.0.0'},
    {package: '@owner/downstream', version: '1.0.0', reason: '@owner/stale is left out'},
  ]);
  // What is left assembles, even though the excluded packages are known extensions.
  const catalog = assembleEditorCatalog('now', kept, new Set(records.map(({entry}) => entry.package)));
  assert.deepEqual(catalog.extensions.find(extension => extension.id === 'fresh')!.dependencies, ['source']);
});

test('a held extension is left out with its dependents even when every range is satisfied', () => {
  const record = (name: string, dependencies: Record<string, string> = {}) => ({
    entry: {id: name, name, package: `@owner/${name}`, version: '1.0.0', sha256: '1'.repeat(64),
      url: `https://cdn.jsdelivr.net/npm/@owner/${name}@1.0.0/dist/${name}.js`, repository: `https://github.com/owner/${name}`, dependencies: []},
    manifest: {name: `@owner/${name}`, version: '1.0.0', dependencies},
  });
  const records = [
    record('base'),
    record('held', {'@owner/base': '^1.0.0'}),
    record('dependent', {'@owner/held': '^1.0.0'}),
  ];
  const {kept, excluded} = excludeIncompatible(records, new Map([['@owner/held', 'waiting for a review'], ['@owner/absent', 'not collected']]));
  assert.deepEqual(kept.map(({entry}) => entry.id), ['base']);
  assert.deepEqual(excluded, [
    {package: '@owner/held', version: '1.0.0', reason: 'held: waiting for a review'},
    {package: '@owner/dependent', version: '1.0.0', reason: '@owner/held is left out'},
  ]);
});

test('collecting leaves out an incompatible extension instead of failing the build', async t => {
  const {report} = dependentPair();
  const responses: Record<string, unknown> = {
    'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3/package.json': {name: '@owner/a', version: '1.2.3', dependencies: {'@owner/b': '^0.9.0'}},
    'https://data.jsdelivr.com/v1/package/npm/@owner/a@1.2.3/flat': {files: [{name: '/dist/a.js'}]},
    'https://cdn.jsdelivr.net/npm/@owner/a@1.2.3/dist/a.js': '// ID: a\n// Name: A\n',
    'https://cdn.jsdelivr.net/npm/@owner/b@1.0.0/package.json': {name: '@owner/b', version: '1.0.0'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/b@1.0.0/flat': {files: [{name: '/dist/b.js'}]},
    'https://cdn.jsdelivr.net/npm/@owner/b@1.0.0/dist/b.js': '// ID: b\n// Name: B\n',
  };
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(Object.hasOwn(responses, url), `Unexpected request ${url}`);
    const value = responses[url];
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  });
  const {catalog, state, excluded} = await collectEditorCatalog(report);
  assert.deepEqual(catalog.extensions.map(extension => extension.id), ['b']);
  assert.deepEqual(excluded.map(({package: name}) => name), ['@owner/a']);
  // Left out of the install list, but projects that use it still open without a question.
  assert.deepEqual(catalog.official, [{id: 'a', package: '@owner/a'}, {id: 'b', package: '@owner/b'}]);
  // The fallback only holds what was published.
  assert.deepEqual(state.published.map(({entry}) => entry.package), ['@owner/b']);
});

const declaredBase = 'https://cdn.jsdelivr.net/npm/@owner/kamishibai@4.0.7';
const runtimeHeader = '// Name: Runtime\n// ID: kruntime\n// By: Header\n// Banner: data:image/svg+xml,%3Csvg%2F%3E\n// Unsandboxed: required\n';
const scriptHeader = '// Name: Script\n// ID: kscript\n// Unsandboxed: required\n';
const declaredResponses = (catalog: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  [`${declaredBase}/package.json`]: {name: '@owner/kamishibai', version: '4.0.7', author: {name: 'Owner'},
    dependencies: {'@owner/bundled': '0.1.0'},
    turbowarpExtension: {catalog, resourceDeclaration: {schemaVersion: 1, resources: [{type: 'camera', usage: 'conditional',
      purpose: {en: 'Recognise poses'}, condition: {en: 'When a scene waits for a pose'}}]}}},
  'https://data.jsdelivr.com/v1/package/npm/@owner/kamishibai@4.0.7/flat': {files: []},
  [`${declaredBase}/dist/runtime-authoring.js`]: `${runtimeHeader}// authoring\n`,
  [`${declaredBase}/dist/runtime-playback.js`]: `${runtimeHeader}// playback\n`,
  [`${declaredBase}/dist/runtime-playback-copy.js`]: `${runtimeHeader}// playback\n`,
  [`${declaredBase}/dist/script-a.js`]: `${scriptHeader}// a\n`,
  [`${declaredBase}/dist/script-b.js`]: `${scriptHeader}// b\n`,
  ...extra,
});
const declaredPackage = {repo: 'kamishibai', category: 'kamishibai', extensionCatalog: true,
  npm: {name: '@owner/kamishibai', latest: '4.0.7', published: true}, github: {url: 'https://github.com/owner/kamishibai'}} as DashboardPackage;
const serve = (t: TestContext, responses: Record<string, unknown>) => t.mock.method(globalThis, 'fetch', async (url: string) => {
  if (!Object.hasOwn(responses, url)) return new Response('missing', {status: 404});
  const value = responses[url];
  return new Response(typeof value === 'string' ? value : JSON.stringify(value));
});
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

test('a package naming its extensions in package.json yields one entry per extension, with its other builds', async t => {
  serve(t, declaredResponses([
    {artifact: 'dist/runtime-authoring.js', variants: ['dist/runtime-playback.js', 'dist/runtime-playback-copy.js']},
    {artifact: 'dist/script-a.js', variants: ['dist/script-b.js'], resourceDeclaration: {schemaVersion: 1, resources: []}},
  ]));
  const [runtime, script] = await publishedExtensions(declaredPackage);
  assert.equal(runtime!.entry.id, 'kruntime');
  assert.equal(runtime!.entry.url, `${declaredBase}/dist/runtime-authoring.js`);
  assert.equal(runtime!.entry.sha256, digest(`${runtimeHeader}// authoring\n`));
  // Identical bytes at two addresses are one build.
  assert.deepEqual(runtime!.entry.variants, [{url: `${declaredBase}/dist/runtime-playback.js`, sha256: digest(`${runtimeHeader}// playback\n`)}]);
  assert.equal(runtime!.entry.banner, 'data:image/svg+xml,%3Csvg%2F%3E');
  assert.equal(runtime!.entry.unsandboxed, 'required');
  assert.equal(runtime!.entry.author, 'Owner');
  assert.equal(runtime!.entry.resourceDeclaration!.resources[0]!.type, 'camera');
  assert.deepEqual(runtime!.declaredDependencies, []);
  assert.equal(script!.entry.id, 'kscript');
  assert.deepEqual(script!.entry.resourceDeclaration, {schemaVersion: 1, resources: []});
  assert.equal(script!.entry.variants!.length, 1);
});

test('a declared extension whose header names no picture gets the one its package ships', async t => {
  const flat = 'https://data.jsdelivr.com/v1/package/npm/@owner/kamishibai@4.0.7/flat';
  const catalog = [{artifact: 'dist/runtime-authoring.js'}, {artifact: 'dist/script-a.js'}];
  serve(t, declaredResponses(catalog, {[flat]: {files: [{name: '/assets/block-icon.svg'}]}}));
  const [runtime, script] = await publishedExtensions(declaredPackage);
  assert.equal(runtime!.entry.banner, 'data:image/svg+xml,%3Csvg%2F%3E');
  assert.equal(script!.entry.banner, `${declaredBase}/assets/block-icon.svg`);
  t.mock.restoreAll();
  serve(t, declaredResponses(catalog));
  assert.equal((await publishedExtensions(declaredPackage))[1]!.entry.banner, undefined);
});

test('a package declared only on its main branch lists nothing until npm has a version carrying the declaration', async t => {
  serve(t, {
    [`${declaredBase}/package.json`]: {name: '@owner/kamishibai', version: '4.0.7'},
    'https://data.jsdelivr.com/v1/package/npm/@owner/kamishibai@4.0.7/flat': {files: [{name: '/dist/builder/assets.js'}]},
  });
  assert.deepEqual(await publishedExtensions(declaredPackage), []);
  const report = {generatedAt: 'now', categories: [{id: 'kamishibai', title: 'Kamishibai'}],
    packages: [declaredPackage]} as unknown as DashboardReport;
  const {catalog, carriedOver} = await collectEditorCatalog(report);
  assert.deepEqual(catalog.extensions, []);
  assert.deepEqual(carriedOver, []);
  // A package with its own extension config is still expected to publish a runnable header.
  await assert.rejects(publishedExtensions({...declaredPackage, unsandboxed: 'required'} as DashboardPackage),
    /No runnable extension header/);
});

test('a declared variant must be a build of the extension it is listed under', async t => {
  serve(t, declaredResponses([{artifact: 'dist/runtime-authoring.js', variants: ['dist/script-a.js']}]));
  await assert.rejects(publishedExtensions(declaredPackage), /is not a build of kruntime/);
});

test('a malformed declaration is refused rather than guessed at', async t => {
  for (const catalog of [[], [{artifact: '../escape.js'}], [{artifact: 'dist/a.js', variants: 'dist/b.js'}],
    [{artifact: 'dist/a.js', dependencies: ['not-an-id']}]]) {
    serve(t, declaredResponses(catalog));
    await assert.rejects(publishedExtensions(declaredPackage), /turbowarpExtension\.catalog/);
    t.mock.restoreAll();
  }
});

test('a declared bundle keeps its own dependencies and is not bound by the npm versions it bundles', async t => {
  serve(t, declaredResponses([
    {artifact: 'dist/runtime-authoring.js'},
    {artifact: 'dist/script-a.js', dependencies: ['kruntime']},
  ]));
  const records = await publishedExtensions(declaredPackage);
  const bundled = {entry: {...entry('bundled'), package: '@owner/bundled', version: '0.2.0'}, manifest: {name: '@owner/bundled', version: '0.2.0'}};
  const {kept, excluded} = excludeIncompatible([...records, bundled]);
  assert.deepEqual(excluded, []);
  const catalog = assembleEditorCatalog('2026-11-23T00:00:00.000Z', kept, new Set(['@owner/bundled']));
  assert.deepEqual(catalog.extensions.map(item => [item.id, item.dependencies]),
    [['kruntime', []], ['kscript', ['kruntime']], ['bundled', []]]);
  assert.ok(catalog.extensions[0]!.variants === undefined);
  assert.throws(() => assembleEditorCatalog('2026-11-23T00:00:00.000Z',
    [{...records[1]!, declaredDependencies: ['missing']}]), /Missing extension dependency: kscript requires missing/);
});

test('only declared packages may contribute more than one entry, and apps never do', () => {
  const plain = {entry: entry('a'), manifest: {name: '@owner/a', version: '1.2.3'}};
  assert.throws(() => assembleEditorCatalog('2026-11-23T00:00:00.000Z', [plain, {...plain, entry: {...entry('b'), package: '@owner/a'}}]),
    /Duplicate extension package/);
  assert.equal(isExtensionPackage({...declaredPackage}), true);
  assert.equal(isExtensionPackage({...declaredPackage, category: 'apps'}), false);
  assert.equal(isExtensionPackage({...declaredPackage, extensionCatalog: undefined}), false);
});

test('a declared package that cannot be read right now keeps every entry it published last time', async t => {
  serve(t, {});
  const report = {generatedAt: 'now', categories: [{id: 'kamishibai', title: 'Kamishibai'}],
    packages: [declaredPackage]} as unknown as DashboardReport;
  const previous = (['kruntime', 'kscript'] as const).map(id => ({
    entry: {...entry(id), package: '@owner/kamishibai', category: 'kamishibai',
      variants: [{url: `https://cdn.test/${id}-b.js`, sha256: '2'.repeat(64)}]},
    manifest: {name: '@owner/kamishibai', version: '4.0.6'}, declaredDependencies: []}));
  const {catalog, state, carriedOver} = await collectEditorCatalog(report, {
    previous: {schemaVersion: 1, savedAt: 'before', published: previous, failures: {}},
  });
  assert.deepEqual(catalog.extensions.map(item => item.id), ['kruntime', 'kscript']);
  assert.equal(catalog.extensions[0]!.variants!.length, 1);
  assert.deepEqual(state.published.map(record => record.declaredDependencies), [[], []]);
  assert.deepEqual(carriedOver.map(({package: name}) => name), ['@owner/kamishibai']);
});

test('declared dependency IDs are checked against a catalog by the same rule the build enforces', () => {
  const known = knownExtensions({extensions: [{id: 'base', package: '@owner/base'}]});
  assert.deepEqual([...known.packages], ['@owner/base']);
  assert.deepEqual(unknownDependencyIds(['base', 'typo', 'typo'], known.ids), ['typo']);
  assert.throws(() => knownExtensions({extensions: [{id: 'base'}]}), /Invalid extension catalog entry/);
  assert.throws(() => knownExtensions({}), /no extensions/);
  const manifest = (dependencies: string[]) => JSON.stringify({name: '@owner/parent',
    turbowarpExtension: {catalog: [{artifact: 'dist/parent.js', dependencies}]}});
  assert.deepEqual(declaredDependencyWarnings(manifest(['base']), known), []);
  assert.deepEqual(declaredDependencyWarnings(manifest(['typo']), known),
    ['extension dependency typo is not in the official catalog (turbowarpExtension.catalog[].dependencies)']);
  assert.deepEqual(declaredDependencyWarnings(null, known), []);
  assert.match(declaredDependencyWarnings(JSON.stringify({turbowarpExtension: {catalog: [{artifact: 'x'}]}}), known)[0], /invalid/);
  // The build itself refuses the same declaration.
  assert.throws(() => assembleEditorCatalog('t', [{entry: entry('parent'), manifest: {}, declaredDependencies: ['typo']}]),
    /Missing extension dependency: parent requires typo/);
});

test('an extension without blocks by default says so, and names the build that has them only when it is of use', async t => {
  const responses = () => ({
    ...declaredResponses([{artifact: 'dist/runtime-authoring.js', variants: ['dist/runtime.startup-flags.js']}]),
    [`${declaredBase}/dist/runtime.startup-flags.js`]: `${runtimeHeader}// flags\n`,
  });
  const startup = async (extra: Partial<DashboardPackage>) => {
    serve(t, responses());
    const [record] = await publishedExtensions({...declaredPackage, ...extra});
    t.mock.restoreAll();
    return record!.entry.startup;
  };
  const url = `${declaredBase}/dist/runtime.startup-flags.js`;
  const note = {en: 'Part only', ja: '一部だけ'};
  assert.equal(await startup({}), undefined);
  assert.deepEqual(await startup({availability: 'setup'}), {});
  assert.deepEqual(await startup({availability: 'setup', startupLink: {}}), {url});
  assert.deepEqual(await startup({availability: 'setup', startupLink: {note}}), {url, note});
  assert.deepEqual(await startup({availability: 'setup', startupLink: {note, editorHold: 'reason'}}), {});
  // A package whose blocks came to be on by default loses the mark even while its entry is carried over.
  serve(t, responses());
  const waiting = {...declaredPackage, availability: 'setup', startupLink: {}} as DashboardPackage;
  const report = (pkg: DashboardPackage) => ({generatedAt: 'now', categories: [{id: 'kamishibai', title: 'Kamishibai'}],
    packages: [pkg]} as unknown as DashboardReport);
  const first = await collectEditorCatalog(report(waiting));
  assert.deepEqual(first.catalog.extensions[0]!.startup, {url});
  t.mock.restoreAll();
  serve(t, {});
  const second = await collectEditorCatalog(report(declaredPackage), {previous: first.state});
  assert.equal(second.carriedOver.length, 1);
  assert.equal(second.catalog.extensions[0]!.startup, undefined);
});
