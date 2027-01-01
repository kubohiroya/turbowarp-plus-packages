import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { useCorepackPnpm } from '../scripts/lib/corepack-path.ts';
import type { ExecutionConfig } from '../scripts/lib/release-execution.ts';

const config = (...command: string[]) => ({ schemaVersion: 1, repositories: {
  'family/tool': { install: [command], prepare: [], verify: [], artifacts: [] },
} }) as unknown as ExecutionConfig;
const script = (file: string, body: string) => { writeFileSync(file, `#!/bin/sh\n${body}\n`); chmodSync(file, 0o755); };

test('a script run through corepack finds corepack\'s pnpm before a standalone one', () => {
  const root = mkdtempSync(join(tmpdir(), 'corepack-path-'));
  try {
    const bin = join(root, 'bin'), workspace = join(root, 'work');
    mkdirSync(bin);
    script(join(bin, 'pnpm'), 'echo standalone');
    // Stands in for `corepack enable --install-directory <dir> pnpm`.
    script(join(bin, 'corepack'), '[ "$1 $2 $4" = "enable --install-directory pnpm" ] || exit 1\nprintf \'#!/bin/sh\\necho pinned\\n\' > "$3/pnpm" && chmod 755 "$3/pnpm"');
    const env: NodeJS.ProcessEnv = { PATH: [bin, process.env.PATH].join(delimiter) };
    const nested = () => execFileSync('/bin/sh', ['-c', 'pnpm'], { env, encoding: 'utf8' }).trim();
    assert.equal(nested(), 'standalone');
    useCorepackPnpm(config('corepack', 'pnpm', 'install'), workspace, env);
    assert.equal(nested(), 'pinned');
    assert.equal(execFileSync(join(bin, 'pnpm'), { encoding: 'utf8' }).trim(), 'standalone');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a release without pnpm repositories leaves PATH alone and needs no corepack', () => {
  const root = mkdtempSync(join(tmpdir(), 'corepack-path-'));
  try {
    const env: NodeJS.ProcessEnv = { PATH: '/nonexistent' };
    useCorepackPnpm(config('npx', '--yes', 'npm@11.21.0', 'ci'), join(root, 'work'), env);
    assert.equal(env.PATH, '/nonexistent');
    assert(!existsSync(join(root, 'work')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
