import {parse} from 'yaml';

/** What a person choosing an extension needs, apart from its entry in the catalog. */
export const AIDS = ['guide', 'sample', 'index'] as const;
export type Aid = typeof AIDS[number];
export type Gaps = Map<string, Aid[]>;

export interface GuidedExtension {
  id: string;
  docsURL?: string;
  repository: string;
}

/** The last path segment of a repository URL. */
export const repositoryName = (url: string): string => {
  const name = /^https:\/\/github\.com\/kubohiroya\/([\w.-]+?)\/?$/.exec(url)?.[1];
  if (!name) throw new Error(`Unexpected repository URL: ${url}`);
  return name;
};

/** The extensions listed in one language of the editor guide's feature index. */
export function indexedIds(html: string): Set<string> {
  const ids = new Set([...html.matchAll(/<tr id="extension-([\w-]+)">/g)].map(match => match[1]));
  if (ids.size === 0) throw new Error('No extensions found in the feature index');
  return ids;
}

/** Whether a repository's samples/manifest.json names at least one sample. */
export function hasSample(manifest: unknown): boolean {
  const samples = (manifest as {samples?: unknown} | null)?.samples;
  return Array.isArray(samples) && samples.length > 0;
}

/** An extension counts as indexed only when every language lists it. */
export function findGaps(extensions: GuidedExtension[], sampled: Set<string>, indexes: Set<string>[]): Gaps {
  const gaps: Gaps = new Map();
  for (const {id, docsURL} of extensions) {
    const missing = AIDS.filter(aid => aid === 'guide' ? !docsURL :
      aid === 'sample' ? !sampled.has(id) : !indexes.every(ids => ids.has(id)));
    if (missing.length) gaps.set(id, missing);
  }
  return gaps;
}

export function parseKnownGaps(source: string): Gaps {
  const gaps: Gaps = new Map();
  for (const [id, value] of Object.entries(parse(source) ?? {}) as [string, {missing?: unknown; reason?: unknown}][]) {
    const missing = value?.missing;
    if (!Array.isArray(missing) || !missing.length || new Set(missing).size !== missing.length ||
      !missing.every(aid => AIDS.includes(aid))) throw new Error(`${id}: missing must list ${AIDS.join(', ')}`);
    if (typeof value.reason !== 'string' || !value.reason.trim()) throw new Error(`${id}: a reason is required`);
    gaps.set(id, missing);
  }
  return gaps;
}

/** Gaps nobody has recorded, and recorded ones that no longer exist. */
export function compareGaps(found: Gaps, known: Gaps): {added: [string, Aid][]; resolved: [string, Aid][]} {
  const without = (from: Gaps, other: Gaps) => [...from].flatMap(([id, aids]) =>
    aids.filter(aid => !other.get(id)?.includes(aid)).map((aid): [string, Aid] => [id, aid]));
  return {added: without(found, known), resolved: without(known, found)};
}
