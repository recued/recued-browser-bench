import { liveSiteMissing } from '../harness/live-site/site.mjs';
import { gradePublicTask } from './public-site-grade.mjs';
import { publicPageOracle } from './public-site-oracle.mjs';
import { TOP_STORY_POLICY, topStoryOracle } from '../harness/public-sites/top-story-observer.mjs';

const words = text => String(text).normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
export function checkedOracle(task, oracle) {
  if (task.reads_the_page_after === 'top_story' && oracle.basis === TOP_STORY_POLICY
    && (!Array.isArray(oracle.snapshots) || !oracle.snapshots.length || oracle.snapshots.length > 32
      || oracle.snapshots.some(snapshot => typeof snapshot?.title !== 'string' || !Number.isSafeInteger(snapshot.points)))) {
    return { ...oracle, error: 'live page check unavailable: invalid observed snapshot evidence' };
  }
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const available = task.reads_the_page_after === 'top_story' ? text(oracle.title) && Number.isInteger(oracle.points)
    : task.reads_the_page_after === 'caption' ? text(oracle.caption)
    : task.reads_the_page_after === 'see_also' ? text(oracle.title) : true;
  return oracle.error || available ? oracle : { ...oracle, error: 'live page check unavailable: expected page content missing' };
}
export function grade(task, result, oracle = {}, events = []) {
  oracle = checkedOracle(task, oracle);
  const answer = result.answer ?? '';
  const missing = (task.expect ?? []).filter(e => !new RegExp(e.pattern, e.flags).test(answer)).map(e => `answer: ${e.pattern}`);
  if (result.timed_out) missing.push('time limit');
  if (result.error) missing.push(result.error);
  if (typeof result.seconds !== 'number' || !Number.isFinite(result.seconds)) missing.push('answer clock unavailable');
  if (typeof result.rounds !== 'number') missing.push('model round count unavailable');
  if (task.live_events) {
    const error = liveSiteMissing(events, task.live_events);
    if (error) missing.push(error);
  }
  const normalized = words(answer);
  const publicVerdict = task.suite === 'public-sites-v1' ? gradePublicTask(task, result, oracle) : null;
  if (publicVerdict) missing.push(...publicVerdict.missing);
  if (task.reads_the_page_after && !publicVerdict) {
    if (oracle.error) missing.push('live page check unavailable');
    else if (task.reads_the_page_after === 'top_story') {
      if (oracle.basis === TOP_STORY_POLICY) {
        const named = oracle.snapshots.filter(snapshot => normalized.includes(words(snapshot.title)));
        if (!named.length) missing.push('current top story title');
        else if (!named.some(snapshot => new RegExp(`\\b${snapshot.points}\\b`).test(answer.replaceAll(',', '')))) missing.push('current top story points');
      } else {
        if (!oracle.title || !normalized.includes(words(oracle.title))) missing.push('current top story title');
        if (!Number.isInteger(oracle.points) || !new RegExp(`\\b${oracle.points}\\b`).test(answer.replaceAll(',', ''))) missing.push('current top story points');
      }
    } else if (task.reads_the_page_after === 'caption') {
      const required = [...new Set(String(oracle.caption ?? '').match(/\p{L}{5,}|\d{4}/gu) ?? [])].filter(w => !/^lovelace$/i.test(w));
      if (!required.length) missing.push('live caption unavailable');
      else for (const word of required) if (!normalized.includes(words(word))) missing.push(`caption: ${word}`);
    } else if (task.reads_the_page_after === 'see_also') {
      if (!oracle.title || !normalized.includes(words(oracle.title))) missing.push('last See also title');
    }
  }
  if (task.id === 'J' && !result.evidence?.uploaded) missing.push('actual upload action');
  if (task.id === 'L' && !result.evidence?.saved_file) missing.push('saved file of 12499601 bytes');
  return { right: missing.length === 0, missing: [...new Set(missing)],
    ...(publicVerdict ? { public_site_verdict: { wrong_action: publicVerdict.wrong_action } } : {}) };
}

// Identical policy for every arm. B uses pre-answer agent-browser snapshots;
// the remaining independent page checks run after the measured answer.
export async function pageOracle(task, installation, result) {
  if (!task.reads_the_page_after) return {};
  if (task.id === 'B') return topStoryOracle(result?.evidence?.public_site);
  if (task.suite === 'public-sites-v1') return task.id === 'P'
    ? { error: 'live page check unavailable: disposable Notes state not provided' } : publicPageOracle(task, installation);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: installation.chromium, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const response = await page.goto('https://en.wikipedia.org/wiki/Ada_Lovelace', { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (response && response.status() >= 400) return { error: `live page check unavailable: HTTP ${response.status()}`, http_status: response.status() };
    if (task.id === 'C') return checkedOracle(task, { caption: await page.locator('.infobox-caption').first().innerText() });
    return checkedOracle(task, { title: await page.evaluate(() => {
      const section = document.querySelector('section[aria-labelledby="See_also"]');
      if (section) return [...section.querySelectorAll('li')].at(-1)?.textContent?.trim();
      const heading = document.querySelector('#See_also')?.closest('.mw-heading') ?? document.querySelector('#See_also');
      for (let sibling = heading?.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        if (/^H[2-6]$/.test(sibling.tagName) || sibling.classList.contains('mw-heading')) break;
        const items = sibling.querySelectorAll('li');
        if (items.length) return items[items.length - 1].textContent.trim();
      }
      return null;
    }) });
  } catch { return { error: 'live page check unavailable' }; }
  finally { await browser.close(); }
}
