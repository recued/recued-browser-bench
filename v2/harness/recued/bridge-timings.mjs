import { parseBrowserRecoveryData } from './browser-recovery-data.mjs';

const fields = ['command_id', 'action', 'attempt', 'status', 'admission_ms', 'send_ms', 'round_trip_ms', 'bridge_duration_ms', 'outside_bridge_ms'];
const duration = value => Number.isFinite(value) && value >= 0 && value <= 3_600_000;
export function parseBridgeTiming(line) {
  const index = line.indexOf('[bridge-timing] ');
  if (index < 0) return null;
  try {
    const value = JSON.parse(line.slice(index + '[bridge-timing] '.length));
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))
      || typeof value.command_id !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value.command_id)
      || typeof value.action !== 'string' || !/^[a-z_]{1,40}$/.test(value.action)
      || typeof value.status !== 'string' || !/^[a-z_]{1,40}$/.test(value.status)
      || !Number.isSafeInteger(value.attempt) || value.attempt < 1 || value.attempt > 100
      || !['admission_ms', 'send_ms', 'round_trip_ms'].every(key => duration(value[key]))
      || ['bridge_duration_ms', 'outside_bridge_ms'].some(key => value[key] !== undefined && !duration(value[key]))) return null;
    return Object.fromEntries(fields.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
  } catch { return null; }
}

export function parseServerPause(line) {
  const marker = '[browser] pause ', index = line.indexOf(marker);
  if (index < 0) return null;
  try {
    const value = JSON.parse(line.slice(index + marker.length));
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !['kind', 'requested_ms', 'elapsed_ms', 'completed'].includes(key))
      || !['plain', 'settle_poll', 'address_poll'].includes(value.kind)
      || !duration(value.requested_ms) || !duration(value.elapsed_ms) || typeof value.completed !== 'boolean') return null;
    return value;
  } catch { return null; }
}

/** Collect independently of the capped human-readable server log. Only the
 * closed timing schema is retained; arguments, addresses and credentials are
 * never included. Durations from concurrent commands can overlap. */
export function createBridgeTimingCollector(enabled = true) {
  const buffers = new Map(); const spans = [], pauses = [], recovery = []; let dropped = 0, droppedPauses = 0, droppedRecovery = 0;
  return {
    append(stream, chunk) {
      if (!enabled) return;
      const lines = ((buffers.get(stream) ?? '') + String(chunk)).split('\n');
      const tail = lines.pop(); buffers.set(stream, tail.length <= 4096 ? tail : '');
      for (const line of lines) {
        const data = parseBrowserRecoveryData(line);
        if (data) {
          if (recovery.length === 1024) droppedRecovery++; else recovery.push(data);
          continue;
        }
        const pause = parseServerPause(line);
        if (pause) {
          if (pauses.length === 10_000) droppedPauses++; else pauses.push(pause);
          continue;
        }
        const timing = parseBridgeTiming(line);
        if (!timing) continue;
        if (spans.length === 10_000) { dropped++; continue; }
        spans.push(timing);
      }
    },
    snapshot() {
      const sum = key => spans.reduce((n, span) => n + (span[key] ?? 0), 0);
      return { enabled, available: spans.length > 0, scope: 'whole-attempt', dropped_spans: dropped,
        ...(recovery.length ? { recovery_data: { schema: 1, records: structuredClone(recovery), dropped: droppedRecovery } } : {}),
        spans: [...spans], server_pauses: { available: pauses.length > 0, dropped: droppedPauses,
          spans: [...pauses], elapsed_ms: pauses.length ? pauses.reduce((n, pause) => n + pause.elapsed_ms, 0) : null },
        summary: { command_attempts: spans.length,
          bridge_duration_samples: spans.filter(span => span.bridge_duration_ms !== undefined).length,
          admission_ms: sum('admission_ms'), send_ms: sum('send_ms'), round_trip_ms: sum('round_trip_ms'),
          bridge_duration_ms: sum('bridge_duration_ms'), outside_bridge_ms: sum('outside_bridge_ms') } };
    },
  };
}
