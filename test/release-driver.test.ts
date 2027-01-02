import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { GithubNpmReleaseDriver, CommandFailure, runCommand } from '../scripts/lib/release-driver.ts';
import type { Runner } from '../scripts/lib/release-driver.ts';
import { executeReleasePlan, executionDigest } from '../scripts/lib/release-execution.ts';
import type { ExecutionConfig, ExecutionEntry } from '../scripts/lib/release-execution.ts';
import type { ReleasePlan, PackagePlan } from '../scripts/lib/release-plan.ts';

for (const resumedMismatch of [false, true]) test(`pre-existing unpublished tags fail before checkout or publication (resumed mismatch=${resumedMismatch})`, async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-existing-tag-'));
  try {
    const sha = 'a'.repeat(40);
    const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: sha,
      currentVersion: '1.1.0', publishedVersion: '1.0.0', nextVersion: '1.1.0', versionChange: 'prepared',
      sourceChanges: 'none', action: 'publish', reasons: [], dependencyUpdates: [], issues: [] };
    const profile = { install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'cli' as const, provenance: false } };
    const entry = { phase: 'pending' as const, ...(resumedMismatch ? { mergeCommit: 'b'.repeat(40) } : {}) };
    const runner: Runner = async command => {
      if (command[0] === 'npm') {
        assert.equal(command[1], 'view');
        throw new CommandFailure(command, '{"error":{"code":"E404"}}', 'E404', 1);
      }
      assert.equal(command[0], 'gh', 'must not clone, prepare, tag, or publish');
      assert.equal(command[1], 'api');
      assert(command.includes('GET'), 'only read-only API requests are allowed');
      const path = command.at(-1)!;
      if (path === 'repos/family/tool') return JSON.stringify({ default_branch: 'main', archived: false, permissions: { push: true } });
      assert(path.includes('/git/ref/'));
      return JSON.stringify({ object: { type: 'commit', sha } });
    };
    const execute = new GithubNpmReleaseDriver(root, { schemaVersion: 1, repositories: {} },
      { schemaVersion: 1, digest: 'c'.repeat(64), entries: { tool: entry } }, async () => {}, runner);
    await assert.rejects(execute.preflight(step, profile, entry), resumedMismatch ? /既存タグが再開記録と異なります/ : /既存タグの未公開版補完はexecutorでは未対応/);
    assert.deepEqual(await readdir(root), [], 'preflight must fail before creating a target checkout');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('check() reads GitHub and npm only; the checkout is cloned by checkout()', async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-check-only-'));
  try {
    const sha = 'a'.repeat(40);
    const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: sha,
      currentVersion: '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.0.1', versionChange: 'patch',
      sourceChanges: 'none', action: 'publish', reasons: ['dependency-update'], dependencyUpdates: [], issues: [] };
    const profile = { install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'cli' as const, provenance: false } };
    const entry: ExecutionEntry = { phase: 'pending' };
    const commands: string[][] = [];
    const runner: Runner = async command => {
      commands.push(command);
      if (command[0] === 'npm') {
        if (command.includes('dist-tags')) return JSON.stringify({ latest: '1.0.0' });
        throw new CommandFailure(command, '{"error":{"code":"E404"}}', 'E404', 1);
      }
      if (command[0] === 'git') throw new CommandFailure(command, '', 'stop after the clone was attempted', 1);
      const path = command.at(-1)!;
      if (path === 'repos/family/tool') return JSON.stringify({ default_branch: 'main', archived: false, permissions: { push: true } });
      if (path.includes('/git/ref/heads/')) return JSON.stringify({ object: { type: 'commit', sha } });
      if (path.includes('/git/ref/tags/')) throw new CommandFailure(command, '', 'HTTP 404', 1);
      throw new Error(`unexpected request ${path}`);
    };
    const execute = new GithubNpmReleaseDriver(root, { schemaVersion: 1, repositories: {} },
      { schemaVersion: 1, digest: 'c'.repeat(64), entries: { tool: entry } }, async () => {}, runner);
    await execute.check(step, profile, entry);
    assert(!commands.some(command => command[0] === 'git'), 'check must not clone');
    assert.deepEqual(await readdir(root), []);
    await assert.rejects(execute.checkout(step, profile, entry), /stop after the clone/u);
    assert(commands.some(command => command[0] === 'git' && command[1] === 'clone'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

const lifecycles: { privatePackage: boolean; interruption: string; prepared: boolean; withoutNext?: boolean }[] = [
  ...[false, true].flatMap(privatePackage => ['none', 'verification', 'main-ci', 'cleanup', 'cleanup-ff'].map(interruption => ({ privatePackage, interruption, prepared: false }))),
  // The prepared release is already merged, so preparation changes nothing and the input commit is the candidate.
  ...['none', 'verification'].map(interruption => ({ privatePackage: false, interruption, prepared: true })),
  // A package that never used `next` keeps publishing to `latest` alone.
  { privatePackage: false, interruption: 'none', prepared: false, withoutNext: true },
];
for (const { privatePackage, interruption, prepared, withoutNext = false } of lifecycles) test(`real Git lifecycle with resume (private=${privatePackage}, interruption=${interruption}, prepared=${prepared}, next=${!withoutNext})`, async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-real-git-'));
  const gitEnv = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Release Test', GIT_AUTHOR_EMAIL: 'release@example.invalid', GIT_COMMITTER_NAME: 'Release Test', GIT_COMMITTER_EMAIL: 'release@example.invalid' };
  const git = (args: string[], cwd?: string) => runCommand(['git', ...args], { cwd, env: gitEnv });
  try {
    const source = join(root, 'source'), remote = join(root, 'remote.git'), workspace = join(root, 'workspace');
    await mkdir(source);
    await git(['init', '--initial-branch=main'], source);
    await writeFile(join(source, 'package.json'), JSON.stringify({ name: '@family/tool', version: prepared ? '1.1.0' : '1.0.0', private: privatePackage, engines: { node: '>=22' } }, null, 2) + '\n');
    if (prepared) await writeFile(join(source, 'candidate-1.1.0.sb3'), 'verified candidate');
    await writeFile(join(source, 'index.js'), 'export const value = 1;\n');
    // Pinned examples follow the release; other packages, longer versions and the changelog stay as they are.
    const readme = 'pnpm add @family/tool@1.0.0\nhttps://cdn.example/npm/@family/tool@1.0.0/dist/tool.js\n@family/other@1.0.0 @family/tool@1.0.0-rc.1 @family/tool@1.0.0.1\nThe package is @family/tool@1.0.0.\n';
    const pinned = readme.replaceAll('@family/tool@1.0.0\n', '@family/tool@1.1.0\n').replace('@family/tool@1.0.0/dist', '@family/tool@1.1.0/dist')
      .replace('is @family/tool@1.0.0.', 'is @family/tool@1.1.0.');
    await writeFile(join(source, 'README.md'), prepared ? pinned : readme);
    await writeFile(join(source, 'CHANGELOG.md'), '## 1.0.0\n\n- @family/tool@1.0.0\n');
    await git(['add', '.'], source); await git(['commit', '-m', 'initial'], source);
    const sha = await git(['rev-parse', 'HEAD'], source);
    await git(['clone', '--bare', source, remote]);
    const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: sha,
      currentVersion: prepared ? '1.1.0' : '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.1.0', versionChange: prepared ? 'prepared' : 'minor',
      sourceChanges: 'ahead', action: privatePackage ? 'update-only' : 'publish', reasons: prepared ? ['commits-ahead', 'prepared-version'] : ['commits-ahead'], issues: [], dependencyUpdates: [] };
    const plan: ReleasePlan = { schemaVersion: 1, mode: 'plan', ready: true, applyReady: true, target: 'tool',
      snapshot: { generatedAt: '2026-10-26T00:00:00Z', sha256: 'a'.repeat(64) }, order: ['tool'], steps: [step],
      publishTargets: privatePackage ? [] : [{ repository: step.repository, name: step.name!, version: '1.1.0', tag: 'v1.1.0', headSha: sha }] };
    const config: ExecutionConfig = { schemaVersion: 1, workflowTimeoutSeconds: 1, repositories: { 'family/tool': {
      npm: ['fixture-npm'], install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'cli', provenance: false },
      artifacts: ['candidate-{version}.sb3'],
    } } };
    let pr: { number: number; html_url: string; state: string; merged: boolean; merge_commit_sha: string | null; head: { sha: string }; base: { ref: string } } | null = null;
    let release: { id: number; tag_name: string; html_url: string; draft: boolean; assets: { name: string; digest: string }[] } | null = null;
    let published: { name: string; version: string; gitHead: string; dist: object } | null = null;
    const tags: { latest: string; next?: string } = withoutNext ? { latest: '1.0.0' } : { latest: '1.0.0', next: '1.0.0' };
    const events: string[] = [];
    let failVerification = interruption === 'verification';
    let failMainCi = interruption === 'main-ci';
    let failCleanup = interruption === 'cleanup';
    let failFastForward = interruption === 'cleanup-ff';
    const missing = (command: string[]) => new CommandFailure(command, '{"error":{"code":"E404"}}', 'HTTP 404', 1);
    const runner: Runner = async (command, options) => {
      if (command[0] === 'git') {
        if (command[1] === 'pull' && failFastForward) {
          failFastForward = false;
          throw new Error('injected base fast-forward failure');
        }
        if (command[1] === 'branch' && command.includes('-D')) {
          assert(pr?.merged && pr.merge_commit_sha);
          await git(['merge-base', '--is-ancestor', pr.merge_commit_sha, 'main'], options!.cwd);
          events.push('delete-local');
        }
        if (command[1] === 'worktree' && command[2] === 'prune') events.push('prune');
        if (command[1] === 'push' && command.includes('--delete') && failCleanup) {
          failCleanup = false;
          throw new Error('injected cleanup network failure');
        }
        const rewriting = command[1] === 'remote' && command[2] === 'get-url' ? {} : {
          GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${remote}.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/family/tool.git',
        };
        return runCommand(command, { ...options, env: { ...gitEnv, ...rewriting } });
      }
      if (command[0] === 'fixture-install' || command[0] === 'fixture-verify') {
        assert.equal(JSON.parse(await readFile(join(options!.cwd!, 'package.json'), 'utf8')).version, '1.1.0');
        if (command[0] === 'fixture-verify') {
          assert.equal(await git(['status', '--porcelain'], options!.cwd), '', 'verification requires committed generated outputs');
          if (failVerification) {
            failVerification = false;
            throw new Error('injected verification failure');
          }
        }
        await writeFile(join(options!.cwd!, 'candidate-1.1.0.sb3'), 'verified candidate');
        events.push(command[0]); return '';
      }
      if (command[0] === 'fixture-npm') {
        if (command[1] === 'view') {
          if (command[3] === 'dist-tags') return JSON.stringify(tags);
          if (!published) throw missing(command);
          return JSON.stringify(published);
        }
        assert.notEqual(command[1], 'pack', 'no tarball is made');
        if (command[1] === 'publish') {
          // npm publishes the checkout itself and records its commit as gitHead.
          assert(!command.some(arg => arg.endsWith('.tgz')), 'no tarball is published');
          assert.equal(JSON.parse(await readFile(join(options!.cwd!, 'package.json'), 'utf8')).version, '1.1.0');
          const gitHead = await git(['rev-parse', 'HEAD'], options!.cwd);
          events.push('publish'); published = { name: '@family/tool', version: '1.1.0', gitHead, dist: {} }; return '';
        }
        if (command[1] === 'dist-tag') {
          const tag = command[4] as 'latest' | 'next'; tags[tag] = '1.1.0'; return '';
        }
      }
      if (command[0] === 'gh' && command[1] === 'api') {
        const path = command.at(-1)!;
        if (path === 'repos/family/tool') return JSON.stringify({ default_branch: 'main', archived: false, permissions: { push: true } });
        if (path.includes('git/ref/heads/')) return JSON.stringify({ object: { sha: await git(['--git-dir', remote, 'rev-parse', 'main']) } });
        if (path.includes('pulls?')) return JSON.stringify(pr ? [pr] : []);
        if (path.includes('/pulls/')) return JSON.stringify(pr);
        if (path.includes('/check-runs?')) {
          const onMain = Boolean(pr?.merge_commit_sha && path.includes(pr.merge_commit_sha)) || (prepared && path.includes(sha));
          if (onMain) events.push('main-ci');
          const conclusion = onMain && failMainCi ? 'failure' : 'success';
          if (onMain) failMainCi = false;
          return JSON.stringify({ total_count: 1, check_runs: [{ status: 'completed', conclusion }] });
        }
        if (path.endsWith('/status')) return '{"statuses":[]}';
        if (path.includes('contents/package.json?ref=')) {
          const content = await git(['--git-dir', remote, 'show', path.split('?ref=')[1] + ':package.json']);
          return JSON.stringify({ encoding: 'base64', content: Buffer.from(content).toString('base64') });
        }
        if (path.includes('git/ref/tags/')) {
          try { return JSON.stringify({ object: { type: 'tag', sha: await git(['--git-dir', remote, 'rev-parse', 'refs/tags/v1.1.0']) } }); }
          catch { throw missing(command); }
        }
        if (path.includes('/git/tags/')) return JSON.stringify({ object: { type: 'commit', sha: (await git(['--git-dir', remote, 'cat-file', '-p', path.split('/').at(-1)!])).split('\n')[0].slice(7) } });
        if (path.includes('/releases/tags/')) { if (!release) throw missing(command); return JSON.stringify(release); }
      }
      if (command[0] === 'gh' && command[1] === 'pr' && command[2] === 'create') {
        const head = await git(['rev-parse', 'HEAD'], join(workspace, 'checkouts/tool'));
        pr = { number: 1, html_url: 'https://github.com/family/tool/pull/1', state: 'open', merged: false, merge_commit_sha: null, head: { sha: head }, base: { ref: 'main' } };
        return pr.html_url;
      }
      if (command[0] === 'gh' && command[1] === 'pr' && command[2] === 'merge') {
        assert(pr);
        const merger = join(root, 'merger'); await git(['clone', remote, merger]);
        await git(['fetch', 'origin'], merger);
        // Another push lands during the merge, so the PR CI no longer covers the merged commit's base.
        if (interruption === 'main-ci') await git(['commit', '--allow-empty', '-m', 'concurrent push'], merger);
        await git(['merge', '--squash', pr.head.sha], merger);
        await git(['commit', '-m', 'squashed release'], merger);
        await git(['push', 'origin', 'main'], merger);
        pr.merge_commit_sha = await git(['rev-parse', 'HEAD'], merger); pr.merged = true; pr.state = 'closed'; return '';
      }
      if (command[0] === 'gh' && command[1] === 'release' && command[2] === 'create') {
        release = { id: 1, tag_name: 'v1.1.0', html_url: 'https://github.com/family/tool/releases/tag/v1.1.0', draft: false, assets: [] }; return '';
      }
      if (command[0] === 'gh' && command[1] === 'release' && command[2] === 'upload') {
        assert(release); release.assets.push({ name: basename(command[4]), digest: 'sha256:' + createHash('sha256').update(await readFile(command[4])).digest('hex') }); return '';
      }
      throw new Error(`Unexpected command (network prohibited): ${command.join(' ')}`);
    };
    // One case borrows objects from an existing local checkout, which must stay untouched.
    const reference = !privatePackage && interruption === 'none' ? join(root, 'existing') : undefined;
    if (reference) await git(['clone', remote, join(reference, 'tool')]);
    const referenceHead = reference ? await git(['rev-parse', 'HEAD'], join(reference, 'tool')) : '';
    const execute = () => executeReleasePlan(plan, config, workspace,
      (save, state) => new GithubNpmReleaseDriver(workspace, config, state, save, runner, async () => {},
        { referenceDir: reference }), executionDigest(plan, config));
    if (interruption !== 'none') {
      const expected = interruption === 'verification' ? /injected verification failure/ : interruption === 'main-ci' ? /main CI/ : interruption === 'cleanup-ff' ? /injected base fast-forward failure/ : /injected cleanup network failure/;
      await assert.rejects(execute(), expected);
      const journal = JSON.parse(await readFile(join(workspace, 'state.json'), 'utf8'));
      if (interruption === 'verification') {
        assert.equal(journal.entries.tool.phase, 'pending');
        assert(journal.entries.tool.commit, 'the clean candidate must be recoverable before verification');
        assert.equal(pr, null, 'failed verification must not push or create a PR');
      }
      if (interruption === 'main-ci') {
        assert.equal(journal.entries.tool.phase, 'pushed');
        assert(!events.includes('publish'), 'failed main CI must prevent publication');
        assert.equal(await git(['--git-dir', remote, 'tag', '--list', 'v1.1.0']), '', 'failed main CI must prevent tagging');
      }
      if (interruption === 'cleanup') {
        assert.equal(journal.entries.tool.phase, 'published');
        assert.equal(await git(['rev-parse', 'HEAD'], join(workspace, 'checkouts/tool')), journal.entries.tool.mergeCommit);
        assert.equal(await git(['branch', '--list', journal.entries.tool.branch], join(workspace, 'checkouts/tool')), '');
      }
      if (interruption === 'cleanup-ff') {
        assert.equal(journal.entries.tool.phase, 'published');
        assert.equal(await git(['rev-parse', 'HEAD'], join(workspace, 'checkouts/tool')), journal.entries.tool.mergeCommit);
        assert.equal(await git(['rev-parse', journal.entries.tool.branch], join(workspace, 'checkouts/tool')), journal.entries.tool.commit);
        assert.equal(await git(['--git-dir', remote, 'rev-parse', journal.entries.tool.branch]), journal.entries.tool.commit);
        assert(!events.includes('delete-local'), 'failed FF must keep both task branches');
      }
    }
    const state = await execute();
    assert.equal(state.entries.tool.phase, 'complete');
    await git(['merge-base', '--is-ancestor', state.entries.tool.mergeCommit!, 'main'], join(workspace, 'checkouts/tool'));
    assert(events.includes('prune'));
    const alternates = join(workspace, 'checkouts/tool/.git/objects/info/alternates');
    if (reference) {
      assert.match(await readFile(alternates, 'utf8'), /existing\/tool\/\.git\/objects/);
      assert.equal(await git(['rev-parse', 'HEAD'], join(reference, 'tool')), referenceHead);
      assert.equal(await git(['status', '--porcelain'], join(reference, 'tool')), '');
    } else await assert.rejects(readFile(alternates));
    if (!privatePackage) {
      assert.equal(basename(state.entries.tool.extraArtifacts![0].path), 'candidate-1.1.0.sb3');
      assert.deepEqual(release!.assets.map(asset => asset.name), ['candidate-1.1.0.sb3'], 'the release carries no npm archive');
    }
    assert.equal(tags.latest, privatePackage ? '1.0.0' : '1.1.0');
    assert.equal(tags.next, withoutNext ? undefined : privatePackage ? '1.0.0' : '1.1.0', 'no `next` is created for a package without one');
    assert.equal(events.filter(event => event === 'publish').length, privatePackage ? 0 : 1);
    if (prepared) {
      assert.equal(pr, null, 'a candidate already on the base needs no PR');
      assert.equal(state.entries.tool.mergeCommit, sha, 'the input commit is tagged as it is');
      assert(events.includes('main-ci') && events.indexOf('main-ci') < events.indexOf('publish'), 'without a PR, the base CI must pass before publication');
    } else if (interruption === 'main-ci') { if (!privatePackage) assert(events.indexOf('main-ci') < events.indexOf('publish')); }
    else assert(!events.includes('main-ci'), 'an unchanged base must reuse the PR CI result');
    assert.equal(JSON.parse(await git(['--git-dir', remote, 'show', 'main:package.json'])).version, '1.1.0');
    assert.equal(await git(['--git-dir', remote, 'show', 'main:README.md']) + '\n', pinned);
    assert.equal(await git(['--git-dir', remote, 'show', 'main:CHANGELOG.md']), '## 1.0.0\n\n- @family/tool@1.0.0');
    if (!privatePackage) assert.equal(await git(['--git-dir', remote, 'rev-parse', 'v1.1.0^{commit}']), state.entries.tool.mergeCommit);
    assert.equal(await git(['--git-dir', remote, 'branch', '--list', state.entries.tool.branch!]), '');
    await execute();
    assert.equal(events.filter(event => event === 'publish').length, privatePackage ? 0 : 1, 'resume must not publish again');
  } finally { await rm(root, { recursive: true, force: true }); }
});

