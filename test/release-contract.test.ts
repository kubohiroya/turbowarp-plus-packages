import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { localContractReader, profileFromContract, resolveContracts, trustedConfig } from '../scripts/lib/release-contract.ts';
import { executionDigest } from '../scripts/lib/release-execution.ts';
import { GithubNpmReleaseDriver } from '../scripts/lib/release-driver.ts';
import type { ReleasePlan, PackagePlan } from '../scripts/lib/release-plan.ts';

const manifest = (privatePackage = false) => JSON.stringify({ name: '@family/tool', version: '1.0.0', private: privatePackage, packageManager: 'pnpm@11.11.0',
  scripts: { 'release:prepare': 'node prepare.js', 'release:verify': 'node verify.js' },
  turbowarpRelease: { schemaVersion: 1, publish: { mode: 'dispatch-workflow', workflow: 'release.yml', job: 'publish', inputs: { version: '{version}' } } },
});
const workflow = `name: Release
on:
  workflow_dispatch:
    inputs:
      version: { required: true, type: string }
permissions: { contents: read }
jobs:
  publish:
    permissions: { contents: read, id-token: write }
    runs-on: ubuntu-latest
    steps:
      - run: npm publish "$TARBALL" --provenance
`;
function plan(sha = 'a'.repeat(40)): ReleasePlan {
  const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: sha, currentVersion: '1.0.0', publishedVersion: '1.0.0',
    nextVersion: '1.1.0', versionChange: 'minor', sourceChanges: 'ahead', action: 'publish', reasons: ['commits-ahead'], issues: [], dependencyUpdates: [] };
  return { schemaVersion: 1, mode: 'plan', ready: true, applyReady: true, target: 'tool', snapshot: { generatedAt: '2026-10-27T00:00:00Z', sha256: 'b'.repeat(64) },
    order: ['tool'], steps: [step], publishTargets: [{ repository: step.repository, name: step.name!, version: '1.1.0', tag: 'v1.1.0', headSha: sha }] };
}
const reader = (_repo: string, _sha: string, file: string) => file === 'package.json' ? manifest() : workflow;

test('standard contract resolves pinned commands, references, exceptions and digest', () => {
  const p = plan();
  const config = resolveContracts(p, reader);
  assert.equal(config.repositories['family/tool'].publish.mode, 'dispatch-workflow');
  assert.deepEqual(config.repositories['family/tool'].verify, [['corepack', 'pnpm', 'run', 'release:verify']]);
  assert.equal(config.contracts[0].sha, p.steps[0].headSha);
  assert.match(config.contracts[0].files['package.json'], /^[a-f0-9]{64}$/u);
  const exception = resolveContracts(p, reader, { repositories: { 'family/tool': { verify: [['node', 'special-verification.js']] } } });
  assert.notEqual(executionDigest(p, config), executionDigest(p, exception));
  assert.notEqual(executionDigest(p, config), executionDigest(p, resolveContracts(p, (repo, sha, file) => reader(repo, sha, file) + '\n')));
  assert.throws(() => resolveContracts(p, reader, { repositories: { 'family/tool': { publish: { mode: 'cli', provenance: false } } } }), /Trusted Publisher/u);
  assert.throws(() => trustedConfig({ schemaVersion: 1, repositories: { 'family/tool': { ...config.repositories['family/tool'], publish: { mode: 'tag-workflow', workflow: 'other.yml' } } } }), /移行/u);
});

test('missing, ambiguous, token, fixed version and non-OIDC workflows stop before execution', () => {
  for (const invalid of [workflow.replace('id-token: write', 'id-token: read'), workflow.replace('npm publish "$TARBALL"', 'npm publish ./tool-1.0.0.tgz'),
    workflow.replace('--provenance', '--dry-run'), workflow.replace('runs-on:', 'env: { NODE_AUTH_TOKEN: token }\n    runs-on:'),
    workflow.replace('workflow_dispatch:', 'schedule:'), workflow + '\ninvalid: [', workflow.replace('jobs:', 'on: {}\njobs:')]) {
    assert.throws(() => profileFromContract(manifest(), invalid));
  }
  const missing = JSON.parse(manifest()); delete missing.scripts['release:verify'];
  assert.throws(() => profileFromContract(JSON.stringify(missing), workflow), /既存の検証手順/u);
  assert.throws(() => resolveContracts(plan(), () => { throw Error('missing contract'); }), /tool: missing contract/u);
  const privateProfile = profileFromContract(manifest(true), '');
  assert.deepEqual(privateProfile.verify, [['corepack', 'pnpm', 'run', 'release:verify']]);
});

