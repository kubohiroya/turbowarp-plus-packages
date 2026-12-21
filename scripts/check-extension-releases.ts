import assert from 'node:assert/strict';
import {readDeployment} from './lib/extension-releases.ts';

const run = process.env.TW_PLUS_DEPLOYMENT;
assert(run && /^\d+$/.test(run), 'Expected a successful main Pages run ID');
const {snapshot, catalog} = await readDeployment(run);
console.log('Verified Pages run', run, Object.keys(snapshot.versions).length, 'packages,', catalog.extensions.length, 'extensions');
