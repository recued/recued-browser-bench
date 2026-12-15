import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export const settings = JSON.parse(readFileSync(new URL('../full20.config.json', import.meta.url)));
export const CHAT = 'recued-bridge';
export const RECIPE = 'recued-recipe';
export const limit = 1 + settings.maxRetries;
export const accepted = r => r.right === true && r.qualified === true;
export const key = r => r.arm + '/' + r.task_id;
export const id = r => key(r) + '/' + r.attempt;
export const done = r => accepted(r) || r.attempt === limit;

// Preserve the last miss if all attempts tie. There is no partial credit or
// tie-break on timing, tokens, or the text of the answer.
export function select(records, { complete = true } = {}) {
  const groups = new Map();
  for (const r of records) {
    assert(settings.arms.includes(r.arm) && settings.tasks.includes(r.task_id) && r.run === 1, id(r));
    const rows = groups.get(key(r)) ?? [];
    assert.equal(r.attempt, rows.length + 1, id(r));
    assert(!rows.length || !done(rows.at(-1)), 'Attempt after first pass or retry limit: ' + id(r));
    assert.equal(r.retry_of ?? null, rows.length ? id(rows.at(-1)) : null, id(r));
    rows.push(r);
    groups.set(key(r), rows);
  }
  const selected = [];
  for (const arm of settings.arms) for (const task_id of settings.tasks) {
    const rows = groups.get(key({ arm, task_id }));
    if (complete) assert(rows && done(rows.at(-1)), 'Incomplete: ' + arm + '/' + task_id);
    if (!rows) continue;
    const winner = rows.find(accepted) ?? rows.at(-1);
    if (arm === RECIPE) {
      const source = selected.find(r => r.arm === CHAT && r.task_id === task_id);
      assert(source, 'Missing source chat');
      let saved;
      for (const row of rows) {
        assert.equal(row.source_chat, id(source));
        assert.equal(row.source_chat_execution_sha256, source.chat_execution_sha256);
        if (row.recipe_phase?.save?.ok) {
          const hash = row.recipe_phase.draft.recipe_sha256;
          assert(hash && hash === row.recipe_phase.save.submitted_recipe_sha256 && (!saved || hash === saved), 'Changed recipe');
          saved = hash;
        }
        if (accepted(row)) assert(saved && row.recipe_phase?.run?.success && row.recipe_verdict?.run?.right && row.recipe_verdict.run.precise);
      }
    }
    selected.push(winner);
  }
  return selected;
}

export function usage(calls) {
  const sum = field => calls.every(c => Number.isSafeInteger(c.usage?.[field]) && c.usage[field] >= 0)
    ? calls.reduce((sum, c) => sum + c.usage[field], 0) : null;
  const input = sum('prompt_tokens'), output = sum('completion_tokens');
  return { calls: calls.length, input, output, total: input == null || output == null ? null : input + output };
}
