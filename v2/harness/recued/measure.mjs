import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Measurement loop reused from browser-agent-bench/harness/recued/measure.mjs.
// Each invocation owns a fresh, enrolled release-binary realm and one task.
import { startRecued } from './server.mjs';
import { sleep, upload } from './client.mjs';
import { answerTiming } from './clock.mjs';
import { installCatalogPack } from './catalog.mjs';
import { observePublicTask } from '../public-sites/browser-observer.mjs';
import { createOwnerInputHandler } from './owner-input.mjs';
import { chatOutputDiagnostics } from './output-diagnostics.mjs';
import { browserCompletionDiagnostics } from './completion-diagnostics.mjs';
import { uploadEvidence } from '../openclaw/file-evidence.mjs';
import { briefCallEvidence, briefCallActivity, createCompletionQuiescence } from './brief-call-evidence.mjs';
import { responseContractRequest } from './response-contract.mjs';
import { runRecipePhase } from './recipe-phase.mjs';

export async function measure(request) {
  const { task, arm, installation, work, root, config } = request;
  const server = await startRecued(request);
  const { client, events } = server;
  let closing;
  const onSignal = () => { closing ??= server.close().finally(() => process.exit(143)); };
  process.once('SIGTERM', onSignal); process.once('SIGINT', onSignal);
  try {
    const publicObservation = await observePublicTask(server.context, task);
    const uploadObservation = task.id === 'J' && task.attach ? await uploadEvidence(server.context, task.attach) : () => null;
    const integrationObservation = await request.observe?.(server);
    let pdfToolkit;
    if (task.packs?.includes('pdftotext')) {
      pdfToolkit = await installCatalogPack(client, root, 'pdftotext');
      const ops = (await client.call('cli.reachability.universe')).tools.flatMap(t => t.operations).filter(op => pdfToolkit.catalogs.includes(op.catalog_slug));
      if (!ops.length) throw new Error('Installed PDFToText pack exposes no local CLI operations.');
      for (const op of ops) await client.call('cli.reachability.set', { ingredient_id: op.catalog_slug, operation_id: op.operation_id, allowed: true });
    }
    const { session_id } = await client.call('chat.session.create');
    await client.call('collection.contract.setRequestPass', { session_id, allow: true });
    const attachments = task.attach ? [{ file_id: await upload(client, server.base, server.bearer, task.attach), media_class: 'document' }] : undefined;
    const known = new Set((await client.call('notification.pending_asks')).asks.map(a => a.ask_id));
    const approvals = [];
    const ownerInput = createOwnerInputHandler({ client, task, credentials: request.ownerCredentials,
      context: server.context, known, onApproval: () => approvals.push({ at_seconds: (Date.now() - started) / 1000 }) });
    let ownerInputFailure;
    const started = Date.now();
    const sent = await client.call('chat.send', { session_id, message: task.ask, picker_state: { current: 'self' }, ...(attachments ? { attachments } : {}), ...responseContractRequest(config) });
    const quiescence = createCompletionQuiescence(session_id); let turns = [];
    const terminal = new Set(['completed', 'failed', 'cancelled', 'interrupted', 'withdrawn']);
    while (true) {
      try {
        for (const ask of (await client.call('notification.pending_asks')).asks) await ownerInput.answer(ask);
      } catch (error) {
        if (error.code !== 'BENCH_OWNER_INPUT_UNAVAILABLE') throw error;
        ownerInputFailure = error.code;
        break;
      }
      turns = (await client.call('chat.turns.list', { session_id })).turns ?? [];
      const turnsTerminal = turns.some(t => t.turn_id === sent.turn_id) && turns.every(t => terminal.has(t.status));
      if (quiescence.settled(turnsTerminal, events, Date.now())) break;
      if (Date.now() - started > config.maxSeconds * 1000) {
        const visible = events.filter(e => e.kind === 'chat.token_streamed' && e.session_id === session_id).at(-1);
        // Allow the closing brief to finish for accounting. Its latency is
        // outside the user-visible answer clock and the answer deadline.
        if (answerTiming(visible, started, config.maxSeconds).timed_out || Date.now() - started > (config.maxSeconds + 120) * 1000) break;
      }
      await sleep(500);
    }
    const messages = (await client.call('chat.session.get', { session_id })).messages ?? [];
    const answerMessage = messages.filter(m => m.role === 'assistant' && m.content?.trim()).at(-1);
    const streamed = events.filter(e => e.kind === 'chat.token_streamed' && e.session_id === session_id).at(-1);
    const timing = answerTiming(streamed, started, config.maxSeconds);
    const usage = events.filter(e => e.kind === 'chat.transparency' && e.session_id === session_id && e.event?.kind === 'recued.token_usage').map(e => e.event);
    const sum = (items, key) => items.reduce((n, item) => n + (item[key] ?? 0), 0);
    const recipeUsage = [];
    for (const run of (await client.call('execution.list', { since: started, limit: 200 })).runs ?? []) {
      const detail = (await client.call('execution.get', { run_id: run.run_id })).run;
      const entry = detail?.audit?.total_usage;
      if (entry) recipeUsage.push(entry);
    }
    const toolCalls = messages.flatMap(m => m.tool_calls ?? []);
    await publicObservation.settle();
    const observedPublicPage = publicObservation.read({ before_ms: streamed?.received_at ?? Date.now() });
    await integrationObservation?.settle?.();
    const toolRows = messages.filter(m => m.role === 'tool').map(m => String(m.content));
    const failures = server.log().split('\n').filter(line => /\[chat\] model call failed/.test(line));
    const observedUpload = uploadObservation();
    const chatBridgeTimings = server.bridgeTimings?.();
    const chatAnswer = events.filter(e => e.kind === 'chat.token_streamed' && e.session_id === session_id).map(e => e.delta ?? '').join('');
    const chatBriefCalls = briefCallEvidence(events, session_id);
    const briefActivity = briefCallActivity(events, session_id);
    const unsettledBrief = briefActivity.pending_calls > 0 || briefActivity.pending_closing_turns > 0;
    const error = ownerInputFailure ?? (unsettledBrief ? 'closing brief did not settle before accounting deadline' : failures.length ? 'model call failed' : turns.some(t => t.status === 'failed') ? 'chat turn failed' : !streamed ? 'no streamed answer event' : !usage.length ? 'no token usage event' : null);
    const result = {
      answer: chatAnswer, ...timing,
      stored_seconds: answerMessage?.ts ? (answerMessage.ts - started) / 1000 : null,
      answer_streamed: Boolean(streamed), error,
      rounds: usage.length ? sum([...usage, ...recipeUsage], 'provider_calls') : null,
      tokens: usage.length ? { input: sum([...usage, ...recipeUsage], 'input_tokens'), cached: sum([...usage, ...recipeUsage], 'cache_read_input_tokens'), output: sum([...usage, ...recipeUsage], 'output_tokens') } : null,
      chat_tokens: usage.length ? { input: sum(usage, 'input_tokens'), cached: sum(usage, 'cache_read_input_tokens'), output: sum(usage, 'output_tokens') } : null,
      recipe_tokens: { input: sum(recipeUsage, 'input_tokens'), cached: sum(recipeUsage, 'cache_read_input_tokens'), output: sum(recipeUsage, 'output_tokens'), calls: sum(recipeUsage, 'provider_calls') },
      approvals: approvals.length,
      actions: toolCalls.map(c => ({ tool: c.tool_name, status: c.status, ...(config.debug ? { args: c.args } : {}), ...(c.detail ? { detail: String(c.detail).slice(0, 700) } : {}), ...(c.reason ? { reason: c.reason } : {}) })),
      evidence: {
        answer_attachments: (answerMessage?.attachments ?? []).map(({ file_id, content_hash }) => ({ file_id, content_hash })),
        ...responseContractRequest(config),
        brief_calls: chatBriefCalls,
        brief_quiescence: briefActivity,
        ...(config.recuedOutputDiagnostics === true ? { chat_output: { enabled: true,
          packets: chatOutputDiagnostics(server.log()) }, browser_completion: {
          packets: browserCompletionDiagnostics(server.log()) } } : {}),
        owner_input: { handler_version: 1, secret_requests: ownerInput.receipts,
          ...(ownerInputFailure ? { failure: ownerInputFailure } : {}) },
        ...(observedPublicPage ? { public_site: observedPublicPage } : {}),
        ...(integrationObservation ? { integration: await integrationObservation.read() } : {}),
        ...(chatBridgeTimings ? { bridge_timings: chatBridgeTimings } : {}),
        browser_read_context: { enabled: config.recuedBrowserReadDedup === true,
          packets: server.log().split('\n').flatMap(line => {
            const json = line.split('[chat] browser read context ')[1];
            if (!json) return [];
            try { const { turn_id: _privateTurn, ...counts } = JSON.parse(json); return [counts]; } catch { return []; }
          }) },
        ...(server.toolkit ? { browser_toolkit: server.toolkit } : {}),
        ...(pdfToolkit ? { pdf_toolkit: pdfToolkit } : {}),
        uploaded: task.id === 'J' ? observedUpload?.uploaded === true
          : toolCalls.some(c => c.status !== 'error' && (/file_upload/.test(c.tool_name) || JSON.stringify(c.args).includes('"do":"upload"'))),
        ...(observedUpload ? { upload_observation: observedUpload } : {}),
        saved_file: task.id === 'L' && toolRows.some(row => /"size_bytes"\s*:\s*12499601/.test(row)),
        model_call_failures: failures,
        turn_statuses: turns.map(turn => turn.status),
        pending_asks: (await client.call('notification.pending_asks')).asks.map(ask => ({ kind: ask.kind, options: ask.options?.map(option => option.id) })),
        tool_errors: toolRows.filter(row => /"error"|operation_not_granted|unavailable|failed/i.test(row)).map(row => row.slice(0, 1000)),
      },
    };
    const defer = request.deferredRecipe;
    if (!defer) return result;
    const executionSha = createHash('sha256').update(JSON.stringify([session_id, sent.turn_id])).digest('hex');
    result.chat_execution_sha256 = executionSha;
    const report = (n, data) => {
      const file = join(work, 'ready-' + n);
      writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    };
    report(0, result);
    let savedPhase, parked, resumed;
    for (let n = 1; n <= 1 + config.maxRetries; ++n) {
      const decision = join(work, 'decision-' + n);
      while (!existsSync(decision)) {
        if (process.ppid !== defer.parentPid) throw new Error('Benchmark parent exited before the recipe decision.');
        await sleep(100);
      }
      if (readFileSync(decision, 'utf8') !== 'replay') break;
      const replayStarted = Date.now();
      let phase;
      try {
        parked ??= await server.parkBrowserForRecipe();
        resumed ??= await parked.resume();
        const context = resumed;
        const replayObservation = await observePublicTask(context, task);
        const replayUpload = task.id === 'J' && task.attach ? await uploadEvidence(context, task.attach) : () => null;
        const replayInput = createOwnerInputHandler({ client, task, credentials: request.ownerCredentials, context,
          known: new Set(((await client.call('notification.pending_asks')).asks ?? []).map(ask => ask.ask_id)) });
        phase = await runRecipePhase({ client, context, task, session_id, turn_id: sent.turn_id, ownerInput: replayInput,
          notesAccount: request.notesAccount, publicObservation: replayObservation, uploadObservation: replayUpload,
          priorOrigins: parked.origins, config, tryRecipe: false, savedPhase });
        if (phase.save?.ok) savedPhase = { draft: phase.draft, save: phase.save };
      } catch (error) {
        phase = { stage: 'resume', started_at: replayStarted, ended_at: Date.now(), error: error.message };
      }
      report(n, { recipe_phase: { ...phase, source_chat_execution_sha256: executionSha } });
    }
    return result;
  } finally {
    process.removeListener('SIGTERM', onSignal); process.removeListener('SIGINT', onSignal);
    await server.close();
  }
}
