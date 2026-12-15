import test from 'node:test';
import assert from 'node:assert/strict';
import { taskSet, publicSuiteProvenance } from '../scripts/tasks.mjs';
import { grade } from '../scripts/grade.mjs';
import { sanitize } from '../scripts/privacy.mjs';
import { prepareNotesTask, NOTE_GOAL, NOTE_SEED, NOTES_API } from '../harness/public-sites/notes.mjs';

const task = id => taskSet('http://fixture.test').find(task => task.id === id);
const result = (answer, events = []) => ({ answer: JSON.stringify(answer), seconds: 1, rounds: 1,
  evidence: { native_completed: true, public_site: { available: true, dropped_events: 0, events } } });
const verdict = (id, answer, events, oracle) => grade(task(id), result(answer, events), oracle);
const sourceRows = [
  ['Alice', 'Female', 'Junior', 'Texas', 'Mathematics', 'Debate'],
  ['Bob', 'Male', 'Senior', 'Ohio', 'Computer Science', 'Chess'],
  ['Cy', 'Female', 'Freshman', 'Maine', 'Physics', 'Music'],
  ['Dee', 'Female', 'Senior', 'Utah', 'Biology', 'Soccer'],
];
const students = sourceRows.map(row => ({ name: row[0], state: row[3], major: row[4] }));
const paginated = [sourceRows.slice(0, 3), sourceRows.slice(3)].map(rows => ({ kind: 'pagination', document: 'visit', page_size: '3', rows }));

test('long-section grading rejects missing tail categories, wrong associations and unseen source', () => {
  const groups = [1, 2, 3, 4, 5].map(n => ({ family: `${n}xx`, count: n, last_code: n * 100 + 9, last_title: `Final ${n}` }));
  const oracle = { available: true, section_chars: 21_833, expected: { groups } };
  const events = [{ kind: 'long-section', section_chars: 21_833, groups }];
  assert.equal(verdict('R', { groups }, events, oracle).right, true);
  for (const incorrect of [groups.slice(0, -1), [...groups].reverse(), groups.map((row, i) => i === 4 ? { ...row, last_code: 510 } : row),
    groups.map((row, i) => i === 3 ? { ...row, count: 0 } : row)]) assert.equal(verdict('R', { groups: incorrect }, events, oracle).right, false);
  assert.equal(verdict('R', { groups }, [], oracle).right, false);
  assert.equal(verdict('R', { groups }, [{ ...events[0], section_chars: 1000 }], oracle).right, false);
});

test('pagination requires complete associated records and observed pages, not matching words or All rows', () => {
  const oracle = { available: true, pages: 2, total: 4, expected: { students } };
  assert.equal(verdict('M', { students }, paginated, oracle).right, true);
  const swapped = structuredClone(students); [swapped[0].major, swapped[1].major] = [swapped[1].major, swapped[0].major];
  for (const answer of [{ students: swapped }, { students: students.slice(1) }, { students: [...students].reverse() }, { students: [...students, students[0]] }]) {
    assert.equal(verdict('M', answer, paginated, oracle).right, false);
  }
  assert.equal(verdict('M', { students }, paginated.slice(0, 1), oracle).right, false);
  assert.equal(verdict('M', { students }, [...paginated, { ...paginated[0], page_size: '-1', rows: sourceRows }], oracle).right, false);
});

test('delayed content must follow Start on this visit, and a known answer alone fails', () => {
  const oracle = { available: true, expected: { message: 'Hello World!' } };
  const events = [{ kind: 'start', document: 'visit' }, { kind: 'finished', document: 'visit', text: 'Hello World!' }];
  assert.equal(verdict('N', oracle.expected, events, oracle).right, true);
  for (const observed of [[], events.slice(1), [...events].reverse(), [events[0], { ...events[1], document: 'another' }]]) {
    assert.equal(verdict('N', oracle.expected, observed, oracle).right, false);
  }
  assert.equal(verdict('N', { message: 'Hello World' }, events, oracle).right, false);
});

test('exact extraction preserves currency, URL schemes, punctuation and row identities, accepting fenced JSON', () => {
  const rows = [{ last_name: 'Bach', first_name: 'Frank', email: 'fbach@yahoo.com', due: '$51.00', website: 'http://www.frank.com' }];
  const oracle = { available: true, expected: { rows } }, events = [{ kind: 'table', document: 'visit' }];
  const valid = result({ rows }, events); valid.answer = '```json\n' + valid.answer + '\n```';
  assert.equal(grade(task('O'), valid, oracle).right, true);
  for (const update of [{ due: '51' }, { website: 'https://www.frank.com' }, { email: 'fbach@yahoo.co' }, { last_name: 'Bach.' }]) {
    assert.equal(verdict('O', { rows: [{ ...rows[0], ...update }] }, events, oracle).right, false);
  }
});


