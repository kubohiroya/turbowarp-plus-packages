#!/usr/bin/env -S npx tsx
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { errorMessage } from './lib/errors.ts';
import { parseBuildDelay, sleepBeforeBuild } from './lib/release-delay.ts';
import { coordinateBump } from './lib/bump-requests.ts';
import { useCorepackPnpm } from './lib/corepack-path.ts';
import { defaultLockDir } from './lib/release-io.ts';
import { requiresDistribution } from './lib/release-pages.ts';
import { GithubNpmReleaseDriver } from './lib/release-driver.ts';
import { executeReleasePlan, executionDigest, PHASES } from './lib/release-execution.ts';
import type { ExecutionConfig } from './lib/release-execution.ts';
import type { ReleasePlan } from './lib/release-plan.ts';
import { localContractReader, pullRequestCheckNotices, resolveContracts, trustedConfig } from './lib/release-contract.ts';
import { createBundle, verifyBundle } from './lib/release-candidates.ts';
import { verifyExtensionDependencies } from './lib/release-extension-dependencies.ts';
import type { DependencyCheckSummary } from './lib/release-extension-dependencies.ts';

const HELP = `使い方: npm run release -- --plan <plan.json> --workspace <専用dir> [--discover --repos-dir <repo群の親dir>]

既定はdry-run。入力・依存順・全対象の実行設定を検証し、操作とdigestを表示します。
--execute --confirm <digest>  dry-runと同じplan/configを実行・途中から再開
--discover --repos-dir <dir>  既存package.json/workflowを入力SHAから解決（導入中は既定OFF）
--config <file>              明示設定、またはdiscoverに対する例外
--extension-catalog <file|URL>  discoverで依存の拡張IDを照合するカタログ（既定は公式のextensions-v1.json）
--new-extension-id <id>      この計画で初めて公開する拡張のID（複数可）。依存IDの照合でカタログにあるものとして扱う
--resolved <dry-run.json>    保存したdry-runの実効設定を再利用（再解決しない）
--delay <時間>               最後の要求から新規ビルドの準備まで待つ（既定0秒、例 30s）
--max-delay <時間>           最初の受付からの上限（例 180s、省略時は上限なし）
                             単位は ms・s・m・h、単位なしは秒。待機中の同じ方針の要求を統合
--concurrency <n>            依存先が終わった対象を同時にn件まで進める（既定4。1で従来どおり直列）
--reference-dir <dir>        <dir>/<repo名>に既存のcheckoutがあれば、専用checkoutのcloneでそのオブジェクトを借りる
                             （git clone --reference-if-able。既存checkoutは読むだけで変更しない）
--help                       この説明を表示
--prepare                    公開せず、実行可能な候補を準備・検証
--candidates <JSON>           承認済み候補だけを実行（confirmは候補digest）
--lock-dir <dir>              共通lock（既定はdata/release-locks）

実行時は専用checkoutで依存/version更新、install/prepare/verify、commit/push、
PR/CI/Squash Merge、タグ/Release、npm公開（tarballは扱わない）、provenance/公開元commit/latest/next照合を対象ごとに実行。
依存先の完了確認前にはその対象へ進みません。依存しあわない対象は並列に進みます。state.jsonと成果物をworkspaceへ保存します。
公式拡張の安定版はPages配信・版付き配布物の照合を含みます。重複要求は統合し、新しい計画を再承認するまで公開しません。
既存の利用者checkoutは変更しません。外部公開は--execute指定時のみ行います。`;

