import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import type { PackagePlan } from './release-plan.ts';

export const APP_REPO = 'turbowarp-kamishibai-app';
export const appPreparation = [process.execPath, fileURLToPath(new URL('../release-config-hooks.mjs', import.meta.url)), 'kamishibai'];
export const APP_NAME = `@kubohiroya/${APP_REPO}`;

export function stablePatch(version: string | null): version is string {
  return !!version && semver.valid(version) === version && /^4\.0\.\d+$/u.test(version);
}

export function isRuntimeWork(repo: string): boolean {
  return /^(?:turbowarp-plus-guides-|turbowarp-kamishibai-samples-)[a-z0-9][a-z0-9-]*$/u.test(repo);
}

// Only follow unambiguous references to the stable series. Mixed ranges and aliases need review.
export function followsApp(range: string): boolean {
  return /^(?:[~^]?4\.0\.(?:0|[1-9]\d*|x|\*)|4\.0)$/u.test(range.trim()) ||
    (!!semver.validRange(range) && semver.subset(range, '4.0.x') && !!semver.minVersion(range));
}

export function assertAppPolicy(step: PackagePlan): void {
  if (step.repo === APP_REPO || step.name === APP_NAME) {
    const { currentVersion, publishedVersion, nextVersion, versionChange } = step;
    const unchanged = step.action === 'none' && nextVersion === null && !step.dependencyUpdates.length;
    const validBase = stablePatch(currentVersion) && stablePatch(publishedVersion) &&
      semver.gte(currentVersion, publishedVersion);
    const release = validBase && step.action === 'publish' && stablePatch(nextVersion) &&
      semver.gt(nextVersion, publishedVersion) && (
        (versionChange === 'prepared' && nextVersion === currentVersion) ||
        (versionChange === 'patch' && semver.gt(nextVersion, currentVersion))
      );
    if (!validBase || (!unchanged && !release)) {
      throw new Error(`${step.repo}: 紙芝居 App は公開済みの安定版 4.0.x から同系列のパッチだけを自動更新できます。`);
    }
  }
  for (const update of step.dependencyUpdates) {
    if (update.upstreamRepo !== APP_REPO && update.name !== APP_NAME) continue;
    if (isRuntimeWork(step.repo)) {
      throw new Error(`${step.repo}: 紙芝居 App の変更は pin:kamishibai で作品と版を指定してください。`);
    }
    const prefix = /^[~^]/u.exec(update.from.trim())?.[0] ?? '';
    if (!followsApp(update.from) || !stablePatch(update.targetVersion) ||
        update.to !== prefix + update.targetVersion || semver.gt(semver.minVersion(update.from)!, update.targetVersion)) {
      throw new Error(`${step.repo}: 紙芝居 App の系列変更や固定解除はできません (${update.from} → ${update.to})。`);
    }
  }
}

type DependencyField = 'dependencies' | 'devDependencies' | 'optionalDependencies' | 'peerDependencies';

export function assertWorkManifest(manifest: { name: string } & Partial<Record<DependencyField, Record<string, string>>>,
  repo = manifest.name): void {
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const) {
    const range = manifest[field]?.[APP_NAME];
    if (range !== undefined && (isRuntimeWork(repo) ? !stablePatch(range) : !followsApp(range))) throw new Error(`${manifest.name}: 紙芝居 App ${range} を使う作品は維持します。`);
  }
}

// Courses ship SB3 files, not a versioned npm package.
export function unversionedCourse(step: PackagePlan): boolean {
  return step.repo.startsWith('turbowarp-plus-guides-') && step.action === 'update-only' &&
    step.currentVersion === null && step.publishedVersion === null && step.nextVersion === null &&
    step.dependencyUpdates.length > 0;
}

/** The course's prepare:app verifies the downloaded bytes against this snapshot. */
export async function publishedAppSnapshot(version: string, get: <T>(path: string) => Promise<T>, expectedCommit?: string) {
  assert(stablePatch(version));
  const repository = `kubohiroya/${APP_REPO}`;
  const tag = `v${version}`;
  const root = `repos/${repository}`;
  const release = await get<{
    tag_name: string; draft: boolean; prerelease: boolean; published_at: string;
    assets: { name: string; size: number; digest: string; browser_download_url: string }[];
  }>(`${root}/releases/tags/${tag}`);
  assert(release.tag_name === tag && release.draft === false && release.prerelease === false &&
    Number.isFinite(Date.parse(release.published_at)), '紙芝居 App の公開安定版が必要です。');
  const { sha: commit } = await get<{ sha: string }>(`${root}/commits/${tag}`);
  assert.match(commit, /^[a-f0-9]{40}$/u);
  if (expectedCommit) assert.equal(commit, expectedCommit);
  const file = await get<{ content: string; encoding: string }>(`${root}/contents/release-metadata/${version}.json?ref=${commit}`);
  assert.equal(file.encoding, 'base64');
  const metadata = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  assert(metadata.version === version && metadata.series === '4.0' && metadata.channel === 'latest' &&
    ['frozen', 'published'].includes(metadata.state));
  assert.match(metadata.sourceIdentity, /^sha256:[a-f0-9]{64}$/u);
  const artifact = metadata.artifact;
  assert.equal(artifact.filename, `kamishibai-${version}.sb3`);
  assert.equal(artifact.url, `https://github.com/${repository}/releases/download/${tag}/${artifact.filename}`);
  assert.match(artifact.sha256, /^[a-f0-9]{64}$/u);
  const asset = release.assets.find(item => item.name === artifact.filename);
  assert(asset && asset.size > 0 && asset.size === artifact.size && asset.browser_download_url === artifact.url &&
    asset.digest === `sha256:${artifact.sha256}`, '紙芝居 App の公開 SB3 が凍結時の記録と一致しません。');
  return { formatVersion: 1, repository, version, tag, commit, publishedAt: release.published_at,
    sourceIdentity: metadata.sourceIdentity, artifact };
}
