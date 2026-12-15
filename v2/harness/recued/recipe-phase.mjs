// Convert this measured Chat execution once, save the generated draft intact,
// and execute it in cleared browser state. A replay retry uses the same saved ID.
import { createHash } from 'node:crypto';
import { sleep } from './client.mjs';
import { notesAccountClient } from '../public-sites/notes.mjs';

/** The answer that lets a Kitchen trial's step go ahead (`BROWSER_TRIAL_DO_OPTION` in Recued's contracts). */
export const TRIAL_DO = 'browser_trial_do';
/** A secret's ask offers only this: the step stops there (`BROWSER_SECRET_STOP_OPTION`). */
export const SECRET_STOP = 'browser_secret_stop';
/** "Make a recipe" waits for the owner's model to label the run, as long as the webclient waits for it
 *  (`LEARNING_DRAFT_RPC_TIMEOUT_MS`). */
export const DRAFT_SECONDS = 180;
/** What the phase can add to a worker's time: the draft, a trial and a run given the chat's own limit each, and
 *  time to save, check and read. The runner adds it to the worker's limit when the phase is on. */
export const recipePhaseSeconds = config => DRAFT_SECONDS + 2 * config.maxSeconds + 120;
/** A run's output is kept for grading up to this size; past it, only its head (and the grade says so). */
export const OUTPUT_LIMIT = 400_000;

const keep = value => {
  const json = JSON.stringify(value ?? null);
  return json.length <= OUTPUT_LIMIT ? value : { output_not_kept: true, bytes: json.length, head: json.slice(0, 4_000) };
};
const message = error => String(error?.message ?? error).slice(0, 600);

/** What the draft is made of, as the conversion drive reports it. A fragile selector names one run's own element by
 *  a number in its id or address, or by an id a page's renderer makes up (Wikipedia's `#mwBXU`). */
