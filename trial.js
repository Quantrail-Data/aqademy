'use strict';
const AGENT = 'http://127.0.0.1:7700';
const PAGE = '3';
const $ = (id) => document.getElementById(id);
const KEY = 'lab-trial-runs';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const save = (r) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* the text box still has the result */ } };
let runs = load();
let run;

function show() { $('json').value = runs.length ? JSON.stringify(runs) : ''; $('count').textContent = runs.length; }

function row(step, ok, detail) {
  run.steps.push({ step, ok, detail });
  const tr = $('out').insertRow();
  tr.insertCell().textContent = step;
  const c = tr.insertCell();
  c.textContent = ok === null ? 'INFO' : ok ? 'PASS' : 'FAIL';
  c.className = ok === null ? 'info' : ok ? 'pass' : 'fail';
  tr.insertCell().textContent = typeof detail === 'string' ? detail : JSON.stringify(detail);
}

async function permissions() {
  const out = {};
  for (const name of ['loopback-network', 'local-network-access', 'local-network']) {
    try { out[name] = (await navigator.permissions.query({ name })).state; } catch (e) { out[name] = 'unknown name'; }
  }
  return out;
}
const state = (p) => ['loopback-network', 'local-network-access'].map((n) => p[n]).find((s) => s !== 'unknown name') || 'no such permission';

async function browser() {
  const i = { userAgent: navigator.userAgent };
  if (navigator.userAgentData) {
    try {
      const h = await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'platformVersion', 'architecture']);
      i.versions = h.fullVersionList; i.platform = h.platform; i.platformVersion = h.platformVersion; i.architecture = h.architecture;
    } catch (e) { i.error = String(e); }
  } else i.userAgentData = 'not available';
  return i;
}

async function call(path, init = {}, seconds = 60) {
  const t0 = performance.now(); const ms = () => Math.round(performance.now() - t0);
  try {
    const res = await fetch(AGENT + path, { cache: 'no-store', signal: AbortSignal.timeout(seconds * 1000), ...init });
    const text = await res.text(); let body = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, agent: res.headers.get('X-Lab-Agent'), body, ms: ms() };
  } catch (e) { return { status: 0, error: e.name + ': ' + e.message, ms: ms() }; }
}

async function start() {
  const code = $('code').value.trim(), kind = $('kind').value;
  if (!code) { $('say').textContent = 'Type the pairing code first.'; return; }
  if (kind === 'block' && state(await permissions()) === 'granted') {
    $('out').innerHTML = '';
    $('say').textContent = 'STOP: this browser still allows the page, so it cannot ask you. Reset the permission first, or use a private window. Nothing was saved.';
    return;
  }
  $('run').disabled = true; $('out').innerHTML = '';
  run = { page: location.href, pageVersion: PAGE, kind, computer: $('pc').value, time: new Date().toISOString(), steps: [] };
  const H = { 'X-Pairing-Code': code }, J = { ...H, 'Content-Type': 'application/json' };
  const post = (path, headers = J, s = 60) => call(path, { method: 'POST', headers, body: '{"exercise":"t1"}' }, s);

  row('T8 the browser', null, await browser());
  const before = await permissions();
  row('T3 the permission before', null, before);

  // While the first request waits, watch the permission: the prompt is open when the state is "prompt".
  $('say').textContent = 'Waiting for the lab. Answer the question of the browser, if it asks.';
  let saw = state(before) === 'prompt', waiting = true;
  const watch = (async () => { while (waiting) { if (state(await permissions()) === 'prompt') saw = true; await new Promise((r) => setTimeout(r, 200)); } })();
  let h = await call('/health', { headers: H });
  waiting = false; await watch;
  const after = await permissions();
  row('T3 the permission after', null, after);
  // A slow answer to the question: the waiting connection can be closed before you select Allow. One new try is enough.
  if (h.status === 0 && kind !== 'block' && state(after) === 'granted') {
    row('T1 the first request failed after a slow Allow, so the page tries again', null, h);
    h = await call('/health', { headers: H });
  }
  if (kind === 'block') row('T3 the browser stops the request after Block', h.status === 0, h);
  else row('T1 the page reaches the agent', h.status === 200, h);

  if (h.status !== 200) {
    const s = state(after);
    const guess = s === 'denied' ? (saw ? 'LNA_BLOCKED' : 'LNA_POLICY, or an old Block') : s === 'prompt' ? 'LNA_PROMPT: nobody answered the question'
      : h.status ? 'the agent refuses: ' + (h.body.error?.code || h.status) : 'AGENT_UNREACHABLE, or this browser never allows it';
    row('T3 the reason that the page can see', null, guess);
    const again = await call('/health', { headers: H, targetAddressSpace: 'loopback' });
    row('T1 the same, with targetAddressSpace "loopback"', null, again);
    if (kind === 'block') row('T3 the page knows that you selected Block', s === 'denied', s);
  } else {
    row('T1 the page reads the X-Lab-Agent header', !!h.agent, String(h.agent));
    row('T2 this start command gave the right code', h.body.paired === true, 'paired: ' + h.body.paired);
    if (h.body.paired) {
      const wrong = await post('/check', { ...J, 'X-Pairing-Code': 'WRONG000' });
      row('T4 a wrong code gets 401', wrong.status === 401, wrong);
      if (!h.body.seeded) {
        $('say').textContent = 'Loading 10 million rows. This can take a minute.';
        const s = await post('/seed', J, 200); row('T2 the lab loads 10 million rows', s.status === 200, s);
      }
      $('say').textContent = 'Checking.';
      const times = []; let ok = true, last;
      for (let i = 0; i < 5; i++) { last = await post('/check'); ok = ok && last.body?.pass === true; times.push(last.ms); }
      row('T1 five checks, each in less than 2 seconds', ok && Math.max(...times) < 2000, ok ? { ms: times } : last);
    }
  }
  runs.push(run); save(runs); show();
  const bad = run.steps.filter((s) => s.ok === false).length;
  $('say').textContent = 'Finished. ' + (bad ? bad + ' FAIL.' : 'No FAIL.') + ' The result is saved in this browser.';
  $('run').disabled = false;
}

$('run').addEventListener('click', start);
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('json').value); } catch { $('json').select(); document.execCommand('copy'); }
  $('say').textContent = 'Copied ' + runs.length + ' runs.';
});
$('clear').addEventListener('click', () => { runs = []; save(runs); show(); $('out').innerHTML = ''; $('say').textContent = 'Deleted.'; });
show();
$('pc').value = /Windows/.test(navigator.userAgent) ? 'Windows' : /Mac OS X/.test(navigator.userAgent) ? 'Mac' : 'Debian';
$('version').textContent = PAGE;
