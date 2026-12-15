import test from 'node:test';
import assert from 'node:assert/strict';
import { project, summarize, offlineTotals, machineAt } from '../scripts/metrics.mjs';
import { CHAT, RECIPE, usage } from '../scripts/policy.mjs';

function result(arm,task_id,tokens,right,seconds,attempt=1) {
  const calls=[{started_at:new Date(0).toISOString(),usage:{prompt_tokens:tokens,completion_tokens:1}}];
  return { arm, task_id, run:1, seconds, attempt, right, qualified:true, model_calls:calls, usage:usage(calls),
    ...(attempt>1 && {retry_of:arm+'/'+task_id+'/'+(attempt-1)}) };
}
test('paired medians exclude one-sided failures and all costs include failed attempts',()=>{
  const rows=[result(CHAT,'A',49,true,4),result('hermes','A',400,false,20),result('hermes','A',99,true,8,2),result('hermes','B',600,false,100)];
  const {paired,arms}=summarize(rows,{complete:false});
  assert.equal(paired.hermes.tokens.median_percent,-50);
  assert.equal(paired.hermes.seconds.pairs,1);
  assert.equal(arms.hermes.recovered,1);
  assert.equal(arms.hermes.first,0);
  assert.equal(arms.hermes.all.known_tokens,1102);
  assert.equal(arms.hermes.all.measured_seconds,128);
  assert.equal(arms.hermes.successful.median_seconds,8);
});
test('conversion tokens remain charged when a replay makes no model calls',()=>{
  const source={...result(CHAT,'A',150,true,20),chat_execution_sha256:'original'};
  const recipe={...result(RECIPE,'A',25,true,2),source_chat:CHAT+'/A/1',source_chat_execution_sha256:'original',
    recipe_phase:{draft:{recipe_sha256:'hash',seconds:4},save:{ok:true,submitted_recipe_sha256:'hash'},run:{started_at:100,success:true}},
    recipe_verdict:{run:{right:true,precise:true}},replay_usage:usage([])};
  const stats=summarize([source,recipe],{complete:false}).arms[RECIPE];
  assert.equal(stats.successful.median_tokens,0);
  assert.equal(stats.conversion.known_tokens,26);
  assert.equal(stats.all.known_tokens,26);
  assert.equal(stats.execution.zero_call_passes,1);
});
test('the shareable record omits raw model traces, workspace paths and tool arguments',()=>{
  const r=result('hermes','L',10,false,5);
  r.evidence={diagnostics:'private',files:[{name:'private',size_bytes:1},{name:'python-3.13.0-embed-amd64.zip',path:'private',size_bytes:12499601}]};
  r.actions=[{tool:'browser',args:'private'}];
  r.model_calls[0].messages=['private'];
  const record=project(r);
  assert.equal(record.evidence.files[0].size_bytes,12499601);
  assert.equal(JSON.stringify(record).includes('private'),false);
});
test('a returned model response cannot be counted as an offline request',()=>{
  const batch={excluded:[{seconds:5,calls:[{status:null,usage:null}]}]};
  assert.equal(offlineTotals([batch]).missing_usage,1);
  batch.excluded[0].calls[0].status=200;
  assert.throws(()=>offlineTotals([batch]));
});

test('a second resume preserves the OS of earlier attempts',()=>{
  const batch = {versions:{os:'third'}, resumed:{retained:5,versions:{os:'second'},
    resumed:{retained:3,versions:{os:'first'}}}};
  assert.deepEqual([2,3,4,5].map(i=>machineAt(batch,i).os), ['first','second','second','third']);
});

test('an interrupted worker keeps native costs separate from verified gateway usage',()=>{
  const interrupted={...result('stagehand','A',0,false,3),qualified:false,model_calls:[],usage:usage([]),
    interruption:{native_rounds:2,native_tokens:{input:100,cached:75,output:12}}};
  const stats=summarize([interrupted,result('stagehand','A',49,true,2,2)],{complete:false});
  assert.equal(stats.arms.stagehand.all.measured_seconds,5);
  assert.equal(stats.native_only.reported_tokens,112);
  assert.equal(stats.all.known_tokens,50);
  assert.equal(stats.arms.stagehand.recovered,1);
});
