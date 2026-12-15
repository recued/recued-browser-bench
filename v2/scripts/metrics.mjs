import assert from 'node:assert/strict';
import { CHAT, RECIPE, settings, select, usage, accepted, id, key } from './policy.mjs';
import { grade } from './grade.mjs';
import { taskSet, withTaskPromptOverrides } from './tasks.mjs';
import { reasoningProof } from './qualification.mjs';

export const labels = {
  [CHAT]: 'Recued + Bridge', [RECIPE]: 'Converted recipe', 'browser-use': 'browser-use standalone',
  stagehand: 'Stagehand + Qwen loop', 'openclaw-browser': 'OpenClaw + built-in browser', hermes: 'Hermes Agent',
};
export const titles = {
  A:'Compare three languages', B:'Read the first Hacker News story', C:'Find a portrait caption',
  D:'Find the last related article', E:'Summarize a biography section', F:'Submit a pizza form',
  G:'Count quotes across pages', H:'Wait for a delayed quote', I:'Find the cheapest travel book',
  J:'Upload an attachment', K:'Read a linked PDF', L:'Download a file and report its size',
  M:'Collect every page of a table', N:'Start a job and wait', O:'Preserve and sort table rows',
  P:'Edit and reopen a note', Q:'Submit changed form choices once', R:'Count five groups of HTTP codes',
  X:'Delete the right invoice email', Y:'Open a rotating offer',
};
const definitions = withTaskPromptOverrides(taskSet('[live-site]'), settings.taskPromptOverrides);
export const questions = Object.fromEntries(settings.tasks.map(id => [id, definitions.find(t => t.id === id).ask]));
const median = numbers => {
  if (!numbers.length || !numbers.every(Number.isFinite)) return null;
  const sorted = [...numbers].sort((a,b) => a-b);
  const mid = Math.floor(sorted.length/2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
};
const sum = values => values.reduce((a,b) => a+b,0);
const perAnswer = r => r.arm === RECIPE ? r.replay_usage : r.usage;
const replayCalls = r => r.recipe_phase?.run ? r.model_calls.filter(c => Date.parse(c.started_at) >= r.recipe_phase.run.started_at) : [];
const counters = calls => {
  const totals = usage(calls);
  const observed = calls.filter(c => Number.isSafeInteger(c.usage?.prompt_tokens) && Number.isSafeInteger(c.usage?.completion_tokens));
  return { ...totals, known_tokens: usage(observed).total, missing_usage: calls.length - observed.length };
};

// The first checkpoint containing this attempt identifies the OS even
// when a batch was resumed several times on different versions of macOS.
export function machineAt(batch, position) {
  let source = batch;
  while (source.resumed && position < source.resumed.retained) source = source.resumed;
  return source.versions;
}

// This projection keeps the facts needed to check ordinary answers, costs,
// saved recipe identities and verdicts. Private profiles, prompts, raw tool
// arguments, model diagnostics and full browser dumps stay local.
export function project(r) {
  const pick = (obj, keys) => obj && Object.fromEntries(keys.filter(k => Object.hasOwn(obj,k)).map(k => [k,obj[k]]));
  const record = pick(r,['arm','interruption','task_id','run','attempt','retry_of','started_at','right','qualified','seconds','rounds','usage',
    'replay_usage','missing','timed_out','error','live_events','task_cleanup','public_site_verdict','chat_execution_sha256',
    'source_chat','source_chat_execution_sha256','recipe_outcome','recipe_verdict']);
  record.model_calls = r.model_calls.map(c => pick(c,['started_at','seconds','status','usage','reasoning_tokens','reasoning_content_present',
    'requested_enable_thinking','error','error_code','failure_kind']));
  if (r.arm !== RECIPE) {
    record.oracle = r.oracle;
    record.answer = r.answer;
    record.evidence = pick(r.evidence,['public_site','uploaded','saved_file','browser_downloads','native_completed','native_status']);
    if (r.task_id === 'L' && r.evidence?.files) {
      record.evidence.files = r.evidence.files.filter(f=>f.name === 'python-3.13.0-embed-amd64.zip')
        .map(f=>pick(f,['name','size_bytes']));
    }
    record.actions = r.actions?.map(a => pick(a,['tool','status','phase','error']));
  } else if (r.recipe_phase) {
    const phase = r.recipe_phase;
    record.recipe_phase = {
      ...pick(phase,['stage','started_at','ended_at','seconds','reused_saved_recipe','source_chat_execution_sha256']),
      draft: pick(phase.draft,['ok','seconds','source_sha256','recipe_sha256','reason','summary']),
      save: pick(phase.save,['ok','version','submitted_recipe_sha256']),
      run: pick(phase.run,['started_at','ended_at','success','timed_out','holds','secrets','approvals','public_site','top_story']),
    };
  }
  return JSON.parse(JSON.stringify(record));
}

export function verifyRecord(r) {
  const task = definitions.find(t => t.id === r.task_id);
  const reason = id(r);
  assert(task && Object.hasOwn(questions,r.task_id),reason);
  if (r.task) assert.equal(r.task,task.ask,reason);
  assert(Number.isFinite(Date.parse(r.started_at)),reason);
  assert.deepEqual(r.usage,usage(r.model_calls),reason);
  const proof = reasoningProof(r.model_calls,settings.thinking);
  assert.equal(r.qualified, (r.arm === RECIPE && !r.model_calls.length) || proof.accepted,reason);
  if (r.interruption) {
    const { native_rounds, native_tokens, worker_sha256 } = r.interruption;
    assert(!r.qualified && !r.right && !r.model_calls.length && !r.answer && r.error,reason);
    assert(native_rounds === r.rounds && Number.isSafeInteger(native_rounds) && native_rounds >= 0,reason);
    for (const k of ['input','output','cached']) assert(Number.isSafeInteger(native_tokens[k]) && native_tokens[k]>=0,reason);
    assert(/^[0-9a-f]{64}$/.test(worker_sha256),reason);
  }
  if (r.arm === RECIPE) {
    const phase = r.recipe_phase;
    if (phase) assert.equal(phase.source_chat_execution_sha256,r.source_chat_execution_sha256,reason);
    assert.deepEqual(r.replay_usage, usage(replayCalls(r)),reason);
    if (phase?.run) assert.equal(r.seconds, (phase.run.ended_at-phase.run.started_at)/1000,reason);
    if (r.right && ['M','N','O','P','Q','R'].includes(r.task_id)) assert(phase?.run?.public_site?.available,reason);
    if (r.right) assert(phase?.save?.ok && phase.run?.success && !phase.run.timed_out && r.recipe_verdict?.run?.precise
      && r.recipe_verdict.run.right && r.recipe_outcome === 'right' && r.missing.length === 0,reason);
  } else {
    const gradeAgain = grade(task,r,r.oracle,r.live_events);
    assert.equal(r.right,gradeAgain.right,reason);
    assert.deepEqual(r.missing,[...gradeAgain.missing,...(proof.accepted ? [] : ['model request verification failed'])],reason);
    if (r.task_id === 'P' && (r.model_calls.length || r.interruption)) assert.equal(r.task_cleanup?.deleted_account,true,'Check Notes cleanup for ' + reason);
  }
  if (accepted(r)) assert(Number.isFinite(r.seconds) && r.seconds >= 0 && r.seconds <= settings.maxSeconds && !r.missing.length,reason);
}

export function summarize(records, { complete = true } = {}) {
  const selected = select(records,{ complete });
  const arms = {};
  const paired = {};
  const chat = new Map(selected.filter(r => r.arm === CHAT && accepted(r)).map(r => [r.task_id,r]));
  for (const arm of settings.arms) {
    const rows = records.filter(r => r.arm === arm);
    const best = selected.filter(r => r.arm === arm);
    const passed = best.filter(accepted);
    const successes = passed.map(r => ({...r, metrics:perAnswer(r)}));
    const calls = rows.flatMap(r => r.model_calls);
    const first = passed.filter(r => r.attempt === 1).length;
    arms[arm] = {
      first, recovered: passed.length-first, correct: passed.length, tasks: best.length,
      attempts: rows.length, retries: rows.length-best.length, missed: best.filter(r => !accepted(r)).map(r => r.task_id),
      successful: { median_seconds: median(passed.map(r=>r.seconds)), median_tokens: median(successes.map(r=>r.metrics.total)),
        median_calls: median(successes.map(r=>r.metrics.calls)) },
      all: { ...counters(calls), measured_seconds: sum(rows.map(r=>r.seconds??0)), untimed: rows.filter(r=>r.seconds==null).length },
    };
    if (arm === RECIPE) {
      const conversions = rows.filter(r=>r.recipe_phase?.draft && !r.recipe_phase.reused_saved_recipe);
      const replays = rows.filter(r=>r.recipe_phase?.run);
      const runCalls = rows.flatMap(replayCalls);
      arms[arm].conversion = { attempts: conversions.length, saved: conversions.filter(r=>r.recipe_phase.save?.ok).length,
        draft_seconds: sum(conversions.map(r=>r.recipe_phase.draft.seconds)), ...counters(rows.flatMap(r =>
          r.model_calls.filter(c=> !r.recipe_phase?.run || Date.parse(c.started_at)<r.recipe_phase.run.started_at))) };
      arms[arm].execution = { runs: replays.length, zero_call_passes: passed.filter(r=>!r.replay_usage.calls).length,
        ...counters(runCalls) };
    }
    if (arm === CHAT || arm === RECIPE) continue;
    const pairs = passed.filter(r=>chat.has(r.task_id));
    const compare = get => {
      const values = pairs.map(r=>[get(chat.get(r.task_id)),get(r)]).filter(([a,b])=>Number.isFinite(a) && b>0);
      return { pairs:values.length, chat_lower:values.filter(([a,b])=>a<b).length, ties:values.filter(([a,b])=>a===b).length,
        median_percent: median(values.map(([a,b])=>100*(a-b)/b)) };
    };
    paired[arm] = { seconds:compare(r=>r.seconds), tokens:compare(r=>r.usage.total), calls:compare(r=>r.usage.calls) };
  }
  const unlogged = records.filter(r=>r.interruption);
  const native_only = {
    attempts: unlogged.map(id),
    native_rounds: sum(unlogged.map(r=>r.interruption.native_rounds)),
    reported_tokens: sum(unlogged.map(r=>r.interruption.native_tokens.input + r.interruption.native_tokens.output)),
  };
  return { arms, paired, native_only, selected:Object.fromEntries(selected.map(r=>[key(r),id(r)])),
    attempts:records.length, first: selected.filter(r=>accepted(r) && r.attempt===1).length,
    correct:selected.filter(accepted).length, total:selected.length, all:counters(records.flatMap(r=>r.model_calls)) };
}

export function offlineTotals(batches) {
  const rows=batches.flatMap(b=>b.excluded);
  const calls=rows.flatMap(r=>r.calls);
  for (const c of calls) assert(c.status===null && c.usage==null, 'Offline entry received a model response');
  return { entries:rows.length, requests:calls.length, known_tokens:0, missing_usage:calls.length,
    with_clock:rows.filter(r=>Number.isFinite(r.seconds)).length,
    measured_seconds:sum(rows.map(r=>r.seconds??0)), categories: Object.fromEntries(
      [...new Set(rows.map(r=>r.status))].map(s=>[s,rows.filter(r=>r.status===s).length])) };
}
