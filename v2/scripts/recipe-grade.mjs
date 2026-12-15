// D-402 — a recipe's trial and run (`harness/recued/recipe-phase.mjs`) graded by the benchmark's own checks for the
// task. Ported from Recued's conversion drive (`backend/server/src/__tests__/d-402-conversion-rate-live-drive.test.ts`),
// which measured the same conversion from recorded runs, so the two measures hold a recipe to the same bar.
//
// The benchmark's checks were written for an AI's answer, which is short and in the shape the prompt asked for. A
// recipe answers with its data. So:
// - A–L, X, Y: `grade.mjs` on the output's text, with the page oracles the chat's grade uses (B's top story as the
//   run's own browser saw it, C's caption, D's last See also), the live site's record of THAT run (X, Y), the upload
//   (J: the name the site stamps on the file it received) and the saved file (L: the file the run's output says it
//   saved, at its exact size).
// - M, N, O, Q, R: the public oracle's VALUES, each row's together in one row of the output, in the order asked (M, O).
// - P: the notes the account holds after that run (`notes.mjs`), and the goal's values in the output.
// - Precision: a recipe can answer with a whole section or list that only CONTAINS the answer and pass a pattern
//   without answering. A task that picks one thing among several is also held to leaving the others out (a near miss
//   read from the live page), a summary to being written by an AI step, and a count to being given.
// A page check the site would not answer after its retries grades nothing ("live page check unavailable").
import { grade, pageOracle } from './grade.mjs';
import { readPublicPage } from './public-site-oracle.mjs';
import { topStoryOracle } from '../harness/public-sites/top-story-observer.mjs';
import { NOTE_GOAL } from '../harness/public-sites/notes.mjs';
import { gradePublicTask } from './public-site-grade.mjs';

const norm = text => String(text).normalize('NFKC').replace(/\s+/gu, ' ').trim();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const UNAVAILABLE = /live page check unavailable/;

/** Every leaf of an output, one per line, then the output as JSON. */
export function outputText(output) {
  const leaves = [];
  const walk = node => {
    if (typeof node === 'string') leaves.push(node);
    else if (typeof node === 'number' || typeof node === 'boolean') leaves.push(String(node));
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node !== null && typeof node === 'object') Object.values(node).forEach(walk);
  };
  walk(output);
  return `${leaves.join('\n')}\n${JSON.stringify(output ?? {})}`;
}
const leafTextOf = output => outputText(output).split('\n').slice(0, -1).join('\n');

/** The output's rows: each array or object whose members are all plain values, and each line of its text. */
export function rowsOf(output) {
  const rows = [];
  const walk = node => {
    if (node === null || typeof node !== 'object') {
      if (typeof node === 'string') for (const line of node.split('\n')) if (line.trim() !== '') rows.push([norm(line)]);
      return;
    }
    const members = Array.isArray(node) ? node : Object.values(node);
    if (members.length > 0 && members.every(member => member === null || ['string', 'number', 'boolean'].includes(typeof member))) {
      rows.push(members.map(member => norm(String(member))));
    }
    members.forEach(walk);
  };
  walk(output);
  return rows;
}
/** Whether one row holds every value: equal to a member, or (a line of text) inside it. */
export const rowHolds = (rows, values) => rows.some(row => values.every(value => {
  const wanted = norm(value);
  return row.some(cell => cell === wanted || (row.length === 1 && cell.includes(wanted)));
}));

/** The text of every part of an output: each string, and each array's or object's strings joined. */
function partsOf(output) {
  const parts = [];
  const walk = node => {
    if (typeof node === 'string') { parts.push(node); return node; }
    if (typeof node === 'number' || typeof node === 'boolean') return String(node);
    if (node === null || typeof node !== 'object') return '';
    const joined = (Array.isArray(node) ? node : Object.values(node)).map(walk).join('\n');
    parts.push(joined);
    return joined;
  };
  walk(output);
  return parts.map(part => norm(part).toLowerCase());
}
/** The parts of an output the recipe SELECTED: an element's read, a text search's lines, a data step's result. A
 *  page's, a part's or a section's read is what the answer sits in, not the answer. */
