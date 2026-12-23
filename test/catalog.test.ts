import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadCatalog } from '../scripts/lib/catalog.ts';

/** Writes one catalog file and returns its path. */
async function catalog(yaml: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'catalog-'));
  const path = join(dir, 'catalog.yaml');
  await writeFile(path, yaml);
  return path;
}

const BASE = `
owner: example
categories:
  - id: foundation
    title: Editor
    packages:
      - shown-site
      - hidden-site
`;

test('explicit SB3 URLs and workspace project paths reject unsafe or ambiguous targets', async () => {
  const explicit = (url: unknown, extra = '') => `${BASE}\noverrides:\n  shown-site:\n    demoUrl: ${JSON.stringify(url)}\n${extra}`;
  const url = 'https://example.org/story.sb3';
  assert.equal((await loadCatalog(await catalog(explicit(url)))).entries[0]?.demoUrl, url);
  for (const invalid of ['javascript:alert(1)', 'http://example.org/story.sb3',
    'https://user:password@example.org/story.sb3', 'https://example.org/story.html', false]) {
    await assert.rejects(loadCatalog(await catalog(explicit(invalid))), /demoUrl/);
  }
  await assert.rejects(loadCatalog(await catalog(explicit(url, '    demoPath: stories/story.sb3\n'))), /demoUrl/);
  const workspace = (path: unknown) => `${BASE}\noverrides:\n  shown-site:\n    workspacePackages:\n      prefix: work-\n      works:\n        work-one:\n          title: One\n          titleJa: 作品\n          pagePath: stories/one/\n          projectPath: ${JSON.stringify(path)}\n`;
  assert.equal((await loadCatalog(await catalog(workspace('stories/one/one-4.0.sb3'))))
    .entries[0]?.workspacePackages?.works?.['work-one']?.projectPath, 'stories/one/one-4.0.sb3');
  for (const invalid of ['../one.sb3', '/stories/one.sb3', 'https://example.org/one.sb3',
    'stories/one/../two.sb3', 'stories/one.html', false]) {
    await assert.rejects(loadCatalog(await catalog(workspace(invalid))), /workspace work listing/);
  }
});

test('pages defaults to on and only "false" turns a Pages site off', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    pages: false
`))).entries;
  assert.equal(entries.find((entry) => entry.repo === 'shown-site')?.pages, true);
  assert.equal(entries.find((entry) => entry.repo === 'hidden-site')?.pages, false);
});

test('a "pages" override other than false is a catalog error', async () => {
  await assert.rejects(
    loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    pages: true
`)),
    /"pages" for "hidden-site" may only be false/,
  );
});

test('apps can use another project on the same GitHub Pages host', async () => {
  const source = (url: unknown, fields = '    application: true') =>
    `${BASE}\noverrides:\n  shown-site:\n${fields}\n    pagesUrl: ${JSON.stringify(url)}\n`;
  const url = 'https://example.github.io/workshop/editor/index.html';
  const app = (await loadCatalog(await catalog(source(url)))).entries[0]!;
  assert.equal(app.pages, true);
  assert.equal(app.pagesUrl, url);
  for (const invalid of [false, 'http://example.github.io/', 'https://example.github.io.evil.test/',
    'https://user@example.github.io/', 'https://example.github.io:8443/']) {
    await assert.rejects(loadCatalog(await catalog(source(invalid))), /pagesUrl/);
  }
  for (const fields of ['', '    application: true\n    pages: false']) {
    await assert.rejects(loadCatalog(await catalog(source(url, fields))), /pagesUrl/);
  }
});

test('a repository demo path can be set independently of Pages', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    pages: false
    demoPath: docs/work/lesson-4.0.sb3
`))).entries;
  assert.equal(entries.find(entry => entry.repo === 'hidden-site')?.demoPath, 'docs/work/lesson-4.0.sb3');
  assert.equal(entries.find(entry => entry.repo === 'hidden-site')?.pages, false);
  for (const value of ['../lesson.sb3', '/lesson.sb3', 'docs/../lesson.sb3', 'https://example.org/lesson.sb3', 'lesson.zip', 'null']) {
    await assert.rejects(loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    demoPath: ${value}
`)), /must be a repository-relative SB3 path/);
  }
});

test('an Editor catalog hold carries its reason and must give one', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    editorCatalogHold: '  not ready for the Editor yet  '
`))).entries;
  assert.equal(entries.find((entry) => entry.repo === 'hidden-site')?.editorCatalogHold, 'not ready for the Editor yet');
  assert.equal(entries.find((entry) => entry.repo === 'shown-site')?.editorCatalogHold, undefined);
  await assert.rejects(
    loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    editorCatalogHold: ' '
`)),
    /"editorCatalogHold" for "hidden-site" must say why it is held/,
  );
});

