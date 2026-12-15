import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT, RECIPE, accepted, done, id, select, usage } from '../scripts/policy.mjs';

const row = (attempt, right, arm = 'stagehand') => ({ arm, task_id: 'A', run: 1, attempt, qualified: true, right,
  ...(attempt > 1 && { retry_of: arm + '/A/' + (attempt - 1) }) });
const partial = records => select(records, { complete: false });

test('a correct answer closes only its own task and arm immediately', () => {
  const pass = row(1,true), other = row(1,false,'hermes'), retry = row(2,true,'hermes');
  assert.deepEqual(partial([pass,other,retry]),[pass,retry]);
  assert.throws(() => partial([pass,row(2,true)]));
  assert.throws(() => partial([other,{ ...retry, retry_of: id(pass) }]));
  assert.throws(() => select([pass,other,retry]), /Incomplete/);
});
test('the third retry can win and there is no fifth attempt', () => {
  const misses = [1,2,3].map(n => row(n,false));
  assert.equal(done(misses[2]), false);
  const last = row(4,true);
  assert.deepEqual(partial([...misses,last]), [last]);
  last.right = false;
  assert.equal(done(last),true);
  assert.equal(accepted(partial([...misses,last])[0]), false);
  assert.throws(() => partial([...misses,last,row(5,true)]));
  assert.throws(() => partial([misses[0],misses[2]]));
});
test('a result with an unverified model request cannot win', () => {
  const invalid = { ...row(1,true), qualified: false };
  const retry = row(2,true);
  assert.deepEqual(partial([invalid,retry]), [retry]);
});
test('recipe provenance binds the selected chat, saved draft and precise execution', () => {
  const chat = { ...row(2,true,CHAT), chat_execution_sha256: 'source' };
  const attempt = n => ({ ...row(n,n===2,RECIPE), source_chat: id(chat), source_chat_execution_sha256: 'source',
    recipe_phase: { draft: { recipe_sha256:'hash' }, save: { ok:true, submitted_recipe_sha256:'hash' },run:{ success:true } },
    recipe_verdict: { run: { right:n===2, precise:true } } });
  const retry = attempt(2), records = [row(1,false,CHAT),chat,attempt(1),retry];
  assert.deepEqual(partial(records),[chat,retry]);
  retry.source_chat_execution_sha256 = 'different';
  assert.throws(() => partial(records));
  retry.source_chat_execution_sha256 = 'source';
  retry.recipe_verdict.run.precise = false;
  assert.throws(() => partial(records));
  retry.recipe_verdict.run.precise = true;
  retry.recipe_phase.draft.recipe_sha256 = retry.recipe_phase.save.submitted_recipe_sha256 = 'replacement';
  assert.throws(() => partial(records), /Changed recipe/);
});
test('all provider attempts count, including cached input once and incomplete responses', () => {
  const call = { usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 42 }, completion_tokens: 9 } };
  assert.deepEqual(usage([call,call]), { calls: 2, input: 200, output: 18, total: 218 });
  assert.deepEqual(usage([]), { calls: 0, input: 0, output: 0, total: 0 });
  assert.equal(usage([call,{error:'timeout'}]).total,null);
});
