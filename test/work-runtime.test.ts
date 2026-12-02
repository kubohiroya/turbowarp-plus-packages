import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {publishedWorkRuntime} from '../scripts/lib/work-runtime.ts';

const base = 'https://example.org/stories/tekona/';
const project = base + 'tekona-4.0.sb3';
const github = 'https://github.com/kubohiroya/turbowarp-kamishibai-app';
const sb3Bytes = 'example archive';
const webBytes = '<!doctype html>';
const artifact = (path: string, content: string) => ({
  path,
  sha256: createHash('sha256').update(content).digest('hex'),
  size: Buffer.byteLength(content),
});
const sb3 = artifact('tekona-4.0.sb3', sb3Bytes);
const output = artifact('web-4.0/index.html', webBytes);
const runtime = {repository: github, version: '4.0.69'};

function fixtures(web: Record<string, unknown>, sb3Content = sb3Bytes): typeof fetch {
  return async (input) => {
    switch (String(input)) {
      case base + 'dsl4-artifacts.lock.json':
        return Response.json({runtime, outputs: {yaml: sb3}});
      case base + 'dsl4-web-artifacts.lock.json':
        return Response.json(web);
      case project:
        return new Response(sb3Content);
      case base + output.path:
        return new Response(webBytes);
      default:
        throw new Error('Unexpected URL: ' + String(input));
    }
  };
}

test('checks both output hashes and links a Web build to its SB3 by input hash', async () => {
  assert.deepEqual(await publishedWorkRuntime(project, fixtures({input: sb3, output})),
    {sb3: '4.0.69', web: '4.0.69'});
  assert.deepEqual(await publishedWorkRuntime(project, fixtures({
    input: {...sb3, sha256: '0'.repeat(64)}, output,
  })), {sb3: '4.0.69'});
});

test('can display different explicitly attested App versions and leaves mismatches unverified', async () => {
  const web = {output, runtime: {...runtime, version: '4.0.71'}};
  assert.deepEqual(await publishedWorkRuntime(project, fixtures(web)), {sb3: '4.0.69', web: '4.0.71'});
  assert.deepEqual(await publishedWorkRuntime(project, fixtures(web, 'tampered')), {web: '4.0.71'});
});
