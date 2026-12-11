/* Dev-only PWA installability check over CDP.
   Run: node tools/installability.mjs [url] */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9336;
const TARGET = process.argv[2] || 'http://127.0.0.1:8123/';
const PROFILE = path.join(process.env.TEMP, 'fokus-install-profile');

const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await wait(200);
  }
  return null;
}

await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json());
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id;
  pending.set(mid, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result));
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const js = async expression => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: TARGET });
await wait(1800);

const manifest = await send('Page.getAppManifest').catch(e => ({ errors: [{ message: e.message }] }));
console.log('\n=== manifest ===');
console.log('url   :', manifest.url || '(none)');
console.log('errors:', JSON.stringify(manifest.errors || []));

const parsed = manifest.data ? (() => { try { return JSON.parse(manifest.data); } catch { return null; } })() : null;
if (parsed) {
  console.log('name  :', parsed.name, '| short:', parsed.short_name);
  console.log('start :', parsed.start_url, '| scope:', parsed.scope, '| display:', parsed.display);
  console.log('icons :', (parsed.icons || []).map(i => `${i.sizes} ${i.purpose || 'any'} ${i.type}`).join(', '));
}

const errors = await send('Page.getInstallabilityErrors').catch(e => ({ installabilityErrors: [{ errorId: e.message }] }));
console.log('\n=== installability errors ===');
console.log(JSON.stringify(errors, null, 2));

const sw = await waitFor(() => js(`navigator.serviceWorker.getRegistration().then(r => r ? { scope: r.scope, active: r.active && r.active.state, controller: !!navigator.serviceWorker.controller } : false)`));
console.log('\n=== service worker ===');
console.log(JSON.stringify(sw));

const icons = parsed ? await js(`Promise.all(${JSON.stringify(parsed.icons || [])}.map(async i => {
  const img = new Image();
  img.src = new URL(i.src, location.href).href;
  try { await img.decode(); return { src: i.src, declared: i.sizes, actual: img.naturalWidth + 'x' + img.naturalHeight, ok: img.naturalWidth > 0 }; }
  catch (e) { return { src: i.src, declared: i.sizes, actual: null, ok: false }; }
}))`) : [];
console.log('\n=== icon decode ===');
console.log(JSON.stringify(icons, null, 2));

ws.close();
chrome.kill();