test('application identity is independent of display category and must be explicit', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  shown-site:
    application: true
`))).entries;
  assert.equal(entries.find(entry => entry.repo === 'shown-site')?.application, true);
  assert.equal(entries.find(entry => entry.repo === 'hidden-site')?.application, undefined);
  await assert.rejects(loadCatalog(await catalog(`${BASE}
overrides:
  shown-site:
    application: 'true'
`)), /"application" for "shown-site" may only be true/);
});

test('dashboard roles preserve dependency categories and reject unknown roles', async () => {
  const result = await loadCatalog(await catalog(`${BASE}
overrides:
  shown-site:
    dashboardGroup: extensions
  hidden-site:
    dashboardGroup: infrastructure
`));
  assert.deepEqual(result.entries.map(({category, dashboardGroup}) => ({category, dashboardGroup})), [
    {category: 'foundation', dashboardGroup: 'extensions'},
    {category: 'foundation', dashboardGroup: 'infrastructure'},
  ]);
  for (const value of ['other', 'true', 'false', 'null', '42', '[]']) {
    await assert.rejects(loadCatalog(await catalog(`${BASE}
overrides:
  shown-site:
    dashboardGroup: ${value}
`)), /"dashboardGroup" for "shown-site" must be extensions or infrastructure/);
  }
});

test('standalone work titles require a work page and both languages', async () => {
  const source = (fields: string) => `${BASE}
overrides:
  shown-site:
${fields}
`;
  const valid = await loadCatalog(await catalog(source(`    workPageUrl: https://example.org/work/
    workTitle: { en: Example Work, ja: 作品例 }`)));
  assert.deepEqual(valid.entries[0]!.workTitle, {en: 'Example Work', ja: '作品例'});
  for (const fields of [
    '    workTitle: { en: Example Work, ja: 作品例 }',
    '    workPageUrl: https://example.org/work/\n    workTitle: { en: Example Work }',
    '    workPageUrl: https://example.org/work/\n    workTitle: { en: " ", ja: 作品例 }',
  ]) await assert.rejects(loadCatalog(await catalog(source(fields))), /workTitle.*requires workPageUrl and English\/Japanese titles/);
});

test('a release hold carries its reason and must give one', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    releaseHold: '  its owner cuts each version  '
`))).entries;
  assert.equal(entries.find((entry) => entry.repo === 'hidden-site')?.releaseHold, 'its owner cuts each version');
  assert.equal(entries.find((entry) => entry.repo === 'shown-site')?.releaseHold, undefined);
  await assert.rejects(
    loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    releaseHold: ' '
`)),
    /"releaseHold" for "hidden-site" must say why it is held/,
  );
});

test('test-only dependencies are a list of package names', async () => {
  const entries = (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    testOnlyDependencies: ["@scope/test-runtime"]
`))).entries;
  assert.deepEqual(entries.find((entry) => entry.repo === 'hidden-site')?.testOnlyDependencies, ['@scope/test-runtime']);
  assert.equal(entries.find((entry) => entry.repo === 'shown-site')?.testOnlyDependencies, undefined);
  for (const value of ['"@scope/test-runtime"', '[]', '[" "]']) {
    await assert.rejects(
      loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    testOnlyDependencies: ${value}
`)),
      /"testOnlyDependencies" for "hidden-site" must list package names/,
    );
  }
});

test('practice files require a top-level work in the same Kamishibai category', async () => {
  const source = (parent: string) => `${BASE.replace('foundation', 'kamishibai')}
overrides:
  shown-site:
    workPageUrl: https://example.org/story/
  hidden-site:
    workPageUrl: https://example.org/practice/
    workTitle: { en: practice, ja: 実習 }
    practiceFor: ${parent}
`;
  const valid = await loadCatalog(await catalog(source('shown-site')));
  assert.equal(valid.entries[1]?.practiceFor, 'shown-site');
  for (const invalid of ['missing', 'hidden-site']) {
    await assert.rejects(loadCatalog(await catalog(source(invalid))), /practiceFor/);
  }
});

test('pinnedManifests names nested manifests with a reason', async () => {
  const load = async (value: string) => (await loadCatalog(await catalog(`${BASE}
overrides:
  hidden-site:
    pinnedManifests: ${value}
`))).entries;
  assert.deepEqual((await load('{ course/template/package.json: learners copy it }'))
    .find((entry) => entry.repo === 'hidden-site')?.pinnedManifests, { 'course/template/package.json': 'learners copy it' });
  for (const value of ['{}', '[a/package.json]', '{ package.json: root }', '{ ../a/package.json: outside }', '{ a/package.json: " " }']) {
    await assert.rejects(load(value), /"pinnedManifests" for "hidden-site" must map nested package\.json paths/);
  }
});
