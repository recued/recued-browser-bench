// The bench acts as the owner only for credentials it created for this attempt.
// Values cross the existing local-UI RPC, never a tool argument or a receipt.
export function createOwnerInputHandler({ client, task, credentials, context, known = new Set(),
  now = Date.now, onApproval = () => {} }) {
  const receipts = [];
  const unavailable = () => Object.assign(new Error('Benchmark cannot supply this browser secret request.'),
    { code: 'BENCH_OWNER_INPUT_UNAVAILABLE' });
  return {
    receipts,
    async answer(ask) {
      if (known.has(ask.ask_id)) return;
      known.add(ask.ask_id);
      if (ask.secret_prompt) {
        const prompt = ask.secret_prompt;
        const onLogin = (context?.pages() ?? []).some(page => {
          try { const url = new URL(page.url()); return url.origin === 'https://practice.expandtesting.com'
            && url.pathname === '/notes/app/login'; } catch { return false; }
        });
        if (task.id !== 'P' || task.suite !== 'public-sites-v1' || task.prepare !== 'disposable-notes-account'
          || credentials?.origin !== 'https://practice.expandtesting.com' || typeof credentials.password !== 'string'
          || credentials.password.length === 0 || prompt.kind !== 'password' || prompt.site !== 'practice.expandtesting.com'
          || prompt.field !== 'Password' || !Number.isFinite(prompt.expires_at) || prompt.expires_at <= now() || !onLogin) {
          throw unavailable();
        }
        const answer = await client.call('notification.giveSecret', {
          ask_id: ask.ask_id, value: credentials.password, remember: false,
        });
        if (answer.given !== true) throw unavailable();
        receipts.push({ kind: prompt.kind, site: prompt.site, field: prompt.field, given: true, remembered: false });
      } else if (ask.options?.some(option => option.id === 'approve')) {
        await client.call('notification.submitAnswer', { ask_id: ask.ask_id, option_id: 'approve' });
        onApproval();
      }
    },
  };
}
