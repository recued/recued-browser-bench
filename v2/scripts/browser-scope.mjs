import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function recipeNames(pack) {
  const manifest = JSON.parse(readFileSync(new URL(`../harness/recued/catalog/${pack}.json`, import.meta.url)));
  const recipes = [...(manifest.recipes ?? []), ...(manifest.contents ?? []).filter(entry => entry.type === 'recipe')];
  return recipes.map(({ slug }) => `${manifest.publisher}/${slug}`);
}
const browserTools = new Set([...recipeNames('browser-toolkit'), 'tools.search']);
const pdfTools = new Set([...browserTools, 'document.read', ...recipeNames('pdftotext')]);
const toolsForTask = task => task === 'K' ? pdfTools : browserTools;

export async function setBrowserOnlyContract(client, task) {
  assert.equal(typeof task, 'string', 'Set the contract for a specific task');
  const keep = toolsForTask(task);
  const denied = [
    "account.search",
    "calendar.create",
    "calendar.search",
    "calendar.update",
    "contact.read",
    "contact.search",
    "contact.write",
    "deal.search",
    "document.read",
    "document.search",
    "episode.record",
    "file.search",
    "mail.read",
    "mail.search",
    "memory.forget",
    "memory.relations",
    "memory.search",
    "memory.write",
    "recall.search",
    "recipe.run",
    "recipe.schedule",
    "recipe.stop",
    "recipe.stop_allowing",
    "recued-core/act-on-web-page",
    "recued-core/ask-web-page",
    "recued-core/cancel-reminder",
    "recued-core/change-reminder",
    "recued-core/check-camera-home-assistant",
    "recued-core/check-device-health-home-assistant",
    "recued-core/check-house-before-leaving-home-assistant",
    "recued-core/click-web-element",
    "recued-core/control-device-home-assistant",
    "recued-core/extract-commitments-from-mail",
    "recued-core/extract-tasks-from-mail",
    "recued-core/inspect-web-page",
    "recued-core/list-browser-bridges",
    "recued-core/list-browser-tabs",
    "recued-core/list-folders",
    "recued-core/list-reminders",
    "recued-core/open-commitments",
    "recued-core/open-web-page",
    "recued-core/press-on-web-page",
    "recued-core/read-web-element",
    "recued-core/read-web-table",
    "recued-core/read-web-text",
    "recued-core/recent-notes-by-topic",
    "recued-core/remind-me-of",
    "recued-core/save-file-to-folder",
    "recued-core/save-web-file",
    "recued-core/screenshot-web-page",
    "recued-core/scroll-web-page",
    "recued-core/send-composed-mail",
    "recued-core/stalled-projects",
    "recued-core/tell-booking-visitor",
    "recued-core/today",
    "recued-core/triage-inbox",
    "recued-core/type-into-web-page",
    "recued-core/wait-for-web-element",
    "request.dissection",
    "schedule.list",
    "schedule.pause",
    "schedule.remove",
    "schedule.resume",
    "schedule.run_prompt",
    "schedule.update",
    "situation.query",
    "tools.search",
    "work.create",
    "work.read",
    "work.search",
    "work.type",
    "work.update"
]
    .filter(name => !keep.has(name) && name !== 'request.dissection')
    .map(name => {
      if (name === 'recall.search') return 'core.recall.search';
      if (name.includes('/')) return `recipe.${name}`;
      return `primitive.${name}`;
    });
  for (const entry_key of denied) {
    await client.call('contract.grant.write', { contract_id: 'user_self', entry_key, granted: false });
  }
  const { grants } = await client.call('contract.grant.read', { contract_id: 'user_self' });
  const stored = new Map(grants.map(({ entry_key, granted }) => [entry_key, granted]));
  for (const entry of denied) assert.equal(stored.get(entry), false, entry);
  const brief = await client.call('chat.rolling_brief.set', { enabled: false });
  assert.equal(brief.enabled, false);
  return { verified_denials: denied.length, rolling_brief: brief.enabled, allowed_tools: [...keep].sort() };
}
