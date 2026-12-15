import { randomUUID } from 'node:crypto';
import { CHOICE_FORM_URL, CHOICE_RESULT_URL, CHOICE_GOAL, choicePostDocument, projectChoicePost } from './choice-post.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const codeList = (value, allowed) => Array.isArray(value) && value.length <= 4 && value.every(code => allowed.includes(code));
const fields = value => object(value) && typeof value.available === 'boolean'
  && ['username_matches', 'comments_matches', 'other_fields_unchanged'].every(key => typeof value[key] === 'boolean')
  && codeList(value.checkboxes, ['cb1', 'cb2', 'cb3', 'other']) && codeList(value.radios, ['rd1', 'rd2', 'rd3', 'other'])
  ? { available: value.available, username_matches: value.username_matches, comments_matches: value.comments_matches,
    other_fields_unchanged: value.other_fields_unchanged, checkboxes: [...value.checkboxes], radios: [...value.radios] } : undefined;

export function installChoiceObserver({ binding, goal, formUrl, resultUrl }, snapshot) {
  if (window !== window.top || ![formUrl, resultUrl].includes(location.href) || globalThis[binding + '_installed']) return;
  globalThis[binding + '_installed'] = true;
  const documentId = crypto.randomUUID(); let initial = false, last = '';
  const emit = value => { void globalThis[binding]({ document: documentId, ...value }).catch(() => {}); };
  const inspect = () => {
    const value = snapshot(goal);
    // A parser mutation can expose the form before its controls exist. Wait for
    // the complete form rather than consuming the one initial-state event.
    if (!initial && location.href === formUrl && value.initial?.method === 'post'
      && value.initial.action === resultUrl && value.initial.encoding === 'application/x-www-form-urlencoded'
      && value.initial.checkbox_count === 3 && value.initial.radio_count === 3
      && value.initial.other_fields_unchanged === true) {
      initial = true; emit({ kind: 'choice-initial', ...value.initial });
    }
    if (location.href === resultUrl && value.result) {
      const key = JSON.stringify(value.result);
      if (key !== last) { last = key; emit({ kind: 'choice-result', fields: value.result }); }
    }
  };
  const watch = () => { inspect(); new MutationObserver(inspect).observe(document.documentElement,
    { childList: true, subtree: true, attributes: true, characterData: true }); };
  if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch, { once: true });
}

/** Passive browser/network observation. The measured page receives no actions,
 * fetches, reloads or injected form values from the observer. */
export async function observeChoicePost(context) {
  const events = [], pending = new Set(), requests = new WeakMap(); let dropped = 0, sequence = 0;
  const append = event => { if (events.length < 200) events.push(event); else dropped++; };
  const binding = '__bench_choice_' + randomUUID().replaceAll('-', '');
  await context.exposeBinding(binding, ({ frame }, value) => {
    if (![CHOICE_FORM_URL, CHOICE_RESULT_URL].includes(frame.url()) || !object(value)
      || typeof value.document !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.document)) return;
    if (value.kind === 'choice-initial' && frame.url() === CHOICE_FORM_URL
      && value.method === 'post' && value.action === CHOICE_RESULT_URL && value.encoding === 'application/x-www-form-urlencoded'
      && value.checkbox_count === 3 && value.radio_count === 3
      && codeList(value.checkboxes, ['cb1', 'cb2', 'cb3']) && codeList(value.radios, ['rd1', 'rd2', 'rd3'])) {
      append({ kind: value.kind, document: value.document, checkboxes: [...value.checkboxes], radios: [...value.radios] });
    } else if (value.kind === 'choice-result' && frame.url() === CHOICE_RESULT_URL) {
      const projected = fields(value.fields);
      if (projected) append({ kind: value.kind, document: value.document, fields: projected });
    }
  });
  const source = `(${installChoiceObserver.toString()})(${JSON.stringify({ binding, goal: CHOICE_GOAL,
    formUrl: CHOICE_FORM_URL, resultUrl: CHOICE_RESULT_URL })}, ${choicePostDocument.toString()})`;
  await context.addInitScript({ content: source });
  // Native browser adapters may already have a page when CDP observation attaches.
  for (const page of context.pages()) if ([CHOICE_FORM_URL, CHOICE_RESULT_URL].includes(page.url())) await page.evaluate(source);
  context.on('request', request => {
    if (request.method() !== 'POST' || new URL(request.url()).origin !== new URL(CHOICE_FORM_URL).origin) return;
    const id = ++sequence; requests.set(request, id);
    append({ kind: 'choice-post', request: id, endpoint_matches: request.url() === CHOICE_RESULT_URL,
      navigation: request.isNavigationRequest(), fields: projectChoicePost(request.postData(), request.headers()['content-type']) });
  });
  context.on('requestfailed', request => {
    const id = requests.get(request);
    if (id !== undefined) append({ kind: 'choice-post-failed', request: id });
  });
  context.on('response', response => {
    const id = requests.get(response.request());
    if (id === undefined) return;
    const observe = (async () => {
      let timer;
      const completed = await Promise.race([response.finished().then(error => !error, () => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 8_000); })]);
      clearTimeout(timer);
      append({ kind: 'choice-post-response', request: id, status: response.status(), completed,
        html: /^text\/html(?:;|$)/i.test(response.headers()['content-type'] ?? '') });
    })();
    pending.add(observe); void observe.finally(() => pending.delete(observe));
  });
  return { read: () => ({ available: true, dropped_events: dropped, events: structuredClone(events) }),
    settle: async () => { await Promise.all([...pending]); } };
}