test('workflow selection rejects other publishing jobs that can run in the same event', () => {
  const sibling = (condition = '', permissions = 'id-token: write') => workflow + `
  historical:
    ${condition ? `if: ${condition}` : ''}
    permissions: { ${permissions} }
    runs-on: ubuntu-latest
    steps:
      - run: npm publish ./other-package-1.0.0.tgz --provenance
`;
  // A package-level job hint must not hide another job in the dispatched workflow.
  for (const invalid of [sibling(), sibling("github.event_name == 'workflow_dispatch'"), sibling('', 'contents: read')]) {
    assert.throws(() => profileFromContract(manifest(), invalid), /他の公開job/u);
  }
  for (const unsupported of [
    "github.event_name == 'push' || always()",
    "!(github.event_name == 'workflow_dispatch')",
    "github.event_name != 'workflow_dispatch'",
    "github.event_name == 'push' && !cancelled()",
    "contains('push', github.event_name)",
  ]) assert.throws(() => profileFromContract(manifest(), sibling(unsupported)), /他の公開job/u);
});

test('other publishing jobs are permitted only with provable event exclusion', () => {
  for (const mode of ['tag-workflow', 'dispatch-workflow'] as const) {
    const event = mode === 'tag-workflow' ? 'push' : 'workflow_dispatch';
    const other = event === 'push' ? 'workflow_dispatch' : 'push';
    const metadata = JSON.parse(manifest());
    metadata.turbowarpRelease.publish.mode = mode;
    const separated = workflow
      .replace('  workflow_dispatch:', "  push:\n    tags: ['v*']\n  workflow_dispatch:")
      .replace('  publish:\n', `  publish:\n    if: github.event_name == '${event}'\n`) + `
  historical:
    if: \${{ github.event_name == '${other}' && github.ref == 'refs/heads/main' }}
    runs-on: ubuntu-latest
    steps:
      - run: npm publish ./other-package-1.0.0.tgz
`;
    assert.equal(profileFromContract(JSON.stringify(metadata), separated).publish.mode, mode);
    assert.equal(profileFromContract(JSON.stringify(metadata), separated.replace(
      `\${{ github.event_name == '${other}' && github.ref == 'refs/heads/main' }}`, 'false',
    )).publish.mode, mode);
  }
});

test('existing GitHub workflows need no new declarations; private apps need no publishing workflow', async () => {
  const examples = JSON.parse(await readFile('test/fixtures/release-existing-workflows.json', 'utf8'));
  for (const example of examples) {
    assert.equal(example.manifest.turbowarpRelease, undefined);
    if (['turbowarp-sesame', 'turbowarp-realtime-motion-capture-app'].includes(example.repo)) {
      assert.throws(() => profileFromContract(JSON.stringify(example.manifest), example.workflow), /固定版/u);
    } else {
      const profile = profileFromContract(JSON.stringify(example.manifest), example.workflow);
      assert.equal(profile.publish.mode, 'tag-workflow');
      assert.equal(profile.publish.workflow, 'release.yml');
      assert(profile.verify.some(command => ['check', 'verify:release'].includes(command.at(-1)!)));
    }
  }
});

test('repository workflow example implements the declared dispatch contract', async () => {
  const example = await readFile('docs/release-contract/release.yml.example', 'utf8');
  assert.equal(profileFromContract(manifest(), example).publish.mode, 'dispatch-workflow');
});

test('updated motion-capture and sesame workflows are usable without new declarations', async () => {
  const examples = JSON.parse(await readFile('test/fixtures/release-updated-workflows.json', 'utf8'));
  for (const example of examples) {
    const profile = profileFromContract(JSON.stringify(example.manifest), example.workflow);
    assert.equal(profile.publish.mode, 'tag-workflow');
    assert.equal(profile.publish.workflow, 'release.yml');
    assert.deepEqual(profile.verify, [['corepack', 'pnpm', 'run', 'check']]);
  }
});

