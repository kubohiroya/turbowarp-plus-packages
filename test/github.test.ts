import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { graphql } from '../scripts/lib/github.ts';

function stub(t: TestContext, bodies: [number, string][]) {
  process.env.GITHUB_TOKEN ||= 'test';
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => { callback(); return 0; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const [status, body] = bodies[Math.min(calls++, bodies.length - 1)]!;
    return new Response(body, { status });
  });
  return () => calls;
}

test('asks again when GitHub answers a query with an empty or cut-off body', async t => {
  const calls = stub(t, [[200, ''], [200, '{"data":{"r0"'], [200, '{"data":{"r0":null},"errors":[{"message":"missing"}]}']]);
  assert.deepEqual(await graphql('query'), { data: { r0: null }, errors: [{ message: 'missing' }] });
  assert.equal(calls(), 3);
});

test('stops after the retry limit and does not repeat a rejected query', async t => {
  const calls = stub(t, [[200, '']]);
  await assert.rejects(graphql('query', {}, { retries: 2 }), /invalid JSON 3 times \(0 characters\)/);
  assert.equal(calls(), 3);
  t.mock.reset();
  const rejected = stub(t, [[400, 'bad query']]);
  await assert.rejects(graphql('query'), /GraphQL 400: bad query/);
  assert.equal(rejected(), 1);
});
