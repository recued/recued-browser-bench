// Passive observers for the exact published runtime; never replace its agent,
// tools, model, prompts or responses. The diagnostic module is version-pinned.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const packageRoot = dirname(process.env.BENCH_OPENCLAW_CLI);
const version = JSON.parse(readFileSync(join(packageRoot, 'package.json'))).version;
if (version !== '2026.12.12') throw new Error('OpenClaw observer requires the pinned 2026.12.12 distribution.');
const write = value => appendFileSync(process.env.BENCH_OPENCLAW_EVENTS, JSON.stringify({ received_at: Date.now(), ...value }) + '\n');
const { onAgentEvent } = await import(pathToFileURL(join(packageRoot, 'dist/plugin-sdk/agent-harness-runtime.js')));
const { onInternalDiagnosticEvent } = await import(pathToFileURL(join(packageRoot, 'dist/plugin-sdk/diagnostic-runtime.js')));
const { y: setDiagnosticsEnabledForProcess } = await import(pathToFileURL(join(packageRoot, 'dist/diagnostic-events-CtNYcyAv.mjs')));
const eventTypes = ['model.call.started', 'model.call.completed', 'model.call.error', 'model.usage', 'harness.run.completed', 'harness.run.error'];
setDiagnosticsEnabledForProcess(true);
onInternalDiagnosticEvent(event => {
  const { type, callId, usage } = event;
  write({ source: 'diagnostic', event: { type, callId, usage } });
}, { include: eventTypes, includeTrusted: eventTypes });
onAgentEvent(event => {
  if (['lifecycle', 'assistant', 'tool', 'error'].includes(event.stream)) write({ source: 'agent', event });
});
write({ source: 'observer', version });
