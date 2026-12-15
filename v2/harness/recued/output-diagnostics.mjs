const FIELDS = ['reasoning', 'response', 'events', 'tool_calls', 'nothing_outstanding',
  'output_files', 'mail_work_plan', 'mail_work_recap', 'browser_task_progress', 'facts', 'other'];
const number = value => Number.isSafeInteger(value) && value >= 0;

// Copy counts and fixed enums only. Neither raw model text nor unknown keys
// may enter the public artifact through the server log.
export function chatOutputDiagnostics(log) {
  return log.split('\n').flatMap(line => {
    const raw = line.split('[chat] output diagnostics ')[1];
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      if (data.schema !== 1 || data.count_unit !== 'utf16_code_units'
        || !['raw_chars', 'scanned_chars', 'output_tokens'].every(key => number(data[key]))
        || !['scan_truncated', 'root_closed', 'tail_in_string'].every(key => typeof data[key] === 'boolean')
        || !(data.json_valid === null || typeof data.json_valid === 'boolean')
        || !(data.tail_field === null || FIELDS.includes(data.tail_field))
        || ![null, 'key', 'value', 'after_value'].includes(data.tail_position)
        || !['stop', 'length', 'content_filter', 'unknown'].includes(data.finish_reason)
        || !['on', 'off', 'default'].includes(data.thinking_requested)
        || !['base', 'thinking_off'].includes(data.prompt_variant)) return [];
      const fields = {};
      for (const key of FIELDS) {
        const value = data.fields?.[key];
        if (value === undefined) continue;
        if (!number(value.serialized_chars) || !number(value.occurrences) || typeof value.closed !== 'boolean') return [];
        fields[key] = { serialized_chars: value.serialized_chars, occurrences: value.occurrences, closed: value.closed };
      }
      return [{ schema: 1, count_unit: 'utf16_code_units', raw_chars: data.raw_chars, scanned_chars: data.scanned_chars,
        output_tokens: data.output_tokens, scan_truncated: data.scan_truncated, root_closed: data.root_closed,
        json_valid: data.json_valid, tail_field: data.tail_field, tail_position: data.tail_position,
        tail_in_string: data.tail_in_string, finish_reason: data.finish_reason,
        thinking_requested: data.thinking_requested, prompt_variant: data.prompt_variant, fields }];
    } catch { return []; }
  }).slice(0, 2000);
}
