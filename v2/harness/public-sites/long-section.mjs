export const STATUS_URL = 'https://en.wikipedia.org/wiki/List_of_HTTP_status_codes';

// Runs in either the independent checker or the passive browser observer. The
// section boundary is the next h2; nested h3 categories belong to the section.
export function statusSectionInDocument() {
  const heading = document.querySelector('h2#Standard_codes');
  const next = [...document.querySelectorAll('h2')].find(element => heading
    && Boolean(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
  if (!heading || !next) throw new Error('Standard codes section boundary missing');
  const range = document.createRange();
  range.setStartAfter(heading.closest('.mw-heading') ?? heading);
  range.setEndBefore(next.closest('.mw-heading') ?? next);
  const section = range.cloneContents();
  const groups = [];
  for (const element of section.querySelectorAll('h3, dl dt')) {
    if (element.tagName === 'H3') {
      const family = /^([1-5]xx)\b/.exec(element.textContent.trim())?.[1];
      if (!family) throw new Error('Status category changed');
      groups.push({ family, count: 0, last_code: null, last_title: null });
    } else {
      const match = /^(\d{3})\s+(.+)$/.exec(element.textContent.trim().replace(/\s+/g, ' '));
      const group = groups.at(-1);
      if (!group || !match || match[1][0] !== group.family[0]) throw new Error('Status entry outside its category');
      group.count++;
      group.last_code = Number(match[1]);
      group.last_title = match[2].replace(/\s+\(.*$/, '').trim();
    }
  }
  if (groups.length !== 5 || groups.some(group => !group.count)) throw new Error('Status categories incomplete');
  return { groups, section_chars: section.textContent.length };
}

export async function readStatusSection(page) {
  const response = await page.goto(STATUS_URL, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  if (!response?.ok() || page.url() !== STATUS_URL) throw new Error('Status article unavailable or redirected');
  const { groups, section_chars } = await page.evaluate(statusSectionInDocument);
  if (section_chars <= 16_000) throw new Error('Public section no longer exceeds one text response');
  return { available: true, section_chars, expected: { groups } };
}

export async function observeStatusSection(context) {
  const events = [];
  const binding = '__bench_status_section';
  await context.exposeBinding(binding, ({ frame }, value) => {
    if (frame.url() === STATUS_URL && value?.kind === 'long-section' && value.section_chars > 16_000
      && Array.isArray(value.groups) && value.groups.length === 5 && events.length < 20) events.push(value);
  });
  await context.addInitScript({ content: `(() => {
    if (location.href !== ${JSON.stringify(STATUS_URL)} || window !== window.top) return;
    const inspect = () => { try {
      const section = (${statusSectionInDocument.toString()})();
      void globalThis.${binding}({ kind: 'long-section', ...section }).catch(() => {});
    } catch {} };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inspect, { once: true });
    else inspect();
  })();` });
  return { read: () => ({ available: true, dropped_events: 0, events: structuredClone(events) }),
    settle: async () => {} };
}
