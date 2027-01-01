import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import type { ExecutionConfig } from './release-execution.ts';

/**
 * Put corepack's own `pnpm` first on PATH for a release run.
 *
 * Releases start each repository's commands with `corepack pnpm`, but the scripts inside call a bare `pnpm`.
 * A standalone pnpm found there does not switch versions under corepack; it stops with
 * ERR_PNPM_BAD_PM_VERSION unless it happens to be the pinned version. The shim lives in the run's workspace,
 * so the machine's own pnpm stays as it is.
 */
export function useCorepackPnpm(config: ExecutionConfig, workspace: string, env: NodeJS.ProcessEnv = process.env): void {
  const commands = Object.values(config.repositories)
    .flatMap(profile => [...(profile.install ?? []), ...(profile.prepare ?? []), ...(profile.verify ?? [])]);
  if (!commands.some(([command, tool]) => command === 'corepack' && tool === 'pnpm')) return;
  const directory = join(resolve(workspace), 'corepack-bin');
  mkdirSync(directory, { recursive: true });
  execFileSync('corepack', ['enable', '--install-directory', directory, 'pnpm'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  env.PATH = [directory, env.PATH].filter(Boolean).join(delimiter);
}
