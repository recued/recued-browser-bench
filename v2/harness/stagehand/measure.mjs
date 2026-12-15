import { Stagehand, localBrowser } from '@browserbasehq/stagehand';
import { chromium } from 'playwright';
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { observePublicTask } from '../public-sites/browser-observer.mjs';
import { downloadEvidence, uploadEvidence } from '../openclaw/file-evidence.mjs';

const exec = promisify(execFile);
const text = z.string().min(1);
const noArgs = z.object({});
const listFiles = directory => readdirSync(directory, { withFileTypes: true }).filter(file => file.isFile() && !file.name.endsWith('.crdownload'))
  .map(file => ({ name: file.name, size_bytes: statSync(join(directory, file.name)).size }));

function requestModel(config, gateway, signal) {
  const calls = [];
  async function generate(body) {
    const response = await fetch(`${gateway.baseUrl}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${gateway.credential}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.model, ...body }), signal,
    });
    if (!response.ok) throw new Error(`Model gateway returned HTTP ${response.status}`);
    const data = await response.json();
    calls.push(data.usage ?? null);
    const choice = data.choices?.[0];
    if (!choice?.message) throw new Error('Model gateway returned no message');
    return { choice, usage: data.usage };
  }
  return { generate, calls };
}

function toolsFor({ page, task, downloads, work, signal }) {
  const seenLinks = new Set();
  let references = {};
  const selectorFor = ref => {
    const key = ref.replace(/^\[|\]$/g, "");
    if (!Object.hasOwn(references, key)) throw new Error("Use an element reference from the current browser snapshot");
    return `xpath=${references[key]}`;
  };
  return {
    navigate: tool('Open an HTTP or HTTPS URL in the browser.', z.object({ url: text }), async ({ url }) => {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('Expected an HTTP or HTTPS URL');
      references = {};
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      return { url: await page.url(), status: response?.status() ?? null };
    }),
    snapshot: tool('Read the current page accessibility tree and its links.', noArgs, async () => {
      const { formattedTree, urlMap, xpathMap } = await page.snapshot({ timeout: 12_000, includeIframes: true });
      references = xpathMap;
      for (const url of Object.values(urlMap)) seenLinks.add(url);
      return { url: await page.url(), tree: formattedTree.slice(0, 100_000), truncated: formattedTree.length > 100_000,
        links: urlMap };
    }),
    act: tool('Interact with a numbered element from the current page snapshot. For fill and select provide its value.',
      z.object({ ref: text, method: z.enum(['click', 'fill', 'select']), value: z.string().optional() }),
      async ({ ref, method, value }) => {
        const selector = selectorFor(ref);
        const locator = page.locator(selector);
        if (method === 'fill') await locator.fill(value ?? '', { timeout: 12_000 });
        else if (method === 'select') await locator.selectOption(value ?? '', { timeout: 12_000 });
        else await locator.click({ timeout: 12_000 });
        return { url: await page.url() };
      }),
    read_text: tool('Read rendered text from the specified numbered element or the page body.',
      z.object({ ref: text.optional() }), async ({ ref }) => {
        const content = await page.locator(ref ? selectorFor(ref) : 'body').innerText({ timeout: 12_000 });
        return { text: content.slice(0, 100_000), truncated: content.length > 100_000 };
      }),
    back: tool('Go back one page in browser history.', noArgs, async () => {
      references = {};
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 20_000 });
      return { url: await page.url() };
    }),
    read_pdf: tool('Extract text from a PDF link found via a browser snapshot.', z.object({ url: text }), async ({ url }) => {
      const document = new URL(url, await page.url());
      if (!['http:', 'https:'].includes(document.protocol) || ![...seenLinks].some(link => {
        try { return new URL(link, document.origin).href === document.href; } catch { return false; }
      })) throw new Error('Find the PDF link with snapshot before reading it');
      const response = await fetch(document, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      if (!response.ok || !response.body) throw new Error('PDF download failed');
      const chunks = [];
      let length = 0;
      for await (const chunk of response.body) {
        length += chunk.length;
        if (length > 25_000_000) throw new Error('PDF exceeds the file size limit');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('The selected link did not return a PDF');
      const file = join(work, 'document.pdf');
      writeFileSync(file, bytes);
      const { stdout } = await exec('pdftotext', [file, '-'], { timeout: 15_000, maxBuffer: 2_000_000 });
      return { text: stdout.slice(0, 100_000), truncated: stdout.length > 100_000 };
    }),
    saved_files: tool('List completed browser downloads with their sizes in bytes.', noArgs, () => listFiles(downloads)),
    ...(task.attach ? { attach_file: tool(`Select the provided attachment ${task.attach.filename} in a file input.`,
      z.object({ ref: text }), async ({ ref }) => {
        await page.locator(selectorFor(ref)).setInputFiles({ name: task.attach.filename, buffer: Buffer.from(task.attach.text), mimeType: 'text/plain' });
        return { selected: task.attach.filename };
      }) } : {}),
  };
}

function tool(description, schema, execute) { return { description, schema, execute }; }

async function runAgent({ task, config, generate, tools, signal, actions }) {
  const schema = Object.entries(tools).map(([name, entry]) => ({ type: 'function', function: {
    name, description: entry.description, parameters: z.toJSONSchema(entry.schema, { target: 'draft-07' }),
  } }));
  const messages = [
    { role: 'system', content: 'Complete the user task through the browser tools. Use page evidence and actual browser actions as requested. Give the requested answer format in your final message.' },
    { role: 'user', content: task.ask },
  ];
  for (let step = 0; step < config.maxSteps; step++) {
    signal.throwIfAborted();
    const { choice } = await generate({ messages, tools: schema, tool_choice: 'auto' });
    const { content, tool_calls: toolCalls } = choice.message;
    if (!toolCalls?.length) return String(content ?? '');
    messages.push({ role: 'assistant', content: content ?? null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      signal.throwIfAborted();
      const name = call.function.name;
      let data;
      try {
        if (!Object.hasOwn(tools, name)) throw new Error('Unknown browser tool');
        const selected = tools[name];
        const args = selected.schema.parse(JSON.parse(call.function.arguments));
        data = await selected.execute(args);
        actions.push({ tool: name, status: 'ok' });
      } catch (error) {
        data = { error: error.message.slice(0, 600) };
        actions.push({ tool: name, status: 'error', detail: data.error });
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(data ?? null) });
    }
  }
  throw new Error(`Stagehand runner reached the ${config.maxSteps}-step limit`);
}

export async function measure({ task, config, installation, work, gateway }) {
  const downloads = join(work, 'downloads');
  mkdirSync(downloads);
  const browser = await localBrowser.launch({ executablePath: installation.chromium, userDataDir: join(work, 'profile'),
    headless: true, chromiumSandbox: false, viewport: { width: 1280, height: 900 }, acceptDownloads: true, downloadsPath: downloads });
  let stagehand, audit, timer;
  try {
    const controller = new AbortController();
    const { generate, calls } = requestModel(config, gateway, controller.signal);
    stagehand = await Stagehand.create({ browser, cache: false, logging: { level: 'off' } });
    audit = await chromium.connectOverCDP(browser.cdpUrl);
    const context = audit.contexts()[0];
    const publicSite = await observePublicTask(context, task);
    const upload = task.attach ? await uploadEvidence(context, task.attach) : null;
    const download = task.id === 'L' ? downloadEvidence(context, downloads) : null;
    const page = await browser.context.activePage() ?? await browser.context.newPage();
    const actions = [];
    const tools = toolsFor({ page, task, downloads, work, signal: controller.signal });
    const started = Date.now();
    timer = setTimeout(() => controller.abort(), config.maxSeconds * 1000);
    let answer = '', error = null;
    try { answer = await runAgent({ task, config, generate, tools, signal: controller.signal, actions }); }
    catch (failure) { error = controller.signal.aborted ? 'agent time limit' : failure.message; }
    const ended = Date.now();
    clearTimeout(timer);
    await publicSite.settle();
    await download?.settle();
    const sum = getter => calls.length && calls.every(usage => typeof getter(usage) === 'number')
      ? calls.reduce((total, usage) => total + getter(usage), 0) : null;
    return { answer, seconds: (ended - started) / 1000, rounds: calls.length, timed_out: controller.signal.aborted,
      error: error ?? (answer.trim() ? null : 'agent returned no answer'), approvals: 0, actions,
      tokens: { input: sum(usage => usage?.prompt_tokens), cached: sum(usage => usage?.prompt_tokens_details?.cached_tokens), output: sum(usage => usage?.completion_tokens) },
      evidence: { public_site: publicSite.read({ before_ms: ended }), ...(download?.read() ?? {}),
        ...(upload ? { uploaded: upload().uploaded, upload_observation: upload() } : {}),
        stagehand_agent: 'shared Qwen runner using Stagehand 4 browser snapshots and actions', native_metrics: await stagehand.metrics() },
    };
  } finally {
    clearTimeout(timer);
    await audit?.close().catch(() => {});
    await stagehand?.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
