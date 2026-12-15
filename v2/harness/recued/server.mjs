import { spawn, spawnSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { pairOwner, connect, sleep } from './client.mjs';
import { stopProcessGroup } from './lib/process-group.mjs';
import { installBrowserToolkit } from './catalog.mjs';
import { createBridgeTimingCollector } from './bridge-timings.mjs';

export function recuedServerEnvironment(config, gateway, inherited = process.env) {
  return {
    ...inherited, RECUED_IDENTITY_PASSPHRASE: randomBytes(32).toString('hex'),
    RECUED_SELF_UPDATE: 'notify',
    RECUED_BROWSER_READ_DEDUP: config.recuedBrowserReadDedup === true ? '1' : '0',
    RECUED_BROWSER_VIEW_MODE: config.recuedBrowserViewMode ?? 'outline',
    RECUED_BRIDGE_TIMINGS: config.recuedBridgeTimings === false ? '0' : '1',
    RECUED_CHAT_OUTPUT_DIAGNOSTICS: config.recuedOutputDiagnostics === true ? '1' : '0',
    RECUED_BROWSER_TASK_COMPLETION: config.recuedBrowserTaskCompletion === true ? '1' : '0',
    RECUED_LLM_PROVIDER: 'openai-compatible', RECUED_LLM_MODEL: config.model,
    RECUED_LLM_API_KEY: gateway.credential, RECUED_LLM_BASE_URL: gateway.baseUrl.replace(/\/v1$/, ''),
    ...(config.thinking !== 'default' ? { RECUED_LLM_THINKING: config.thinking } : {}),
  };
}

export async function startRecued({ installation, work, gateway, config, root, task, bridgeProfiles }) {
  const port = await new Promise((resolve, reject) => {
    const listener = createServer(); listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => { const port = listener.address().port; listener.close(() => resolve(port)); });
  });
  const base = `http://127.0.0.1:${port}`;
  const db = join(work, 'realm.db');
  const configPath = join(work, 'config.toml'); writeFileSync(configPath, '');
  const environment = recuedServerEnvironment(config, gateway);
  const bridgeTimings = createBridgeTimingCollector(environment.RECUED_BRIDGE_TIMINGS === '1');
  let log = '';
  const child = spawn(installation.binary, ['serve', '--db', db, '--config', configPath, '--port', String(port)], {
    cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  child.stdout.on('data', data => { log = (log + String(data)).slice(-2_000_000); bridgeTimings.append('stdout', data); });
  child.stderr.on('data', data => { log = (log + String(data)).slice(-2_000_000); bridgeTimings.append('stderr', data); });
  let client; let context; let resumeBrowser;
  const contexts = [];
  const close = async () => {
    client?.close(); await Promise.all(contexts.map(browser => browser.close().catch(() => {})));
    stopProcessGroup(child.pid, { graceMs: 10_000 });
  };
  try {
    let code;
    for (let i = 0; i < 240; i++) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Released server exited during startup: ${log.split('\n').filter(x => !/pair|recovery|token|bearer/i.test(x)).slice(-8).join('\n')}`);
      const matches = [...log.matchAll(/Pairing code:\s+([A-Z0-9]{6,12})\b/g)]; code = matches.at(-1)?.[1];
      if (code && await fetch(`${base}/health`).then(r => r.ok).catch(() => false)) break;
      await sleep(500);
    }
    if (!code) throw new Error('Fresh server did not become ready.');
    const bearer = await pairOwner(base, code);
    const events = [];
    client = await connect(base, bearer, event => events.push({ ...event, received_at: Date.now() }));
    await client.call('events.subscribe', { kinds: ['chat.transparency', 'chat.token_streamed'] });
    if (config.recuedCatalogMode) await client.call('server.setChatCatalogMode', { source_id: 'slot_1', mode: config.recuedCatalogMode });
    for (const slug of ['read-web-address', 'get-web-address', 'download-web-file']) for (const publisher of ['recued-core', 'kitchen']) {
      await client.call('contract.grant.write', { contract_id: 'user_self', entry_key: `recipe.${publisher}/${slug}`, granted: false });
    }
    const toolkit = await installBrowserToolkit(client, root, task);
    {
      const ext = join(work, 'extension');
      cpSync(join(root, '.bench/bridge'), ext, { recursive: true });
      const manifestPath = join(ext, 'manifest.json');
      const manifest = JSON.parse(readFileSync(manifestPath));
      writeFileSync(manifestPath, JSON.stringify({ ...manifest, host_permissions: ['*://*/*'], optional_host_permissions: [] }));
      const { chromium } = await import('playwright');
      for (const [index, profile] of (bridgeProfiles ?? [{}]).entries()) {
        const before = new Set((await client.call('pair.list')).devices.map(device => device.instance_id));
        const launch = () => chromium.launchPersistentContext(join(work, index ? `profile-${index}` : 'profile'), {
          executablePath: installation.chromium, headless: true, viewport: { width: 1280, height: 900 },
          args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
        });
        const browser = await launch();
        contexts.push(browser); context ??= browser;
        const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', { timeout: 30_000 });
        const panel = await browser.newPage();
        await panel.goto(`chrome-extension://${new URL(worker.url()).host}/side-panel/index.html`);
        const minted = spawnSync(installation.binary, ['pair', 'generate', '--db', db], { cwd: root, env: environment, encoding: 'utf8', timeout: 30_000 });
        const bridgeCode = [...`${minted.stdout}${minted.stderr}`.matchAll(/Pairing code:\s+([A-Z0-9]{6,12})\b/g)].at(-1)?.[1];
        if (minted.status !== 0 || !bridgeCode) throw new Error('Could not mint a new code for the isolated Bridge.');
        await panel.fill('#bridge-pair-code-input-server-url', base);
        await panel.fill('#bridge-pair-code-input-code', bridgeCode);
        await panel.click('#bridge-pair-code-input-submit');
        await panel.waitForSelector('[data-recued-side-panel-section]', { timeout: 45_000 });
        let connected;
        for (let i = 0; i < 60; i++) {
          connected = (await client.call('pair.list')).devices?.find(d => !before.has(d.instance_id)
            && d.kind === 'bridge' && d.revoked_at === null && d.connected);
          if (connected) break; await sleep(500);
        }
        if (!connected) throw new Error('Bridge did not connect.');
        if (index === 0) resumeBrowser = async () => {
          const resumed = await launch();
          contexts.push(resumed);
          const serviceWorker = resumed.serviceWorkers()[0] ?? await resumed.waitForEvent('serviceworker', { timeout: 30_000 });
          const sidePanel = await resumed.newPage();
          await sidePanel.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/side-panel/index.html`);
          await sidePanel.waitForSelector('[data-recued-side-panel-section]', { timeout: 45_000 });
          for (let i = 0; i < 60; i++) {
            const devices = (await client.call('pair.list')).devices ?? [];
            if (devices.some(device => device.instance_id === connected.instance_id && device.connected)) return resumed;
            await sleep(500);
          }
          throw new Error('The original Bridge pairing did not reconnect.');
        };
        if (profile.label) await client.call('pair.rename', { instance_id: connected.instance_id, display_name: profile.label });
        for (const page of browser.pages()) if (page !== panel) await page.close();
        if (profile.cookies) await browser.addCookies(profile.cookies);
        if (profile.url) await (await browser.newPage()).goto(profile.url, { waitUntil: 'domcontentloaded' });
        await sleep(1500);
      }
    }
    const parkBrowserForRecipe = async () => {
      if (!resumeBrowser || contexts.length !== 1) throw new Error('Deferred replay requires one paired Bridge profile.');
      const origins = [...new Set(context.pages().flatMap(page => {
        const url = new URL(page.url());
        return ['http:', 'https:'].includes(url.protocol) ? [url.origin] : [];
      }))];
      await context.close();
      contexts.length = 0;
      return { origins, resume: resumeBrowser };
    };
    return { client, bearer, base, events, toolkit, close, log: () => log, context, contexts, parkBrowserForRecipe,
      bridgeTimings: () => bridgeTimings.snapshot() };
  } catch (error) { await close(); throw error; }
}
