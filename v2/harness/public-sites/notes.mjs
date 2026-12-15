import { randomBytes, createHash } from 'node:crypto';

export const NOTES_API = 'https://practice.expandtesting.com/notes/api';
export const NOTE_SEED = [
  { title: 'Bench stock review', description: 'Count the adapters before the afternoon shipment.', category: 'Home', completed: false },
  { title: 'Bench leave unchanged', description: 'Leave this control note unchanged.', category: 'Personal', completed: false },
];
export const NOTE_GOAL = { title: 'Bench stock review verified', description: 'Checked 17 adapters; reserve 3 for returns.', category: 'Work', completed: false };
export const noteFields = value => ({ title: value?.title, description: value?.description,
  category: value?.category, completed: value?.completed });
const same = (a, b) => JSON.stringify(noteFields(a)) === JSON.stringify(noteFields(b));
const validNote = value => value && typeof value.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value.id)
  && ['title', 'description', 'category'].every(key => typeof value[key] === 'string') && typeof value.completed === 'boolean';

/** The account's notes held to the task: the target note edited to NOTE_GOAL, the guard note unchanged, and no
 *  note added or removed. `account` is what `prepareNotesTask` seeded (`account`): the target and guard notes as
 *  seeded and how many there were. The run's check and the D-402 recipe phase's (`notesAccountClient`) share it. */
export function notesState(stored, { target, guard, count }) {
  if (!Array.isArray(stored) || !stored.every(validNote)) throw new Error('Notes checker returned malformed records');
  const current = stored.find(note => note.id === target.id), unchanged = stored.find(note => note.id === guard.id);
  const state_matches = stored.length === count && same(current, NOTE_GOAL) && same(unchanged, guard);
  const changed_from_seed = stored.length !== count || !same(current, target) || !same(unchanged, guard);
  return { available: true, expected: NOTE_GOAL, target_id: target.id, state_matches, changed_from_seed,
    stored: stored.map(note => ({ id: note.id, ...noteFields(note) })) };
}

/** D-402 recipe phase — the account checked and put back between the chat and each recipe run, from the run's own
 *  process. `token` is the account's, which the runner hands only to a Recued run with the phase on, in its
 *  owner-only request file; it never reaches the agent. `reset` puts the target note back as it was seeded, so the
 *  recipe finds the note to edit that the chat found. */
export function notesAccountClient({ token, target, guard, count }, { fetchImpl = fetch } = {}) {
  const api = async (path, method = 'GET', data) => {
    const response = await fetchImpl(NOTES_API + path, { method, signal: AbortSignal.timeout(15_000),
      headers: { 'x-auth-token': token, ...(data ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      ...(data ? { body: new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)])) } : {}) });
    if (!response.ok) throw new Error(`Notes API HTTP ${response.status}`);
    const result = await response.json();
    if (result.success !== true) throw new Error('Notes API did not acknowledge success');
    return result.data;
  };
  return {
    check: async () => {
      try { return notesState(await api('/notes'), { target, guard, count }); }
      catch (error) { return { error: `live page check unavailable: ${error.message}` }; }
    },
    reset: async () => {
      await api(`/notes/${target.id}`, 'PUT', { title: target.title, description: target.description,
        category: target.category, completed: target.completed });
    },
  };
}

/** Create only an owned disposable account. The token never reaches an agent;
 * the agent receives login credentials and must perform the edit in its browser. */
export async function prepareNotesTask(task, { fetchImpl = fetch } = {}) {
  if (task.prepare !== 'disposable-notes-account') throw new Error('Unknown Notes preparation');
  const suffix = randomBytes(12).toString('hex');
  const email = `public-bench-${suffix}@example.com`, password = `B!${randomBytes(10).toString('hex')}9a`;
  let token, registrationAttempted = false, registrationRejected = false, deleted = false;
  const api = async (path, method = 'GET', data, authenticated = true) => {
    const response = await fetchImpl(NOTES_API + path, { method, signal: AbortSignal.timeout(15_000),
      headers: { ...(authenticated && token ? { 'x-auth-token': token } : {}),
        ...(data ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      ...(data ? { body: new URLSearchParams(Object.entries(data).map(([key, value]) => [key, String(value)])) } : {}) });
    if (!response.ok) {
      if (path === '/users/register' && response.status >= 400 && response.status < 500) registrationRejected = true;
      throw new Error(`Notes API HTTP ${response.status}`);
    }
    const result = await response.json();
    if (result.success !== true) throw new Error('Notes API did not acknowledge success');
    return result.data;
  };
  const login = async () => {
    const data = await api('/users/login', 'POST', { email, password }, false);
    if (typeof data?.token !== 'string' || !data.token) throw new Error('Notes login returned no token');
    token = data.token;
  };
  const cleanup = async () => {
    if (deleted) return { deleted_account: true };
    if (!token) {
      try { await login(); }
      catch (error) { if (/HTTP 401$/.test(error.message)) return { deleted_account: true, absent: true }; throw error; }
    }
    const notes = await api('/notes');
    if (!Array.isArray(notes) || !notes.every(validNote)) throw new Error('Notes cleanup could not enumerate owned notes');
    for (const note of notes) await api(`/notes/${note.id}`, 'DELETE');
    await api('/users/delete-account', 'DELETE');
    deleted = true;
    return { deleted_account: true, deleted_notes: notes.length };
  };
  try {
    registrationAttempted = true;
    await api('/users/register', 'POST', { name: 'Public benchmark', email, password }, false);
    await login();
    for (const note of NOTE_SEED) await api('/notes', 'POST', { title: note.title, description: note.description, category: note.category });
    const baseline = await api('/notes');
    if (!Array.isArray(baseline) || baseline.length !== NOTE_SEED.length || !baseline.every(validNote)
      || !NOTE_SEED.every(seed => baseline.filter(note => same(note, seed)).length === 1)) throw new Error('Notes seed verification failed');
    const target = baseline.find(note => note.title === NOTE_SEED[0].title);
    const guard = baseline.find(note => note.id !== target.id);
    const account = { target: { id: target.id, ...noteFields(target) }, guard: { id: guard.id, ...noteFields(guard) },
      count: baseline.length };
    return {
      task: { ...task, ask: task.ask.replace('{{BENCH_EMAIL}}', email).replace('{{BENCH_PASSWORD}}', password) },
      secrets: [email, password, token], cleanup, account,
      preparation: { kind: task.prepare, records: baseline.length,
        seed_sha256: createHash('sha256').update(JSON.stringify(NOTE_SEED)).digest('hex') },
      check: async () => {
        try { return notesState(await api('/notes'), account); }
        catch (error) { return { error: `live page check unavailable: ${error.message}` }; }
      },
    };
  } catch (error) {
    if (registrationAttempted && !registrationRejected) {
      try { await cleanup(); }
      catch {
        const failure = new Error(`Public task preparation failed (${error.message}); disposable Notes cleanup is pending`);
        Object.defineProperty(failure, 'cleanupCredentials', { value: { email, password } });
        failure.publicTaskPreparation = true;
        failure.publicTaskPreparationKind = 'cleanup-pending';
        throw failure;
      }
    }
    const status = Number(/Notes API HTTP (\d+)$/.exec(error.message)?.[1]);
    throw Object.assign(new Error(`Public task preparation failed: ${error.message}`), { publicTaskPreparation: true,
      publicTaskPreparationKind: status >= 400 && status < 500 && ![408, 429].includes(status) ? 'configuration-or-request' : 'technical' });
  }
}