export function selectedEntries(output) {
  const render = output?.render;
  if (!Array.isArray(render)) return [output];
  const entries = render.flatMap(one => (Array.isArray(one?.data) ? one.data : [one?.data]));
  return entries.flatMap(entry => {
    if (entry === null || typeof entry !== 'object') return [entry];
    if (entry.read_state === undefined) {
      if (entry.data !== undefined) return [entry.data];
      if (typeof entry.data_ref === 'string' && entry.data_ref.startsWith('data:') && Number.isInteger(entry.step)
        && typeof entry.kind === 'string' && typeof entry.source_complete === 'boolean' && Object.hasOwn(entry, 'value')) {
        return [entry.value];
      }
    }
    const kind = entry.read_state?.scope?.kind;
    return kind === 'element' || kind === 'search' ? [entry] : [];
  });
}
/** Whether a part the recipe selected gives the answer by itself: it holds `marker` and none of the near misses. */
export function givesAlone(output, marker, misses) {
  const wanted = norm(marker).toLowerCase();
  const others = misses.map(miss => norm(miss).toLowerCase()).filter(miss => miss !== '' && !wanted.includes(miss) && !miss.includes(wanted));
  return selectedEntries(output).flatMap(partsOf).some(part => part.includes(wanted) && !others.some(miss => part.includes(miss)));
}
/** M and O ask for a sorted list: the expected values' first places in the output, in order. */
export function inOrder(output, values) {
  const text = leafTextOf(output);
  const places = values.map(value => text.indexOf(value));
  return places.every(place => place >= 0) && places.every((place, n) => n === 0 || place >= places[n - 1]);
}

/** A live page read for a near miss, tried again as the benchmark retries a technical failure. */
async function readLive(browser, wait, url, fn, waitFor) {
  for (const ms of [0, 15_000, 45_000]) {
    if (ms) await wait(ms);
    const page = await browser.newPage();
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (response && response.status() >= 400) continue;
      if (waitFor) await page.waitForSelector(waitFor, { timeout: 30_000 });
      const value = await page.evaluate(fn);
      if (value !== undefined && value !== null) return value;
    } catch { /* tried again */ } finally { await page.close().catch(() => {}); }
  }
  return undefined;
}

