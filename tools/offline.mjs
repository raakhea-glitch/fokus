/* Dev-only offline + installability smoke test over CDP.
   Run: node .impeccable/tools/offline.mjs */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;
const BASE = 'http://127.0.0.1:8123/';
const PROFILE = path.join(process.env.TEMP, 'fokus-offline-profile');

const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await wait(200);
  }
  throw new Error('timeout');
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
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
const js = async expression => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};
const check = (name, ok, extra = '') => console.log(ok ? 'PASS' : 'FAIL', name, extra);

await send('Page.navigate', { url: BASE });
await wait(1200);

const manifestOk = await js(`(async()=>{const r=await fetch('manifest.webmanifest');const m=await r.json();return {name:m.name,icons:(m.icons||[]).length,display:m.display,start:m.start_url}})()`);
check('manifest terbaca', manifestOk && manifestOk.icons >= 3 && manifestOk.display === 'standalone', JSON.stringify(manifestOk));

const ic = await js(`Promise.all(['icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png'].map(async p=>{const r=await fetch(p);const b=await r.blob();return r.ok&&b.type==='image/png'&&b.size>500}))`);
check('ikon PNG valid', ic.every(Boolean), JSON.stringify(ic));

const swReg = await waitFor(() => js(`navigator.serviceWorker.getRegistration().then(r => r ? r.active && r.active.state : false)`));
check('service worker aktif', swReg === 'activated', String(swReg));

const cached = await waitFor(() => js(`caches.keys().then(async ks=>{if(!ks.length) return false; const c=await caches.open(ks[0]); const reqs=await c.keys(); return reqs.length>=15 ? reqs.length : false;})`));
check('shell ter-cache', !!cached, `entries=${cached}`);

// Offline reload
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
await send('Page.navigate', { url: BASE });
await wait(1800);
const offlineTitle = await js(`document.title`);
const offlineHasUI = await js(`!!document.querySelector('#view') && document.querySelector('#view').textContent.trim().length > 0`);
const offlineFont = await js(`getComputedStyle(document.querySelector('.wordmark')).fontFamily`);
check('offline: app tetap terbuka', offlineTitle.includes('Fokus') && offlineHasUI, `title=${offlineTitle}`);
check('offline: font self-hosted terpakai', /Bricolage/i.test(offlineFont), offlineFont);

await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
ws.close();
chrome.kill();
