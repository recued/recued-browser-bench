import test from 'node:test';
import assert from 'node:assert/strict';
import { TOP_STORY_POLICY, topStoryOracle } from '../harness/public-sites/top-story-observer.mjs';
import { grade, pageOracle } from '../scripts/grade.mjs';
import { taskSet } from '../scripts/tasks.mjs';

const task = taskSet('[live-site]').find(value => value.id === 'B');
const snapshot = (title = 'Observed story', points = 336, at = 1000) => ({ kind: 'top-story', document: 'doc', story_id: '123', title, points, captured_at_ms: at });
const observation = events => ({ available: true, policy: TOP_STORY_POLICY, cutoff_ms: 2000, dropped_events: 0, events });
const result = answer => ({ answer, seconds: 1, rounds: 1 });

test('moving points are checked against an observed version before the answer, not a later fetch', async () => {
  const observed = observation([snapshot(), snapshot('Observed story', 341, 1500), snapshot('Observed story', 999, 3000)]);
  const oracle = await pageOracle(task, { chromium: '/browser-must-not-be-launched' }, { evidence: { public_site: observed } });
  assert.equal(oracle.snapshots.length, 2);
  assert.equal(grade(task, result('Observed story, 336 points'), oracle).right, true);
  assert.equal(grade(task, result('Observed story, 999 points'), oracle).right, false);
  assert.equal(grade(task, result('Observed story, 336 points'), { title: 'Observed story', points: 341 }).right, false);
});

test('title and points must belong to one observed story; missing or dropped proof stays unavailable', () => {
  const oracle = topStoryOracle(observation([snapshot('First story', 336), { ...snapshot('Other story', 341), story_id: '456' }]));
  assert.equal(grade(task, result('First story, 341 points'), oracle).right, false);
  for (const evidence of [undefined, observation([]), { ...observation([snapshot()]), dropped_events: 1 },
    observation([{ ...snapshot(), points: NaN }])]) {
    const missing = topStoryOracle(evidence);
    assert.ok(missing.error);
    assert.ok(grade(task, result('First story, 336 points'), missing).missing.includes('live page check unavailable'));
  }
});

const state = { source: 'bridge_read', scope: { kind: 'page', form: 'outline' }, loading: false, complete: true, truncated: false };
const call = { tier: 2, tool_name: 'recued-core/act-on-web-page', args: { steps: [{ do: 'read' }] }, result: {
  recipe_id: 'act-on-web-page', success: true, output: { render: [{ type: 'json', data: { tabs: [{ url: 'https://news.ycombinator.com/',
    reads: [{ step: 1, outline: '[link: Observed story](e2)\n336 points\nPRIVATE_LATER_CONTENT', read_state: state }] }] } }] } } };
const request = calls => ({ messages: [{ role: 'user', content: JSON.stringify({ available_tools: [], user_message: 'PRIVATE_USER_TEXT', prior_tool_calls: calls }) }] });