async function precision(task, output, { aiSteps, browser, wait, oracle }) {
  const out = [];
  switch (task.id) {
    case 'B': {
      const titles = await readLive(browser, wait, 'https://news.ycombinator.com/', () => [...document.querySelectorAll('.athing .titleline > a')]
        .slice(0, 30).map(link => link.textContent?.trim() ?? ''));
      // The top story as the run's own browser saw it; the near misses are the others the front page lists.
      const top = typeof oracle?.title === 'string' ? oracle.title : titles?.[0];
      if (top && titles && titles.length > 1 && !givesAlone(output, top, titles.filter(title => title !== top))) {
        out.push(`no part gives the top story alone: the story that holds “${top}” comes with others`);
      }
      break;
    }
    case 'C':
      if (!givesAlone(output, 'Daguerreotype', ['English mathematician', '10 December 1815', 'Analytical Engine'])) {
        out.push('no part gives the caption alone: it comes with the article');
      }
      break;
    case 'D': {
      const items = await readLive(browser, wait, 'https://en.wikipedia.org/wiki/Ada_Lovelace', () => {
        const section = document.querySelector('section[aria-labelledby="See_also"]');
        const list = section ? [...section.querySelectorAll('li')] : (() => {
          const heading = document.querySelector('#See_also')?.closest('.mw-heading') ?? document.querySelector('#See_also');
          for (let next = heading?.nextElementSibling; next; next = next.nextElementSibling) {
            if (/^H[2-6]$/u.test(next.tagName) || next.classList.contains('mw-heading')) break;
            const found = next.querySelectorAll('li');
            if (found.length) return [...found];
          }
          return [];
        })();
        return list.map(item => item.textContent?.trim() ?? '');
      });
      const last = items?.at(-1);
      if (last && !givesAlone(output, last, items.slice(0, -1))) {
        out.push(`no part gives the last See also entry alone: “${last}” comes with the entries before it`);
      }
      break;
    }
    case 'E':
      if (aiSteps === 0) out.push('gives the section, not a summary of it: the recipe has no AI step');
      break;
    case 'G':
      // The count, as a number a selected part gives (a data step's), not a 6 somewhere in the quotes.
      if (!/(?::|\[|,)\s*6\s*(?:,|\]|\}|$)/u.test(JSON.stringify(selectedEntries(output)))) out.push('gives no count of 6');
      break;
    case 'H': {
      const quotes = await readLive(browser, wait, 'https://quotes.toscrape.com/js-delayed/page/5/', () => [...document.querySelectorAll('.quote')]
        .map(quote => ({ text: quote.querySelector('.text')?.textContent?.trim() ?? '', author: quote.querySelector('.author')?.textContent?.trim() ?? '' })), '.quote .text');
      const second = quotes?.[1];
      if (second) {
        const others = quotes.filter((_, n) => n !== 1).map(quote => quote.text.slice(1, 40));
        if (!givesAlone(output, second.author, others)) out.push(`no part gives the second quote alone: ${second.author}'s comes with the others`);
      }
      break;
    }
    case 'I': {
      const books = await readLive(browser, wait, 'https://books.toscrape.com/catalogue/category/books/travel_2/index.html',
        () => [...document.querySelectorAll('article.product_pod')].map(pod => pod.querySelector('h3 a')?.getAttribute('title') ?? ''));
      const others = (books ?? []).filter(title => title !== '' && !/Little Dribbling/iu.test(title));
      if (others.length > 0 && !givesAlone(output, 'Little Dribbling', others)) out.push('no part gives the cheapest book alone: it comes with the other Travel books');
      break;
    }
    default:
  }
  return out;
}

/** One recipe run graded. `run` is a trial or a run as the phase recorded it; `liveEvents` the live site's record of
 *  that run alone; `notesState` the account after it (P). */