try {
  const { values, positionals } = parseArgs({ options: {
    plan: { type: 'string' }, config: { type: 'string' }, workspace: { type: 'string' },
    execute: { type: 'boolean' }, confirm: { type: 'string' }, help: { type: 'boolean' },
    discover: { type: 'boolean' }, 'repos-dir': { type: 'string' }, resolved: { type: 'string' },
    delay: { type: 'string' }, 'max-delay': { type: 'string' },
    concurrency: { type: 'string' }, 'reference-dir': { type: 'string' },
    prepare: { type: 'boolean' }, candidates: { type: 'string' }, 'lock-dir': { type: 'string' },
    'extension-catalog': { type: 'string' }, 'new-extension-id': { type: 'string', multiple: true },
  } });
  if (values.help) console.log(HELP);
  else {
    if (positionals.length || !values.plan || !values.workspace || Boolean(values.execute) !== Boolean(values.confirm) ||
        (values.prepare && values.execute) || (values.candidates && !values.execute) ||
        (values.resolved && (values.config || values.discover || values['repos-dir'])) ||
        (values.discover && !values['repos-dir']) || (!values.discover && values['repos-dir']) ||
        (!values.discover && (values['extension-catalog'] || values['new-extension-id'])) ||
        values['new-extension-id']?.some(id => !/^[a-zA-Z0-9]+$/u.test(id)) ||
        (!values.discover && !values.config && !values.resolved) ||
        (values.concurrency !== undefined && !/^[1-9][0-9]*$/u.test(values.concurrency))) throw new Error(HELP);
    const timing = parseBuildDelay(values.delay, values['max-delay']);
    const plan = JSON.parse(await readFile(values.plan, 'utf8')) as ReleasePlan;
    let config: ExecutionConfig;
    if (values.resolved) {
      const preview = JSON.parse(await readFile(values.resolved, 'utf8'));
      if (preview.mode !== 'dry-run' || !preview.effectiveConfig ||
          preview.digest !== executionDigest(plan, preview.effectiveConfig)) throw new Error('保存したdry-runとplan/configのdigestが不一致です。');
      config = trustedConfig(preview.effectiveConfig);
    } else {
      const overrides = values.config ? JSON.parse(await readFile(values.config, 'utf8')) as ExecutionConfig : undefined;
      config = values.discover ? resolveContracts(plan, localContractReader(values['repos-dir']!), overrides) : trustedConfig(overrides!);
    }
    // Before anything is published: a declared extension ID the catalog cannot satisfy fails the
    // catalog build after the package is already on npm. A --resolved preview was checked when made.
    let extensionDependencies: DependencyCheckSummary | undefined;
    if (values.discover) {
      extensionDependencies = await verifyExtensionDependencies(plan, localContractReader(values['repos-dir']!), {
        ...(values['extension-catalog'] ? { catalog: values['extension-catalog'] } : {}),
        newExtensionIds: values['new-extension-id'] ?? [],
      });
    }
    const digest = executionDigest(plan, config);
    if (!values.execute && !values.prepare) console.log(JSON.stringify({
      mode: 'dry-run', digest, workspace: resolve(values.workspace), buildDelay: timing,
      effectiveConfig: config,
      notices: pullRequestCheckNotices(config),
      ...(extensionDependencies ? { extensionDependencies } : {}),
      phases: PHASES.slice(1),
      steps: plan.steps.map(step => ({
        repository: step.repository, action: step.action, inputSha: step.headSha,
        version: step.nextVersion ?? step.publishedVersion ?? step.currentVersion,
        ...(requiresDistribution(step) ? {verifyPagesDistribution: true} : {}),
        dependencies: step.dependencyUpdates, profile: config.repositories[step.repository],
      })),
      note: 'ファイル更新・外部公開は未実行です（ネットワークは依存IDの照合で公式カタログを読むときだけ使います）。実行時にmain/npm/契約を再確認します。--resolvedでこの出力を指定すると同じ実効設定で再開できます。',
    }, null, 2));
    else {
      const bundle = values.candidates ? await verifyBundle(plan, config, values.workspace, values.candidates, values.confirm!) : undefined;
      if (!bundle && !values.prepare && values.confirm !== digest) throw new Error('実行digestが一致しません。');
      const workspace = values.workspace;
      useCorepackPnpm(config, workspace);
      const lockDir = values['lock-dir'] ?? defaultLockDir;
      const result = await coordinateBump(plan, digest, workspace, lockDir, async yieldRequested => {
        const state = await executeReleasePlan(plan, config, workspace,
          (save, state) => new GithubNpmReleaseDriver(values.workspace!, config, state, save, undefined, undefined,
            { referenceDir: values['reference-dir'], verifyOnly: values.prepare }), bundle || values.prepare ? digest : values.confirm!,
          (repository, phase) => console.error(`[${repository}] ${phase}`), Number(values.concurrency ?? 4), {
            prepareOnly: values.prepare, lockDir, yieldRequested,
            ...(bundle ? { selected: bundle.candidates.map(c => c.repo), beforeRun: async () => {
              await verifyBundle(plan, config, values.workspace!, values.candidates!, values.confirm!);
            } } : {}),
          });
        if (await yieldRequested()) return {mode: 'yielding'};
        if (values.prepare) return createBundle(plan, config, workspace, state);
        const done = plan.steps.every(s => state.entries[s.repo].phase === 'complete' || state.entries[s.repo].cancelled);
        return {mode: done ? 'complete' : 'partial', digest, state};
      }, undefined, timing, async ms => {
        console.error(`ビルド前の要求を受付中（次の期限まで ${ms} ms）`);
        await sleepBeforeBuild(ms);
      });
      console.log(JSON.stringify(result, null, 2));
    }
  }
} catch (error) {
  console.error(errorMessage(error));
  process.exitCode = 1;
}
