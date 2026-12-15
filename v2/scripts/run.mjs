import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { installed, root } from './environment.mjs';
import { settings as config, CHAT, RECIPE, accepted, done, id, limit, select, usage } from './policy.mjs';
import { startModelGateway } from './model-gateway.mjs';
import { sanitize } from './privacy.mjs';
import { taskSet, publicSuiteProvenance, topStoryProvenance, withTaskPromptOverrides } from './tasks.mjs';
import { prepareNotesTask } from '../harness/public-sites/notes.mjs';
import { DRAFT_SECONDS } from '../harness/recued/recipe-phase.mjs';
import { gradeRecipePhase, recipeOutcome } from './recipe-grade.mjs';
import { grade, pageOracle } from './grade.mjs';
import { reasoningProof, REASONING_POLICY } from './qualification.mjs';
import { startLiveSite } from '../harness/live-site/site.mjs';
import { stopProcessGroup, stopProcessesNaming } from '../harness/recued/lib/process-group.mjs';

const { values } = parseArgs({ options: {
  resume: { type: 'string' }, arms: { type: 'string' }, tasks: { type: 'string' }, out: { type: 'string' },
  'dry-run': { type: 'boolean' }, smoke: { type: 'boolean' }, help: { type: 'boolean' },
} });
if (values.help) {
  console.log('npm run bench -- [--out DIR] [--resume records.json] [--arms ' + config.arms.join(',') + '] [--tasks A,B] [--smoke] [--dry-run]');
  process.exit(0);
}
const arms = values.arms?.split(',') ?? config.arms;
if (arms.includes(RECIPE) && !arms.includes(CHAT)) arms.unshift(CHAT);
const tasks = values.smoke ? ['SMOKE'] : values.tasks?.split(',') ?? config.tasks;
for (const [list, allowed] of [[arms,config.arms],[tasks,values.smoke ? ['SMOKE'] : config.tasks]]) {
  assert(list.length && list.length === new Set(list).size && list.every(x => allowed.includes(x)), 'Unknown or duplicate selection');
}
const started = new Date().toISOString();
const directory = resolve(values.out ?? join(root,'.bench/results',started.replaceAll(':','-')));
if (values['dry-run']) {
  console.log(JSON.stringify({ arms, tasks, cells: arms.length * tasks.length, maxAttempts: values.smoke ? 1 : limit }, null, 2));
  process.exit(0);
}
const apiKey = process.env[config.apiKeyEnvironment], baseUrl = process.env[config.baseUrlEnvironment];
assert(apiKey && baseUrl, 'Set BENCH_API_KEY and BENCH_BASE_URL.');
const endpoint = new URL(baseUrl);
assert((endpoint.protocol === 'https:' || ['127.0.0.1','localhost'].includes(endpoint.hostname)) && !endpoint.username && !endpoint.password && !endpoint.search);
const { installation, versions } = installed(arms);
const runs = join(root,'.bench/runs');
mkdirSync(runs, { recursive: true, mode: 0o700 });
mkdirSync(directory, { recursive: true, mode: 0o700 });
const output = join(directory,'records.json');
assert(!existsSync(output), 'Choose a fresh destination.');
const prior = values.resume ? JSON.parse(readFileSync(values.resume)) : null;
if (prior) {
  assert(!values.smoke && !prior.smoke && prior.schema === 3);
  assert.deepEqual(prior.settings, config);
  assert.deepEqual(prior.arms, arms);
  assert.deepEqual(prior.public_sites, publicSuiteProvenance());
  assert.deepEqual(prior.top_story, topStoryProvenance());
  for (const [key,value] of Object.entries(versions)) {
    if (key !== 'os') assert.equal(prior.versions[key],value,key);
  }
  select(prior.records, {complete:false});
  assert(prior.records.every(r => arms.includes(r.arm) && tasks.includes(r.task_id)));
}
const records = prior?.records ?? [];
const resumed = prior ? { versions:prior.versions, start:prior.start, end:prior.end, retained:records.length,
  source_sha256:prior.source_sha256 ?? createHash('sha256').update(readFileSync(values.resume)).digest('hex'),
  resumed:prior.resumed } : undefined;
