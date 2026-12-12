/* Dev-only screenshot harness using Chrome DevTools Protocol.
   Not part of the shipped PWA. Run: node .impeccable/tools/shoot.mjs */
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const BASE = 'http://127.0.0.1:8123/';
const OUT = path.resolve('tools/review');
const PROFILE = path.join(process.env.TEMP, 'fokus-shot-profile');

const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const now = new Date();
const K = n => key(add(now, n));

const demo = {
  v: 1,
  onboarded: true,
  name: 'Ari',
  theme: 'light',
  habits: [
    { id: 'h0', title: 'Rapikan kamar 5 menit', icon: 'sparkle', mins: 5, createdAt: K(-9), log: Object.fromEntries([-6, -5, -4, -3, -2, -1].map(i => [K(i), true])) },
    { id: 'h1', title: 'Minum air', icon: 'drop', mins: 2, createdAt: K(-9), log: Object.fromEntries([-6, -5, -4, -3, -2, -1, 0].map(i => [K(i), true])) },
    { id: 'h2', title: 'Gerak 5 menit', icon: 'bolt', mins: 5, createdAt: K(-8), log: Object.fromEntries([-5, -4, -3, 0].map(i => [K(i), true])) },
    { id: 'h3', title: 'Tidur sebelum 23.00', icon: 'moon', mins: 2, createdAt: K(-8), log: Object.fromEntries([-7, -6, -5, -3, -2, -1].map(i => [K(i), true])) },
    { id: 'h4', title: 'Minum obat', icon: 'pill', mins: 2, createdAt: K(-6), log: Object.fromEntries([-5, -4, -3, -2, -1].map(i => [K(i), true])) }
  ],
  finance: {
    balance: 2450000,
    income: 6500000,
    savingsTarget: 500000,
    bills: [
      { id: 'b1', label: 'Listrik & air', amount: 320000, dueDay: 25 },
      { id: 'b2', label: 'Internet', amount: 315000, dueDay: 20 },
      { id: 'b3', label: 'Kos', amount: 900000, dueDay: 5, paidMonth: K(0).slice(0, 7) }
    ],
    tx: [
      { id: 't1', date: K(0), time: '08:12', type: 'out', cat: 'Makan', amount: 12000, note: 'Nasi + es teh' },
      { id: 't2', date: K(0), time: '09:40', type: 'out', cat: 'Transport', amount: 18000, note: 'Ojek ke kantor' },
      { id: 't3', date: K(0), time: '13:05', type: 'out', cat: 'Jajan', amount: 9000, note: 'Kopi' },
      { id: 't4', date: K(-1), time: '19:22', type: 'out', cat: 'Belanja', amount: 64000, note: 'Sabun, tisu' },
      { id: 't5', date: K(-1), time: '16:10', type: 'out', cat: 'Jajan', amount: 8000, note: 'Es kelapa' },
      { id: 't6', date: K(-2), time: '07:00', type: 'in', cat: 'Masuk', amount: 150000, note: 'Freelance kecil' },
      { id: 't7', date: K(-2), time: '12:30', type: 'out', cat: 'Makan', amount: 23000, note: 'Ayam geprek' },
      { id: 't8', date: K(-3), time: '18:05', type: 'out', cat: 'Belanja', amount: 45000, note: 'Deterjen, sabun' },
      { id: 't9', date: K(-3), time: '12:15', type: 'out', cat: 'Makan', amount: 19000, note: 'Warung' },
      { id: 't10', date: K(-4), time: '08:20', type: 'out', cat: 'Transport', amount: 17000, note: 'Ojek' },
      { id: 't11', date: K(-5), time: '20:10', type: 'out', cat: 'Jajan', amount: 24000, note: 'Martabak' },
      { id: 't12', date: K(-5), time: '12:40', type: 'out', cat: 'Makan', amount: 21000, note: 'Nasi campur' },
      { id: 't13', date: K(-6), time: '09:00', type: 'out', cat: 'Tabungan', amount: 200000, note: 'Sisihkan awal bulan' },
      { id: 't14', date: K(-6), time: '12:20', type: 'out', cat: 'Makan', amount: 16000, note: 'Bakso' },
      { id: 't15', date: K(-7), time: '17:45', type: 'out', cat: 'Belanja', amount: 120000, note: 'Kaos & kaus kaki' },
      { id: 't16', date: K(-8), time: '08:05', type: 'out', cat: 'Transport', amount: 20000, note: 'Ojek' },
      { id: 't17', date: K(-9), time: '19:30', type: 'out', cat: 'Jajan', amount: 15000, note: 'Kopi' },
      { id: 't18', date: K(-9), time: '12:10', type: 'out', cat: 'Makan', amount: 27000, note: 'Nasi padang' },
      { id: 't19', date: K(-10), time: '12:35', type: 'out', cat: 'Makan', amount: 18000, note: 'Mie ayam' },
      { id: 't20', date: K(-11), time: '16:20', type: 'out', cat: 'Belanja', amount: 85000, note: 'Alat mandi' },
      { id: 't21', date: K(-12), time: '09:15', type: 'out', cat: 'Transport', amount: 15000, note: 'Ojek' },
      { id: 't22', date: K(-12), time: '13:50', type: 'out', cat: 'Jajan', amount: 12000, note: 'Teh manis' },
      { id: 't23', date: K(-13), time: '12:00', type: 'out', cat: 'Makan', amount: 22000, note: 'Nasi uduk' },
      { id: 't24', date: K(-25), time: '12:00', type: 'out', cat: 'Makan', amount: 15000, note: 'Bulan lalu' },
      { id: 't25', date: K(-24), time: '18:30', type: 'out', cat: 'Belanja', amount: 95000, note: 'Bulan lalu' },
      { id: 't26', date: K(-23), time: '08:00', type: 'out', cat: 'Transport', amount: 25000, note: 'Bulan lalu' }
    ]
  },
  reminder: { on: true, time: '20:00', last: null }
};

