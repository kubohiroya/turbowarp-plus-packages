import {withExtensionDisplay} from './lib/extension-display.ts';
import {readFile, writeFile} from 'node:fs/promises';
import {snapshot, verifyDeployment} from './lib/extension-releases.ts';
import {installableCatalog, publishedBuilds} from './lib/extension-distribution.ts';

const json = async (file: string) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'));
const catalog = installableCatalog(await json('site/extensions-v1.json'), await json('trust/revocations.json'));
const publish = process.argv.includes('--publish');
const run = publish ? process.env.GITHUB_RUN_ID : 'local';
if (!run || (publish && !/^[1-9]\d*$/.test(run))) throw new Error('Missing Pages run ID');
const builds = publishedBuilds(catalog, run);
if (publish) {
  const releases = snapshot((await json('data/dashboard.json')).packages,
    await json('data/extension-catalog-state.json'), catalog, run);
  verifyDeployment(releases, catalog);
  await writeFile(new URL('../site/extension-releases-v1.json', import.meta.url), JSON.stringify(releases) + '\n');
}
await writeFile(new URL('../site/extensions-v1.json', import.meta.url), JSON.stringify(withExtensionDisplay(catalog), null, 2) + '\n');
console.log('Verified', builds.length, 'current builds');
