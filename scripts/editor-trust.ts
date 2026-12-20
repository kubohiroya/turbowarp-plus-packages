import {readFile, writeFile} from 'node:fs/promises';
import {snapshot, verifyDeployment} from './lib/extension-releases.ts';
import {extendTrustHistory, installableCatalog, publishedBuilds, readTrustHistory} from './lib/extension-trust.ts';

const json = async (file: string) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
const output = 'site/extension-trust-v1.json';
const {TW_PLUS_PREVIOUS_RUN: prior, TW_PLUS_PREVIOUS_FILE: file, GITHUB_RUN_ID: run} = process.env;
const restored = await json('trust/restored.json');
const revoked = await json('trust/revocations.json');
const catalog = await json('site/extensions-v1.json');
let previous;
let generation = 'local';
if (process.argv.includes('--publish')) {
  if (!prior || !run || !['extensions-v1.json', 'extension-trust-v1.json'].includes(file ?? '')) {
    throw new Error('Publishing requires the last successful deployment');
  }
  generation = run;
  const data = await json(`data/previous-${file}`);
  if (file === 'extensions-v1.json') restored.push(...publishedBuilds(data, prior));
  else previous = readTrustHistory(data, prior);
} else {
  // Repeated local builds keep local history, which never enters the publication path.
  const snapshot = await json(output).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (snapshot !== undefined) previous = readTrustHistory(snapshot, 'local');
}
const distribution = installableCatalog(catalog, [...(previous?.revoked ?? []), ...revoked]);
const history = extendTrustHistory(distribution, generation, restored, revoked, previous);
if (generation !== 'local') {
  const releases = snapshot((await json('data/dashboard.json')).packages,
    await json('data/extension-catalog-state.json'), distribution, history);
  verifyDeployment(releases, distribution, history);
  await writeFile(new URL('../site/extension-releases-v1.json', import.meta.url), JSON.stringify(releases) + '\n');
}
if (distribution !== catalog) {
  await writeFile(new URL('../site/extensions-v1.json', import.meta.url), `${JSON.stringify(distribution, null, 2)}\n`);
}
await writeFile(new URL(`../${output}`, import.meta.url), `${JSON.stringify(history)}\n`);
console.log(`wrote ${output} (${history.extensions.length} builds, ${history.revoked.length} revocations)`);