const metadata = { schema: 3, start: started, resumed, smoke: Boolean(values.smoke), settings: config, arms, tasks, versions,
  public_sites: publicSuiteProvenance(), top_story: topStoryProvenance(), reasoning_policy: REASONING_POLICY, records };
function persist() {
  writeFileSync(output + '.tmp', JSON.stringify(metadata, null, 2) + '\n', { mode: 0o600 });
  renameSync(output + '.tmp', output);
}
const site = await startLiveSite();
const gateway = await startModelGateway({ config, apiKey, baseUrl });
const definitions = withTaskPromptOverrides(taskSet(site.origin), config.taskPromptOverrides);
let interrupted = false;
let active;
const stop = () => { interrupted = true; if (active?.pid) { try { process.kill(-active.pid, 'SIGTERM'); } catch {} } };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
function availableMiB() {
  if (process.platform === 'linux') {
    const kB = /MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1];
    return kB ? Number(kB) / 1024 : freemem() / 1024 ** 2;
  }
  if (process.platform === 'darwin') {
    const stat = spawnSync('vm_stat', [], { encoding: 'utf8' }).stdout ?? '';
    const pageSize = Number(/page size of (\d+)/.exec(stat)?.[1] ?? 16384);
    const pages = ['free', 'inactive', 'speculative', 'purgeable'].reduce((n, name) => n + Number(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(stat)?.[1] ?? 0), 0);
    if (pages) return pages * pageSize / 1024 ** 2;
  }
  return freemem() / 1024 ** 2;
}
async function memoryGate() {
  const started = Date.now();
  while (availableMiB() < config.minFreeMemoryMiB) {
    if (Date.now() - started >= config.memoryWaitSeconds * 1000) throw new Error('Memory gate: insufficient available memory.');
    console.log('Waiting for available memory before starting the next isolated task.');
    await sleep(10_000);
  }
}

// C and D revisit the same Wikipedia page. Space visits across local batches,
// including replays, outside the answer clocks.
async function pace(task) {
  if (!['C','D'].includes(task.id)) return;
  const last = join(runs, 'last-article');
  const lock = last + '.lock';
  while (!interrupted) {
    try { mkdirSync(lock); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await sleep(500);
      continue;
    }
    let delay;
    try {
      delay = (existsSync(last) ? Number(readFileSync(last)) : 0) + 180_000 - Date.now();
      if (delay <= 0) { writeFileSync(last, String(Date.now())); return; }
    } finally { rmSync(lock, { recursive: true }); }
    await sleep(Math.min(1_000, delay));
  }
}

function start(arm, work, request) {
  const input = join(work, 'request.json'), output = join(work, 'result.json');
  writeFileSync(input, JSON.stringify(request), { mode: 0o600 });
  const environment = Object.fromEntries(['PATH','LANG','USER','LOGNAME','SSL_CERT_FILE','SSL_CERT_DIR','HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','NO_PROXY']
    .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  for (const name of ['home','tmp']) mkdirSync(join(work,name), { mode: 0o700 });
  Object.assign(environment, { BENCH_GATEWAY_KEY: gateway.credential, ANONYMIZED_TELEMETRY: 'false',
    BH_RUNTIME_DIR: work, HOME: join(work,'home'), TMPDIR: join(work,'tmp'), BROWSER_USE_CLOUD_SYNC: 'false', PLAYWRIGHT_BROWSERS_PATH: installation.browsersPath });
  const command = arm === 'browser-use' ? [installation.python, '-I', join(root,'harness/browser-use/measure.py')]
    : [process.execPath, join(root,'scripts/worker.mjs')];
  const child = active = spawn(command[0], [...command.slice(1),input,output], {
    cwd: work, env: environment, detached: true, stdio: ['ignore','pipe','pipe'],
  });
  let closed = false, tail = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { tail = (tail + b).slice(-2000); });
  child.on('error', error => { tail = error.message; closed = true; });
  child.on('close', () => { closed = true; });
  return async (n, command) => {
    if (command) writeFileSync(join(work,'decision-' + n),command,{flag:'wx'});
    const ready = join(work,'ready-' + n);
    const deadline = Date.now() + (config.maxSeconds + (n ? DRAFT_SECONDS : 0) + 300) * 1000;
    while (!closed && Date.now() < deadline && !interrupted && !existsSync(ready)) await sleep(100);
    if (existsSync(ready)) return JSON.parse(readFileSync(ready));
    if (!n && closed && existsSync(output)) return JSON.parse(readFileSync(output));
    return { answer: '', seconds: null, rounds: null, error: closed ? 'worker exited without a result' : 'worker time limit',
      timed_out: !closed, evidence: { diagnostics: tail } };
  };
}

