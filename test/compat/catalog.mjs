// #447. Only the published mode lets the browser request the reviewed distribution URLs.
import assert from 'node:assert/strict';

export const catalogURL = 'https://kubohiroya.github.io/turbowarp-plus-packages/extensions-v1.json';
const metadata = 'https://extensions.turbowarp.org/generated-metadata/extensions-v0.json';
const headers = {'access-control-allow-origin': '*'};

export async function fromCatalog(context, page, bundles, save, Zip, release) {
  const entries = bundles.map(({spec, pkg, entry}) => entry ?? ({
    id: spec.id, name: pkg.name, version: pkg.version, sha256: spec.sha256,
    url: 'https://catalog-test.invalid/' + pkg.bundle.file,
    dependencies: spec.id === 'kubohiroyadataobserver' ? ['kubohiroyastructureddata'] : [],
    unsandboxed: pkg.execution === 'unsandboxed' ? 'required' : 'optional',
    description: pkg.description, license: pkg.license
  }));
  const catalog = route => release?.published ? route.continue() :
    route.fulfill({headers, json: release?.catalog ?? {schemaVersion: 1, extensions: entries}});
  const gallery = async route => route.fulfill({headers, json: {extensions: []}});
  await context.route(catalogURL, catalog);
  await context.route(metadata, gallery);
  for (const [i, entry] of entries.entries()) {
    await context.route(entry.url, route => release?.published ? route.continue() :
      route.fulfill({headers, contentType: 'application/javascript', body: bundles[i].code}));
  }
  const button = name => page.getByRole('button', {name, exact: true});
  async function settings() {
    await page.getByText('ファイル', {exact: true}).click();
    await button('作品の設定').click();
    await button('機能拡張…').click();
  }
  await settings();
  const dialog = page.getByRole('dialog', {name: '機能拡張', exact: true});
  await dialog.getByRole('checkbox', {name: 'ブロックを使用していない機能拡張も作品に含める'}).check();
  await button('適用').click();
  await dialog.waitFor({state: 'hidden'});
  await settings();
  await button('機能拡張の追加').click();
  await button('TurboWarp Plus').click();
  const review = page.locator('.twextsec-review');
  if (release) {
    for (const id of release.ids) {
      await page.locator('label').filter({has: page.locator('small', {hasText: new RegExp(id + '$')})})
        .getByRole('checkbox').check();
    }
    await button('追加内容を確認').click();
  }
  await review.locator('.twextsec-bulk').getByRole('radio', {name: '作品の中から', exact: true}).click();
  for (const {id} of entries) {
    const row = review.locator('.twextsec-row[data-key="' + id + '"]');
    if (release) assert(await row.getByRole('checkbox').isChecked(), 'Selected dependency ' + id);
    else await row.getByRole('checkbox').check();
    assert(await row.locator('input[value="embedded-file"]').isChecked());
  }
  await review.getByRole('button', {name: '追加', exact: true}).click();
  await page.waitForFunction(ids => ids.every(id => vm.extensionManager.isExtensionLoaded(id)), entries.map(e => e.id));
  await review.waitFor({state: 'hidden'});
  const zip = await Zip.loadAsync(await save(page));
  const json = JSON.parse(await zip.file('project.json').async('string'));
  const specs = json.turboWarpPlus.extensions;
  assert.equal(specs.length, entries.length);
  for (const {spec, code} of bundles) {
    const saved = specs.find(entry => entry.id === spec.id);
    assert.equal(saved.sha256, spec.sha256);
    assert.equal(saved.source.type, 'embedded-file');
    assert.equal(saved.execution, 'unsandboxed');
    assert.deepEqual(await zip.file(saved.source.path).async('nodebuffer'), code);
  }
  await context.unroute(catalogURL, catalog);
  await context.unroute(metadata, gallery);
  for (const entry of entries) await context.unroute(entry.url);
  console.log('Catalog selection and SB3 verified', specs.map(s => s.id));
  return specs;
}
