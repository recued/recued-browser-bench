import { randomUUID, createHash } from 'node:crypto';

export const TOP_STORY_POLICY = 'agent-browser-top-story-v1';
const origin = 'https://news.ycombinator.com';
const valid = value => value?.kind === 'top-story' && typeof value.document === 'string' && value.document.length <= 50
  && /^\d{1,20}$/.test(value.story_id ?? '') && typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 500
  && Number.isSafeInteger(value.points) && value.points >= 0 && value.points <= 1_000_000_000
  && Number.isFinite(value.captured_at_ms) && value.captured_at_ms > 0;

/** Passive DOM observations in the agent's browser. No navigation, clicks,
 * response replacement, or values supplied to the model. */
export async function observeTopStory(context) {
  const events = [], seen = new Set(); let dropped = 0;
  const binding = '__bench_story_' + randomUUID().replaceAll('-', '');
  await context.exposeBinding(binding, ({ frame }, value) => {
    let url; try { url = new URL(frame.url()); } catch { return; }
    if (url.origin !== origin || url.pathname !== '/' || frame !== frame.page().mainFrame() || !valid(value)) return;
    const key = JSON.stringify([value.document, value.story_id, value.title, value.points]);
    if (seen.has(key)) return;
    seen.add(key);
    if (events.length === 32) { dropped++; return; }
    const event = { kind: 'top-story', document: value.document, story_id: value.story_id,
      title: value.title, points: value.points, captured_at_ms: value.captured_at_ms };
    events.push({ ...event, observation_sha256: createHash('sha256').update(JSON.stringify(event)).digest('hex') });
  });
  await context.addInitScript(({ binding, origin }) => {
    if (location.origin !== origin || location.pathname !== '/' || window !== window.top) return;
    const documentId = crypto.randomUUID(); let last = '';
    const inspect = () => {
      const row = document.querySelector('.athing');
      if (!row || row.querySelector('.rank')?.textContent?.trim() !== '1.') return;
      const title = row.querySelector('.titleline > a')?.textContent?.trim();
      const score = row.nextElementSibling?.querySelector('.score')?.textContent?.trim().match(/^([\d,]+) points?$/);
      if (!title || !score || !/^\d{1,20}$/.test(row.id)) return;
      const points = Number(score[1].replaceAll(',', '')), key = JSON.stringify([row.id, title, points]);
      if (last === key) return; last = key;
      void globalThis[binding]({ kind: 'top-story', document: documentId, story_id: row.id, title, points,
        captured_at_ms: Date.now() }).catch(() => {});
    };
    const watch = () => { inspect(); new MutationObserver(inspect).observe(document.documentElement,
      { childList: true, subtree: true, characterData: true }); };
    if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch, { once: true });
  }, { binding, origin });
  return {
    read: ({ before_ms = Date.now() } = {}) => ({ available: true, policy: TOP_STORY_POLICY, cutoff_ms: before_ms,
      dropped_events: dropped, events: structuredClone(events.filter(event => event.captured_at_ms <= before_ms)) }),
    settle: async () => { await Promise.all(context.pages().filter(page => page.url().startsWith(origin + '/'))
      .map(page => page.evaluate(() => {}).catch(() => {}))); },
  };
}

/** The expected facts come from observed versions before the answer, never
 * from a fresh post-answer navigation. Keep all versions to avoid a race when
 * the visible value changes while the agent is producing its answer. */
export function topStoryOracle(observation) {
  const missing = () => ({ basis: TOP_STORY_POLICY, error: 'live page check unavailable: agent-browser top-story snapshot missing or incomplete' });
  if (observation?.available !== true || observation.policy !== TOP_STORY_POLICY || observation.dropped_events !== 0
    || !Number.isFinite(observation.cutoff_ms) || !Array.isArray(observation.events)) return missing();
  const snapshots = observation.events.filter(value => valid(value) && value.captured_at_ms <= observation.cutoff_ms);
  if (!snapshots.length || snapshots.length > 32) return missing();
  const last = snapshots.at(-1);
  return { basis: TOP_STORY_POLICY, title: last.title, points: last.points, cutoff_ms: observation.cutoff_ms,
    snapshots: snapshots.map(({ document, story_id, title, points, captured_at_ms, observation_sha256 }) =>
      ({ document, story_id, title, points, captured_at_ms, observation_sha256 })) };
}