async function waitFor(fn, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('timeout');
}

await mkdir(OUT, { recursive: true });
await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });

const version = await waitFor(async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json());
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id;
  pending.set(mid, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result));
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const seedScript = await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('fokus.v1', ${JSON.stringify(JSON.stringify(demo))})}catch(e){}` });
const shot = async name => {
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(OUT, name), Buffer.from(data, 'base64'));
  console.log('saved', name);
};
const full = async name => {
  const metrics = await send('Page.getLayoutMetrics');
  const h = Math.ceil(metrics.cssContentSize.height);
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: h, scale: 1 } });
  await writeFile(path.join(OUT, name), Buffer.from(data, 'base64'));
  console.log('saved', name, h);
};
const evalJs = expression => send('Runtime.evaluate', { expression, awaitPromise: true });
const setTheme = async theme => {
  await evalJs(`document.querySelector('[data-tab="settings"]').click()`);
  await new Promise(r => setTimeout(r, 180));
  await evalJs(`document.querySelector('[data-act="set-theme"][data-theme="${theme}"]').click()`);
  await new Promise(r => setTimeout(r, 260));
};

await send('Page.navigate', { url: BASE });
await new Promise(r => setTimeout(r, 1400));
await shot('today-light.png');
await full('today-light-full.png');

await evalJs(`document.querySelector('[data-act="add-habit"]')?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-habit.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`document.querySelector('.habit-edit')?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-habit-edit.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`document.querySelector('[data-tab="money"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('money-light.png');
await full('money-light-full.png');

await evalJs(`document.querySelector('[data-act="safe-info"]')?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-safe.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`[...document.querySelectorAll('[data-act="open-tx"]')].find(b => b.textContent.includes('12.000'))?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-tx.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`document.querySelector('[data-act="open-bill"]')?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-bill.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`document.querySelector('[data-act="open-history"]')?.click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-history.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));

await evalJs(`document.querySelector('[data-tab="stats"]').click()`);
await new Promise(r => setTimeout(r, 600));
await shot('stats-light.png');
await full('stats-light-full.png');
await evalJs(`document.querySelector('#view').scrollTop = 9999`);
await new Promise(r => setTimeout(r, 400));
await shot('stats-light-bottom.png');
await evalJs(`document.querySelector('#view').scrollTop = 0`);
await new Promise(r => setTimeout(r, 200));

await send('Page.navigate', { url: BASE + '?view=widget' });
await new Promise(r => setTimeout(r, 1200));
await shot('widget.png');
await send('Page.navigate', { url: BASE + '?tab=stats' });
await new Promise(r => setTimeout(r, 1100));

await evalJs(`document.querySelector('[data-tab="settings"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('settings-light.png');
await evalJs(`document.querySelector('#view').scrollTop = 9999`);
await new Promise(r => setTimeout(r, 400));
await shot('settings-light-bottom.png');
await evalJs(`document.querySelector('#view').scrollTop = 0`);
await new Promise(r => setTimeout(r, 200));

await evalJs(`document.querySelector('[data-tab="money"]').click()`);
await new Promise(r => setTimeout(r, 300));
await evalJs(`document.querySelector('[data-act="add-expense"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-expense.png');

await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 250));
await setTheme('dark');
await evalJs(`document.querySelector('[data-tab="money"]').click()`);
await new Promise(r => setTimeout(r, 600));
await shot('money-dark.png');

await evalJs(`document.querySelector('[data-tab="stats"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('stats-dark.png');

await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await setTheme('light');
await evalJs(`document.querySelector('[data-tab="money"]').click()`);
await new Promise(r => setTimeout(r, 700));
await shot('money-desktop.png');
await evalJs(`document.querySelector('[data-tab="stats"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('stats-desktop.png');

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await setTheme('dark');
await evalJs(`document.querySelector('[data-tab="today"]').click()`);
await new Promise(r => setTimeout(r, 600));
await shot('today-dark.png');

await evalJs(`document.querySelector('[data-act="open-timer"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('sheet-timer.png');
await evalJs(`document.querySelector('.sheet-close')?.click()`);
await new Promise(r => setTimeout(r, 300));

await evalJs(`(async()=>{for(let i=0;i<8;i++){const b=document.querySelector('[data-act="toggle-habit"][aria-pressed="false"]'); if(!b) break; b.click(); await new Promise(r=>setTimeout(r,150));}})()`);
await new Promise(r => setTimeout(r, 900));
await shot('today-alldone.png');

await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: seedScript.identifier });
await evalJs(`localStorage.clear(); location.reload()`);
await new Promise(r => setTimeout(r, 1500));
await shot('onboard-1.png');
await evalJs(`document.querySelector('[data-act="onb-next"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('onboard-2.png');
await evalJs(`document.querySelector('[data-act="onb-next"]').click()`);
await new Promise(r => setTimeout(r, 500));
await shot('onboard-3.png');

ws.close();
chrome.kill();