test('preflight rejects altered contract sources before any checkout or publication', async () => {
  const p = plan();
  const config = resolveContracts(p, reader);
  const commands: string[][] = [];
  const driver = new GithubNpmReleaseDriver('/unused', config, { schemaVersion: 1, digest: executionDigest(p, config), entries: {} }, async () => {}, async command => {
    commands.push(command);
    assert.equal(command[0], 'gh'); assert.equal(command[1], 'api');
    return JSON.stringify({ encoding: 'base64', content: Buffer.from('changed after approval').toString('base64') });
  });
  await assert.rejects(driver.preflight(p.steps[0], config.repositories['family/tool'], { phase: 'pending' }), /契約が承認時と異なります/u);
  assert.equal(commands.length, 1);
});

test('discovery and saved dry-run work offline without modifying repo/workspace or re-resolving', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-contract-'));
  try {
    const repo = join(root, 'tool'); await mkdir(join(repo, '.github/workflows'), { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
    git('init', '--quiet'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@localhost');
    const existing = JSON.parse(manifest());
    delete existing.turbowarpRelease;
    existing.scripts = { build: 'node prepare.js', 'samples:build': 'node samples.js', check: 'node verify.js' };
    await writeFile(join(repo, 'package.json'), JSON.stringify(existing)); await writeFile(join(repo, '.github/workflows/release.yml'), workflow);
    git('add', '.'); git('commit', '--quiet', '-m', 'contract'); const sha = git('rev-parse', 'HEAD');
    const p = plan(sha), planFile = join(root, 'plan.json'), approved = join(root, 'approved.json');
    await writeFile(planFile, JSON.stringify(p));
    // Dirty working files are intentionally ignored by immutable-source discovery.
    await writeFile(join(repo, 'package.json'), '{}');
    // Samples are rebuilt after the extension they embed.
    assert.deepEqual(resolveContracts(p, localContractReader(root)).repositories['family/tool'].prepare,
      [['corepack', 'pnpm', 'run', 'build'], ['corepack', 'pnpm', 'run', 'samples:build']]);
    const before = git('status', '--porcelain');
    const args = ['--import', 'tsx', resolve('scripts/release.ts'), '--plan', planFile, '--workspace', join(root, 'execution')];
    const invoke = (extra: string[]) => spawnSync(process.execPath, [...args, ...extra], { encoding: 'utf8' });
    const initial = invoke(['--discover', '--repos-dir', root]); assert.equal(initial.status, 0, initial.stderr);
    const preview = JSON.parse(initial.stdout); await writeFile(approved, initial.stdout);
    // Saved settings do not need the local repositories to resolve again.
    const resumed = invoke(['--resolved', approved]); assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(JSON.parse(resumed.stdout).digest, preview.digest);
    preview.effectiveConfig.repositories['family/tool'].verify.push(['node', 'changed.js']);
    await writeFile(approved, JSON.stringify(preview));
    const changed = invoke(['--resolved', approved]); assert.notEqual(changed.status, 0); assert.match(changed.stderr, /digest/u);
    assert.equal(git('status', '--porcelain'), before);
    assert.deepEqual((await readdir(root)).sort(), ['approved.json', 'plan.json', 'tool']);
    assert.equal((await readFile(join(repo, 'package.json'), 'utf8')), '{}');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('an update-only step of a public package needs no publishing workflow', () => {
  const p = plan();
  p.steps[0] = { ...p.steps[0], action: 'update-only', publishedVersion: null };
  p.publishTargets = [];
  const read = (_repo: string, _sha: string, file: string) => {
    if (file === 'package.json') return manifest();
    throw new Error(`${file} must not be read`);
  };
  const config = resolveContracts(p, read);
  assert.deepEqual(config.repositories['family/tool'].verify, [['corepack', 'pnpm', 'run', 'release:verify']]);
  assert.deepEqual(Object.keys(config.contracts[0].files), ['package.json']);
  p.steps[0] = { ...p.steps[0], action: 'publish' };
  assert.throws(() => resolveContracts(p, read), /release\.yml must not be read/u);
});

// The family's npm packages publish from a release.yml that runs on a push to main and on a dispatch.
const npmManifest = JSON.stringify({ name: '@family/pane', version: '1.0.0', scripts: { prepare: 'npm run build', build: 'tsc', test: 'node --test' } });
const pushAndDispatch = `name: Release
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions: { contents: read }
jobs:
  publish:
    permissions: { contents: read, id-token: write }
    runs-on: ubuntu-latest
    steps:
      - run: npm ci
      - run: npm publish --provenance
`;

test('a lockfile-only npm install does not run the package prepare script before dependencies exist', () => {
  const profile = profileFromContract(npmManifest, pushAndDispatch);
  assert.deepEqual(profile.install, [
    ['npx', '--yes', 'npm@11.21.0', 'install', '--package-lock-only', '--ignore-scripts'],
    ['npx', '--yes', 'npm@11.21.0', 'ci'],
  ]);
});

test('a dispatch workflow that also runs on a push to a branch records that branch', () => {
  const profile = profileFromContract(npmManifest, pushAndDispatch);
  assert.deepEqual(profile.publish, { mode: 'dispatch-workflow', workflow: 'release.yml', inputs: {}, pushBranches: ['main'] });
  const dispatchOnly = pushAndDispatch.replace('  push:\n    branches: [main]\n', '');
  assert.equal('pushBranches' in profileFromContract(npmManifest, dispatchOnly).publish, false);
  // A job kept to dispatches does not publish on a push.
  const guarded = pushAndDispatch.replace('    runs-on:', "    if: github.event_name == 'workflow_dispatch'\n    runs-on:");
  assert.equal('pushBranches' in profileFromContract(npmManifest, guarded).publish, false);
});

test('a tag workflow records the branch only when its job creates the tag itself', () => {
  const tagAndBranch = (create: string) => pushAndDispatch.replace('  workflow_dispatch:\n', '').replace('    branches: [main]', "    tags: ['v*']\n    branches: [main]")
    .replace('      - run: npm ci\n', `      - run: npm ci\n${create}`);
  const publish = (text: string) => profileFromContract(npmManifest, text).publish;
  for (const create of [
    '      - run: git push origin "refs/tags/$RELEASE_TAG"\n',
    '      - run: gh api -X POST "repos/$GITHUB_REPOSITORY/git/refs" -f ref="refs/tags/$RELEASE_TAG" -f sha="$GITHUB_SHA"\n',
  ]) assert.deepEqual(publish(tagAndBranch(create)), { mode: 'tag-workflow', workflow: 'release.yml', pushBranches: ['main'] });
  assert.deepEqual(publish(tagAndBranch('')), { mode: 'tag-workflow', workflow: 'release.yml' }, 'the executor still pushes the tag');
  const earlierJob = tagAndBranch('').replace('  publish:\n', `  tag:
    runs-on: ubuntu-latest
    steps:
      - run: git push origin "refs/tags/$RELEASE_TAG"
  publish:
    needs: tag
`);
  assert.deepEqual(publish(earlierJob), { mode: 'tag-workflow', workflow: 'release.yml', pushBranches: ['main'] });
  assert.equal('pushBranches' in publish(earlierJob.replace('    needs: tag\n', '')), false, 'an unrelated job does not count');
  const tagOnly = tagAndBranch('      - run: git push origin "refs/tags/$RELEASE_TAG"\n').replace('    branches: [main]\n', '');
  assert.deepEqual(publish(tagOnly), { mode: 'tag-workflow', workflow: 'release.yml' });
});

test('a workflow is never handed a tarball hash', () => {
  const declared = workflow.replace('      version: { required: true, type: string }\n', '      version: { required: true, type: string }\n      shasum: { type: string }\n');
  const withHash = JSON.stringify({ ...JSON.parse(manifest()), turbowarpRelease: { schemaVersion: 1,
    publish: { mode: 'dispatch-workflow', workflow: 'release.yml', job: 'publish', inputs: { version: '{version}', shasum: '{shasum}' } } } });
  assert.throws(() => profileFromContract(withHash, declared), /tarballのハッシュはworkflowへ渡しません/u);
  // An optional shasum input that the contract does not name is left out.
  assert.deepEqual((profileFromContract(manifest(), declared).publish as { inputs?: Record<string, string> }).inputs, { version: '{version}' });
});

test('a workflow counts as PR CI only when it can run on the release PR head', async () => {
  const { workflowRunsOnReleasePullRequest } = await import('../scripts/lib/release-contract.ts');
  for (const runs of ['on: pull_request\njobs: {}\n', 'on: [push, workflow_dispatch]\njobs: {}\n', 'on:\n  pull_request_target:\njobs: {}\n',
    'on:\n  pull_request:\n    paths: [src/**]\njobs: {}\n', 'on:\n  push:\njobs: {}\n', 'on:\n  push:\n    branches: ["**"]\njobs: {}\n',
    'on:\n  push:\n    branches: [codex/**]\njobs: {}\n', 'on:\n  push:\n    branches-ignore: [main]\njobs: {}\n',
    'on:\n  push:\n    branches: [main, "!x"]\njobs: {}\n', 'not: [valid', 'jobs: {}\n']) {
    assert.equal(workflowRunsOnReleasePullRequest(runs), true, runs);
  }
  for (const quiet of [workflow, 'on:\n  push:\n    branches: [main]\n  workflow_dispatch:\njobs: {}\n', 'on:\n  push:\n    tags: ["v*"]\njobs: {}\n',
    'on:\n  push:\n    branches-ignore: ["codex/**"]\njobs: {}\n', 'on: [workflow_dispatch, schedule]\njobs: {}\n', 'on:\n  push:\n    branches: ["*"]\njobs: {}\n']) {
    assert.equal(workflowRunsOnReleasePullRequest(quiet), false, quiet);
  }
});

test('discovery marks a repository without PR CI and shows it before approval', async () => {
  const { pullRequestCheckNotices } = await import('../scripts/lib/release-contract.ts');
  const files: Record<string, string> = { '.github/workflows/release.yml': workflow };
  const read = Object.assign((_repo: string, _sha: string, file: string) => file === 'package.json' ? manifest() : files[file],
    { list: () => Object.keys(files) });
  const p = plan();
  const quiet = resolveContracts(p, read);
  assert.equal(quiet.repositories['family/tool'].pullRequestChecks, 'none');
  assert.match(pullRequestCheckNotices(quiet).join('\n'), /family\/tool: PR CIがありません/u);
  files['.github/workflows/ci.yml'] = 'on: [pull_request]\njobs: {}\n';
  const checked = resolveContracts(p, read);
  assert.equal(checked.repositories['family/tool'].pullRequestChecks, undefined);
  assert.deepEqual(pullRequestCheckNotices(checked), []);
  assert.notEqual(executionDigest(p, quiet), executionDigest(p, checked), 'approval covers the path taken without PR CI');
  // A PR workflow that never runs on the release PR is declared explicitly.
  const declared = resolveContracts(p, read, { repositories: { 'family/tool': { pullRequestChecks: 'none' } } });
  assert.equal(declared.repositories['family/tool'].pullRequestChecks, 'none');
  assert.throws(() => resolveContracts(p, read, { repositories: { 'family/tool': { pullRequestChecks: 'skip' as never } } }), /pullRequestChecks/u);
  // A source that cannot list workflows leaves the repository waiting for checks as before.
  assert.equal(resolveContracts(p, reader).repositories['family/tool'].pullRequestChecks, undefined);
});

test('the local reader lists workflows at the input commit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-contract-list-'));
  try {
    const repo = join(root, 'tool'); await mkdir(join(repo, '.github/workflows'), { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
    git('init', '--quiet'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@localhost');
    await writeFile(join(repo, 'package.json'), manifest()); await writeFile(join(repo, '.github/workflows/release.yml'), workflow);
    git('add', '.'); git('commit', '--quiet', '-m', 'contract'); const sha = git('rev-parse', 'HEAD');
    // A workflow added after the input commit does not count.
    await writeFile(join(repo, '.github/workflows/ci.yml'), 'on: [pull_request]\njobs: {}\n');
    const read = localContractReader(root);
    assert.deepEqual(read.list!('family/tool', sha, '.github/workflows'), ['.github/workflows/release.yml']);
    assert.deepEqual(read.list!('family/tool', sha, 'missing'), []);
    assert.equal(resolveContracts(plan(sha), read).repositories['family/tool'].pullRequestChecks, 'none');
  } finally { await rm(root, { recursive: true, force: true }); }
});
