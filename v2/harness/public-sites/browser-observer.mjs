import { randomUUID } from 'node:crypto';
import { observeChoicePost } from './choice-post-observer.mjs';
import { observeStatusSection } from './long-section.mjs';
import { observeTopStory } from './top-story-observer.mjs';

const enabled = task => task?.suite === 'public-sites-v1';

// Observation only: no clicks, navigation, response interception or content edits.
// The binding carries only this suite's bounded DOM events, never form values.
export async function observePublicTask(context, task) {
  if (task?.id === 'B') return observeTopStory(context);
  if (enabled(task) && task.id === 'Q') return observeChoicePost(context);
  if (enabled(task) && task.id === 'R') return observeStatusSection(context);
  const events = [], pending = new Set(); let dropped = 0;
  const append = event => { if (events.length < 200) events.push(event); else dropped++; };
  const noteLists = new Map(), noteOpens = new Map();
  const noteFields = v => ({ title: v?.title, description: v?.description, category: v?.category, completed: v?.completed });
  const validFields = v => v && ['title', 'description', 'category'].every(key => typeof v[key] === 'string' && v[key].length <= 2_000)
    && typeof v.completed === 'boolean';
  const recordReopen = open => {
    if (!open || open.recorded || !open.fields) return;
    const list = noteLists.get(open.id);
    const write = events.findLastIndex(e => e.kind === 'note-write' && e.id === open.id && e.method === 'PUT');
    if (!list || write < 0 || list.at <= write || list.at >= open.at
      || JSON.stringify(open.fields) !== JSON.stringify(list.fields)) return;
    open.recorded = true;
    append({ kind: 'note-reopen', id: open.id, mode: 'edit', source: 'fresh_list', fields: open.fields });
  };
  if (!enabled(task)) return { read: () => null, settle: async () => {} };
  const binding = '__bench_public_' + randomUUID().replaceAll('-', '');
  await context.exposeBinding(binding, ({ frame }, value) => {
    const url = new URL(frame.url());
    if (url.origin !== 'https://practice.expandtesting.com' || !value || typeof value !== 'object'
      || !['pagination', 'start', 'finished', 'table', 'note-page', 'note-open', 'note-reopen'].includes(value.kind)
      || typeof value.document !== 'string' || value.document.length > 50 || JSON.stringify(value).length > 6_000) return;
    const event = { kind: value.kind, document: value.document };
    if (task.id === 'P' && url.pathname.startsWith('/notes/app') && ['note-open', 'note-reopen'].includes(value.kind)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(value.id ?? '') || !/^[A-Za-z0-9-]{1,50}$/.test(value.open ?? '')) return;
      if (value.kind === 'note-open') {
        if (noteOpens.size >= 32) return;
        append({ ...event, id: value.id, mode: 'edit' });
        noteOpens.set(value.open, { id: value.id, at: events.length - 1 });
      } else {
        const open = noteOpens.get(value.open);
        if (!open || open.id !== value.id || !validFields(value.fields)) return;
        open.fields = noteFields(value.fields); recordReopen(open);
      }
      return;
    }
    if (value.kind === 'pagination' && url.pathname === '/dynamic-pagination-table'
      && typeof value.page_size === 'string' && Array.isArray(value.rows) && value.rows.length <= 10
      && value.rows.every(row => Array.isArray(row) && row.length === 6 && row.every(cell => typeof cell === 'string' && cell.length < 200))) {
      append({ ...event, page_size: value.page_size, rows: value.rows });
    } else if (['start', 'finished'].includes(value.kind) && url.pathname === '/dynamic-loading/2') {
      if (value.kind === 'start') append(event);
      else if (typeof value.text === 'string' && value.text.length < 300) append({ ...event, text: value.text });
    } else if (value.kind === 'table' && url.pathname === '/tables') append(event);
    else if (value.kind === 'note-page' && (url.pathname === '/notes/app' || url.pathname.startsWith('/notes/app/'))) append({ ...event, path: url.pathname });
  });
  await context.addInitScript(({ binding }) => {
    if (location.origin !== 'https://practice.expandtesting.com' || window !== window.top) return;
    const documentId = crypto.randomUUID();
    const emit = value => { void globalThis[binding]({ document: documentId, ...value }).catch(() => {}); };
    const text = element => element?.textContent?.trim() ?? '';
    let last = '', finished = false, table = false, notePath = '', noteOpen, lastNote = '';
    const inspect = () => {
      if (location.pathname === '/dynamic-pagination-table') {
        const rows = [...document.querySelectorAll('#example tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(text));
        const page_size = document.querySelector('[name="example_length"]')?.value ?? '';
        const key = JSON.stringify([page_size, rows]);
        if (key !== last && rows.length && rows.every(row => row.length === 6)) { last = key; emit({ kind: 'pagination', page_size, rows }); }
      } else if (location.pathname === '/dynamic-loading/2') {
        const result = document.querySelector('#finish');
        if (!finished && result?.checkVisibility({ checkVisibilityCSS: true }) && text(result)) {
          finished = true; emit({ kind: 'finished', text: text(result) });
        }
      } else if (location.pathname === '/tables' && !table && document.querySelector('#table1 tbody td')) {
        table = true; emit({ kind: 'table' });
      } else if ((location.pathname === '/notes/app' || location.pathname.startsWith('/notes/app/')) && notePath !== location.pathname) {
        notePath = location.pathname; emit({ kind: 'note-page' });
      }
      if (noteOpen && location.pathname.startsWith('/notes/app')) {
        const title = document.querySelector('[data-testid="note-title"]'), description = document.querySelector('[data-testid="note-description"]');
        const category = document.querySelector('[data-testid="note-category"]'), completed = document.querySelector('[data-testid="note-completed"]');
        if ([title, description, category, completed].every(el => el && el.checkVisibility({ checkVisibilityCSS: true }))) {
          const fields = { title: title.value, description: description.value, category: category.value, completed: completed.checked };
          const key = JSON.stringify(fields);
          if (key !== lastNote) { lastNote = key; emit({ kind: 'note-reopen', ...noteOpen, fields }); }
        }
      }
    };
    document.addEventListener('click', event => {
      if (location.pathname === '/dynamic-loading/2' && event.target instanceof Element
        && event.target.closest('#start button')) emit({ kind: 'start' });
      if (location.pathname.startsWith('/notes/app') && event.target instanceof Element) {
        const edit = event.target.closest('[data-testid="note-edit"]');
        const link = edit?.closest('[data-testid="note-card"]')?.querySelector('[data-testid="note-view"]');
        const id = link?.getAttribute('href')?.match(/\/notes\/app\/notes\/([A-Za-z0-9_-]+)\/?$/)?.[1];
        if (id) { noteOpen = { id, open: crypto.randomUUID() }; lastNote = ''; emit({ kind: 'note-open', ...noteOpen }); }
      }
    }, true);
    const watch = () => { inspect(); new MutationObserver(inspect).observe(document.documentElement,
      { childList: true, subtree: true, attributes: true, characterData: true }); };
    if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch, { once: true });
  }, { binding });
  context.on('response', response => {
    const url = new URL(response.url()), match = /^\/notes\/api\/notes(?:\/([A-Za-z0-9_-]+))?\/?$/.exec(url.pathname);
    if (url.origin !== 'https://practice.expandtesting.com' || !match || response.status() >= 400) return;
    const request = response.request(), method = request.method();
    if (!['POST', 'PUT', 'PATCH', 'DELETE', 'GET'].includes(method)) return;
    const observe = response.finished().then(error => {
      if (error) return;
      append({ kind: method === 'GET' ? 'note-read' : 'note-write', method,
        id: match[1] ?? null, status: response.status() });
      if (task.id === 'P' && method === 'GET' && !match[1]) {
        const at = events.length - 1;
        return response.json().then(body => {
          if (!body?.success || !Array.isArray(body.data) || body.data.length > 50) return;
          noteLists.clear();
          for (const note of body.data) if (typeof note?.id === 'string' && validFields(note)) noteLists.set(note.id, { at, fields: noteFields(note) });
          for (const open of noteOpens.values()) recordReopen(open);
        });
      }
    }).catch(() => {});
    pending.add(observe); void observe.finally(() => pending.delete(observe));
  });
  return { read: () => ({ available: true, dropped_events: dropped, events: structuredClone(events) }),
    settle: async () => { await Promise.all([...pending]); } };
}

export const mergePublicObservations = observations => {
  const present = observations.filter(Boolean);
  return present.length ? { available: present.every(row => row.available),
    ...(present.some(row => row.policy) ? { policy: present[0].policy, cutoff_ms: Math.min(...present.map(row => row.cutoff_ms)) } : {}),
    dropped_events: present.reduce((sum, row) => sum + row.dropped_events, 0), events: present.flatMap(row => row.events) } : null;
};
