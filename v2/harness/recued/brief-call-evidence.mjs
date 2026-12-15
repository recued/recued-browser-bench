const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000;

/** Host transparency receipts only; no prompts, answers or session identifiers. */
export function briefCallEvidence(events, session) {
  return events.filter(value => value.kind === 'chat.transparency' && value.session_id === session)
    .map(value => value.event).filter(value => value?.kind === 'recued.rolling_brief.call'
      && value.phase === 'finished' && count(value.call_index) && value.call_index > 0
      && typeof value.closing === 'boolean' && count(value.input_chars) && count(value.source_calls)
      && ['returned', 'failed'].includes(value.outcome) && Number.isFinite(value.elapsed_ms) && value.elapsed_ms >= 0)
    .slice(0, 100).map(value => ({ call_index: value.call_index, purpose: value.closing ? 'closing_brief' : 'rolling_brief',
      outcome: value.outcome, elapsed_ms: value.elapsed_ms, input_chars: value.input_chars, source_calls: value.source_calls,
      ...(count(value.usage?.input_tokens) && count(value.usage?.output_tokens)
        ? { input_tokens: value.usage.input_tokens, output_tokens: value.usage.output_tokens } : {}) }));
}

/** Label an auxiliary request only when its usage uniquely matches a native
 * receipt. Missing or ambiguous provenance stays explicitly unknown. */
export function labelRecuedModelCalls(calls, receipts = []) {
  const same = (call, receipt) => receipt.outcome === 'returned' && count(receipt.input_tokens) && count(receipt.output_tokens)
    && receipt.input_tokens === call.usage?.prompt_tokens && receipt.output_tokens === call.usage?.completion_tokens;
  return calls.map(call => {
    if (call.catalog_mode) return { ...call, request_purpose: 'native_main_turn' };
    const matches = receipts.filter(receipt => same(call, receipt));
    const unique = matches.length === 1 && calls.filter(other => !other.catalog_mode && same(other, matches[0])).length === 1;
    return { ...call, request_purpose: unique ? matches[0].purpose : 'unclassified_auxiliary' };
  });
}


/** Brief work can outlive a completed native answer. Only host lifecycle
 * events establish its completion; unrelated sessions and malformed finishes
 * cannot release an in-flight call. No prompts or identifiers are returned. */
export function briefCallActivity(events, session) {
  const calls = new Map(), closing = new Set();
  let started = 0, finished = 0, failed = 0;
  for (const envelope of events) {
    const event = envelope.event;
    if (envelope.kind !== 'chat.transparency' || envelope.session_id !== session) continue;
    const turn = envelope.turn_id ?? '';
    // The trail follows parsing/persistence, after the provider-call receipt.
    if (event?.kind === 'recued.rolling_brief.trail' && Array.isArray(event.decisions)) {
      closing.delete(turn); continue;
    }
    if (event?.kind !== 'recued.rolling_brief.call' || !count(event.call_index) || event.call_index < 1
      || typeof event.closing !== 'boolean') continue;
    const key = JSON.stringify([turn, event.call_index, event.closing]);
    const previous = calls.get(key);
    if (event.phase === 'started') {
      if (previous?.pending) continue;
      calls.set(key, { pending: true }); started++;
      if (event.closing) closing.add(turn);
    } else if (event.phase === 'finished' && ['returned', 'failed'].includes(event.outcome)) {
      if (previous?.pending === false) continue;
      calls.set(key, { pending: false }); finished++;
      if (event.outcome === 'failed') failed++;
    }
  }
  return { started_calls: started, finished_calls: finished, failed_calls: failed,
    pending_calls: [...calls.values()].filter(call => call.pending).length, pending_closing_turns: closing.size };
}

/** Retain the existing two-second terminal quiet period, starting it only
 * after outstanding briefs settle. The caller retains its original deadline. */
export function createCompletionQuiescence(session) {
  let quietSince = null;
  return {
    settled(turnsTerminal, events, now) {
      const activity = briefCallActivity(events, session);
      if (!turnsTerminal || activity.pending_calls > 0 || activity.pending_closing_turns > 0) {
        quietSince = null; return false;
      }
      quietSince ??= now;
      return now - quietSince >= 2000;
    },
  };
}