const more = r => !values.smoke && !interrupted && !done(r);
function row(arm, task, attempt) {
  const r = { arm, task_id: task.id, task: task.ask, run: 1, attempt, started_at: new Date().toISOString() };
  if (attempt > 1) r.retry_of = id({ ...r, attempt: attempt - 1 });
  console.log(r.started_at.slice(11,19), id(r), 'starting');
  return r;
}
async function attempt(arm, task, number) {
  await memoryGate();
  await pace(task);
  if (interrupted) return;
  const work = mkdtempSync('/private/tmp/rbv2-');
  const convert = arm === CHAT && arms.includes(RECIPE);
  let prepared, cleanupPending, source, replay, receive;
  const secrets = [apiKey, gateway.credential];
  const reset = () => { site.reset(); gateway.reset(); };
  const keep = record => {
    const safe = sanitize(record, { secrets: [...secrets, ...secrets.map(x => encodeURIComponent(x))],
      paths: [root,work], origins: [site.origin,gateway.baseUrl] });
    records.push(safe);
    persist();
    console.log(id(safe), accepted(safe) ? 'correct' : 'miss', safe.seconds, 's', safe.usage.calls, 'calls',
      safe.missing?.join(' | ').slice(0,220));
    return safe;
  };
  try {
    reset();
    const entry = row(arm,task,number);
    let result;
    try {
      if (task.prepare) {
        prepared = await prepareNotesTask(task);
        secrets.push(...prepared.secrets);
      }
      const { id, ask, attach, packs, suite, prepare } = prepared?.task ?? task;
      receive = start(arm,work,{ arm, task: { id, ask, attach, packs, suite, prepare }, config, root, work, installation,
        ...(convert ? { deferredRecipe: { parentPid: process.pid } } : {}),
        ...(prepared && arm === CHAT ? { ownerCredentials: { origin: 'https://practice.expandtesting.com', password: prepared.secrets[1] },
          notesAccount: { token: prepared.secrets[2], ...prepared.account } } : {}),
        nodeExecutable: process.execPath, gateway: { baseUrl: gateway.baseUrl } });
      result = await receive(0);
    } catch (error) {
      if (error.cleanupCredentials) {
        cleanupPending = error.cleanupCredentials;
        secrets.push(...Object.values(cleanupPending));
      }
      result = { answer: '', seconds: null, rounds: null, error: error.message };
    }
    const calls = gateway.calls();
    const reasoning = reasoningProof(calls,config.thinking);
    if (result.rounds == null && calls.length && !result.error) result.rounds = calls.length;
    if (result.seconds > config.maxSeconds) result.timed_out = true;
    const oracle = task.id === 'P' && prepared ? await prepared.check() : await pageOracle(task,installation,result);
    const verdict = grade(task,result,oracle,site.events());
    if (!reasoning.accepted) verdict.missing.push('model request verification failed');
    source = keep({ ...entry, ...result, ...verdict, qualified: reasoning.accepted, reasoning, model_calls: calls,
      usage: usage(calls), live_events: site.events(), oracle, ...(prepared && { task_preparation: prepared.preparation }) });
    if (!calls.some(c => c.status != null) && calls.some(c => c.error)) {
      throw new Error('No model response. Stopping this batch before consuming further attempts.');
    }
    if (!convert || more(source) || interrupted) return source;
    // Only the selected live execution is eligible. No extra chat is bought to
    // repair a failed conversion. A failed replay reuses the saved recipe.
    for (let n = 1; n <= limit && !interrupted; n++) {
      if (source.chat_execution_sha256) await pace(task);
      if (interrupted) break;
      reset();
      const next = row(RECIPE,task,n);
      const reply = source.chat_execution_sha256 ? await receive(n,'replay') : { error: 'No source execution available' };
      const phase = reply.recipe_phase;
      const calls = gateway.calls();
      const run = phase?.run;
      const runCalls = run ? calls.filter(c => Date.parse(c.started_at) >= run.started_at) : [];
      const eventsBetween = run => site.timedEvents().filter(r => r.timestamp >= run.started_at && r.timestamp <= run.ended_at + 2000).map(r => r.event);
      let verdict = {};
      if (phase && phase.source_chat_execution_sha256 === source.chat_execution_sha256) {
        try { verdict = await gradeRecipePhase(task,phase,{installation,eventsBetween}); }
        catch (e) { verdict = { error: e.message }; }
      } else verdict.error = reply.error ?? 'Unmatched source execution';
      const status = recipeOutcome(phase,verdict);
      const missing = [...(verdict.run?.missing ?? []), ...(verdict.run?.imprecise ?? [])];
      if (status !== 'right' && !missing.length) missing.push(verdict.error ?? status);
      const seconds = run ? (run.ended_at - run.started_at) / 1000 : null;
      if (run?.timed_out || seconds > config.maxSeconds) missing.push('time limit');
      if (phase?.save?.ok && phase.save.submitted_recipe_sha256 !== phase.draft.recipe_sha256) missing.push('draft changed');
      const qualified = !calls.length || reasoningProof(calls,config.thinking).accepted;
      if (!qualified) missing.push('model request verification failed');
      replay = keep({ ...next, source_chat: id(source), source_chat_execution_sha256: source.chat_execution_sha256,
        recipe_phase: phase, recipe_verdict: verdict, recipe_outcome: status, live_events: run ? eventsBetween(run) : [],
        right: status === 'right' && phase?.save?.ok === true && run?.success === true && !missing.length, missing, qualified,
        seconds, rounds: runCalls.length, usage: usage(calls), replay_usage: usage(runCalls), model_calls: calls });
      if (!more(replay) || !source.chat_execution_sha256) break;
    }
    return source;
  } finally {
    if (active?.pid) stopProcessGroup(active.pid, { graceMs: 3000 });
    active = undefined;
    stopProcessesNaming(work);
    if (prepared) {
      try {
        const receipt = await prepared.cleanup();
        if (source) source.task_cleanup = receipt;
        if (replay) replay.task_cleanup = receipt;
        persist();
      } catch { cleanupPending = { email: prepared.secrets[0], password: prepared.secrets[1] }; }
    }
    if (cleanupPending) {
      writeFileSync(join(directory,'notes-cleanup-pending.json'), JSON.stringify(cleanupPending), { mode: 0o600, flag:'wx' });
      throw new Error('Disposable account cleanup pending in ' + directory);
    }
    rmSync(work, { recursive: true, force: true });
  }
}
try {
  persist();
  for (const arm of arms.filter(a => a !== RECIPE)) for (const name of tasks) {
    if (interrupted) break;
    const task = definitions.find(t => t.id === name);
    const previous = records.filter(r => r.arm === arm && r.task_id === name).at(-1);
    if (previous && done(previous)) {
      if (arm === CHAT && arms.includes(RECIPE)) {
        const replay = records.filter(r => r.arm === RECIPE && r.task_id === name).at(-1);
        assert(replay && done(replay), 'An incomplete replay needs its original live Chat worker.');
      }
      continue;
    }
    let n = previous?.attempt ?? 0, record;
    do { record = await attempt(arm,task,++n); } while (record && more(record));
  }
} finally {
  await gateway.close(); await site.close();
  metadata.end = new Date().toISOString();
  metadata.interrupted = interrupted;
  persist();
}
if (interrupted) process.exitCode = 130;
