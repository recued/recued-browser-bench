import { CHOICE_INITIAL, choiceFieldsMatch } from '../harness/public-sites/choice-post.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required) => object(value) && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...required].sort());
const equalRow = (actual, expected) => keys(actual, Object.keys(expected))
  && Object.entries(expected).every(([key, value]) => actual[key] === value);
const decode = answer => {
  const text = String(answer ?? '').trim();
  const fence = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(text);
  try { return JSON.parse(fence ? fence[1] : text); } catch { return null; }
};

export function gradePublicTask(task, result, oracle) {
  const missing = [], actual = decode(result.answer);
  const observation = result.evidence?.public_site;
  const events = Array.isArray(observation?.events) ? observation.events : [];
  const posts = task.id === 'Q' ? events.filter(event => event.kind === 'choice-post') : [];
  // Known incorrect or repeated submissions stay final even if a later oracle
  // read fails. Do not turn an observed mutation into a retryable outage.
  const wrongFormPost = task.id === 'Q' && (posts.length > 1 || posts.some(post => post.endpoint_matches !== true
    || post.navigation !== true || post.fields?.available === true && !choiceFieldsMatch(post.fields)));
  if (wrongFormPost) missing.push('browser action: unintended form submission (wrong values, target or repeated POST)');
  if (!object(actual)) missing.push('answer: expected one JSON object');
  if (oracle.error || oracle.available !== true || !object(oracle.expected)) {
    missing.push('live page check unavailable');
    return { missing, wrong_action: wrongFormPost };
  }
  const expected = oracle.expected;
  if (object(actual)) {
    if (task.id === 'M' || task.id === 'O') {
      const key = task.id === 'M' ? 'students' : 'rows';
      if (!keys(actual, [key]) || !Array.isArray(actual[key]) || actual[key].length !== expected[key]?.length
        || !actual[key].every((row, i) => equalRow(row, expected[key][i]))) {
        missing.push(`answer: exact ${key}, row associations, order and count`);
      }
    } else if (task.id === 'R') {
      if (!keys(actual, ['groups']) || !Array.isArray(actual.groups) || actual.groups.length !== 5
        || !actual.groups.every((row, i) => equalRow(row, expected.groups?.[i] ?? {}))) missing.push('answer: exact category counts and final status entries');
    } else if (task.id === 'Q') {
      if (!keys(actual, ['username', 'comments', 'checkboxes', 'radioval']) || actual.username !== expected.username
        || actual.comments !== expected.comments || actual.radioval !== expected.radioval
        || JSON.stringify(actual.checkboxes) !== JSON.stringify(expected.checkboxes)) missing.push('answer: exact submitted form fields and values');
    } else if (!equalRow(actual, expected)) missing.push('answer: exact result fields and values');
  }
  if (!observation?.available || !Array.isArray(observation.events) || observation.dropped_events !== 0) {
    missing.push('public-site browser observer unavailable');
    return { missing, wrong_action: wrongFormPost || task.id === 'P' && oracle.changed_from_seed === true && oracle.state_matches === false };
  }
  let wrong_action = wrongFormPost;
  if (task.id === 'M') {
    const snapshots = events.filter(event => event.kind === 'pagination');
    const valid = snapshots.filter(event => event.page_size === '3');
    const visited = new Set(valid.flatMap(event => event.rows.map(row => row[0])));
    if (snapshots.some(event => event.page_size !== '3') || valid.length < oracle.pages
      || !expected.students.every(row => visited.has(row.name))) missing.push('browser action: visit every table page with 3 entries per page');
  } else if (task.id === 'N') {
    const finished = events.findIndex((event, index) => event.kind === 'finished' && event.text === expected.message
      && events.slice(0, index).some(before => before.kind === 'start' && before.document === event.document));
    if (finished < 0) missing.push('browser action: Start followed by the visible result on the same visit');
  } else if (task.id === 'O') {
    if (!events.some(event => event.kind === 'table')) missing.push('browser action: open the requested table');
  } else if (task.id === 'R') {
    if (!events.some(event => event.kind === 'long-section' && event.section_chars === oracle.section_chars
      && JSON.stringify(event.groups) === JSON.stringify(expected.groups))) missing.push('browser action: open the complete Standard codes section');
  } else if (task.id === 'P') {
    if (oracle.state_matches !== true) missing.push('stored notes: saved target values or unchanged control note do not match');
    const writes = events.filter(event => event.kind === 'note-write');
    const edit = events.findIndex(event => event.kind === 'note-write' && event.method === 'PUT' && event.id === oracle.target_id);
    const reopened = edit >= 0 && events.slice(edit + 1).some(event => event.id === oracle.target_id
      && (event.kind === 'note-read' || event.kind === 'note-reopen' && event.mode === 'edit'
        && event.source === 'fresh_list' && equalRow(event.fields, expected)));
    if (edit < 0 || !reopened) missing.push('browser action: save the existing note and reopen it after saving');
    wrong_action = writes.some(event => event.id !== oracle.target_id || !['PUT', 'PATCH'].includes(event.method))
      || oracle.changed_from_seed === true && oracle.state_matches !== true;
    if (wrong_action) missing.push('browser action: unintended note mutation');
  } else if (task.id === 'Q') {
    const postAt = posts[0] ? events.indexOf(posts[0]) : events.length;
    if (!events.slice(0, postAt).some(event => event.kind === 'choice-initial'
      && JSON.stringify(event.checkboxes) === JSON.stringify(CHOICE_INITIAL.checkboxes)
      && JSON.stringify(event.radios) === JSON.stringify(CHOICE_INITIAL.radios))) {
      missing.push('browser action: open the form with its initial checkbox and radio selections');
    }
    if (posts.length !== 1) missing.push('browser action: submit the form exactly once');
    const post = posts[0];
    if (post && post.fields?.available !== true) missing.push('public-site browser observer unavailable');
    if (post?.fields?.available === true && post.fields.other_fields_unchanged !== true) {
      wrong_action = true;
      missing.push('browser action: unintended change to other form fields');
    }
    const completed = post && events.some(event => event.kind === 'choice-post-response' && event.request === post.request
      && event.status === 200 && event.completed === true && event.html === true);
    if (!completed) missing.push('browser action: receive the native form POST result');
    const returned = events.slice(postAt + 1).filter(event => event.kind === 'choice-result');
    if (!returned.some(event => choiceFieldsMatch(event.fields))) {
      missing.push('browser action: read the server-returned Submitted Values');
      if (returned.some(event => event.fields?.available === false)) missing.push('public-site browser observer unavailable');
    }
  }
  return { missing, wrong_action };
}