const equivalenceCases = [
  { changed: false, testOnly: false }, { changed: true, testOnly: false }, { changed: false, testOnly: true },
];
for (const { changed, testOnly } of equivalenceCases) test(`a dependency-only step merges its updates without a release when its artifact equals the published one (code changed=${changed}, test-only=${testOnly})`, async () => {
  const root = await mkdtemp(join(tmpdir(), 'release-equivalent-'));
  const gitEnv = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Release Test', GIT_AUTHOR_EMAIL: 'release@example.invalid', GIT_COMMITTER_NAME: 'Release Test', GIT_COMMITTER_EMAIL: 'release@example.invalid' };
  const git = (args: string[], cwd?: string) => runCommand(['git', ...args], { cwd, env: gitEnv });
  try {
    const workspace = join(root, 'workspace');
    const checkout = join(workspace, 'checkouts', 'tool');
    await mkdir(checkout, { recursive: true });
    await git(['init', '--initial-branch=main'], checkout);
    const manifest = (version: string, editor: string) => JSON.stringify({ name: '@family/tool', version,
      devDependencies: { '@family/editor': editor } }, null, 2) + '\n';
    await writeFile(join(checkout, 'package.json'), manifest('1.0.0', '^0.11.4'));
    await writeFile(join(checkout, 'tool.js'), '// @family/tool 1.0.0\nexport const value = 1;\n');
    await writeFile(join(checkout, 'README.md'), 'npm install @family/tool@1.0.0\n');
    await git(['add', '.'], checkout); await git(['commit', '-m', 'initial'], checkout);
    const sha = await git(['rev-parse', 'HEAD'], checkout);
    // What the registry serves for 1.0.0.
    const published = join(root, 'published', 'package');
    await mkdir(published, { recursive: true });
    await writeFile(join(published, 'package.json'), manifest('1.0.0', '^0.11.4'));
    await writeFile(join(published, 'tool.js'), '// @family/tool 1.0.0\nexport const value = 1;\n');
    const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: sha,
      currentVersion: '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.0.1', versionChange: 'patch',
      sourceChanges: 'none', action: 'publish', reasons: ['dependency-update'], issues: [],
      dependencyUpdates: [{ field: 'devDependencies', name: '@family/editor', upstreamRepo: 'editor', from: '^0.11.4', to: '^0.11.5', targetVersion: '0.11.5', source: 'published',
        ...(testOnly ? { testOnly: true as const } : {}) }] };
    const profile = { npm: ['fixture-npm'], install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'cli' as const, provenance: false } };
    const entry: ExecutionEntry = { phase: 'preflight' as never };
    const packed: string[] = [];
    const built: string[] = [];
    let saves = 0;
    const runner: Runner = async (command, options) => {
      if (command[0] === 'git') return runCommand(command, { ...options, env: gitEnv });
      if (command[0] === 'fixture-install' || command[0] === 'fixture-verify') {
        const version = options!.env!.RELEASE_VERSION!;
        assert.equal(JSON.parse(await readFile(join(options!.cwd!, 'package.json'), 'utf8')).version, version);
        if (command[0] === 'fixture-install') {
          built.push(version);
          await writeFile(join(options!.cwd!, 'tool.js'), `// @family/tool ${version}\nexport const value = ${changed ? 2 : 1};\n`);
        }
        return '';
      }
      if (command[0] === 'tar') return runCommand(command, options);
      assert.deepEqual(command.slice(0, 2), ['fixture-npm', 'pack']);
      const destination = command[command.indexOf('--pack-destination') + 1];
      const source = command[2] === '@family/tool@1.0.0' ? published : options!.cwd!;
      if (source === options!.cwd) assert(command.includes('--ignore-scripts'));
      const filename = `family-tool-${packed.length}.tgz`;
      // Stage under `package/`, as npm does, with options GNU and BSD tar share.
      const stage = join(root, `stage-${packed.length}`);
      await mkdir(join(stage, 'package'), { recursive: true });
      for (const file of ['package.json', 'tool.js']) await writeFile(join(stage, 'package', file), await readFile(join(source, file)));
      await runCommand(['tar', '-czf', join(destination, filename), '-C', stage, 'package']);
      packed.push(source === published ? 'published' : 'candidate');
      return JSON.stringify([{ filename }]);
    };
    const state = { schemaVersion: 1 as const, digest: 'c'.repeat(64), entries: { tool: entry } as Record<string, ExecutionEntry> };
    const driver = new GithubNpmReleaseDriver(workspace, { schemaVersion: 1, repositories: { 'family/tool': profile } },
      state, async () => { saves++; }, runner);
    await driver.prepared(step, profile, entry);
    assert.equal(entry.cancelled, undefined, 'the dependency updates are never dropped');
    if (changed) {
      assert.deepEqual(packed, ['published', 'candidate']);
      assert.equal(entry.withoutRelease, undefined);
      assert.deepEqual(entry.artifactDifferences, ['changed tool.js']);
      assert.equal(entry.publication!.title, 'chore(release): prepare @family/tool 1.0.1', 'a different artifact goes on to publication');
      assert.deepEqual(built, ['1.0.1']);
      return;
    }
    if (testOnly) {
      assert.deepEqual(packed, [], 'test-only updates need no comparison');
      assert.match(entry.withoutRelease!, /テスト専用の依存の更新だけ/u);
      assert.deepEqual(built, ['1.0.0'], 'built once, on the current version');
    } else {
      assert.deepEqual(packed, ['published', 'candidate']);
      assert.match(entry.withoutRelease!, /公開済みの1\.0\.0と同じ/u);
      assert.deepEqual(entry.artifactDifferences, []);
      assert.deepEqual(built, ['1.0.1', '1.0.0'], 'the release candidate is given up and the merge built on the current version');
    }
    assert.equal(entry.keptVersion, '1.0.0', 'dependents are retargeted to the version kept on the registry');
    assert(saves > 0);
    // The candidate: the input commit with the dependency updates, on the version already published.
    assert.equal(await git(['rev-parse', 'HEAD'], checkout), entry.commit);
    assert.equal(await git(['rev-parse', 'HEAD^'], checkout), sha);
    assert.equal(await git(['log', '-1', '--format=%s'], checkout), 'chore(deps): update dependencies of @family/tool without a release');
    assert.equal(await git(['show', 'HEAD:package.json'], checkout) + '\n', manifest('1.0.0', '^0.11.5'));
    assert.equal(await git(['show', 'HEAD:README.md'], checkout), 'npm install @family/tool@1.0.0', 'no version pin moves');
    assert.equal(entry.publication!.title, 'chore(deps): update dependencies of @family/tool without a release');
    assert.match(entry.publication!.body, /版は1\.0\.0のままで、公開しない/u);
    assert.equal(entry.extraArtifacts, undefined);
    assert(!(await readdir(workspace)).some(name => name.startsWith('compare-')), 'the comparison leaves nothing behind');

    // Nothing is tagged, released or published; npm is never asked.
    const quiet = new GithubNpmReleaseDriver(workspace, { schemaVersion: 1, repositories: { 'family/tool': profile } },
      state, async () => {}, async command => { throw new Error(`Unexpected command: ${command.join(' ')}`); });
    for (const phase of ['tagged', 'released', 'published'] as const) await quiet[phase](step, profile, entry);

    // A dependent that waited for 1.0.1 follows the kept 1.0.0 instead; its range already reaches it.
    const app: PackagePlan = { ...step, repo: 'app', repository: 'family/app', name: '@family/app', reasons: ['dependency-update'],
      dependencyUpdates: [{ field: 'dependencies', name: '@family/tool', upstreamRepo: 'tool', from: '^1.0.0', to: '^1.0.1', targetVersion: '1.0.1', source: 'planned' }] };
    const appEntry: ExecutionEntry = { phase: 'preflight' as never };
    state.entries.app = appEntry;
    await quiet.prepared(app, profile, appEntry);
    assert.match(appEntry.cancelled!, /更新するものがありません/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

const cases: { declared: boolean; lateCheck?: boolean; baseMoved?: boolean }[] = [
  { declared: true }, { declared: true, lateCheck: true }, { declared: true, baseMoved: true }, { declared: false },
];
for (const { declared, lateCheck = false, baseMoved = false } of cases) test(`a release PR without CI (declared=${declared}, late check=${lateCheck}, base moved=${baseMoved})`, async () => {
  const input = 'a'.repeat(40), candidate = 'b'.repeat(40), merge = 'c'.repeat(40);
  const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: input,
    currentVersion: '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.0.1', versionChange: 'patch',
    sourceChanges: 'ahead', action: 'publish', reasons: ['commits-ahead'], issues: [], dependencyUpdates: [] };
  const profile = { install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'tag-workflow' as const, workflow: 'release.yml' },
    ...(declared ? { pullRequestChecks: 'none' as const } : {}) };
  const entry: ExecutionEntry = { phase: 'pushed', base: 'main', branch: 'codex/release/tool-1.0.1-cccccccc', commit: candidate, pr: 7 };
  const pr = { number: 7, html_url: 'https://github.com/family/tool/pull/7', state: 'open', merged: false, merge_commit_sha: null as string | null, head: { sha: candidate }, base: { ref: 'main' } };
  const events: string[] = [];
  let polls = 0, saves = 0;
  const runner: Runner = async command => {
    if (command[0] === 'git') {
      if (command[1] === 'rev-list') return `${merge} ${baseMoved ? 'd'.repeat(40) : input}`;
      return '';
    }
    if (command[0] === 'gh' && command[1] === 'pr' && command[2] === 'merge') {
      assert.deepEqual(command.slice(-2), ['--match-head-commit', candidate]);
      events.push('merge'); pr.merged = true; pr.state = 'closed'; pr.merge_commit_sha = merge; return '';
    }
    assert.deepEqual(command.slice(0, 4), ['gh', 'api', '--method', 'GET']);
    const path = command.at(-1)!;
    if (path === 'repos/family/tool/pulls/7') return JSON.stringify(pr);
    if (path === 'repos/family/tool/git/ref/heads/main') { events.push('base'); return JSON.stringify({ object: { sha: input } }); }
    if (path.includes('/check-runs?')) {
      polls++;
      const late = lateCheck && polls > 2 && path.includes(candidate);
      if (late) events.push('late-check');
      return JSON.stringify({ total_count: late ? 1 : 0, check_runs: late ? [{ status: 'completed', conclusion: 'success' }] : [] });
    }
    if (path.endsWith('/status')) return '{"statuses":[]}';
    if (path.startsWith('repos/family/tool/contents/package.json?ref=')) {
      return JSON.stringify({ encoding: 'base64', content: Buffer.from(JSON.stringify({ name: '@family/tool', version: '1.0.1' })).toString('base64') });
    }
    throw new Error(`Unexpected command: ${command.join(' ')}`);
  };
  const driver = new GithubNpmReleaseDriver('/unused', { schemaVersion: 1, workflowTimeoutSeconds: 3600, repositories: { 'family/tool': profile } },
    { schemaVersion: 1, digest: 'c'.repeat(64), entries: { tool: entry } }, async () => { saves++; }, runner, async () => {});
  if (!declared) {
    await assert.rejects(driver.merged(step, profile, entry), /PR CI: timeout.*1件も現れませんでした.*pullRequestChecks/su);
    assert.equal(polls, 360, 'an undeclared repository keeps waiting for the full timeout');
    assert.deepEqual(events, []);
    return;
  }
  if (baseMoved) {
    await assert.rejects(driver.merged(step, profile, entry), /merge中にbaseが進み/u);
    assert.equal(entry.mergeCommit, merge, 'the merge is recorded, but nothing is tagged or published');
    return;
  }
  await driver.merged(step, profile, entry);
  assert.equal(entry.mergeCommit, merge);
  if (lateCheck) {
    assert(events.indexOf('late-check') < events.indexOf('merge'), 'a check that does appear is awaited before merging');
    assert.equal(entry.localVerification, undefined);
  } else {
    assert.equal(polls, 6, 'no check within the grace period');
    assert.match(entry.localVerification!, /PR CI: CIがないため.*install\/prepare\/verify/u);
    assert(saves > 0, 'the accepted local verification is recorded');
  }
  assert(events.indexOf('base') < events.indexOf('merge'), 'the base is confirmed unchanged before merging');
});