export function recipeSummary(recipe) {
  const steps = Array.isArray(recipe?.steps) ? recipe.steps : [];
  const json = JSON.stringify(recipe ?? {});
  return {
    steps: steps.length,
    act_calls: steps.filter(step => step.op === 'core.dom.act').length,
    act_steps: steps.reduce((n, step) => n + (step.op === 'core.dom.act' && Array.isArray(step.args?.steps) ? step.args.steps.length : 0), 0),
    ai_steps: steps.filter(step => typeof step.op === 'string' && step.op.startsWith('core.ai.')).length,
    ops: [...new Set(steps.map(step => step.op ?? '(no op)'))],
    settings: Object.keys(recipe?.variables ?? {}).filter(key => key !== 'browser'),
    fragile_selectors: [...new Set([...json.matchAll(/"selector":"((?:[^"\\]|\\.)*)"/g)].map(match => match[1])
      .filter(selector => /#[\w-]*\d{4,}|\[id=\\?["']?[\w-]*\d{4,}|\d{6,}|#mw[\w-]{2,}/.test(selector)))],
  };
}

export async function runRecipePhase({ client, context, task, session_id, turn_id, ownerInput, notesAccount,
  publicObservation, uploadObservation, config, savedPhase, priorOrigins = [], tryRecipe = true, now = Date.now, wait = sleep }) {
  const phase = { started_at: now(), stage: 'draft' };
  const notes = notesAccount ? notesAccountClient(notesAccount) : undefined;
  // Asks open before the phase are the chat's: the phase answers only the ones its own runs raise.
  const answered = new Set(((await client.call('notification.pending_asks')).asks ?? []).map(ask => ask.ask_id));

  /** The owner at the screen: "Do it" to each change a trial asks about, yes to each held write, and P's password
   *  when a step asks for it (the chat's owner input, which gives it only on the Notes sign-in page). */
  const answer = async counts => {
    for (const ask of (await client.call('notification.pending_asks')).asks ?? []) {
      if (answered.has(ask.ask_id)) continue;
      answered.add(ask.ask_id);
      const options = (ask.options ?? []).map(option => option.id);
      if (options.includes(TRIAL_DO)) {
        counts.trial_asks++;
        await client.call('notification.submitAnswer', { ask_id: ask.ask_id, option_id: TRIAL_DO });
      } else if (ask.secret_prompt) {
        try { await ownerInput.answer(ask); counts.secrets++; } catch (error) {
          if (error.code !== 'BENCH_OWNER_INPUT_UNAVAILABLE') throw error;
          // A secret the bench does not hold: the step is stopped at once rather than left waiting out the run.
          counts.secrets_refused++;
          if (options.includes(SECRET_STOP)) await client.call('notification.submitAnswer', { ask_id: ask.ask_id, option_id: SECRET_STOP });
        }
      } else if (options.includes('approve')) {
        counts.approvals++;
        await client.call('notification.submitAnswer', { ask_id: ask.ask_id, option_id: 'approve' });
      }
    }
  };

  /** The webclient's held-run follower: the hold answered, then the run's kept result read (`execution.get` →
   *  `result`) until it is there and is not this same hold. A run held again further on is followed again. */
  const follow = async (held, deadline, counts) => {
    let runId = held.run_id;
    while (now() < deadline) {
      await answer(counts);
      if (runId === undefined && held.action_ref) {
        runId = (await client.call('execution.action.get', { action_ref: held.action_ref }).catch(() => null))?.receipt?.run_id;
      }
      if (runId !== undefined) {
        const next = (await client.call('execution.get', { run_id: runId }).catch(() => null))?.result;
        if (next !== undefined && next !== null && !(next.awaiting_approval === true && next.action_ref === held.action_ref)) return next;
      }
      await wait(500);
    }
    return { ...held, timed_out: true };
  };

  /** One run: started, its asks answered while the call is open, its holds followed, its result kept. */
  const runOnce = async start => {
    const counts = { trial_asks: 0, approvals: 0, secrets: 0, secrets_refused: 0 };
    const started_at = now(), deadline = started_at + config.maxSeconds * 1000;
    let settled = false, first, failure;
    start().then(value => { first = value; }, error => { failure = error; }).finally(() => { settled = true; });
    while (!settled) { await answer(counts); await wait(300); }
    if (failure) return { started_at, ended_at: now(), success: false, error: message(failure), holds: 0, ...counts };
    let result = first, holds = 0;
    while (result?.awaiting_approval === true && result.timed_out !== true && now() < deadline) {
      holds++;
      result = await follow(result, deadline, counts);
    }
    return {
      started_at, ended_at: now(), success: result?.success === true && result.awaiting_approval !== true,
      ...(result?.awaiting_approval === true ? { still_held: true } : {}), ...(result?.timed_out ? { timed_out: true } : {}),
      holds, ...counts, run_id: result?.run_id ?? first?.run_id,
      errors: keep((result?.errors ?? []).map(error => (typeof error === 'string' ? error : JSON.stringify(error)).slice(0, 800))),
      output: keep(result?.output),
      steps: (result?.steps ?? []).map(step => ({ id: step.id, type: step.type, skipped: step.skipped === true,
        ...(step.error ? { error: (typeof step.error === 'string' ? step.error : JSON.stringify(step.error)).slice(0, 400) } : {}),
        ...(step.foreach ? { foreach: step.foreach } : {}) })),
      ...(first?.capture ? { capture: { state: first.capture.state, ...(first.capture.reason ? { reason: first.capture.reason } : {}) } } : {}),
    };
  };

  /** A run starts as the owner's browser would: the chat's tabs closed and one plain page open, the Bridge's own
   *  panel kept. The new page opens first, so the window stays open while the others close. P's note is put back. */
  const freshStart = async () => {
    const pages = context.pages();
    const page = await context.newPage();
    for (const open of pages) if (!open.url().startsWith('chrome-extension://')) await open.close().catch(() => {});
    if (!tryRecipe) {
      await context.clearCookies();
      const origins = new Set([...priorOrigins, ...pages.flatMap(open => {
        const url = new URL(open.url());
        return ['http:', 'https:'].includes(url.protocol) ? [url.origin] : [];
      })]);
      if (notes) origins.add('https://practice.expandtesting.com');
      const cdp = await context.newCDPSession(page);
      try {
        await cdp.send('Network.clearBrowserCache');
        for (const origin of origins) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
      } finally { await cdp.detach(); }
    }
    await page.bringToFront().catch(() => {});
    if (notes) {
      await notes.reset();
      const seeded = await notes.check();
      if (seeded.available !== true || seeded.changed_from_seed !== false) throw new Error('Disposable Notes reset could not verify the seeded state.');
    }
  };

  /** B — the top story as the run's own browser saw it while that run went on (the observer the chat's grade uses). */
  const topStory = async run => {
    if (task.id !== 'B' || typeof publicObservation?.read !== 'function') return undefined;
    await publicObservation.settle?.();
    const seen = publicObservation.read({ before_ms: run.ended_at });
    return { ...seen, events: (seen.events ?? []).filter(event => event.captured_at_ms >= run.started_at) };
  };

  try {
    // The chat's own result on the account, before anything here changes it (P).
    if (notes) phase.notes = { chat: await notes.check() };

    if (savedPhase) {
      phase.draft = savedPhase.draft;
      phase.save = savedPhase.save;
      phase.reused_saved_recipe = true;
    } else {
      const draftStarted = now();
      const made = await client.call('chat.execution.request_recipe', { session_id, turn_id }, DRAFT_SECONDS * 1000);
      phase.draft = { ok: made.ok === true, seconds: (now() - draftStarted) / 1000, issues: made.issues ?? [],
        ...(made.ok === true ? { draft_id: made.draft_id } : { reason: made.reason }) };
      if (made.ok !== true) return phase;
      const draft = await client.call('kitchen.draft.get', { draft_id: made.draft_id });
      const recipe = JSON.parse(draft.source);
      const source_sha256 = createHash('sha256').update(draft.source).digest('hex');
      const recipe_sha256 = createHash('sha256').update(JSON.stringify(recipe)).digest('hex');
      phase.draft = { ...phase.draft, recipe_id: recipe.recipe_id, summary: recipeSummary(recipe), notes: draft.notes ?? [],
        validation: draft.validation, source_sha256, recipe_sha256, recipe };

      phase.stage = 'save';
      const saved = await client.call('recipe.save', { recipe });
      phase.save = { ok: saved?.saved === true, recipe_id: saved?.recipe_id, version: saved?.version,
        submitted_recipe_sha256: createHash('sha256').update(JSON.stringify(recipe)).digest('hex'),
        ...(saved?.op_warnings?.length ? { warnings: saved.op_warnings.map(String).slice(0, 10) } : {}) };
      if (phase.save.ok !== true) return phase;

    }
    const savedId = phase.save.recipe_id;
    phase.stage = 'run';
    await freshStart();
    await publicObservation?.settle();
    const baselineObservation = publicObservation?.read() ?? null;
    phase.run = await runOnce(() => client.call('execute', { recipe_id: savedId, trigger_source: 'manual' }, (config.maxSeconds + 60) * 1000));
    await publicObservation?.settle();
    const observation = publicObservation?.read({ before_ms: phase.run.ended_at });
    if (observation && task.id !== 'B') phase.run.public_site = {
      ...observation,
      dropped_events: observation.dropped_events - (baselineObservation?.dropped_events ?? 0),
      events: observation.events.slice(baselineObservation?.events.length ?? 0),
    };
    if (task.id === 'J' && uploadObservation) {
      const observed = uploadObservation();
      const selections = observed?.selections?.filter(row => row.selected_at >= phase.run.started_at) ?? [];
      const submissions = observed?.submissions?.filter(row => row.started_at >= phase.run.started_at && row.started_at <= phase.run.ended_at) ?? [];
      const uploaded = submissions.some(submission => submission.filename_compatible
        && selections.filter(row => row.selected_at <= submission.started_at).sort((a, b) => a.selected_at - b.selected_at).at(-1)?.matches_attachment);
      phase.run.upload_observation = { selections, submissions, uploaded };
    }
    if (notes) phase.notes.run = await notes.check();
    const runStory = await topStory(phase.run);
    if (runStory) phase.run.top_story = runStory;
    phase.stage = 'done';
  } catch (error) {
    phase.error = message(error);
  } finally {
    phase.ended_at = now();
    phase.seconds = (phase.ended_at - phase.started_at) / 1000;
  }
  return phase;
}
