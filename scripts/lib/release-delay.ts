import {setTimeout as sleep} from 'node:timers/promises';

export interface BuildDelay {
  delayMs: number;
  maxDelayMs?: number;
}

export interface Waiting extends BuildDelay {
  startedAt: number;
  until: number;
}

function duration(value: string, option: string) {
  const parts = /^(\d+)(ms|s|m|h)?$/.exec(value);
  const ms = parts && Number(parts[1]) * ({ms: 1, s: 1000, m: 60000, h: 3600000}[parts[2] ?? 's']!);
  if (ms === null || !Number.isSafeInteger(ms) || ms > 2147483647) {
    throw new Error(option + ' は0以上の整数で指定してください（ms・s・m・h、単位省略時は秒、最大2147483647ms）。');
  }
  return ms;
}

export function parseBuildDelay(delay = '0', maximum?: string): BuildDelay {
  const delayMs = duration(delay, '--delay');
  if (maximum === undefined) return {delayMs};
  const maxDelayMs = duration(maximum, '--max-delay');
  if (maxDelayMs < delayMs) throw new Error('--max-delay は --delay 以上にしてください。');
  return {delayMs, maxDelayMs};
}

export function deadline({delayMs, maxDelayMs}: BuildDelay, startedAt: number, now: number): number {
  return Math.min(now + delayMs, maxDelayMs === undefined ? Infinity : startedAt + maxDelayMs);
}

// Install signal handlers only during the idle window. Cancellation unwinds the admission
// registration through the normal finally block without touching a build or publication.
export async function sleepBeforeBuild(ms: number) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try { await sleep(ms, undefined, {signal: controller.signal}); }
  finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
  }
}
