import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { labels, titles, questions, machineAt, project, verifyRecord, summarize, offlineTotals } from './metrics.mjs';
import { RECIPE, settings, accepted, id } from './policy.mjs';
import { publicSuiteProvenance, topStoryProvenance } from './tasks.mjs';
import { REASONING_POLICY } from './qualification.mjs';

const { values, positionals } = parseArgs({ allowPositionals:true, options:{
  out:{type:'string'}, verify:{type:'string'}, partial:{type:'boolean'}, outage:{type:'string'},
} });
const json = value => JSON.stringify(value,null,2)+'\n';
const read = file => JSON.parse(readFileSync(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const count = n => n == null ? '—' : n.toLocaleString('en-US',{maximumFractionDigits:0});
const seconds = n => n == null ? '—' : n.toFixed(1);
const pct = n => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const escapeCell = s => s.replaceAll('|','&#124;').replace(/[\r\n]+/g,' ').replaceAll('<','&lt;').slice(0,240);
const table = (columns, rows) => ['| '+columns.join(' | ')+' |','| '+columns.map((_,i)=>i?'---:':'---').join(' | ')+' |',
  ...rows.map(row=>'| '+row.join(' | ')+' |')].join('\n');
const allArms = settings.arms;
const live = allArms.filter(a=>a!==RECIPE);
const jsonTasks = new Set(['M','N','O','P','Q','R']);
const versions = { 'recued-bridge':['recued','26.12.14'], 'recued-recipe':['recued','26.12.14'],
  'browser-use':['browser_use','1.0.12'], stagehand:['stagehand','4.5.0'],
  'openclaw-browser':['openclaw','2026.12.12'], hermes:['hermes','1.0.4'] };

function verifyVersion(batch) {
  const v = batch.versions;
  for(const [key,value] of Object.entries({platform:'darwin-arm64', playwright:'1.61.1'})) assert.equal(v[key],value,key);
  if (batch.arms.includes('recued-bridge')) assert.equal(v.bridge,'0.0.17');
  for(const a of batch.arms) {
    const [key,wanted]=versions[a];
    assert.equal(v[key],wanted,key);
  }
}
function audit(data) {
  assert.deepEqual(data.settings,settings);
  assert.deepEqual(data.questions,questions);
  assert.equal(data.reasoning_policy,REASONING_POLICY);
  assert.deepEqual(data.public_sites,publicSuiteProvenance());
  assert.deepEqual(data.top_story,topStoryProvenance());
  const first=data.batches[0].versions;
  for (const b of data.batches) {
    verifyVersion(b);
    // A restart can change the host OS. The installed versions and machine
    // must still match for each earlier slice of the same batch.
    let size = data.records.filter(r=>data.batches[r.batch]===b).length;
    for (let prev=b.resumed;prev;prev=prev.resumed) {
      assert(Number.isSafeInteger(prev.retained) && prev.retained>=0 && prev.retained<=size);
      size = prev.retained;
      for (const k of Object.keys(b.versions)) if (k!=='os') assert.equal(prev.versions[k],b.versions[k],k);
    }
    for (const k of ['node','machine','memory','platform','chromium']) assert.equal(b.versions[k],first[k],k);
  }
  for (const r of data.records) {
    const batch = data.batches[r.batch];
    assert(batch.arms.includes(r.arm) && batch.tasks.includes(r.task_id));
    verifyRecord(r);
  }
  const stats=summarize(data.records,{complete:!values.partial});
  if (data.outage) {
    stats.outage=offlineTotals(data.outage);
    stats.physical_entries=stats.attempts+stats.outage.entries;
    stats.logged_requests=stats.all.calls+stats.outage.requests;
  }
  return stats;
}
function fromFiles() {
  const data = { schema:3, settings, questions, reasoning_policy:REASONING_POLICY, public_sites:publicSuiteProvenance(),
    top_story:topStoryProvenance(), batches:[], records:[] };
  for(const file of positionals) {
    const bytes = readFileSync(file);
    const b = JSON.parse(bytes);
    assert(!b.smoke && b.schema===3 && (values.partial || (b.end && !b.interrupted)),file);
    for (const k of ['settings','public_sites','top_story','reasoning_policy']) assert.deepEqual(b[k],data[k],k);
    const {start,end,arms,tasks,versions,resumed}=b;
    const batch = data.batches.push({start,end,arms,tasks,versions,resumed,source_sha256:hash(bytes)})-1;
    for(const r of b.records) {
      verifyRecord(r);
      data.records.push({batch,...project(r)});
    }
  }
  if(values.outage) data.outage = read(values.outage);
  return data;
}
function csv(data,stats) {
  const fields=['task','arm','attempt','selected','correct','answer_seconds','answer_tokens','answer_calls',
    'total_tokens','total_calls','recipe_draft_seconds','recipe_phase_seconds','macos','started_at_utc','native_only_rounds','native_only_input','native_only_output'];
  const rows=data.records.map((r,index)=>{
    const m=r.arm===RECIPE ? r.replay_usage : r.usage;
    const b=data.batches[r.batch];
    const pos=data.records.slice(0,index).filter(x=>x.batch===r.batch).length;
    const machine=machineAt(b, pos);
    const native=r.interruption;
    const measured = n => native ? null : n;
    return [r.task_id,r.arm,r.attempt,stats.selected[r.arm+'/'+r.task_id]===id(r),accepted(r),r.seconds,measured(m.total),measured(m.calls),
      measured(r.usage.total),measured(r.usage.calls),r.recipe_phase?.reused_saved_recipe ? null : r.recipe_phase?.draft?.seconds,
      r.recipe_phase?.seconds,machine.os,r.started_at,native?.native_rounds,native?.native_tokens.input,native?.native_tokens.output];
  });
  return [fields,...rows].map(row=>row.join(',')).join('\n')+'\n';
}
function missesFor(rows,task) {
  const grouped=new Map();
  for (const r of rows) {
    if (r.task_id!==task || accepted(r)) continue;
    const reason=r.missing.join(' · ');
    const key=JSON.stringify([r.arm,reason]);
    if (!grouped.has(key)) grouped.set(key,{arm:r.arm,reason,attempts:[]});
    grouped.get(key).attempts.push(r.attempt);
  }
  return [...grouped.values()].map(({arm,reason,attempts})=>{
    const which=attempts.length===1?'attempt '+attempts[0]:'attempts '+attempts.join(', ');
    return '- '+labels[arm]+', '+which+' — '+escapeCell(reason);
  }).join('\n');
}
function taskGroups(selected,rows) {
  const jsonMiss = r => r.missing.includes('answer: expected one JSON object');
  const score = cells => cells.length ? cells.filter(accepted).length + '/' + cells.length : '—';
  return table(['Agent','A–L, X and Y','M–R','All M–R attempts','Nonempty replies rejected as JSON','Empty replies'],live.map(arm=>{
    const best = selected.filter(r=>r.arm===arm);
    const attempts = rows.filter(r=>r.arm===arm && jsonTasks.has(r.task_id));
    const nonempty = r => Boolean(r.answer?.trim());
    return [labels[arm], score(best.filter(r=>!jsonTasks.has(r.task_id))),score(best.filter(r=>jsonTasks.has(r.task_id))),
      attempts.length, attempts.filter(r=>nonempty(r) && jsonMiss(r)).length,attempts.filter(r=>!nonempty(r)).length];
  }));
}

function markdown(data,stats) {
  const rows = data.records;
  const selected = rows.filter(r=>Object.values(stats.selected).includes(id(r)));
  const out = ['# Full20 results by task',
    '[Scores](#first-try-and-final-score) · [Task groups](#scores-by-task-group) · [Shared successes](#recued-chat-on-shared-successes) · [Costs](#cost-of-all-counted-attempts) · [Recipes](#from-chat-to-a-saved-recipe) · [Tasks](#task-details)', 'Each row shows the first correct attempt or the last miss. The [CSV](attempts.csv) includes every counted attempt. [Recorded evidence](records.json) includes observations and checks. Each arm gets one initial attempt and up to three retries per task.',
    '## First try and final score',
    table(['Arm','First try','Recovered','Final','Attempts','Median seconds','Median tokens','Median calls'],[...live,RECIPE].map(a=>{
      const r=stats.arms[a];
      return [labels[a],r.first,r.recovered,r.correct+'/'+r.tasks,r.attempts,seconds(r.successful.median_seconds),count(r.successful.median_tokens),count(r.successful.median_calls)];
    })),
    'Recovered counts tasks that first passed on a retry. Medians cover successful selected answers. Each arm may solve a different mix of tasks. The recipe starts from a saved draft and has a separate output check. Its medians cover replay alone.',
    '## Scores by task group',
    'A–L, X and Y are the original fourteen tasks with updated prompts for B, J and K. The six additional tasks M–R ask for one JSON object and require browser evidence. The first two score columns count the best outcome per task. The final three columns count every attempt on M–R, including retries.',
    taskGroups(selected,rows),
    'A reply with explanatory prose around JSON fails the format check. An isolated JSON code block is accepted. When parsing fails the checker cannot verify the values. Some replies also lack browser evidence. Recipes return structured values and have a different check, so this table covers only the agents starting from a prompt.',
    '## Recued Chat on shared successes',
    'Each percentage is the median of 100 × (Recued − comparison) / comparison for the same task. A negative number means Recued used less. A task enters a metric only when both selected answers were correct and both measures are available.',
    table(['Comparison','Paired times','Time difference','Paired token counts','Token difference','Paired calls','Call difference'], Object.entries(stats.paired).map(([a,p])=>
      [labels[a],p.seconds.pairs,pct(p.seconds.median_percent),p.tokens.pairs,pct(p.tokens.median_percent),p.calls.pairs,pct(p.calls.median_percent)])),
    '## Cost of all counted attempts',
    'The table adds up all measured answer times, including misses. Untimed attempts have no usable answer clock. Times exclude browser startup, setup, independent checks and pacing. Native workers can keep making requests during shutdown after the answer deadline. Those calls count. Batches overlap, so their sum differs from wall time. The gateway counts cached input tokens once. Missing usage stays unknown. Recipe calls include conversion. Draft time appears separately below.',
    table(['Arm','Attempts','Answer seconds','Untimed','Model calls','Known tokens','Calls missing usage'], allArms.map(a=>{
      const {attempts,all:r}=stats.arms[a];return [labels[a],attempts,seconds(r.measured_seconds),r.untimed,r.calls,count(r.known_tokens),r.missing_usage];
    }))];
  if (stats.native_only.attempts.length) {
    const n=stats.native_only;
    out.push('### Interrupted attempts with local counters',
      'The launcher stopped before the gateway could save its request log for '+n.attempts.join(' and ')+'. Both workers returned errors without answers. Their misses and times count. The workers reported '+count(n.reported_tokens)+' tokens across '+n.native_rounds+' native rounds. These counters appear separately in the CSV. The gateway totals above exclude them. The start times for these attempts have one-second precision.');
  }
  if (stats.outage) {
    const outage=stats.outage;
    out.push('### Network outage',
      'The [outage ledger](records.json) separates '+outage.entries+' entries that produced no answer and received no model response. Attempts that received even a partial response still count toward the score. The interrupted Stagehand attempt on H is one example.',
      table(['Reason','Entries'],Object.entries(outage.categories)),
      'The temporary files for the unconfirmed Notes registrations disappeared during the restart. Account creation and deletion could not be verified for those setup attempts.',
      'Including that ledger, the run logged '+stats.physical_entries+' entries and '+count(stats.logged_requests)+' gateway requests. The '+outage.requests+' requests in the ledger returned no usage. '+outage.with_clock+' excluded entries reported a clock, totaling '+seconds(outage.measured_seconds)+' seconds.');
  }
  const { conversion:c,execution:e }=stats.arms[RECIPE];
  out.push('## From Chat to a saved recipe',
    'The runner requested '+c.attempts+' drafts from the selected Chat executions and saved '+c.saved+'. Drafting took '+seconds(c.draft_seconds)+' seconds. Conversion and setup used '+c.calls+' model calls and '+count(c.known_tokens)+' known tokens. The '+e.runs+' executions used '+e.calls+(e.calls===1?' call':' calls')+' and '+count(e.known_tokens)+' known tokens. '+e.zero_call_passes+' tasks passed on a replay with no model call.',
    '## Task details',
    '[live-site] stands for a fresh local test site. P uses temporary credentials. A dash marks an unavailable measurement. Calls count requests at the common model gateway. Recipe rows cover replay only. Missed checks show what the grader could not verify. Identical messages for an arm are grouped by attempt.');
  for(const task of settings.tasks) {
    if (!selected.some(r=>r.task_id===task)) continue;
    const prompt=questions[task];
    out.push('<a id="task-'+task.toLowerCase()+'"></a>', '### '+task+' · '+titles[task],'> '+prompt.replaceAll('\n','\n> '),
      table(['Arm','Result','Attempt','Seconds','Tokens','Calls'],[...live,RECIPE].flatMap(a=>{
        const r=selected.find(r=>r.task_id===task && r.arm===a);
        if (!r) return [];
        const m=a===RECIPE?r.replay_usage:r.usage;
        return [[labels[a],accepted(r)?'Pass':'Miss',r.attempt,seconds(r.seconds),r.interruption?'—':count(m.total),r.interruption?'—':m.calls]];
      })));
    const misses=missesFor(rows,task);
    if(misses) out.push('**Missed checks**\n\n'+misses);
    if (task==='L') {
      const downloads=rows.filter(r=>r.task_id==='L' && r.arm!==RECIPE && !accepted(r) &&
        r.evidence?.files?.some(f=>f.name==='python-3.13.0-embed-amd64.zip' && f.size_bytes===12499601));
      if (downloads.length) out.push('**File evidence**',
        'The workspace contained the expected 12,499,601-byte file in these failed attempts. The grader also required evidence of a completed browser save. The file alone cannot confirm the download method. The recorded scores are unchanged.',
        table(['Agent','Attempt','Browser download events','Save confirmed'],downloads.map(r=>[
          labels[r.arm],r.attempt,r.evidence.browser_downloads?.length??'—',r.evidence.saved_file?'Yes':'No'])));
    }
  }
  return out.join('\n\n')+'\n';
}
const filename = 'records.json';
if(values.verify) {
  const data=read(join(values.verify,filename)), summary=audit(data);
  assert.deepEqual(summary,read(join(values.verify,'summary.json')));
  assert.equal(csv(data,summary),readFileSync(join(values.verify,'attempts.csv'),'utf8'));
  assert.equal(markdown(data,summary),readFileSync(join(values.verify,'report.md'),'utf8'));
  console.log('Verified',summary.total,'results from',summary.attempts,'attempts.');
} else {
  assert(positionals.length && values.out,'Provide --out DIR and one or more records.json files.');
  const data=fromFiles(),stats=audit(data);
  const directory=resolve(values.out);
  assert(!existsSync(join(directory,filename)), 'Choose a new output directory.');
  mkdirSync(directory,{recursive:true});
  writeFileSync(join(directory,filename),json(data));
  writeFileSync(join(directory,'summary.json'),json(stats));
  writeFileSync(join(directory,'report.md'),markdown(data,stats));
  writeFileSync(join(directory,'attempts.csv'),csv(data,stats));
  console.log(stats.total,'results from',stats.attempts,'attempts.');
}