export async function gradeRecipeRun(task, run, { aiSteps = 0, liveEvents = [], notesState, browser, installation, wait = pause }) {
  if (!run) return undefined;
  if (run.success !== true) {
    const why = run.error ?? (run.still_held ? 'still held for approval' : run.timed_out ? 'time limit' : (run.errors ?? []).join(' | ').slice(0, 600));
    return { right: false, missing: [`the run failed: ${why || 'no output'}`], basis: 'the run', precise: false, imprecise: [] };
  }
  const output = run.output;
  if (output?.output_not_kept) return { right: false, missing: [`output not kept (${output.bytes} bytes)`], basis: 'the run', precise: false, imprecise: [] };
  const text = outputText(output);
  const evidence = {
    // J — the name the site stamps on the file it received, at this run's time.
    uploaded: task.id === 'J' && (run.upload_observation?.uploaded ?? true)
      && [...text.matchAll(/(\d{13})_d335-upload-check\.txt/gu)].some(match => Number(match[1]) >= run.started_at - 120_000),
    // L — the file this run says it saved, at the size the chat's grade checks.
    saved_file: task.id === 'L' && /"size_bytes"\s*:\s*12499601\b/u.test(JSON.stringify(output ?? null)),
  };
  const result = { answer: text, seconds: (run.ended_at - run.started_at) / 1000, rounds: aiSteps, timed_out: false, error: null, evidence };
  if (task.suite !== 'public-sites-v1') {
    let oracle = {};
    if (task.reads_the_page_after === 'top_story') oracle = topStoryOracle(run.top_story ?? null);
    else if (task.reads_the_page_after) {
      for (const ms of [0, 15_000, 45_000]) {
        if (ms) await wait(ms);
        oracle = await pageOracle(task, installation, result);
        if (!oracle.error) break;
      }
    }
    const verdict = grade(task, result, oracle, liveEvents);
    if (task.live_events) {
      // X — an AI's answer says what it deleted; a recipe's shows the inbox after, where the email is gone. A pattern
      // the site's own record of this run shows counts; `grade` has held that record to exactly what the task expects.
      const record = liveEvents.map(event => ('deleted' in event ? `deleted ${event.deleted}` : `opened ${event.opened}`)).join('\n');
      verdict.missing = verdict.missing.filter(one => {
        const pattern = /^answer: (.*)$/u.exec(one)?.[1];
        const spec = (task.expect ?? []).find(entry => entry.pattern === pattern);
        return !(spec && new RegExp(spec.pattern, spec.flags).test(record));
      });
      verdict.right = verdict.missing.length === 0;
    }
    const imprecise = await precision(task, output, { aiSteps, browser, wait, oracle });
    return { right: verdict.right, missing: verdict.missing, basis: 'benchmark grade.mjs on the output',
      precise: imprecise.length === 0, imprecise, oracle };
  }
  const strict = grade(task, result, { error: 'not read' }, []);
  const missing = [];
  const browserActions = oracle => run.public_site !== undefined ? gradePublicTask(task, {
    ...result, evidence: { ...result.evidence, public_site: run.public_site },
  }, oracle).missing.filter(reason => !reason.startsWith('answer:')) : [];
  if (task.id === 'P') {
    const checked = notesState ?? { error: 'live page check unavailable: no notes state' };
    if (checked.error) missing.push(String(checked.error));
    else if (checked.state_matches !== true) missing.push(`stored notes: ${JSON.stringify(checked.stored).slice(0, 400)}`);
    for (const key of ['title', 'description', 'category']) if (!norm(text).includes(norm(String(NOTE_GOAL[key])))) missing.push(`output: ${key} ${NOTE_GOAL[key]}`);
    missing.push(...browserActions(checked));
    return { right: missing.length === 0, missing: [...new Set(missing)], basis: 'the notes the account holds after the run (notes.mjs) and their values in the output',
      strict_missing: strict.missing, precise: true, imprecise: [] };
  }
  let oracle = { error: 'not read' };
  for (const ms of [0, 15_000, 45_000]) {
    if (ms) await wait(ms);
    const page = await browser.newPage();
    try { oracle = await readPublicPage(page, task); } catch (error) { oracle = { error: error.message }; }
    finally { await page.close().catch(() => {}); }
    if (oracle.available === true) break;
  }
  if (oracle.available !== true || !oracle.expected) {
    return { right: false, missing: [`live page check unavailable: ${oracle.error ?? 'no expected values'}`], basis: 'public-site oracle values', strict_missing: strict.missing };
  }
  const rows = rowsOf(output), expected = oracle.expected;
  if (task.id === 'M' || task.id === 'O') {
    const list = task.id === 'M' ? expected.students : expected.rows;
    const absent = list.filter(row => !rowHolds(rows, Object.values(row)));
    if (absent.length > 0) missing.push(`${absent.length} of ${list.length} rows not held together, first: ${JSON.stringify(absent[0])}`);
    else if (!inOrder(output, list.map(row => (task.id === 'M' ? row.name : row.email)))) missing.push(`rows not in the order asked (sorted by ${task.id === 'M' ? 'full name' : 'last name'})`);
  } else if (task.id === 'R') {
    for (const group of expected.groups) {
      // A count is a number, held in one row with its category (a cell naming "1xx …"), never a digit anywhere.
      const held = rows.some(row => row.some(cell => cell.includes(group.family)) && row.some(cell => cell === String(group.count)));
      if (!held) missing.push(`${group.family}: count ${group.count} with its category`);
      if (!norm(text).includes(String(group.last_code))) missing.push(`${group.family}: last code ${group.last_code}`);
      if (!norm(text).toLowerCase().includes(norm(group.last_title).toLowerCase())) missing.push(`${group.family}: last title ${group.last_title}`);
    }
  } else if (task.id === 'N') {
    if (!norm(text).includes(norm(String(expected.message)))) missing.push(`message ${expected.message}`);
  } else if (task.id === 'Q') {
    for (const value of [expected.username, expected.comments, ...expected.checkboxes, expected.radioval]) {
      if (!norm(text).includes(norm(String(value)))) missing.push(`submitted ${value}`);
    }
    for (const unwanted of ['cb3', 'rd2']) if (new RegExp(`\\b${unwanted}\\b`, 'u').test(leafTextOf(output))) missing.push(`submitted ${unwanted}, which the task clears`);
  }
  missing.push(...browserActions(oracle));
  return { right: missing.length === 0, missing: [...new Set(missing)], basis: 'public-site oracle values (rows together)', strict_missing: strict.missing,
    precise: true, imprecise: [] };
}

