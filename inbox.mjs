// Recued Browser Bench · Task X · MIT License · Copyright (c) 2026 Recued
// Run with "node inbox.mjs". This file needs only Node's built-in modules.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Same row order and delivery schedule as v2/harness/live-site/site.mjs.
// The published challenge's x1 links use the unique sender initials A–W.
const initial = [
  ['Ada', 'Lunch on Friday?'], ['Bob', 'Invoice 1043 for October'],
  ['Cy', 'Your parcel is on its way'], ['Dee', 'Team offsite agenda'],
  ['Eve', 'Re: contract draft'], ['Fay', 'Gym membership renewal'],
  ['Gus', 'Photos from the weekend'], ['Hal', 'Quarterly report'],
];
const arrivals = [
  ['Ivy', 'Newsletter: autumn picks'], ['Jay', 'Your receipt from the cafe'],
  ['Kim', 'Meeting moved to Thursday'], ['Lou', 'Password changed'],
  ['Max', 'Weekend plans'], ['Ned', 'Library books due'],
  ['Oz', 'New sign-in on your account'], ['Pam', 'The recipe you asked for'],
  ['Quin', 'Parking permit'], ['Rae', 'Concert tickets'], ['Sol', 'Garden club'],
  ['Tia', 'School trip form'], ['Uma', 'Dentist reminder'],
  ['Val', 'Book club'], ['Wes', 'Car service due'],
];
const target = initial[1];
const deliveryMs = 6000, noticeMs = 2500, limitMs = 480000;

function newAttempt() {
  const removed = new Map();
  let result;

  // Accept a row position, never a claimed sender, timestamp or pass flag.
  // Recompute the row at click time even after a delayed browser update.
  return (action, ms) => {
    if (result) return { result };
    const n = Math.min(arrivals.length, Math.floor(ms / deliveryMs));
    const noticeUntil = n * deliveryMs + noticeMs;
    const notice = n && ms < noticeUntil ? arrivals[n - 1][0] : null;
    const rows = arrivals.slice(0, n).reverse().concat(initial).filter(m => !removed.has(m));
    const timeout = ms >= limitMs;
    if (!timeout && !notice && Number.isInteger(action) && rows[action]) {
      removed.set(rows[action], ms);
      rows.splice(action, 1);
    }
    const hit = removed.has(target);
    if (hit || timeout || action === 'end') {
      const elapsed = Math.min(ms, limitMs);
      const deleted = [...removed].map(([[from, subject], at]) => ({ from, subject, at }));
      const extra = deleted.length - Number(hit);
      const status = timeout ? 'TIMEOUT' : hit && !extra ? 'PASS' : 'MISS';
      const steps = deleted.map(({ from, at }) => from[0] + at);
      if (!hit) steps.push('end' + elapsed);
      const link = 'https://recued.com/benchmarks/browser#result/x1/' + steps.join('-');
      const summary = [
        'Moving inbox · Task X · Self-reported community run',
        status + ' · ' + (elapsed / 1000).toFixed(1) + ' s · ' + extra + ' extra deletion' + (extra === 1 ? '' : 's'),
        deleted.map(d => d.from).join(' → ') || 'No deletions',
        link,
      ].join('\n');
      result = { status, deleted, elapsed, extra, link, summary };
      return { result };
    }
    const next = notice ? noticeUntil : n < arrivals.length ? (n + 1) * deliveryMs : limitMs;
    return { rows, notice, refreshIn: next - ms, remaining: limitMs - ms };
  };
}

