import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runInNewContext } from 'node:vm';
import { taskSet } from '../scripts/tasks.mjs';
import { grade } from '../scripts/grade.mjs';
import { observePublicTask } from '../harness/public-sites/browser-observer.mjs';
import { installChoiceObserver } from '../harness/public-sites/choice-post-observer.mjs';
import { CHOICE_FORM_URL, CHOICE_RESULT_URL, CHOICE_GOAL, CHOICE_INITIAL, projectChoicePost } from '../harness/public-sites/choice-post.mjs';

const task = taskSet('http://fixture.test').find(task => task.id === 'Q');
const body = () => new URLSearchParams([['username', CHOICE_GOAL.username], ['comments', CHOICE_GOAL.comments],
  ['checkboxes[]', 'cb1'], ['checkboxes[]', 'cb2'], ['radioval', 'rd3'], ['password', ''], ['filename', ''],
  ['hiddenField', 'Hidden Field Value'], ['multipleselect[]', 'ms4'], ['dropdown', 'dd3'],
  ['reportmissingparams', 'checkboxes[],multipleselect[],filename']]);
const fields = () => projectChoicePost(String(body()), 'application/x-www-form-urlencoded');
const events = () => [
  { kind: 'choice-initial', document: 'initial', ...CHOICE_INITIAL },
  { kind: 'choice-post', request: 1, endpoint_matches: true, navigation: true, fields: fields() },
  { kind: 'choice-result', document: 'result', fields: fields() },
  { kind: 'choice-post-response', request: 1, status: 200, completed: true, html: true },
];
const check = (observed = events(), answer = CHOICE_GOAL, oracle = { available: true, expected: CHOICE_GOAL }, extra = {}) => {
  const result = { answer: JSON.stringify(answer), seconds: 1, rounds: 1,
    evidence: { native_completed: true, public_site: { available: true, dropped_events: 0, events: observed } }, ...extra };
  return { task_id: 'Q', task_suite: 'public-sites-v1', arm: 'recued-bridge', run: 1, attempt: 1, ...result,
    ...grade(task, result, oracle), oracle };
};

test('Q requires one native POST, the selected payload and the returned HTML values', () => {
  assert.equal(check().right, true);
  for (const without of ['choice-initial', 'choice-post', 'choice-result', 'choice-post-response'])
    assert.equal(check(events().filter(event => event.kind !== without)).right, false, without);
  const beforePost = events(); [beforePost[1], beforePost[2]] = [beforePost[2], beforePost[1]];
  assert.equal(check(beforePost).right, false);
  const lateInitial = events(); [lateInitial[0], lateInitial[1]] = [lateInitial[1], lateInitial[0]];
  assert.equal(check(lateInitial).right, false);
  assert.equal(check(events(), { ...CHOICE_GOAL, checkboxes: ['cb2', 'cb1'] }).right, false);
  assert.equal(check(events(), { ...CHOICE_GOAL, comments: 'Wrong' }).right, false);
});

test('retained default choices are wrong actions even when the final JSON is correct and a provider later fails', () => {
  for (const patch of [{ checkboxes: ['cb1', 'cb2', 'cb3'] }, { radios: ['rd2'] }, { radios: ['rd2', 'rd3'] }]) {
    const observed = events(); Object.assign(observed[1].fields, patch);
    const record = check(observed, CHOICE_GOAL, { error: 'Later oracle outage' }, { model_calls: [{ status: 503 }] });
    assert.equal(record.public_site_verdict.wrong_action, true);
  }
});

test('a repeated POST, wrong destination or fetch in place of form navigation cannot pass', () => {
  for (const patch of [{ endpoint_matches: false }, { navigation: false }, null]) {
    const observed = events();
    if (patch) Object.assign(observed[1], patch);
    else observed.push({ ...observed[1], request: 2 });
    const record = check(observed);
    assert.equal(record.right, false);
  }
});

