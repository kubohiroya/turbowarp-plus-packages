import { parseArgs } from 'node:util';
import { createChain } from './lib/release-chain.ts';
import { errorMessage } from './lib/errors.ts';
const HELP = `使い方: npm run release:chain -- <起点>... --workspace <新規dir>
--data <JSON>  収集済みsnapshotを使う
--upstream    上流をたどる（起点1つ）
--patch       API互換の安定版更新をpatch採番する
--reconcile   公開基点の不一致を新しい版で揃える
--keep-dependencies  依存指定を変えず、依存元も加えずに、起点だけを公開する
--dependencies-only  依存の更新がある対象だけを公開する（先行コミットだけの対象は公開しない）
--config <JSON>  例外設定
--reference-dir <dir>  cloneの参照元
--extension-catalog <file|URL>  依存の拡張IDを照合するカタログ（既定は公式のextensions-v1.json）
--new-extension-id <id>  この計画で初めて公開する拡張のID（複数可）
公開せず、plan.json・preview.jsonを保存します。`;
try {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: {
    workspace: { type: 'string' }, data: { type: 'string' }, upstream: { type: 'boolean' }, reconcile: { type: 'boolean' }, patch: { type: 'boolean' },
    'keep-dependencies': { type: 'boolean' }, 'dependencies-only': { type: 'boolean' },
    config: { type: 'string' }, 'reference-dir': { type: 'string' }, help: { type: 'boolean' },
    'extension-catalog': { type: 'string' }, 'new-extension-id': { type: 'string', multiple: true },
  } });
  if (v.help) console.log(HELP);
  else {
    if (!v.workspace || !positionals.length || (v.upstream && positionals.length !== 1)) throw new Error(HELP);
    console.log(JSON.stringify(await createChain({ workspace: v.workspace, data: v.data, upstream: v.upstream,
      reconcile: v.reconcile, patch: v.patch, keepDependencies: v['keep-dependencies'], dependenciesOnly: v['dependencies-only'], config: v.config, referenceDir: v['reference-dir'],
      extensionCatalog: v['extension-catalog'], newExtensionIds: v['new-extension-id'], roots: positionals }), null, 2));
  }
} catch (e) { console.error(errorMessage(e)); process.exitCode = 1; }
