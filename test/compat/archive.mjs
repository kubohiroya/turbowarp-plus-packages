import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export const file = page => page.getByText('ファイル', {exact: true});
export async function openArchive(page, bytes, ready, bundles, {name = 'Clones.sb3', reviewed = false} = {}) {
  await file(page).click();
  const opened = page.context().waitForEvent('page');
  const choosing = page.waitForEvent('filechooser');
  await page.getByText('SB3ファイルを開く…', {exact: true}).click();
  await (await choosing).setFiles({name, mimeType: 'application/octet-stream', buffer: bytes});
  const child = await opened;
  const review = child.locator('.twextsec-review[data-mode="open"]');
  if (reviewed) {
    // An identical distribution was just reviewed during catalog installation.
    const loaded = await Promise.race([review.waitFor().then(() => false), child.waitForFunction(ready).then(() => true)]);
    if (loaded) return child;
  } else {
    await review.waitFor();
  }
  const individual = child.getByTestId('twextsec-individual');
  if (await individual.getAttribute('aria-expanded') === 'false') await individual.click();
  for (const {spec} of bundles) {
    const row = review.locator('.twextsec-row[data-key="' + spec.id + '"]');
    assert((await row.locator('.twextsec-digest').innerText()).includes(spec.sha256));
    await row.locator('button[data-execution="unsandboxed"]').click();
  }
  await child.getByTestId('twextsec-complete').click();
  await review.waitFor({state: 'hidden'});
  await child.waitForFunction(ready);
  return child;
}

export async function save(page) {
  await file(page).click();
  await page.getByRole('button', {name: 'プロジェクトのコピーを保存…', exact: true}).click();
  const confirm = page.getByRole('dialog', {name: 'プロジェクトのコピーを保存'}).getByRole('button', {name: '保存', exact: true});
  await confirm.waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), confirm.click()]);
  const bytes = await readFile(await download.path());
  await page.getByRole('dialog', {name: 'コピーのダウンロードを開始しました'}).getByRole('button', {name: 'OK'}).click();
  return bytes;
}