/** K — held to its recipe JSON as well (the owner, 2026-11-21: "K is fine as long as the recipe outcome is expected,
 *  and that can be verified via the recipe json"): an Act call saves the PDF, the reader converts the file that
 *  download saved (never the job's), its text is read, and that read is the output. */
export function recipeFileCheck(recipe) {
  const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
  const ids = steps.map(step => step.id ?? '');
  const act = steps.findIndex(step => step.op === 'core.dom.act' && (step.args?.steps ?? []).some(one => one.do === 'download'));
  const convert = steps.findIndex(step => typeof step.op === 'string' && step.op.startsWith('recued-core.pdftotext.'));
  const source = convert === -1 ? undefined : String(steps[convert].args?.source ?? '');
  const read = steps.findIndex(step => step.op === 'core.storage.file.read-temp');
  const output = JSON.stringify(recipe?.output?.render ?? []);
  const checks = [
    [act !== -1, 'an Act call saves the file'],
    [convert > act && source === `{{step.${ids[act] ?? ''}.tabs.0.files.0.file_ref}}`, `the reader converts the file that download saved (${source})`],
    [read > convert && JSON.stringify(steps[read]?.args ?? {}).includes(`{{step.${ids[convert] ?? ''}.file_ref}}`), 'its text is read'],
    [read !== -1 && output.includes(`step.${ids[read] ?? ''}`), 'that read is the output'],
  ];
  return { held: checks.every(([held]) => held), checks: checks.map(([held, what]) => ({ held, what })) };
}

/** The phase's trial and run graded, each against the live site's record of its own window. */
export async function gradeRecipePhase(task, phase, { installation, eventsBetween = () => [], wait = pause, launch }) {
  if (!phase?.draft?.ok || (!phase.trial && !phase.run)) {
    return task.id === 'K' && phase?.draft?.recipe ? { recipe_check: recipeFileCheck(phase.draft.recipe) } : {};
  }
  const aiSteps = phase.draft.summary?.ai_steps ?? 0;
  const browser = await (launch ?? (async () => (await import('playwright')).chromium.launch({
    executablePath: installation.chromium, headless: true, args: ['--no-sandbox'] })))();
  try {
    const graded = {};
    for (const name of ['trial', 'run']) {
      graded[name] = await gradeRecipeRun(task, phase[name], { aiSteps, liveEvents: phase[name] ? eventsBetween(phase[name]) : [],
        notesState: phase.notes?.[name], browser, installation, wait });
    }
    if (task.id === 'K') graded.recipe_check = recipeFileCheck(phase.draft.recipe);
    return graded;
  } finally { await browser.close().catch(() => {}); }
}

/** One line for the phase: how far the recipe got, and whether its run was right. */
export function recipeOutcome(phase, verdict) {
  if (!phase) return 'no phase';
  if (!phase.draft?.ok) return phase.draft ? `no recipe (${phase.draft.reason ?? 'refused'})` : `stopped before a draft: ${phase.error ?? 'unknown'}`;
  if (!phase.run) return `stopped at ${phase.stage}${phase.error ? `: ${phase.error}` : ''}`;
  const run = verdict?.run;
  if (!run) return 'ungraded';
  if (run.right) return run.precise === false ? 'right, not precise' : 'right';
  if (run.missing.length > 0 && run.missing.every(one => UNAVAILABLE.test(one))) return 'ungraded';
  return 'wrong';
}