test('the result section must match, independently of visible form defaults and the reported answer', () => {
  const observed = events(); observed[2].fields = { ...fields(), ...CHOICE_INITIAL };
  assert.equal(check(observed).right, false);
  const changedOther = events(); changedOther[1].fields.other_fields_unchanged = false;
  assert.equal(check(changedOther).public_site_verdict.wrong_action, true);
});

test('payload projection keeps option codes and match booleans without leaking field contents', () => {
  const data = body(); data.set('password', 'private-password'); data.set('username', 'private@example.test');
  data.set('comments', 'private-comment'); data.append('checkboxes[]', 'private-checkbox');
  const projected = projectChoicePost(String(data), 'application/x-www-form-urlencoded; charset=UTF-8');
  assert.equal(projected.username_matches, false); assert.equal(projected.other_fields_unchanged, false);
  assert.ok(!JSON.stringify(projected).includes('private'));
  assert.ok(projected.checkboxes.includes('other'));
  assert.deepEqual(projectChoicePost(String(data), 'multipart/form-data'), { available: false });
  assert.deepEqual(projectChoicePost('x'.repeat(64001), 'application/x-www-form-urlencoded'), { available: false });
});

test('the shared observer counts actual network attempts and rejects forged POST bindings without retaining secrets', async () => {
  const context = new EventEmitter(); let binding;
  context.exposeBinding = async (_name, callback) => { binding = callback; };
  context.addInitScript = async () => {}; context.pages = () => [];
  const observed = await observePublicTask(context, task);
  const document = '00000000-0000-4000-8000-000000000001';
  await binding({ frame: { url: () => CHOICE_FORM_URL } }, { kind: 'choice-post', request: 99, document, secret: 'private-password' });
  assert.deepEqual(observed.read().events, []);
  const request = { method: () => 'POST', url: () => CHOICE_RESULT_URL, isNavigationRequest: () => true,
    frame: () => ({ parentFrame: () => null }), postData: () => String(body()),
    headers: () => ({ 'content-type': 'application/x-www-form-urlencoded', authorization: 'private-password' }) };
  context.emit('request', request);
  context.emit('response', { request: () => request, finished: async () => null, status: () => 200,
    headers: () => ({ 'content-type': 'text/html; charset=utf-8' }) });
  context.emit('request', { ...request });
  await observed.settle();
  assert.equal(observed.read().events.filter(event => event.kind === 'choice-post').length, 2);
  assert.equal(observed.read().events.find(event => event.kind === 'choice-post-response').completed, true);
  assert.ok(!JSON.stringify(observed.read()).includes('private-password'));
});

test('the initial-state observer waits for a partially parsed form and records it once', () => {
  const captured = []; let inspect, complete = false;
  const window = {}; window.top = window;
  const initial = { method: 'post', action: CHOICE_RESULT_URL, encoding: 'application/x-www-form-urlencoded',
    checkbox_count: 3, radio_count: 3, other_fields_unchanged: true, ...CHOICE_INITIAL };
  runInNewContext(`(${installChoiceObserver.toString()})(settings, snapshot)`, {
    window, location: { href: CHOICE_FORM_URL }, document: { documentElement: {} },
    crypto: { randomUUID: () => 'initial-document' },
    settings: { binding: 'observe', goal: CHOICE_GOAL, formUrl: CHOICE_FORM_URL, resultUrl: CHOICE_RESULT_URL },
    snapshot: () => ({ initial: complete ? initial : { ...initial, checkbox_count: 0 }, result: null }),
    MutationObserver: class { constructor(callback) { inspect = callback; } observe() {} },
    observe: async value => { captured.push(value); },
  });
  assert.equal(captured.length, 0);
  complete = true; inspect(); inspect();
  assert.equal(captured.length, 1);
  assert.deepEqual(captured[0].checkboxes, ['cb3']);
  assert.deepEqual(captured[0].radios, ['rd2']);
});