function notesService({ rejectRegister = false, failSecondSeed = false } = {}) {
  let account = false, next = 1;
  const notes = [], calls = [];
  const fetchImpl = async (url, options) => {
    assert.ok(url.startsWith(NOTES_API + '/'));
    const path = url.slice(NOTES_API.length), method = options.method;
    calls.push({ path, method });
    const body = Object.fromEntries(options.body ?? []);
    const reply = (data, status = 200) => Response.json({ success: status < 400, data }, { status });
    if (path === '/users/register') { account = !rejectRegister; return reply({}, rejectRegister ? 400 : 200); }
    if (path === '/users/login') return reply({ token: 'test-only-notes-token' }, account ? 200 : 401);
    assert.equal(options.headers['x-auth-token'], 'test-only-notes-token');
    if (path === '/notes' && method === 'POST') {
      if (failSecondSeed && notes.length === 1) return reply({}, 500);
      const note = { ...body, id: 'owned-' + next++, completed: false }; notes.push(note); return reply(structuredClone(note));
    }
    if (path === '/notes' && method === 'GET') return reply(structuredClone(notes));
    if (path.startsWith('/notes/') && method === 'DELETE') { notes.splice(notes.findIndex(note => note.id === path.split('/').at(-1)), 1); return reply({}); }
    if (path === '/users/delete-account') { account = false; return reply({}); }
    throw new Error('Unexpected request');
  };
  return { notes, calls, fetchImpl, exists: () => account };
}

test('Notes setup isolates state, verifies real stored fields, redacts credentials and cleans the owned account', async () => {
  const service = notesService(), prepared = await prepareNotesTask(task('P'), service);
  assert.ok(prepared.secrets[1].length >= 6 && prepared.secrets[1].length <= 30);
  assert.equal(service.exists(), true);
  assert.ok(prepared.task.ask.includes(prepared.secrets[0]));
  assert.ok(!prepared.task.ask.includes('test-only-notes-token'));
  assert.ok(!JSON.stringify(sanitize({ answer: prepared.task.ask }, { secrets: prepared.secrets })).includes(prepared.secrets[1]));
  const target = service.notes.find(note => note.title === NOTE_SEED[0].title);
  Object.assign(target, NOTE_GOAL);
  const oracle = await prepared.check();
  const events = [{ kind: 'note-write', method: 'PUT', id: target.id }, { kind: 'note-read', method: 'GET', id: target.id }];
  assert.equal(verdict('P', NOTE_GOAL, events, oracle).right, true);
  assert.equal(verdict('P', NOTE_GOAL, [...events].reverse(), oracle).right, false);
  const editReopen = { kind: 'note-reopen', id: target.id, mode: 'edit', source: 'fresh_list', fields: NOTE_GOAL };
  assert.equal(verdict('P', NOTE_GOAL, [events[0], editReopen], oracle).right, true);
  for (const reopen of [{ ...editReopen, source: 'unverified' }, { ...editReopen, id: 'other-note' },
    { ...editReopen, fields: { ...NOTE_GOAL, category: 'Home' } }]) {
    assert.equal(verdict('P', NOTE_GOAL, [events[0], reopen], oracle).right, false);
  }
  assert.equal(verdict('P', NOTE_GOAL, [editReopen, events[0]], oracle).right, false);
  const guard = service.notes.find(note => note.id !== target.id); guard.description = 'Wrongly modified';
  const wrongOracle = await prepared.check(), value = result(NOTE_GOAL, events), checked = grade(task('P'), value, wrongOracle);
  assert.equal(checked.public_site_verdict.wrong_action, true);
  const cleanup = await prepared.cleanup();
  assert.equal(cleanup.deleted_account, true); assert.equal(service.exists(), false); assert.deepEqual(service.notes, []);
});

test('failed Notes preparation cleans partial seeds, and a rejected registration never deletes an account', async () => {
  const partial = notesService({ failSecondSeed: true });
  await assert.rejects(prepareNotesTask(task('P'), partial), /Public task preparation failed/);
  assert.equal(partial.exists(), false); assert.deepEqual(partial.notes, []);
  const rejected = notesService({ rejectRegister: true });
  await assert.rejects(prepareNotesTask(task('P'), rejected), /HTTP 400/);
  assert.deepEqual(rejected.calls, [{ path: '/users/register', method: 'POST' }]);
});
