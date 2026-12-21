import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { publishedDemo, publishedProject, publishedRepositoryDemo, publishedWorkspaceDemos } from '../scripts/lib/demos.ts';

const PAGE = 'https://example.github.io/extension/';
const PROJECT = `${PAGE}samples/hello-world.sb3`;
const MANIFEST = JSON.stringify({ samples: [{ name: 'hello-world', title: 'Hello world' }] });
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

function mockFetch(t: TestContext, routes: Record<string, Response | Error>) {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    assert.ok(init?.signal, 'Requests must have a timeout');
    if (url.endsWith('.sb3')) assert.equal(new Headers(init.headers).get('range'), 'bytes=0-3');
    const result = routes[url];
    if (!result) throw new Error(`Unexpected URL: ${url}`);
    if (result instanceof Error) throw result;
    return result;
  });
  return calls;
}

test('selects a published sample from the actual Pages URL, ignoring a stale manifest baseURL', async (t) => {
  mockFetch(t, { [PROJECT]: new Response(ZIP, { status: 206, headers: { 'access-control-allow-origin': '*' } }) });
  assert.deepEqual(await publishedDemo(JSON.stringify({ baseURL: 'https://old.example/',
    samples: [{ name: 'hello-world', title: 'Hello world' }] }), { enabled: true, url: PAGE, live: true }), {
    projectUrl: PROJECT, title: 'Hello world',
  });
});

test('missing, invalid or unavailable sample declarations do not cause network requests', async (t) => {
  const calls = mockFetch(t, {});
  for (const manifest of [null, undefined, '', '{', 'null', '{}', '{"samples":{}}',
    JSON.stringify({ samples: [null, {}, { name: '../private' }, { name: 'https://other.example/x' }] })]) {
    assert.equal(await publishedDemo(manifest, { enabled: true, url: PAGE }), null);
  }
  for (const pages of [{ enabled: false }, { enabled: true }, { enabled: true, url: 'invalid' },
    { enabled: true, url: 'http://example.org/' }, { enabled: true, url: PAGE, live: false }]) {
    assert.equal(await publishedDemo(MANIFEST, pages), null);
  }
  assert.deepEqual(calls, []);
});

test('does not advertise HTML fallbacks, missing CORS, HTTP failures, or network failures', async (t) => {
  for (const response of [new Response('<html>Not found</html>', { headers: { 'access-control-allow-origin': '*' } }),
    new Response(ZIP), new Response(ZIP, { status: 404, headers: { 'access-control-allow-origin': '*' } }),
    new Error('Timed out')]) {
    mockFetch(t, { [PROJECT]: response });
    assert.equal(await publishedDemo(MANIFEST, { enabled: true, url: PAGE }), null);
  }
});

test('tries the next sample after a missing one and uses its name when no title is provided', async (t) => {
  const second = `${PAGE}samples/second.sb3`;
  const calls = mockFetch(t, {
    [PROJECT]: new Response('Missing', { status: 404 }),
    [second]: new Response(ZIP, { headers: { 'access-control-allow-origin': '*' } }),
  });
  assert.deepEqual(await publishedDemo(JSON.stringify({ samples: [{ name: 'hello-world' }, { name: 'second' }] }),
    { enabled: true, url: PAGE.slice(0, -1) }), { projectUrl: second, title: 'second' });
  assert.deepEqual(calls, [PROJECT, second]);
});

test('a public repository demo is verified at its collected commit', async (t) => {
  const commit = '1234567890abcdef1234567890abcdef12345678';
  const path = 'docs/work/lesson-4.0.sb3';
  const projectUrl = `https://raw.githubusercontent.com/example/course/${commit}/${path}`;
  const calls = mockFetch(t, { [projectUrl]: new Response(ZIP, {
    status: 206, headers: { 'access-control-allow-origin': '*' },
  }) });
  assert.equal(await publishedRepositoryDemo('example', 'course', undefined, path, 'Lesson'), null);
  assert.equal(await publishedRepositoryDemo('example', 'course', 'main', path, 'Lesson'), null);
  assert.deepEqual(await publishedRepositoryDemo('example', 'course', commit, path, 'Lesson'), {
    projectUrl, title: 'Lesson',
  });
  assert.deepEqual(calls, [projectUrl]);
});

test('explicit project URLs require public HTTPS and the same download verification', async (t) => {
  const url = PAGE + 'stories/work.sb3';
  const calls = mockFetch(t, {[url]: new Response(ZIP, {headers: {'access-control-allow-origin': '*'}})});
  for (const invalid of ['not a URL', 'http://example.org/work.sb3', 'javascript:alert(1)',
    'https://user:password@example.org/work.sb3']) assert.equal(await publishedProject(invalid, 'Work'), null);
  assert.deepEqual(await publishedProject(url, 'Work'), {projectUrl: url, title: 'Work'});
  assert.deepEqual(calls, [url]);
});