test('a step merged without a release completes on its merge alone: the base carries the current version, npm is not asked', async () => {
  const input = 'a'.repeat(40), candidate = 'b'.repeat(40), merge = 'c'.repeat(40);
  const step: PackagePlan = { repo: 'tool', repository: 'family/tool', name: '@family/tool', headSha: input,
    currentVersion: '1.0.0', publishedVersion: '1.0.0', nextVersion: '1.0.1', versionChange: 'patch',
    sourceChanges: 'none', action: 'publish', reasons: ['dependency-update'], issues: [], dependencyUpdates: [] };
  const profile = { install: [['fixture-install']], verify: [['fixture-verify']], publish: { mode: 'tag-workflow' as const, workflow: 'release.yml' } };
  for (const version of ['1.0.0', '1.0.1']) {
    const entry: ExecutionEntry = { phase: 'published', base: 'main', branch: 'codex/release/tool-1.0.1-cccccccc', commit: candidate, pr: 7,
      mergeCommit: merge, withoutRelease: '成果物が公開済みの1.0.0と同じ', keptVersion: '1.0.0' };
    const asked: string[] = [];
    const runner: Runner = async command => {
      asked.push(command.slice(0, 3).join(' '));
      if (command[0] === 'git') return '';
      assert.deepEqual(command.slice(0, 4), ['gh', 'api', '--method', 'GET'], 'no npm, tag or release request');
      const path = command.at(-1)!;
      if (path === `repos/family/tool/contents/package.json?ref=${merge}`) {
        return JSON.stringify({ encoding: 'base64', content: Buffer.from(JSON.stringify({ name: '@family/tool', version })).toString('base64') });
      }
      if (path === 'repos/family/tool/pulls/7') return JSON.stringify({ merged: true, merge_commit_sha: merge, head: { sha: candidate }, base: { ref: 'main' } });
      throw new Error(`Unexpected request: ${path}`);
    };
    const driver = new GithubNpmReleaseDriver('/unused', { schemaVersion: 1, repositories: { 'family/tool': profile } },
      { schemaVersion: 1, digest: 'c'.repeat(64), entries: { tool: entry } }, async () => {}, runner);
    if (version === '1.0.1') {
      await assert.rejects(driver.complete(step, profile, entry), /name\/version/u, 'a merge that moved the version is not one without a release');
      continue;
    }
    await driver.complete(step, profile, entry);
    assert(asked.includes('git worktree prune'), 'the task branch is cleaned up as after any merge');
  }
});
