import { APP_REPO, assertAppPolicy, assertWorkManifest, unversionedCourse } from './kamishibai-release.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import semver from 'semver';
import type { Command, ExecutionConfig, ExecutionEntry, ExecutionState, ReleaseDriver, ReleaseProfile } from './release-execution.ts';
import type { PackagePlan } from './release-plan.ts';
import { profileFromContract } from './release-contract.ts';
import { effectiveUpdates, onlyDependencyUpdate, relaxedInPlace } from './release-unneeded.ts';
import { provenanceSource } from './release-provenance.ts';
import { artifactDifferences } from './release-equivalence.ts';
import { onlyTestUpdates } from './release-plan.ts';
import { dependencyMergeTitle } from './revision.ts';

export class CommandFailure extends Error {
  constructor(readonly command: Command, readonly stdout: string, readonly stderr: string, readonly status: number | null) {
    super(`${command[0]} が失敗しました (${status}): ${stderr || stdout}`);
  }
}
export interface CommandOptions { cwd?: string; interactive?: boolean; env?: NodeJS.ProcessEnv }
export type Runner = (command: Command, options?: CommandOptions) => Promise<string>;

/** No shell interpolation; interactive npm authentication stays in the user's terminal. */
export const runCommand: Runner = (command, options = {}) => new Promise((resolveResult, reject) => {
  const child = spawn(command[0], command.slice(1), {
    cwd: options.cwd, shell: false, env: { ...process.env, LC_ALL: 'C', ...options.env },
    stdio: options.interactive ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout?.on('data', chunk => { stdout += String(chunk); });
  child.stderr?.on('data', chunk => { stderr += String(chunk); });
  child.on('error', reject);
  child.on('close', status => status === 0 ? resolveResult(stdout.trim()) : reject(new CommandFailure(command, stdout, stderr, status)));
});

const absent = (error: unknown) => error instanceof CommandFailure &&
  (/HTTP 404|\(404\)|"status":\s*"404"/u.test(error.stderr) || /\bE404\b/u.test(error.stdout + error.stderr));
/** Preparation changed nothing, so the input commit on the base is itself the release candidate. */
const onBase = (step: PackagePlan, entry: ExecutionEntry) => Boolean(entry.commit) && entry.commit === step.headSha;
/** Whether merging the release PR starts the publishing workflow by itself. */
const publishesOnMerge = (profile: ReleaseProfile, entry: ExecutionEntry) =>
  profile.publish.mode !== 'cli' && Boolean(profile.publish.pushBranches?.includes(entry.base!));
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** Documentation that names the package with a pinned version, in the family's README/docs convention. */
const pinnedDocument = (file: string) => /^README[^/]*\.md$/u.test(file) ||
  /^(docs|site)\/.+\.(md|html)$/u.test(file);
/** An unchanged private package has no npm release for its dependents to resolve, so only its source is checked. */
const unpublishedReference = (step: PackagePlan) => step.action === 'none' && !step.publishedVersion;
/** How long the registry may keep serving old dist-tags after the release workflow has moved them. */
const DIST_TAG_PROPAGATION_SECONDS = 300;
/** How long a repository without PR CI is watched for a check that runs anyway (an app, or a workflow discovery missed). */
const NO_CHECKS_GRACE_SECONDS = 60;
const versionOf = (step: PackagePlan) => step.nextVersion ?? step.publishedVersion ?? step.currentVersion!;
const tagOf = (step: PackagePlan) => `v${versionOf(step)}`;
interface RegistryVersion { name: string; version: string; gitHead?: string; provenanceCommit?: string; dist: { integrity?: string; attestations?: { provenance?: { predicateType: string } } } }
/**
 * The commit a release publishes from. npm records it as `gitHead` when publishing from a Git checkout, so the
 * registry tells where a version came from without fetching or comparing any tarball.
 */
const sourceOf = (profile: ReleaseProfile, entry: ExecutionEntry) => profile.publish.mode === 'cli' ? entry.commit : entry.mergeCommit;
interface PullRequest { number: number; html_url: string; state: string; merged: boolean; merge_commit_sha: string | null; head: { sha: string }; base: { ref: string } }
interface GithubRelease { id: number; tag_name: string; html_url: string; draft: boolean; assets: { name: string; size: number; browser_download_url: string; digest?: string }[] }


export class GithubNpmReleaseDriver implements ReleaseDriver {
  private readonly root: string;
  constructor(
    workspace: string, private readonly config: ExecutionConfig, private readonly state: ExecutionState,
    private readonly save: () => Promise<void>, private readonly run: Runner = runCommand,
    private readonly sleep: (milliseconds: number) => Promise<void> = ms => setTimeout(ms),
    private readonly options: { referenceDir?: string; verifyOnly?: boolean } = {},
  ) { this.root = resolve(workspace); }

  private path(step: PackagePlan) { return join(this.root, 'checkouts', step.repo); }
  private withoutRelease(step: PackagePlan) { return Boolean(this.state.entries[step.repo]?.withoutRelease); }
  /** The version the candidate carries: the planned release, or the current one when merging without a release. */
  private version(step: PackagePlan) { return this.withoutRelease(step) ? step.currentVersion! : versionOf(step); }
  private artifacts(step: PackagePlan) { return join(this.root, 'artifacts', step.repo); }
  private git(step: PackagePlan, ...args: string[]) { return this.run(['git', ...args], { cwd: this.path(step) }); }
  private npm(profile: ReleaseProfile, args: string[], cwd?: string, interactive = false) {
    return this.run([...(profile.npm ?? ['npm']), ...args, '--registry=https://registry.npmjs.org'], { cwd, interactive });
  }
  private api<T>(path: string) { return this.run(['gh', 'api', '--method', 'GET', path]).then(output => JSON.parse(output) as T); }
  private async optional<T>(path: string): Promise<T | null> {
    try { return await this.api<T>(path); } catch (error) { if (absent(error)) return null; throw error; }
  }
  private async registry(step: PackagePlan, profile: ReleaseProfile, version: string): Promise<RegistryVersion | null> {
    try {
      const value = JSON.parse(await this.npm(profile, ['view', `${step.name}@${version}`, '--json', '--prefer-online', '--fetch-retries=0', '--fetch-timeout=15000'])) as RegistryVersion;
      assert(value.name === step.name && value.version === version, 'npmの版・名前が不正です。');
      if (value.dist.integrity && value.dist.attestations?.provenance?.predicateType === 'https://slsa.dev/provenance/v1') {
        const response = await fetch(`https://registry.npmjs.org/-/npm/v1/attestations/${encodeURIComponent(value.name)}@${value.version}`,
          { signal: AbortSignal.timeout(15000) });
        assert(response.ok, 'npmのprovenanceを取得できません。');
        value.provenanceCommit = provenanceSource(value.name, value.version, value.dist.integrity, step.repository, await response.json()) ?? undefined;
        assert(value.provenanceCommit, 'provenanceのパッケージ・integrity・公開元を照合できません。');
      }
      return value;
    } catch (error) { if (absent(error)) return null; throw error; }
  }
  private async sourceVersion(step: PackagePlan, sha: string): Promise<void> {
    const file = await this.api<{ content: string; encoding: string }>(`repos/${step.repository}/contents/package.json?ref=${sha}`);
    assert.equal(file.encoding, 'base64');
    const manifest = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
    assert(manifest.name === step.name && manifest.version === this.version(step) &&
      (step.action === 'update-only' || !manifest.private), `${step.repo}: GitHubソースのname/versionがnpmと一致しません。--reconcileで新しいリリースを計画してください。`);
  }
  private async tagSha(step: PackagePlan): Promise<string | null> {
    const ref = await this.optional<{ object: { type: string; sha: string } }>(`repos/${step.repository}/git/ref/tags/${tagOf(step)}`);
    if (!ref) return null;
    let target = ref.object;
    for (let depth = 0; target.type === 'tag'; depth++) {
      assert(depth < 10, 'タグの参照が深すぎます。');
      target = (await this.api<{ object: { type: string; sha: string } }>(`repos/${step.repository}/git/tags/${target.sha}`)).object;
    }
    assert(target.type === 'commit' && /^[a-f0-9]{40}$/u.test(target.sha), 'タグがcommitを指していません。');
    return target.sha;
  }

  async preflight(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    await this.check(step, profile, entry);
    await this.checkout(step, profile, entry);
  }

  /** Remote checks only (GitHub and npm): no checkout is created, so every target can be checked before any clone. */
  async check(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    const contract = this.config.contracts?.find(item => item.repository === step.repository);
    if (contract) {
      assert.equal(contract.sha, step.headSha, 'リリース契約の入力SHAが計画と異なります。');
      for (const [file, expected] of Object.entries(contract.files)) {
        assert(['package.json', '.github/workflows/release.yml'].includes(file));
        const source: { encoding: string; content: string } = await this.api(`repos/${step.repository}/contents/${file}?ref=${contract.sha}`);
        assert.equal(source.encoding, 'base64');
        assert.equal(createHash('sha256').update(Buffer.from(source.content, 'base64')).digest('hex'), expected, 'リリース契約が承認時と異なります。再計画が必要です。');
      }
    }
    const repository = await this.api<{ default_branch: string; archived: boolean; permissions: { push: boolean } }>(`repos/${step.repository}`);
    assert(!repository.archived && repository.permissions?.push, `${step.repo}: push可能な非archive repoが必要です。`);
    entry.base ??= repository.default_branch;
    assert.equal(entry.base, repository.default_branch, 'default branchが変わりました。');
    if (step.action === 'publish' && profile.publish.mode !== 'cli') {
      const workflow = await this.api<{ state: string }>(`repos/${step.repository}/actions/workflows/${profile.publish.workflow}`);
      assert.equal(workflow.state, 'active', '指定した公開workflowが無効です。');
      if (this.config.trustedPublisherOnly) {
        const getText = async (file: string) => {
          const source = await this.api<{ encoding: string; content: string }>(`repos/${step.repository}/contents/${file}?ref=${step.headSha}`);
          assert.equal(source.encoding, 'base64');
          return Buffer.from(source.content, 'base64').toString('utf8');
        };
        const declared = profileFromContract(await getText('package.json'), await getText('.github/workflows/release.yml'), profile);
        assert.deepEqual(profile.publish, declared.publish, '明示configとrepoの公開契約が不一致です。');
      }
    }
    if (step.action === 'publish' && profile.publish.mode === 'cli' && profile.publish.provenance) {
      assert(process.env.GITHUB_ACTIONS === 'true' || process.env.GITLAB_CI === 'true', 'CLI provenance公開は対応CI環境内で実行してください。ローカルではworkflow方式を設定してください。');
    }
    const head = await this.api<{ object: { sha: string } }>(`repos/${step.repository}/git/ref/heads/${encodeURIComponent(entry.base)}`);
    if (entry.phase === 'pending' && !entry.pr) assert.equal(head.object.sha, step.headSha, `${step.repo}: mainが解析時から変わりました。再計画が必要です。`);
    const published = step.action === 'update-only' || unpublishedReference(step) ? null : await this.registry(step, profile, versionOf(step));
    if (step.action === 'publish' && published) {
      assert(this.fromSource(profile, entry, published), `${step.repo}: 予定版はすでに公開済みです。上書きせず再計画してください。`);
    }
    if (step.action === 'publish') {
      const tagged = await this.tagSha(step);
      if (tagged) {
        assert(entry.mergeCommit, `${step.repo}: 既存タグの未公開版補完はexecutorでは未対応です。repo側の既存workflowで検証済み公開後に再計画してください。`);
        assert.equal(tagged, entry.mergeCommit, '既存タグが再開記録と異なります。移動・上書きしません。');
      }
    }
    if (step.action === 'none' && !unpublishedReference(step)) {
      assert(published, `${step.repo}: 公開済み版を取得できません。`);
      const sha = await this.tagSha(step);
      assert(sha, `${step.repo}: npm公開版のタグがありません。--reconcileで新しい版と下流更新を計画してください。`);
      await this.sourceVersion(step, sha);
      assert(!entry.mergeCommit || entry.mergeCommit === sha, '再開記録のタグSHAと異なります。');
      entry.mergeCommit = sha;
    }
    if (entry.phase === 'pending' && step.action !== 'update-only') {
      let latest: string | null = null;
      try { latest = JSON.parse(await this.npm(profile, ['view', step.name!, 'dist-tags', '--json', '--prefer-online'])).latest ?? null; }
      catch (error) { if (!absent(error)) throw error; }
      assert.equal(latest, step.publishedVersion, `${step.repo}: npm latestが解析時から変わりました。`);
    }
    for (const update of step.dependencyUpdates) {
      if (update.source === 'published' && !relaxedInPlace(update)) {
        const latest = JSON.parse(await this.npm(profile, ['view', update.name, 'dist-tags', '--json', '--prefer-online'])).latest;
        assert.equal(latest, update.targetVersion, `${update.name}: 上流が解析時より進みました。再計画してください。`);
      }
    }
  }

  /** Clone or reopen the target's dedicated checkout. Run after every target passed check(). */
  async checkout(step: PackagePlan, _profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action !== 'none') {
      const branch = `codex/release/${step.repo}-${versionOf(step) ?? 'dependencies'}-${this.state.digest.slice(0, 8)}`;
      assert(!entry.branch || entry.branch === branch, '作業ブランチが実行記録と一致しません。');
      entry.branch = branch;
      await mkdir(dirname(this.path(step)), { recursive: true });
      const marker = join(this.path(step), '.git', 'family-execution.json');
      let owned = false;
      try {
        const owner = JSON.parse(await readFile(marker, 'utf8'));
        assert(owner.digest === this.state.digest && owner.repository === step.repository, '別の実行が所有するcheckoutです。');
        owned = true;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (!owned) {
        // Fetch file contents only when a checkout needs them: some repositories keep gigabytes of generated
        // archives in their history. Borrow objects from an existing local checkout when one is present;
        // it is only read, never changed.
        const reference = this.options.referenceDir ? ['--reference-if-able', join(resolve(this.options.referenceDir), step.repo)] : [];
        await this.run(['git', 'clone', '--no-checkout', '--filter=blob:none', ...reference, `https://github.com/${step.repository}.git`, this.path(step)]);
        await writeFile(marker, JSON.stringify({ digest: this.state.digest, repository: step.repository }));
        await this.git(step, 'checkout', '-b', entry.branch, step.headSha!);
      }
      assert.equal(await this.git(step, 'remote', 'get-url', 'origin'), `https://github.com/${step.repository}.git`);
      const manifest = JSON.parse(await readFile(join(this.path(step), 'package.json'), 'utf8'));
      assert.equal(manifest.name, step.name);
      assertWorkManifest(manifest, step.repo);
      if (unversionedCourse(step)) assert.equal(manifest.private, true);
      if (step.action === 'publish') assert(!manifest.private, 'private packageはnpm公開しません。');
      assert([step.currentVersion, versionOf(step)].includes(manifest.version ?? null), 'ローカル版が計画と一致しません。');
      if (manifest.engines?.node) assert(semver.satisfies(process.version, manifest.engines.node), `${step.repo}: Node ${manifest.engines.node}が必要です。`);
      if (entry.commit) {
        const head = await this.git(step, 'rev-parse', 'HEAD');
        if (head !== entry.commit) {
          assert(['published', 'complete'].includes(entry.phase) && entry.mergeCommit === head, 'checkoutに未記録のcommitがあります。');
          const pr = await this.api<PullRequest>(`repos/${step.repository}/pulls/${entry.pr}`);
          assert(pr.merged && pr.merge_commit_sha === head && pr.head.sha === entry.commit && pr.base.ref === entry.base, 'cleanup再開のPR記録が一致しません。');
          await this.git(step, 'diff', '--exit-code', entry.commit, head);
          assert.equal(await this.git(step, 'symbolic-ref', '-q', 'HEAD').catch(error => {
            if (error instanceof CommandFailure && error.status === 1) return '';
            throw error;
          }), '', 'cleanup再開checkoutがdetached HEADではありません。');
        }
      }
      else if (entry.phase === 'pending') {
        // A release candidate given up for a merge without a release is discarded, also when interrupted in between.
        if (entry.withoutRelease) await this.git(step, 'reset', '--hard', step.headSha!);
        assert.equal(await this.git(step, 'rev-parse', 'HEAD'), step.headSha, 'checkoutのHEADが変わりました。');
      }
      if (entry.phase !== 'pending') assert.equal(await this.git(step, 'status', '--porcelain'), '', '再開checkoutに未コミット変更があります。');
    }
  }

  private updates(step: PackagePlan) {
    // An upstream merged without a release keeps serving its published version, as a cancelled one does.
    const cancelled = new Map(Object.entries(this.state.entries).filter(([, entry]) => entry.cancelled || entry.withoutRelease)
      .map(([repo, entry]) => [repo, entry.keptVersion]));
    return effectiveUpdates(step, cancelled);
  }

  /** Whether npm says the version was published from the release's own commit. */
  private fromSource(profile: ReleaseProfile, entry: ExecutionEntry, published: RegistryVersion): boolean {
    const source = sourceOf(profile, entry);
    // Archive manifests may retain an old gitHead; the registry-hosted attestation binds these bytes to their build.
    return Boolean(source) && (published.provenanceCommit ?? published.gitHead) === source;
  }

  /** Move pinned `<name>@<previous version>` references in tracked documentation to the release version. */
  private async pinDocuments(step: PackagePlan, cwd: string): Promise<void> {
    const previous = step.currentVersion;
    if (!step.name || !previous || previous === this.version(step)) return;
    // A period that ends a sentence is not a part of the version.
    const pattern = new RegExp(`${escapeRegExp(`${step.name}@${previous}`)}(?![0-9A-Za-z+-]|\\.[0-9A-Za-z])`, 'gu');
    for (const file of (await this.git(step, 'ls-files')).split('\n').filter(pinnedDocument)) {
      const path = join(cwd, file);
      const source = await readFile(path, 'utf8');
      const next = source.replace(pattern, `${step.name}@${this.version(step)}`);
      if (next !== source) await writeFile(path, next);
    }
  }


  async prepared(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action === 'none') return;
    const updates = this.updates(step);
    assertAppPolicy({ ...step, dependencyUpdates: updates });
    if (onlyDependencyUpdate(step) && !updates.length) {
      entry.cancelled = '依存の更新先がすべて取りやめになり、更新するものがありません。';
      if (step.publishedVersion) entry.keptVersion = step.publishedVersion;
      return;
    }
    // Test-only dependencies never reach the artifact: merge their updates without a release.
    if (step.action === 'publish' && step.publishedVersion && onlyTestUpdates({ reasons: step.reasons, dependencyUpdates: updates }) &&
        !entry.withoutRelease && !entry.commit) {
      entry.withoutRelease = 'テスト専用の依存の更新だけのため、版を上げずに依存の更新をmergeします。公開はしません。';
      entry.keptVersion = step.publishedVersion;
      await this.save();
    }
    const cwd = this.path(step);
    const version = this.version(step);
    if (!entry.commit) {
      const path = join(cwd, 'package.json');
      const before = await readFile(path, 'utf8');
      const manifest = JSON.parse(before);
      assertWorkManifest(manifest, step.repo);
      for (const change of updates) {
        assert([change.from, change.to].includes(manifest[change.field]?.[change.name]), '依存指定が解析時から変わっています。');
        manifest[change.field][change.name] = change.to;
      }
      if (version) manifest.version = version;
      const newline = before.includes('\r\n') ? '\r\n' : '\n';
      await writeFile(path, JSON.stringify(manifest, null, /\n([\t ]+)\S/u.exec(before)?.[1] ?? 2).replace(/\n/gu, newline) + newline);
      if (step.repo !== APP_REPO) await this.pinDocuments(step, cwd);
      for (const command of [...profile.install, ...(profile.prepare ?? [])]) {
        await this.run(command, { cwd, interactive: true, env: { RELEASE_VERSION: version ?? undefined, RELEASE_PLAN_SHA: this.state.digest } });
      }
      // Freeze generated outputs before checks that require a clean Git tree.
      await this.git(step, 'add', '--all');
      if (await this.git(step, 'status', '--porcelain')) {
        await this.git(step, 'commit', '-m', this.title(step));
      } else {
        // The base already holds the prepared release (a prepared version merged beforehand), so the input commit is the candidate.
        assert.equal(await this.git(step, 'rev-parse', 'HEAD'), step.headSha, '準備で差分がないのにHEADが入力SHAと異なります。');
      }
      entry.commit = await this.git(step, 'rev-parse', 'HEAD');
      await this.save();
    }
    // A saved candidate is not evidence that verification finished before interruption.
    for (const command of profile.verify) {
      await this.run(command, { cwd, interactive: true, env: { RELEASE_VERSION: version ?? undefined, RELEASE_PLAN_SHA: this.state.digest } });
    }
    assert.equal(await this.git(step, 'rev-parse', 'HEAD'), entry.commit, '検証コマンドが候補commitを変更しました。');
    assert.equal(await this.git(step, 'status', '--porcelain'), '', '検証後に未コミット変更があります。');
    // A rebuild that only follows dependency updates often yields what the registry already serves.
    // Its dependency updates are still merged, without a release, so the base does not keep the old ones.
    if (step.action === 'publish' && onlyDependencyUpdate(step) && step.publishedVersion && !entry.withoutRelease) {
      entry.artifactDifferences ??= await this.publishedDifferences(step, profile, cwd);
      if (!entry.artifactDifferences.length) {
        entry.withoutRelease = `成果物が公開済みの${step.publishedVersion}と同じため、版を上げずに依存の更新をmergeします。公開はしません。`;
        entry.keptVersion = step.publishedVersion;
        // The release candidate is given up: build the merge from the input commit again, on the current version.
        delete entry.commit;
        delete entry.publication;
        await this.save();
        await this.git(step, 'reset', '--hard', step.headSha!);
        return this.prepared(step, profile, entry);
      }
    }
    this.publication(step, profile, entry);
    if (step.action === 'publish' && !entry.withoutRelease) {
      await mkdir(this.artifacts(step), { recursive: true });
      if (!entry.extraArtifacts) {
        const extraArtifacts: NonNullable<ExecutionEntry['extraArtifacts']> = [];
        for (const file of profile.artifacts ?? []) {
          const filename = file.replaceAll('{version}', version);
          const source = await realpath(join(cwd, filename));
          const rel = relative(await realpath(cwd), source);
          assert(rel && !rel.startsWith('..') && !rel.startsWith('/'), '成果物がcheckout外を参照しています。');
          const destination = join(this.artifacts(step), basename(filename));
          assert(!extraArtifacts.some(asset => asset.path === destination), '添付物の名前が重複しています。');
          const bytes = await readFile(source);
          await writeFile(destination, bytes);
          extraArtifacts.push({ path: destination, sha256: createHash('sha256').update(bytes).digest('hex') });
        }
        entry.extraArtifacts = extraArtifacts;
      }
    }
    const after = JSON.parse(await readFile(join(cwd, 'package.json'), 'utf8'));
    assert(after.name === step.name && (after.version ?? null) === version, '検証コマンドがname/versionを変更しました。');
    for (const change of updates) assert.equal(after[change.field]?.[change.name], change.to);
  }

  /** Pack the candidate and fetch the published tarball, then compare them by the equivalence rules. */
  private async publishedDifferences(step: PackagePlan, profile: ReleaseProfile, cwd: string): Promise<string[]> {
    await mkdir(this.root, { recursive: true });
    const scratch = await mkdtemp(join(this.root, 'compare-'));
    try {
      const pack = async (side: string, args: string[], from: string) => {
        const destination = join(scratch, `${side}-pack`);
        const root = join(scratch, side);
        await mkdir(destination);
        await mkdir(root);
        const [packed] = JSON.parse(await this.npm(profile, ['pack', ...args, '--json', '--pack-destination', destination], from)) as { filename: string }[];
        await this.run(['tar', '-xzf', join(destination, basename(packed.filename)), '-C', root]);
        return join(root, 'package');
      };
      // Scripts stay off: the candidate was already built by prepare, and a lifecycle script must not change it.
      const published = await pack('published', [`${step.name}@${step.publishedVersion}`], scratch);
      const candidate = await pack('candidate', ['--ignore-scripts'], cwd);
      return await artifactDifferences(published, candidate, { published: step.publishedVersion!, candidate: versionOf(step) });
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** The commit and PR title. A merge without a release carries the title the collector recognizes. */
  private title(step: PackagePlan) {
    return this.withoutRelease(step) || unversionedCourse(step) ? dependencyMergeTitle(step.name!) : `chore(release): prepare ${step.name} ${versionOf(step)}`;
  }

  private publication(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry) {
    const checks = profile.pullRequestChecks === 'none' ? '\nPR CI: このrepoにはPRで動くworkflowがありません。上記の検証をPRの検証として扱い、baseが入力SHAのままであることを確かめてmergeします。' : '';
    const summary = unversionedCourse(step) ? `${step.name}の講座依存を更新する。紙芝居 App の固定版は維持する。` : entry.withoutRelease
      ? `${step.name}の依存を更新する。版は${this.version(step)}のままで、公開しない。\n\n理由: ${entry.withoutRelease}`
      : `${step.name}を${versionOf(step)}へ更新する。`;
    entry.publication ??= {
      title: this.title(step),
      body: `${summary}\n\n依存更新:\n${this.updates(step).map(u => `- ${u.name}: ${u.from} → ${u.to}`).join('\n') || '- なし'}\n\n検証: 設定されたinstall/prepare/verifyを実行済み。${checks}\n計画SHA: ${this.state.digest}\n\nロールバック: 未公開差分はrevert。公開済み版は上書きせず別番号で修正する。\n`,
      releaseBody: unversionedCourse(step) ? '' : `${step.name} ${versionOf(step)}\n\nCandidate: ${entry.commit}\nPlan: ${this.state.digest}\n\n公開後の修正は別番号で発行し、この版・タグは上書きしません。\n`,
    };
  }

  async pushed(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action === 'none') return;
    this.publication(step, profile, entry);
    assert(entry.branch?.startsWith('codex/release/') && entry.commit);
    assert.equal(await this.git(step, 'rev-parse', 'HEAD'), entry.commit);
    assert.equal(await this.git(step, 'status', '--porcelain'), '');
    // A candidate already on the base needs no branch or PR.
    if (onBase(step, entry)) return;
    const remote = await this.git(step, 'ls-remote', '--heads', 'origin', entry.branch!);
    assert(!remote || remote.split(/\s/u)[0] === entry.commit, 'remote作業ブランチが別のcommitを指しています。');
    if (!remote) await this.git(step, 'push', '--set-upstream', 'origin', `${entry.commit}:refs/heads/${entry.branch}`);
    if (!entry.pr) {
      const list = await this.api<PullRequest[]>(`repos/${step.repository}/pulls?state=all&head=${encodeURIComponent(step.repository.split('/')[0] + ':' + entry.branch!)}`);
      if (list.length) {
        assert.equal(list.length, 1, '作業ブランチのPRが一意ではありません。');
        assert.equal(list[0].head.sha, entry.commit);
        entry.pr = list[0].number; entry.prUrl = list[0].html_url;
      } else {
        const notes = join(this.root, 'notes', step.repo, 'pr-body.md');
        await mkdir(dirname(notes), { recursive: true });
        await writeFile(notes, entry.publication?.body ?? '');
        entry.prUrl = await this.run(['gh', 'pr', 'create', '--repo', step.repository, '--base', entry.base!, '--head', entry.branch!, '--title', entry.publication?.title ?? this.title(step), '--body-file', notes]);
        assert.match(entry.prUrl, new RegExp(`^https://github.com/${step.repository}/pull/\\d+$`, 'u'));
        entry.pr = Number(entry.prUrl.split('/').at(-1));
      }
      await this.save();
    }
  }

  private async wait<T>(read: () => Promise<T | null>, description: string, seconds = this.config.workflowTimeoutSeconds ?? 3600): Promise<T> {
    const attempts = Math.max(1, Math.ceil(seconds / 10));
    for (let attempt = 0; attempt < attempts; attempt++) {
      const value = await read();
      if (value !== null) return value;
      if (attempt + 1 < attempts) await this.sleep(10000);
    }
    throw new Error(`${description}: timeout。再開時も公開済み版は再公開しません。`);
  }

  /** The check-runs and commit statuses on a commit; `null` while none has appeared. */
  private async commitChecks(step: PackagePlan, sha: string, description: string): Promise<boolean | null> {
    const checks = await this.api<{ check_runs: { status: string; conclusion: string | null }[]; total_count: number }>(`repos/${step.repository}/commits/${sha}/check-runs?per_page=100`);
    assert(checks.total_count <= 100, 'CI checksが100件を超えるため自動判定できません。');
    const status = await this.api<{ statuses: { state: string }[] }>(`repos/${step.repository}/commits/${sha}/status`);
    if (!checks.check_runs.length && !status.statuses.length) return null;
    for (const check of checks.check_runs) if (check.status === 'completed') assert(['success', 'neutral', 'skipped'].includes(check.conclusion ?? ''), `${description}が失敗しました。`);
    for (const item of status.statuses) assert(!['failure', 'error'].includes(item.state), `${description}のcommit statusが失敗しました。`);
    return checks.check_runs.every(check => check.status === 'completed') && status.statuses.every(item => item.state === 'success');
  }

  private async waitForCommitChecks(step: PackagePlan, sha: string, description: string): Promise<void> {
    let seen = false;
    try {
      await this.wait(async () => {
        const result = await this.commitChecks(step, sha, description);
        if (result !== null) seen = true;
        return result ? true : null;
      }, description);
    } catch (error) {
      if (seen || !(error instanceof Error) || !error.message.includes('timeout')) throw error;
      throw new Error(`${error.message} check-runも commit statusも1件も現れませんでした。PRで動くworkflowがないrepoなら、PR CIを追加するか、例外に"pullRequestChecks": "none"を宣言して再計画してください。`);
    }
  }

  /**
   * Wait for CI on the candidate, or, for a repository declared without PR CI, accept the executor's own
   * install/prepare/verify when no check appears within a short grace. A check that does appear is still awaited.
   */
  private async candidateChecks(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry, sha: string, description: string, verifiedLocally = true): Promise<void> {
    if (profile.pullRequestChecks !== 'none') return this.waitForCommitChecks(step, sha, description);
    let appeared = false;
    try {
      await this.wait(async () => (await this.commitChecks(step, sha, description)) === null ? null : (appeared = true), description, NO_CHECKS_GRACE_SECONDS);
    } catch (error) { if (appeared || !(error instanceof Error) || !error.message.includes('timeout')) throw error; }
    if (appeared) return this.waitForCommitChecks(step, sha, description);
    assert(verifiedLocally, `${description}: PR CIがないrepoでmerge中にbaseが進み、executorの検証はmerge commit ${sha} を覆いません。タグ・公開へ進まず停止します。mainを確認してから再計画してください。`);
    entry.localVerification = `${description}: CIがないため、executorが ${sha} で実行した install/prepare/verify を検証として扱いました。`;
    await this.save();
  }

  async merged(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action === 'none') return;
    if (onBase(step, entry)) {
      // No PR CI ran in this execution, so the base's own CI on the input commit stands in for it.
      await this.git(step, 'fetch', 'origin', entry.base!);
      await this.git(step, 'merge-base', '--is-ancestor', entry.commit!, `origin/${entry.base}`);
      await this.candidateChecks(step, profile, entry, entry.commit!, 'main CI');
      entry.mergeCommit = entry.commit;
      await this.save();
      await this.sourceVersion(step, entry.mergeCommit!);
      return;
    }
    const get = () => this.api<PullRequest>(`repos/${step.repository}/pulls/${entry.pr}`);
    let pr = await get();
    assert.equal(pr.head.sha, entry.commit, 'PR headが変わりました。');
    assert.equal(pr.base.ref, entry.base);
    if (!pr.merged) {
      assert.equal(pr.state, 'open', 'PRがmergeされずcloseされています。');
      await this.candidateChecks(step, profile, entry, entry.commit!, 'PR CI');
      // Without PR CI this check is what keeps the local verification valid: it ran on the same base.
      const base = await this.api<{ object: { sha: string } }>(`repos/${step.repository}/git/ref/heads/${encodeURIComponent(entry.base!)}`);
      assert.equal(base.object.sha, step.headSha, '検証中にbaseが変わりました。mergeせず再計画してください。');
      await this.run(['gh', 'pr', 'merge', String(entry.pr), '--repo', step.repository, '--squash', '--match-head-commit', entry.commit!]);
      pr = await get();
    }
    assert(pr.merged && pr.merge_commit_sha, 'PR mergeを確認できません。');
    entry.mergeCommit = pr.merge_commit_sha;
    await this.save();
    await this.git(step, 'fetch', 'origin', entry.base!);
    await this.git(step, 'diff', '--exit-code', entry.commit!, entry.mergeCommit);
    await this.sourceVersion(step, entry.mergeCommit);
    // PR CI already checked this tree on the same base. Wait for main CI only when the base moved during the merge.
    const [, parent] = (await this.git(step, 'rev-list', '--parents', '-n', '1', entry.mergeCommit)).split(' ');
    if (parent !== step.headSha) await this.candidateChecks(step, profile, entry, entry.mergeCommit, 'main CI', false);
  }

  /** Wait for the one workflow run that publishes this release: started by the merge, by the tag, or by our dispatch. */
  private async publishingRun(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    const publish = profile.publish;
    assert(publish.mode !== 'cli');
    const path = `repos/${step.repository}/actions/workflows/${publish.workflow}/runs?per_page=100`;
    const onMerge = publishesOnMerge(profile, entry);
    await this.wait(async () => {
      const runs = (await this.api<{ workflow_runs: { id: number; event: string; head_sha: string; head_branch: string; created_at: string; status: string; conclusion: string }[] }>(path)).workflow_runs;
      const matches = runs.filter(run => entry.workflowRun ? run.id === entry.workflowRun :
        onMerge ? run.event === 'push' && run.head_sha === entry.mergeCommit && run.head_branch === entry.base :
          publish.mode === 'tag-workflow' ? run.event === 'push' && run.head_sha === entry.mergeCommit && run.head_branch === tagOf(step) :
          run.event === 'workflow_dispatch' && run.created_at >= entry.dispatchStartedAt! && run.head_branch === entry.base && run.head_sha === entry.dispatchHeadSha);
      assert(matches.length <= 1, '公開workflowが一意ではありません。自動選択を停止します。');
      if (!matches.length) return null;
      entry.workflowRun = matches[0].id;
      await this.save();
      if (matches[0].status !== 'completed') return null;
      assert.equal(matches[0].conclusion, 'success', `公開workflow失敗: ${matches[0].id}。修正・再実行後にresumeしてください。`);
      return matches[0];
    }, '公開workflow');
  }

  async tagged(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action === 'update-only' || unpublishedReference(step) || entry.withoutRelease) return;
    assert(entry.mergeCommit);
    if (step.action === 'publish' && profile.publish.mode === 'tag-workflow' && publishesOnMerge(profile, entry)) {
      // The merge started the run that creates the tag, the GitHub Release and the npm version. A tag pushed from here
      // would start it a second time, and its rebuilt archive differs from the one already attached.
      await this.publishingRun(step, profile, entry);
      assert.equal(await this.tagSha(step), entry.mergeCommit, '公開workflowが作ったタグがリリースのcommitを指していません。');
      return;
    }
    const existing = await this.tagSha(step);
    if (existing) assert.equal(existing, entry.mergeCommit, '既存タグは別のSHAです。移動・上書きしません。');
    else {
      assert.equal(step.action, 'publish', '既存公開版のsourceを推測してタグを作成しません。--reconcileで再計画してください。');
      const local = await this.git(step, 'tag', '--list', tagOf(step));
      if (local) assert.equal(await this.git(step, 'rev-parse', `${tagOf(step)}^{commit}`), entry.mergeCommit, 'ローカル同名タグが異なります。');
      else await this.git(step, 'tag', '-a', tagOf(step), entry.mergeCommit, '-m', `Release ${step.name} ${versionOf(step)}`);
      await this.git(step, 'push', 'origin', `refs/tags/${tagOf(step)}`);
    }
    assert.equal(await this.tagSha(step), entry.mergeCommit);
  }

  async released(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action === 'update-only' || unpublishedReference(step) || entry.withoutRelease) return;
    let release = await this.optional<GithubRelease>(`repos/${step.repository}/releases/tags/${tagOf(step)}`);
    if (!release) {
      await mkdir(this.artifacts(step), { recursive: true });
      const notes = join(this.root, 'notes', step.repo, 'release-notes.md');
      await mkdir(dirname(notes), { recursive: true });
      await writeFile(notes, entry.publication?.releaseBody ?? `${step.name} ${versionOf(step)}\n\nSource: ${entry.mergeCommit}\n`);
      const args = ['gh', 'release', 'create', tagOf(step), '--repo', step.repository, '--verify-tag', '--title', `${step.name} ${versionOf(step)}`, '--notes-file', notes];
      if (semver.prerelease(versionOf(step))) args.push('--prerelease');
      try { await this.run(args); }
      catch (error) {
        if (!await this.optional<GithubRelease>(`repos/${step.repository}/releases/tags/${tagOf(step)}`)) throw error;
      }
      release = await this.api<GithubRelease>(`repos/${step.repository}/releases/tags/${tagOf(step)}`);
    }
    assert(!release.draft && release.tag_name === tagOf(step), '公開Releaseを確認できません。');
    entry.releaseUrl = release.html_url;
    if (step.action === 'publish') {
      // The npm package itself is published by npm only; the release carries the repository's other artifacts.
      const assets: string[] = [];
      for (const asset of entry.extraArtifacts ?? []) {
        assert.equal(dirname(await realpath(asset.path)), await realpath(this.artifacts(step)), '保存済み成果物がdir外を参照しています。');
        assert.equal(createHash('sha256').update(await readFile(asset.path)).digest('hex'), asset.sha256, '保存済み成果物が変更されました。');
        assets.push(asset.path);
      }
      assert.equal(new Set(assets.map(file => basename(file))).size, assets.length, '添付物のファイル名が重複しています。');
      for (const file of assets) {
        const old: GithubRelease['assets'][number] | undefined = release.assets.find(asset => asset.name === basename(file));
        if (old) {
          const existing: string | undefined = old.digest;
          const expected = `sha256:${createHash('sha256').update(await readFile(file)).digest('hex')}`;
          assert.equal(existing, expected, '同名の公開成果物が異なります。上書きしません。');
        } else await this.run(['gh', 'release', 'upload', tagOf(step), file, '--repo', step.repository]);
      }
    }
  }

  async published(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (step.action !== 'publish' || entry.withoutRelease) return;
    const old = await this.registry(step, profile, versionOf(step));
    if (old) assert(this.fromSource(profile, entry, old), '公開済み版がこのリリースのコミットから公開されていません。');
    if (profile.publish.mode === 'cli') {
      if (!old && !entry.publishStartedAt) {
        entry.publishStartedAt = new Date().toISOString();
        await this.save();
        // npm packs and publishes the verified checkout itself; no tarball is made or handled here.
        const args = ['publish', '--access=public', '--tag=next'];
        if (profile.publish.provenance) args.push('--provenance');
        await this.npm(profile, args, this.path(step), true);
        entry.publishAccepted = true;
        await this.save();
      }
      // An interrupted publish has an unknown outcome. Never submit the version twice.
      if (!old && entry.publishStartedAt && !entry.publishAccepted) {
        const visible = await this.wait(() => this.registry(step, profile, versionOf(step)), '中断されたnpm公開の結果確認');
        assert(this.fromSource(profile, entry, visible), '中断された公開の版が、このリリースのコミットから公開されていません。');
      }
    } else {
      // The merge of the release PR already started the workflow. Dispatching another would race it to publish
      // the same version, and the loser fails with E409.
      const onMerge = publishesOnMerge(profile, entry);
      if (profile.publish.mode === 'dispatch-workflow' && !onMerge && !entry.dispatchStartedAt) {
        assert(!old, '別の公開処理が版を公開済みです。workflowを再起動せず、実行記録を確認してください。');
        const head = await this.api<{ object: { sha: string } }>(`repos/${step.repository}/git/ref/heads/${encodeURIComponent(entry.base!)}`);
        assert.equal(head.object.sha, entry.mergeCommit, '公開前にdefault branchが進みました。別ソースでworkflowを起動しません。');
        entry.dispatchHeadSha = head.object.sha;
        entry.dispatchStartedAt = new Date().toISOString();
        await this.save();
        const args = ['gh', 'workflow', 'run', profile.publish.workflow, '--repo', step.repository, '--ref', entry.base!];
        for (const [key, value] of Object.entries(profile.publish.inputs ?? {})) args.push('-f', `${key}=${value.replaceAll('{version}', versionOf(step)).replaceAll('{tag}', tagOf(step))}`);
        await this.run(args);
      }
      await this.publishingRun(step, profile, entry);
    }
    const published = await this.wait(() => this.registry(step, profile, versionOf(step)), 'npm反映');
    assert(this.fromSource(profile, entry, published), '公開版がこのリリースのコミットから公開されていません。下流は実行しません。');
    await this.save();
  }

  async complete(step: PackagePlan, profile: ReleaseProfile, entry: ExecutionEntry): Promise<void> {
    if (entry.withoutRelease) await this.sourceVersion(step, entry.mergeCommit!);
    else if (step.action !== 'update-only' && !unpublishedReference(step)) {
      const published = await this.registry(step, profile, versionOf(step));
      assert(published, 'npm公開版を取得できません。');
      // An unchanged upstream is known by its tag and source below; a new version must come from this release.
      if (step.action === 'publish') assert(this.fromSource(profile, entry, published), 'npm公開版がこのリリースのコミットから公開されていません。');
      if (profile.publish.mode !== 'cli' || profile.publish.provenance) {
        assert.equal(published.dist.attestations?.provenance?.predicateType, 'https://slsa.dev/provenance/v1', 'provenanceを確認できません。');
      }
      assert.equal(await this.tagSha(step), entry.mergeCommit, 'GitHubタグSHAが不一致です。');
      await this.sourceVersion(step, entry.mergeCommit!);
      const release = await this.api<GithubRelease>(`repos/${step.repository}/releases/tags/${tagOf(step)}`);
      assert(!release.draft && release.tag_name === tagOf(step));
      if (step.action === 'publish') {
        for (const file of (entry.extraArtifacts ?? []).map(asset => asset.path)) {
          const asset = release.assets.find(asset => asset.name === basename(file));
          assert.equal(asset?.digest, `sha256:${createHash('sha256').update(await readFile(file)).digest('hex')}`, 'GitHub Release成果物のハッシュが不一致です。');
        }
      }
      const tags = () => this.npm(profile, ['view', step.name!, 'dist-tags', '--json', '--prefer-online']).then(output => JSON.parse(output) as Record<string, string>);
      const before = await tags();
      assert([step.publishedVersion, versionOf(step)].includes(before.latest), '別のリリースがlatestを更新しました。上書きせず停止します。');
      assert(!semver.valid(before.next) || !semver.gt(before.next, versionOf(step)), 'nextが予定版より進んでいます。下げずに停止します。');
      // A package that never used `next` publishes to `latest` only; there is no `next` to move.
      const hasNext = before.next !== undefined;
      const stale = ['latest', ...(hasNext ? ['next'] : [])].filter(tag => before[tag] !== versionOf(step));
      // With trusted publishing only, release.yml moves the tags, and the registry can serve the old ones
      // for a while after the workflow ends. Wait for them instead of moving them from here.
      if (!this.config.trustedPublisherOnly) for (const tag of stale) await this.npm(profile, ['dist-tag', 'add', `${step.name}@${versionOf(step)}`, tag], undefined, true);
      const synced = async () => {
        const current = await tags();
        return current.latest === versionOf(step) && (!hasNext || current.next === versionOf(step)) ? true : null;
      };
      if (this.config.trustedPublisherOnly && stale.length) await this.wait(synced, 'latest/next同期。release.ymlでlatest/nextを同期してください。ローカルnpm dist-tagへフォールバックしません', DIST_TAG_PROPAGATION_SECONDS);
      else await this.wait(synced, 'latest/next同期');
    }
    if (step.action !== 'none' && !this.options.verifyOnly) {
      if (onBase(step, entry)) assert.equal(entry.mergeCommit, entry.commit);
      else {
        const pr = await this.api<PullRequest>(`repos/${step.repository}/pulls/${entry.pr}`);
        assert(pr.merged && pr.merge_commit_sha === entry.mergeCommit && pr.head.sha === entry.commit, 'PRのmerge/headが変わっています。');
      }
      assert.equal(await this.git(step, 'status', '--porcelain'), '', '未コミット変更があるためcheckout/branchを保持します。');
      await this.git(step, 'fetch', 'origin', entry.base!);
      await this.git(step, 'merge-base', '--is-ancestor', entry.mergeCommit!, `origin/${entry.base}`);
      await this.git(step, 'diff', '--exit-code', entry.commit!, entry.mergeCommit!);
      try {
        await this.git(step, 'checkout', entry.base!);
        await this.git(step, 'pull', '--ff-only', 'origin', entry.base!);
        await this.git(step, 'merge-base', '--is-ancestor', entry.mergeCommit!, entry.base!);
      } finally {
        // Keep a resumable, verified HEAD even when the base cannot fast-forward.
        await this.git(step, 'checkout', '--detach', entry.mergeCommit!);
      }
      assert.equal(await this.git(step, 'status', '--porcelain'), '', 'FF更新後に未コミット変更があるためbranchを保持します。');
      const local = await this.git(step, 'branch', '--list', entry.branch!);
      if (local) {
        assert.equal(await this.git(step, 'rev-parse', entry.branch!), entry.commit);
        assert(!(await this.git(step, 'worktree', 'list', '--porcelain')).includes(`branch refs/heads/${entry.branch}\n`), '別worktreeで使用中です。');
        try { await this.git(step, 'branch', '-d', entry.branch!); }
        catch (error) {
          if (!(error instanceof CommandFailure) || !error.stderr.includes('not fully merged')) throw error;
          await this.git(step, 'branch', '-D', entry.branch!);
        }
      }
      const remote = await this.git(step, 'ls-remote', '--heads', 'origin', entry.branch!);
      if (remote) {
        assert.equal(remote.split(/\s/u)[0], entry.commit, 'remote branchに未確認のcommitがあり保持します。');
        await this.git(step, 'push', 'origin', '--delete', entry.branch!);
      }
      await this.git(step, 'worktree', 'prune');
    }
  }
}
