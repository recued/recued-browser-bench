import test from 'node:test';
import assert from 'node:assert/strict';
import { runRecipePhase } from '../harness/recued/recipe-phase.mjs';
import { gradeRecipeRun } from '../scripts/recipe-grade.mjs';

test('a failed cold run retries the same saved recipe after clearing site state', async () => {
  const ops = [], cleared = [];
  const client = { async call(op, body) {
    if (op === 'notification.pending_asks') return {};
    ops.push(op);
    if (op === 'chat.execution.request_recipe') return {ok:true, draft_id:'draft'};
    if (op === 'kitchen.draft.get') return {source:JSON.stringify({recipe_id:'generated',steps:[]})};
    if (op === 'recipe.save') return {saved:true,recipe_id:'saved'};
    assert.equal(op,'execute');
    assert.equal(body.recipe_id,'saved');
    return {success:ops.filter(x=>x==='execute').length === 2};
  }};
  const context = { pages:()=>[], newPage:async()=>({bringToFront:async()=>{}}),
    clearCookies:async()=>cleared.push('cookies'),
    newCDPSession:async()=>({send:async method=>cleared.push(method),detach:async()=>{}}) };
  const options = { client, context, task:{id:'A'}, config:{maxSeconds:1}, tryRecipe:false,
    priorOrigins:['https://example.org'], wait:async()=>{} };
  const first = await runRecipePhase(options);
  assert.equal(first.run.success,false);
  const retry = await runRecipePhase({...options,savedPhase:first});
  assert.equal(retry.run.success,true);
  assert.deepEqual(ops,['chat.execution.request_recipe','kitchen.draft.get','recipe.save','execute','execute']);
  assert.deepEqual(cleared,['cookies','Network.clearBrowserCache','Storage.clearDataForOrigin',
    'cookies','Network.clearBrowserCache','Storage.clearDataForOrigin']);
});
test('recipe output alone cannot stand in for the browser action',async()=>{
  const task = {id:'X', live_events:[{deleted:'Bob'}], expect:[{pattern:'Bob'}]};
  const run = {success:true,started_at:1000,ended_at:2000,output:{name:'Bob'}};
  assert.equal((await gradeRecipeRun(task,run,{liveEvents:[]})).right,false);
  assert.equal((await gradeRecipeRun(task,run,{liveEvents:[{deleted:'Bob'}]})).right,true);
});
