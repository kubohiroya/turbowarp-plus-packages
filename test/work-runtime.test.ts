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

test('verifies the playback SB3 and Web files independently against their playback manifest', async () => {
  const workBase = 'https://example.org/stories/lighthouse/';
  const workProject = workBase + 'lighthouse.sb3';
  const manifest = {
    runtime: {repository: github, version: '4.0.74'},
    playback: artifact('lighthouse.sb3', sb3Bytes),
    blocks: artifact('lighthouse-blocks-4.0.sb3', 'block script'),
    web: artifact('web/index.html', webBytes),
  };

  function playbackFixtures(sb3Content = sb3Bytes, webContent = webBytes): typeof fetch {
    return async (input) => {
      switch (String(input)) {
        case workBase + 'artifacts.lock.json':
          return new Response(null, {status: 404});
        case workBase + 'playback-manifest.json':
          return Response.json(manifest);
        case workProject:
          return new Response(sb3Content);
        case workBase + manifest.web.path:
          return new Response(webContent);
        default:
          throw new Error('Unexpected URL: ' + String(input));
      }
    };
  }

  assert.deepEqual(await publishedWorkRuntime(workProject, playbackFixtures()), {sb3: '4.0.74', web: '4.0.74'});
  assert.deepEqual(await publishedWorkRuntime(workProject, playbackFixtures(sb3Bytes.toUpperCase())), {web: '4.0.74'});
  assert.deepEqual(await publishedWorkRuntime(workProject, playbackFixtures(sb3Bytes, webBytes.toUpperCase())), {sb3: '4.0.74'});
});

test('checks the loader download while keeping the packaged Web input linked to the original', async () => {
  const compact = 'loader download';
  const run = (inputSha256: string, bytes: string) => publishedWorkRuntime(project, async input => {
    if (String(input) === base + 'dsl4-artifacts.lock.json') {
      return Response.json({runtime, output: sb3,
        deliveries: {[sb3.path]: {...artifact(sb3.path, compact), inputSha256}}});
    }
    return fixtures({input: sb3, output}, bytes)(input);
  });
  assert.deepEqual(await run(sb3.sha256, compact), {sb3: runtime.version, web: runtime.version});
  assert.deepEqual(await run(sb3.sha256, sb3Bytes), {web: runtime.version});
  assert.deepEqual(await run('0'.repeat(64), compact), {web: runtime.version});
});
