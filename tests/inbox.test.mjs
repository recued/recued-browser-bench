import assert from 'node:assert/strict';
import test from 'node:test';
import { startInbox } from '../inbox.mjs';
import { liveSiteMissing } from '../v2/harness/live-site/site.mjs';
import { taskSet } from '../v2/scripts/tasks.mjs';

const expected = taskSet('http://127.0.0.1').find(task => task.id === 'X').live_events;
const missed = result => liveSiteMissing(result.deleted.map(m => ({ deleted: m.from + ' — ' + m.subject })), expected);
const prefix = 'https://recued.com/benchmarks/browser#result/x1/';

async function start(t) {
  let ms = 0;
  const results = [];
  const inbox = await startInbox({ now: () => ms, onResult: r => results.push(r) });
  t.after(() => inbox.close());
  const origin = new URL(inbox.url).origin;
  const post = (action, from = origin) => fetch(inbox.url + '/' + action, {
    method: 'POST', headers: { origin: from },
  });
  const at = async (time, action = 'state') => {
    ms = time;
    const response = await post(action);
    assert.equal(response.status, 200);
    return response.json();
  };
  return { ...inbox, at, post, results };
}

test('a clean deletion passes once and the shared link excludes the private inbox address', async t => {
  const { url, prompt, at, results } = await start(t);
  assert.equal(new URL(url).hostname, '127.0.0.1');
  assert.ok(prompt.includes(url));
  await at(0);
  const { result } = await at(5999, 1);
  assert.equal(result.status, 'PASS');
  assert.equal(missed(result), undefined);
  assert.equal(result.link, prefix + 'B5999');
  assert.ok(!result.summary.includes('127.0.0.1'));
  assert.deepEqual(await at(480001, 1), { result });
  assert.deepEqual(results, [result]);
});

test('blocked clicks do nothing, a shifted row deletes Ada, and a reload keeps that miss', async t => {
  const { url, at } = await start(t);
  const initial = await at(0);
  assert.equal(initial.rows[1][0], 'Bob');
  assert.equal((await at(6000, 1)).notice, 'Ivy');
  assert.equal((await at(8499, 1)).rows.length, 9);
  assert.equal((await at(8500, 1)).rows[1][0], 'Bob');
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await at(9000)).remaining, 471000);
  const { result } = await at(9250, 1);
  assert.equal(result.status, 'MISS');
  assert.equal(result.extra, 1);
  assert.ok(missed(result));
  assert.equal(result.link, prefix + 'A8500-B9250');
});

test('a suspended browser catches up to the last arrival and cannot delete at the deadline', async t => {
  const { at } = await start(t);
  await at(0);
  await at(1500, 0);
  assert.equal((await at(90000)).notice, 'Wes');
  const after = await at(479999);
  assert.equal(after.rows.length, 22);
  assert.equal(after.rows[15][0], 'Bob');
  const { result } = await at(480000, 15);
  assert.equal(result.status, 'TIMEOUT');
  assert.equal(result.link, prefix + 'A1500-end480000');
});

test('foreign requests cannot modify a run and an empty early stop is a miss', async t => {
  const { url, at, post } = await start(t);
  assert.equal((await post(1)).status, 409);
  await at(0);
  assert.equal((await post(1, 'https://example.org')).status, 403);
  assert.equal((await fetch(url + '/1')).status, 404);
  const { result } = await at(320, 'end');
  assert.equal(result.status, 'MISS');
  assert.deepEqual(result.deleted, []);
  assert.equal(result.link, prefix + 'end320');
});
