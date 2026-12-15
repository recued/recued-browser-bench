// Attach the same passive browser and transfer observations used by the Node arms.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { observePublicTask } from './browser-observer.mjs';
import { downloadEvidence, uploadEvidence } from '../openclaw/file-evidence.mjs';

const [endpoint, input, output, ready] = process.argv.slice(2);
const { task, work } = JSON.parse(readFileSync(input, 'utf8'));
const browser = await chromium.connectOverCDP(endpoint, { timeout: 15_000 });
try {
  const context = browser.contexts()[0];
  const publicSite = await observePublicTask(context, task);
  const upload = task.attach ? await uploadEvidence(context, task.attach) : null;
  const downloads = task.id === 'L' ? downloadEvidence(context, join(work, 'observed-downloads'), [join(work, 'workspace/downloads')]) : null;
  const untilStopped = new Promise(resolve => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve); });
  writeFileSync(ready, '');
  await untilStopped;
  await publicSite.settle();
  await downloads?.settle();
  writeFileSync(output, JSON.stringify({ public_site: publicSite.read(), ...(downloads?.read() ?? {}),
    ...(upload ? { uploaded: upload().uploaded, upload_observation: upload() } : {}) }));
} finally { await browser.close().catch(() => {}); }