test('workspace works verify their own DSL project and do not borrow a collection demo', async (t) => {
  const works = ['urashima-3', 'urashima-4', 'unconfigured'].map(name => ({name, title: name, titleJa: name, sourceUrl: PAGE}));
  const config = {prefix: '', works: Object.fromEntries(works.slice(0, 2).map((work, i) => [work.name,
    {title: work.title, titleJa: work.titleJa, pagePath: 'stories/urashima/',
      projectPath: 'stories/urashima/' + (i ? 'urashima-4.0.sb3' : 'urashima.sb3')}]))};
  const urls = [PAGE + 'stories/urashima/urashima.sb3', PAGE + 'stories/urashima/urashima-4.0.sb3'];
  const lockUrls = ['artifacts.lock.json', 'dsl4-artifacts.lock.json']
    .map(filename => PAGE + 'stories/urashima/' + filename);
  const playbackManifest = PAGE + 'stories/urashima/playback-manifest.json';
  const expectedCalls = [...urls, ...lockUrls, playbackManifest, playbackManifest].sort();
  const calls = mockFetch(t, Object.fromEntries([
    ...urls.map(url => [url, new Response(ZIP, {headers: {'access-control-allow-origin': '*'}})] as const),
    ...[...lockUrls, playbackManifest].map(url => [url, new Response(null, {status: 404})] as const),
  ]));
  const result = await publishedWorkspaceDemos(works, config, {enabled: true, live: true, url: PAGE.slice(0, -1)});
  assert.deepEqual(result.map(work => work.demo?.projectUrl ?? null), [...urls, null]);
  assert.deepEqual([...calls].sort(), expectedCalls);
  for (const pages of [{enabled: false}, {enabled: true, live: false, url: PAGE},
    {enabled: true, live: true, url: 'invalid'}, {enabled: true, live: true, url: 'javascript:alert(1)'}]) {
    assert((await publishedWorkspaceDemos(works, config, pages)).every(work => work.demo === null));
  }
  assert.deepEqual([...calls].sort(), expectedCalls);
  mockFetch(t, {
    [urls[0]]: new Response(ZIP, {headers: {'access-control-allow-origin': '*'}}),
    [urls[1]]: new Response(ZIP),
    [lockUrls[0]]: new Response(null, {status: 404}),
    [playbackManifest]: new Response(null, {status: 404}),
  });
  assert.deepEqual((await publishedWorkspaceDemos(works, config, {enabled: true, live: true, url: PAGE}))
    .map(work => work.demo?.projectUrl ?? null), [urls[0], null, null]);
});

test('the 31 pinned Plus demos ship locally with the expected bytes and source titles', async (t) => {
  const calls = mockFetch(t, {});
  const pins = JSON.parse(readFileSync(new URL('../demos/lock.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(pins).length, 31);
  for (const path of Object.keys(pins)) {
    assert.match(path, /^turbowarp-[a-z0-9-]+\/samples\/[a-z0-9-]+\.sb3$/);
    const [repo, , file] = path.split('/');
    const manifest = JSON.stringify({ samples: [{name: file!.slice(0, -4), title: 'Original'}] });
    assert.deepEqual(await publishedDemo(manifest, {enabled: true, url: 'https://kubohiroya.github.io/' + repo}), {
      projectUrl: 'https://kubohiroya.github.io/turbowarp-plus-packages/demos/' + path, title: 'Original',
    });
  }
  assert.deepEqual(calls, []);
});

test('demos of extensions behind startup flags keep their source samples, which set the flags', async (t) => {
  const pins = JSON.parse(readFileSync(new URL('../demos/lock.json', import.meta.url), 'utf8'));
  const sources = ['binary-data/samples/utf8-byte-count', 'document-data/samples/replace-document-text',
    'named-data/samples/registry-availability', 'realtime-motion-capture/samples/pose-protocol-roundtrip',
    'structured-data/samples/edit-json-profile', 'time-space-sync/samples/optical-pattern-observation',
    'webrtc-qrcode-pairing/samples/pair-two-devices'].map(path => `https://kubohiroya.github.io/turbowarp-${path}.sb3`);
  for (const source of sources) assert.equal(pins[source.slice('https://kubohiroya.github.io/'.length)], undefined);
  const calls = mockFetch(t, Object.fromEntries(sources.map(source => [source,
    new Response(ZIP, {headers: {'access-control-allow-origin': '*'}})])));
  for (const source of sources) {
    const [base, file] = source.split('/samples/');
    const name = file!.slice(0, -4);
    assert.deepEqual(await publishedDemo(JSON.stringify({samples: [{name}]}), {enabled: true, url: base}),
      {projectUrl: source, title: name});
  }
  assert.deepEqual(calls, sources);
});

test('a similarly named demo on another host and an unchanged official demo keep their source URLs', async (t) => {
  const paths = [
    'https://example.org/turbowarp-text-lines/samples/lines-to-list.sb3',
    'https://kubohiroya.github.io/turbowarp-asset-cache/samples/show-cached-svg.sb3',
  ];
  const calls = mockFetch(t, Object.fromEntries(paths.map(path => [path,
    new Response(ZIP, {headers: {'access-control-allow-origin': '*'}})])));
  for (const path of paths) {
    const [base, file] = path.split('/samples/');
    const name = file!.slice(0, -4);
    assert.deepEqual(await publishedDemo(JSON.stringify({samples: [{name}]}), {enabled: true, url: base}),
      {projectUrl: path, title: name});
  }
  assert.deepEqual(calls, paths);
});
