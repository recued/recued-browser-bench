const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = v => Number.isSafeInteger(v) && v >= 0;
const keys = (v, allowed) => Object.keys(v).every(key => allowed.includes(key));
const flags = v => typeof v === 'boolean' || v === 'unknown';
const capture = v => {
  if (!object(v) || !keys(v, ['outline_chars', 'loading', 'complete', 'truncated', 'inventory', 'settling', 'omitted'])
    || !count(v.outline_chars) || ['loading', 'complete', 'truncated'].some(key => v[key] !== undefined && !flags(v[key]))
    || !object(v.inventory) || !['absent', 'invalid', 'valid'].includes(v.inventory.status)
    || !['absent', 'invalid', 'valid'].includes(v.settling) || !Array.isArray(v.omitted) || v.omitted.length > 4
    || v.omitted.some(key => !['control_evidence', 'field_evidence', 'extraction_targets', 'interaction_targets'].includes(key))) return false;
  const t = v.inventory;
  return keys(t, ['status', 'eligible', 'selected', 'editable', 'clickable', 'source_complete', 'items_complete', 'chars'])
    && (t.status !== 'valid' ? Object.keys(t).length === 1
      : ['eligible', 'source_complete', 'items_complete'].every(key => typeof t[key] === 'boolean')
        && ['selected', 'editable', 'clickable', 'chars'].every(key => count(t[key])) && t.selected <= 12);
};

/** Closed passive log schema. No source object or unknown field is retained. */
export const parseBrowserRecoveryData = line => {
  const marker = '[browser-recovery-data] ', at = line.indexOf(marker);
  if (at < 0 || line.length > 8192) return null;
  try {
    const v = JSON.parse(line.slice(at + marker.length));
    if (!object(v) || v.schema !== 1 || !keys(v, ['schema', 'stage', 'kind', 'trace', 'view_status', 'action_status', 'check_status', 'input_chars', 'output_chars', 'captured', 'projected'])
      || !['view', 'failure_budget'].includes(v.stage) || !['post_action', 'failure_observation'].includes(v.kind)
      || !count(v.trace) || v.trace < 1 || v.trace > 512 || !capture(v.captured) || !capture(v.projected)) return null;
    if (v.stage === 'view') {
      if (!['fresh', 'unavailable'].includes(v.view_status) || v.input_chars !== undefined || v.output_chars !== undefined
        || (v.kind === 'post_action' ? !['acknowledged', 'refused', 'uncertain'].includes(v.action_status)
          || !['passed', 'failed', 'unknown', 'not_requested'].includes(v.check_status)
          : v.action_status !== undefined || v.check_status !== undefined)) return null;
    } else if (!count(v.input_chars) || !count(v.output_chars) || v.view_status !== undefined
      || v.action_status !== undefined || v.check_status !== undefined) return null;
    return v;
  } catch { return null; }
};