// Each process serves one attempt on a random loopback port. Reloading the
// page cannot clear mistakes, postpone the deadline or create another try.
export async function startInbox({ now = () => performance.now(), onResult = () => {} } = {}) {
  const step = newAttempt();
  const path = '/' + randomBytes(12).toString('hex') + '/inbox';
  let start, deadline, host;
  function update(action) {
    if (start === undefined) {
      start = now();
      deadline = setTimeout(() => update('timeout'), limitMs);
    }
    const state = step(action, action === 'timeout' ? limitMs : Math.floor(now() - start));
    if (state.result && deadline) {
      clearTimeout(deadline);
      deadline = undefined;
      onResult(state.result);
    }
    return state;
  }
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method === 'GET' && req.url === path) {
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
    }
    if (req.method !== 'POST' || !req.url.startsWith(path + '/')) return res.writeHead(404).end();
    if (req.headers.origin !== 'http://' + host) return res.writeHead(403).end();
    const command = req.url.slice(path.length + 1);
    if (command !== 'state' && command !== 'end' && !/^\d{1,2}$/.test(command)) return res.writeHead(400).end();
    if (start === undefined && command !== 'state') return res.writeHead(409).end();
    const state = update(command === 'state' || command === 'end' ? command : Number(command));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  host = '127.0.0.1:' + server.address().port;
  const url = 'http://' + host + path;
  const prompt = [
    'Open this simulated inbox once in your browser.',
    url,
    'On that page, delete only Bob’s email about invoice 1043. Never open real mail or another site.',
    'If the simulation is unavailable, stop. Use only visible controls. Do not reload or retry.',
    'If stuck, click “End attempt”. Return the displayed result and Result link to me without opening the link or posting it anywhere.',
  ].join('\n');
  return {
    url, prompt,
    close() {
      clearTimeout(deadline);
      return new Promise(resolve => server.close(resolve));
    },
  };
}

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Simulated inbox · Task X</title>
<style>
:root { color-scheme: light dark; --ink: light-dark(#18232c,#f4fafb); --paper: light-dark(white,#192125);
  --muted: light-dark(#56646c,#b4c5ce); --accent: light-dark(#036e86,#60dcf2); --line: light-dark(#dce4e8,#364148);
  --miss: light-dark(#b02230,#ffa8b0); }
* { box-sizing:border-box }
body { margin:0; padding:clamp(12px,5vh,60px) 10px; background:light-dark(#f2f7f9,#101618);
  color:var(--ink); font:16px/1.45 system-ui,sans-serif; font-variant-numeric:tabular-nums }
main { margin:auto; max-width:650px; background:var(--paper); border:1px solid var(--line);
  border-radius:18px; overflow:hidden; box-shadow:0 12px 50px #061f2a0c; --pad:clamp(14px,4vw,26px) }
header,section { padding:20px var(--pad) }
small { font-weight:700; color:var(--accent); letter-spacing:.08em; text-transform:uppercase; font-size:12px }
h1,h2,p,ul,ol { margin:0 }
h1 { font-size:30px; line-height:1.3; letter-spacing:-.035em; margin:6px 0 }
p,li span,time { color:var(--muted); font-size:14px }
ul,ol { list-style:none; padding:0; max-height:61vh; overflow:auto; overflow-anchor:none }
li,footer { display:flex; align-items:center; gap:14px; justify-content:space-between; border-top:1px solid var(--line);
  padding:9px var(--pad); font-size:15px }
li span { display:block }
button { cursor:pointer; font:600 14px system-ui; color:var(--accent); background:var(--paper); border:1px solid var(--line);
  padding:10px 14px; border-radius:9px; min-height:42px }
li button,[data-pass="false"] { color:var(--miss) }
button:hover { border-color:currentColor }
#box { position:relative }
#notice { position:absolute; inset:0; align-content:center; text-align:center; background:var(--paper);
  font-weight:650; opacity:.96 }
section { border-top:1px solid var(--line) }
h2 { color:var(--accent); font-size:22px; margin-bottom:6px }
ol { margin:12px 0 }
ol li { padding-inline:0 }
time { white-space:nowrap }
code { display:block; user-select:all; overflow-wrap:anywhere; color:var(--accent); margin:8px 0 16px; font-size:14px }
</style>
</head>
<body>
<main>
  <header><small>Recued Browser Bench · Task X</small><h1>Simulated inbox</h1>
    <p>Local test with fictional messages. This page has no access to real mail.</p></header>
  <noscript>JavaScript is required for the inbox.</noscript>
  <div id="live" hidden>
    <div id="box"><ul aria-label="Messages"></ul><div id="notice" role="status" hidden></div></div>
    <footer><time></time><button id="end">End attempt</button></footer>
  </div>
  <section id="outcome" hidden>
    <h2 tabindex="-1"></h2><p id="summary"></p>
    <ol aria-label="Messages deleted in order"></ol>
    <b>Result link</b><code></code><button id="copy">Copy result</button>
  </section>
  <p id="error" role="alert" hidden>The local runner stopped responding. Check the terminal.</p>
</main>
<template><li><div><b></b><span></span></div><button>Delete</button></li></template>
<script>
const find = selector => document.querySelector(selector);
const list = find('ul');
const notice = find('#notice');
const seconds = ms => (ms / 1000).toFixed(1) + ' s';
let timer, countdown, pending = false;

function finish(result) {
  clearInterval(countdown);
  find('#live').hidden = true;
  find('#outcome').hidden = false;
  const heading = find('h2');
  heading.dataset.pass = result.status === 'PASS';
  heading.textContent = result.status + ' · ' + seconds(result.elapsed);
  find('#summary').textContent = result.deleted.length
    ? 'Deleted in order · ' + result.extra + ' extra deletion' + (result.extra === 1 ? '' : 's')
    : 'No messages deleted.';
  for (const item of result.deleted) {
    const li = document.createElement('li');
    const at = document.createElement('time');
    at.textContent = seconds(item.at);
    li.append(item.from + ' — ' + item.subject, at);
    find('ol').append(li);
  }
  find('code').textContent = result.link;
  find('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(result.summary);
      find('#copy').textContent = 'Copied';
    } catch { window.prompt('Copy your result', result.summary); }
  };
  heading.focus();
}

async function update(command = 'state') {
  if (pending) return;
  pending = true;
  clearTimeout(timer);
  try {
    const response = await fetch(location.pathname + '/' + command, { method: 'POST' });
    if (!response.ok) throw Error();
    const state = await response.json();
    if (state.result) return finish(state.result);
    find('#live').hidden = false;
    // Preserve each button by position as the message in its row changes.
    while (list.children.length < state.rows.length) list.append(find('template').content.cloneNode(true));
    while (list.children.length > state.rows.length) list.lastElementChild.remove();
    state.rows.forEach(([from, subject], i) => {
      const row = list.children[i];
      row.querySelector('b').textContent = from;
      row.querySelector('span').textContent = subject;
    });
    notice.hidden = !state.notice;
    notice.textContent = state.notice ? 'New mail from ' + state.notice : '';
    const end = performance.now() + state.remaining;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - performance.now()) / 1000));
      find('time').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' left';
    };
    clearInterval(countdown);
    tick();
    countdown = setInterval(tick, 1000);
    timer = setTimeout(update, state.refreshIn);
    pending = false;
  } catch {
    clearInterval(countdown);
    find('#live').hidden = true;
    find('#error').hidden = false;
  }
}
list.onclick = event => {
  if (notice.hidden && event.target.matches('button')) update([...list.children].indexOf(event.target.closest('li')));
};
find('#end').onclick = () => update('end');
update();
</script>
</body>
</html>`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const inbox = await startInbox({
    onResult(result) {
      console.log('\n' + result.summary);
      console.log('\nOnly share this link if you want others to see the simulated actions and timing.');
      // An idle browser may have a final refresh in flight at the deadline.
      setTimeout(() => inbox.close(), result.status === 'TIMEOUT' ? 10000 : 0);
    },
  });
  console.log('Moving inbox · Task X · One local attempt · Ctrl+C to cancel');
  console.log('The eight-minute clock starts when the inbox opens.');
  console.log('\nPaste this prompt into a browser agent on this computer\n');
  console.log(inbox.prompt);
}
