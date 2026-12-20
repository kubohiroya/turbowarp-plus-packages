import assert from 'node:assert/strict';
import {appendFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {changedReleases, verifyDeployment, type ReleaseSnapshot} from './lib/extension-releases.ts';

const run = process.env.TW_PLUS_DEPLOYMENT;
assert(run && /^\d+$/.test(run), 'Expected a successful main Pages run ID');
const read = async (file: string, attempt: number) => {
  const response = await fetch(`https://kubohiroya.github.io/turbowarp-plus-packages/${file}?run=${run}&attempt=${attempt}`,
    {cache: 'no-store', signal: AbortSignal.timeout(15000)});
  assert(response.ok, file + ': HTTP ' + response.status);
  return response.json();
};

async function published(): Promise<ReleaseSnapshot> {
  for (let attempt = 0; ; attempt++) {
    try {
      const [snapshot, catalog, history] = await Promise.all([
        'extension-releases-v1.json', 'extensions-v1.json', 'extension-trust-v1.json'
      ].map(file => read(file, attempt)));
      assert.equal(snapshot.run, run, 'Pages has not served the expected release yet');
      verifyDeployment(snapshot, catalog, history);
      console.log('Verified Pages run', run, Object.keys(snapshot.versions).length, 'packages,', history.buildCount, 'builds');
      return snapshot;
    } catch (error) {
      if (attempt >= 4) throw error;
      console.warn(String(error));
      await wait(15000);
    }
  }
}

const snapshot = await published();
const {changes, failures} = await changedReleases(snapshot);
console.log('New or unreflected stable releases:', changes);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'changed=' + Boolean(changes.length) + '\n');
if (failures.length) throw new Error(failures.join('\n'));
if (changes.length && process.env.GITHUB_EVENT_NAME === 'workflow_run') {
  throw new Error('Stable releases pending after deployment. The scheduled check will retry.');
}
