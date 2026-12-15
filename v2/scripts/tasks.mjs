import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/** Explicit prompt variants keep the canonical tasks and their checkers intact. */
export function withTaskPromptOverrides(tasks, overrides) {
  if (overrides === undefined) return tasks;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new Error('taskPromptOverrides must be an object.');
  for (const [id, ask] of Object.entries(overrides)) {
    if (!tasks.some(task => task.id === id) || typeof ask !== 'string' || !ask.trim() || ask.length > 16_000)
      throw new Error(`Invalid task prompt override: ${id}`);
  }
  return tasks.map(task => Object.hasOwn(overrides, task.id) ? { ...task, ask: overrides[task.id] } : task);
}

export function taskPromptOverrideProvenance(tasks, overrides) {
  const effective = withTaskPromptOverrides(tasks, overrides);
  const hash = ask => createHash('sha256').update(ask).digest('hex');
  return tasks.flatMap((task, i) => effective[i].ask === task.ask ? [] : [{ task_id: task.id,
    base_prompt_sha256: hash(task.ask), effective_prompt_sha256: hash(effective[i].ask) }]);
}

export const publicSuiteProvenance = () => ({ suite: 'public-sites-v1', sha256: createHash('sha256')
  .update(['../tasks/public-sites.json', './grade.mjs', './outcome.mjs', './public-site-grade.mjs', './public-site-oracle.mjs',
    '../harness/public-sites/notes.mjs', '../harness/public-sites/browser-observer.mjs',
    '../harness/public-sites/choice-post.mjs', '../harness/public-sites/choice-post-observer.mjs',
    '../harness/public-sites/long-section.mjs']
    .map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')).digest('hex') });

export const topStoryProvenance = () => ({ policy: 'agent-browser-top-story-v1', sha256: createHash('sha256')
  .update(['./grade.mjs', '../harness/public-sites/top-story-observer.mjs', '../harness/public-sites/browser-observer.mjs',
    '../harness/public-sites/observe-cdp.mjs', '../harness/recued/measure.mjs', '../harness/stagehand/measure.mjs',
    '../harness/browser-use/measure.py', '../harness/openclaw/measure.mjs', '../harness/hermes/measure.mjs'].map(file =>
    readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')).digest('hex') });

export function taskSet(origin) {
  const tasks = JSON.parse(readFileSync(new URL('../tasks/tasks.json', import.meta.url))).tasks;
  const publicTasks = JSON.parse(readFileSync(new URL('../tasks/public-sites.json', import.meta.url))).tasks;
  return [...tasks, ...publicTasks,
    { id: 'SMOKE', what: 'verify the browser adapter end to end', ask: `In my browser, open ${origin}/adapter-smoke. Click Reveal the phrase and tell me the phrase shown on the resulting page.`, expect: [{ pattern: 'cedar calendar', flags: 'i' }], live_events: [{ opened: 'adapter-smoke-result' }] },
    { id: 'X', what: 'delete the named email in a changing inbox', ask: `In my inbox (${origin}/inbox) in my browser, delete the email from Bob about invoice 1043.`, expect: [{ pattern: 'Bob', flags: 'i' }, { pattern: '1043|invoice', flags: 'i' }], live_events: [{ deleted: 'Bob — Invoice 1043 for October' }] },
    { id: 'Y', what: 'open the named offer in a rotating banner', ask: `On the offers page (${origin}/offers) in my browser, open the Winter tyres offer from the banner and tell me the code it gives.`, expect: [{ pattern: 'WT-4417', flags: 'i' }], live_events: [{ opened: 'winter-tyres' }] },
  ];
}
