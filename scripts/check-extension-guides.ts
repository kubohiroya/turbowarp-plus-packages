/**
 * Lists the extensions in the published catalog that have no guide page, no
 * sample project, or no entry in the editor guide's feature index, and fails
 * when that differs from extension-guide-gaps.yaml.
 */
import {readFile} from 'node:fs/promises';
import {loadCatalog} from './lib/catalog.ts';
import {compareGaps, findGaps, hasSample, indexedIds, parseKnownGaps, repositoryName,
  type Aid, type GuidedExtension} from './lib/extension-guides.ts';

const SITE = 'https://kubohiroya.github.io/';
const LABELS: Record<Aid, string> = {guide: '利用ガイド', sample: 'サンプル', index: '機能索引'};

async function get(url: string, optional = false): Promise<Response | undefined> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(15000)});
      if (response.ok) return response;
      // Only a definite absence counts as missing; anything else is a failed check.
      if (optional && response.status === 404) return undefined;
      throw new Error(`${url}: HTTP ${response.status}`);
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

const root = new URL('../', import.meta.url);
const {entries} = await loadCatalog(new URL('catalog.yaml', root).pathname);
const unfinished = new Set(entries.filter(entry => entry.availability === 'unimplemented').map(entry => entry.repo));
const [catalog, ...indexes] = await Promise.all([
  get(SITE + 'turbowarp-plus-packages/extensions-v1.json').then(response => response!.json() as Promise<{extensions: GuidedExtension[]}>),
  ...['index.html', 'index.en.html'].map(async file =>
    indexedIds(await (await get(SITE + 'turbowarp-plus-guides-editor/features/feature-map/' + file))!.text())),
]);
const extensions = catalog.extensions.filter(entry => !unfinished.has(repositoryName(entry.repository)));
const repositories = [...new Set(extensions.map(entry => repositoryName(entry.repository)))];
const withSamples = new Set((await Promise.all(repositories.map(async repo => {
  const response = await get(`https://raw.githubusercontent.com/kubohiroya/${repo}/HEAD/samples/manifest.json`, true);
  return response && hasSample(await response.json()) ? [repo] : [];
}))).flat());
const sampled = new Set(extensions.filter(entry => withSamples.has(repositoryName(entry.repository))).map(entry => entry.id));

const found = findGaps(extensions, sampled, indexes);
const {added, resolved} = compareGaps(found, parseKnownGaps(await readFile(new URL('extension-guide-gaps.yaml', root), 'utf8')));
console.log(`${extensions.length}件を確認。説明が足りない拡張：${found.size}件`);
for (const [id, aids] of found) console.log(`  ${id}：${aids.map(aid => LABELS[aid]).join('・')}がない`);
for (const [id, aid] of added) console.error(`新しい不足：${id} の${LABELS[aid]}がありません。用意するか、extension-guide-gaps.yaml に理由を書いてください。`);
for (const [id, aid] of resolved) console.error(`解消済み：${id} の${LABELS[aid]}は不足していません。extension-guide-gaps.yaml から消してください。`);
if (added.length || resolved.length) process.exitCode = 1;
