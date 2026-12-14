import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import YAML from 'yaml';
import { loadSpecs, validate } from '../scripts/readme-figures.ts';

test('every README figure spec is complete in English and Japanese', async () => {
  const specs = await loadSpecs([]);
  assert.ok(specs.length > 0);
});

test('every catalog package except upstream forks has a README figure spec', async () => {
  const catalog = YAML.parse(await readFile(new URL('../catalog.yaml', import.meta.url), 'utf8'));
  const specs = new Set((await loadSpecs([])).map((spec) => spec.repo));
  const missing = catalog.categories
    .filter((category: { id: string }) => category.id !== 'forks')
    .flatMap((category: { packages: string[] }) => category.packages)
    .filter((repo: string) => !specs.has(repo));
  assert.deepEqual(missing, []);
});

test('an unquoted comma in a bilingual text is reported', () => {
  const problems = validate({
    repo: 'example', kind: 'concept',
    alt: { en: 'An example', ja: '例' },
    concept: { tagline: { en: 'a', ja: 'あ' }, core: [{ en: 'one', two: null, ja: 'いち' } as never] },
  });
  assert.deepEqual(problems, ['concept.core[0]: unexpected keys two (quote text containing commas)']);
});
