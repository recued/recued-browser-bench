// Fixed enums and bounded counts only; no owner requirements or page excerpts.
export function browserCompletionDiagnostics(log) {
  return log.split('\n').flatMap(line => {
    const raw = line.split('[chat] browser completion ')[1];
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      if (!Number.isSafeInteger(data.main_call) || data.main_call < 1
        || !['continue', 'complete', 'repair', 'unverified'].includes(data.decision)
        || !['requirements', 'pending', 'confirmed', 'unverified'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0 && data[key] <= 10)
        || data.pending + data.confirmed + data.unverified !== data.requirements) return [];
      return [{ main_call: data.main_call, decision: data.decision, requirements: data.requirements,
        pending: data.pending, confirmed: data.confirmed, unverified: data.unverified }];
    } catch { return []; }
  }).slice(0, 2000);
}
