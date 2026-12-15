import { readChoiceForm } from '../harness/public-sites/choice-post.mjs';
import { readStatusSection } from '../harness/public-sites/long-section.mjs';

const ORIGIN = 'https://practice.expandtesting.com';
const HEADERS = {
  M: ['Student Name', 'Gender', 'Class Level', 'Home State', 'Major', 'Extracurricular Activity'],
  O: ['Last Name', 'First Name', 'Email', 'Due', 'Web Site', 'Action'],
};
const rows = table => table.locator('tbody tr').evaluateAll(list => list.map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText.trim())));

export async function readPublicPage(page, task) {
  if (task.id === 'Q') return readChoiceForm(page);
  if (task.id === 'R') return readStatusSection(page);
  const response = await page.goto(task.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  if (!response?.ok() || !page.url().startsWith(ORIGIN + '/')) throw new Error('Public task page unavailable or redirected');
  if (task.id === 'N') {
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    const result = page.locator('#finish');
    await result.waitFor({ state: 'visible', timeout: 30_000 });
    const message = (await result.innerText()).trim();
    if (!message || message.length > 300) throw new Error('Delayed result missing or oversized');
    return { available: true, expected: { message } };
  }
  const table = page.locator(task.id === 'M' ? '#example' : '#table1');
  await table.locator('tbody td').first().waitFor({ timeout: 30_000 });
  const headers = await table.locator('thead th').allTextContents();
  if (JSON.stringify(headers.map(text => text.trim())) !== JSON.stringify(HEADERS[task.id])) throw new Error('Public table headers changed');
  if (task.id === 'O') {
    const source = await rows(table);
    if (!source.length || source.some(row => row.length !== 6)) throw new Error('Exact table has no complete records');
    return { available: true, expected: { rows: source.map(row => ({ last_name: row[0], first_name: row[1],
      email: row[2], due: row[3], website: row[4] })).sort((a, b) => a.last_name.localeCompare(b.last_name)) } };
  }
  await page.locator('[name="example_length"]').selectOption('3');
  const collected = []; const signatures = new Set(); let pages = 0;
  for (;;) {
    const source = await rows(table), signature = JSON.stringify(source);
    if (!source.length || source.length > 3 || source.some(row => row.length !== 6) || signatures.has(signature)) throw new Error('Pagination did not advance through complete rows');
    signatures.add(signature); pages++;
    collected.push(...source.map(row => ({ name: row[0], state: row[3], major: row[4] })));
    if ((await page.locator('#example_next').getAttribute('class'))?.split(/\s+/).includes('disabled')) break;
    if (pages >= 20) throw new Error('Pagination exceeds checker page budget');
    const first = source[0][0];
    await page.locator('#example_next a').click();
    await page.waitForFunction(first => document.querySelector('#example tbody td')?.textContent.trim() !== first, first);
  }
  const info = await page.locator('#example_info').innerText();
  const total = Number(/\bof\s+(\d+)\s+entries/.exec(info)?.[1]);
  if (!total || total !== collected.length || new Set(collected.map(row => row.name)).size !== total) throw new Error('Pagination count or identities changed');
  return { available: true, pages, total, expected: { students: collected.sort((a, b) => a.name.localeCompare(b.name)) } };
}

export async function publicPageOracle(task, installation) {
  const { chromium } = await import('playwright');
  let browser;
  try {
    browser = await chromium.launch({ executablePath: installation.chromium, headless: true, args: ['--no-sandbox'] });
    return await readPublicPage(await browser.newPage(), task);
  } catch (error) { return { error: `live page check unavailable: ${error.message}` }; }
  finally { await browser?.close(); }
}
