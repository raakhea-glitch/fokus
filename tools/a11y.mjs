/* Dev-only accessibility audit: Playwright + axe-core (WCAG 2A/AA) + touch-target & overflow checks.
   Dev dependencies only (package.json "devDependencies") — nothing ships in the PWA.
   Run the static server first:  python -m http.server 8123
   Then:  npm run a11y        (or: node tools/a11y.mjs)
   Override target with FOKUS_URL=http://127.0.0.1:8123/ */
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const BASE = process.env.FOKUS_URL || 'http://127.0.0.1:8123/';
let failures = 0;

const now = new Date();
const dk = n => { const d = new Date(now); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mk = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const seed = {
  v: 1, onboarded: true, name: 'Tes', theme: 'auto', focusPick: null,
  habits: [
    { id: 'h1', title: 'Minum air', icon: 'drop', mins: 0, createdAt: dk(-30), log: { [dk(0)]: true, [dk(-1)]: true } },
    { id: 'h2', title: 'Baca 5 menit', icon: 'book', mins: 5, createdAt: dk(-20), log: {} },
    { id: 'h3', title: 'Tidur sebelum 23.00', icon: 'moon', mins: 0, createdAt: dk(-10), log: {} }
  ],
  finance: {
    balance: 1250000, income: 4500000, savingsTarget: 500000, lastCat: 'Makan',
    bills: [
      { id: 'b1', label: 'Listrik', amount: 180000, dueDay: 20 },
      { id: 'b2', label: 'Kos', amount: 750000, dueDay: 5, paidMonth: mk }
    ],
    tx: [
      { id: 't1', date: dk(0), time: '08:12', type: 'out', cat: 'Makan', amount: 25000, note: 'Sarapan' },
      { id: 't2', date: dk(0), time: '07:00', type: 'out', cat: 'Transport', amount: 15000, note: '' },
      { id: 't3', date: dk(-1), time: '19:40', type: 'out', cat: 'Jajan', amount: 18000, note: 'Kopi' },
      { id: 't4', date: dk(-2), time: '10:00', type: 'in', cat: 'Masuk', amount: 500000, note: 'Freelance' },
      { id: 't5', date: dk(-3), time: '21:00', type: 'out', cat: 'Tabungan', amount: 200000, note: 'Sisihkan' }
    ]
  },
  reminder: { on: false, time: '20:00', last: null }
};

const axePath = new URL('../node_modules/axe-core/axe.min.js', import.meta.url);
const axeSource = await readFile(axePath, 'utf8').catch(() => readFile(new URL('../node_modules/axe-core/axe.js', import.meta.url), 'utf8'));

let browser;
try {
  // Pakai Chrome yang sudah terpasang; fallback ke Chromium bawaan Playwright.
  browser = await chromium.launch({ channel: 'chrome', headless: true });
} catch {
  browser = await chromium.launch({ headless: true });
}

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {
    throw new Error(`Tidak bisa membuka ${BASE} — jalankan server dulu: python -m http.server 8123`);
  });
  await page.evaluate(s => localStorage.setItem('fokus.v1', s), JSON.stringify(seed));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#view') && document.querySelector('#view').children.length > 0, null, { timeout: 10000 });
  await page.addScriptTag({ content: axeSource });

  const touchTargets = () => page.evaluate(() => [...document.querySelectorAll('button,[role="switch"],a[href]')]
    .filter(e => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && (r.width < 44 || r.height < 44); })
    .map(e => { const r = e.getBoundingClientRect(); return `${String(e.className).slice(0, 30)} "${(e.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`; }));

  async function checkView(label, rootSel = null) {
    // Jangan ukur kontras di tengah animasi masuk (opacity < 1 mengencerkan warna teks).
    await page.waitForFunction(() => document.getAnimations({ subtree: true }).every(a => a.playState !== 'running'), null, { timeout: 5000 }).catch(() => {});
    const res = await page.evaluate(sel => window.axe.run(sel ? (document.querySelector(sel) || document) : document, { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }), rootSel);
    const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
    const soft = res.violations.filter(v => v.impact !== 'serious' && v.impact !== 'critical');
    const small = await touchTargets();
    const problems = [];
    for (const v of bad) for (const n of v.nodes) {
      const msg = (n.any && n.any[0] && n.any[0].message) || (n.none && n.none[0] && n.none[0].message) || v.help;
      problems.push(`axe ${v.id} (${v.impact}): ${(n.target || []).join(' ')} — ${String(msg).slice(0, 180)}`);
    }
    for (const t of small) problems.push(`target <44px: ${t}`);
    if (problems.length) {
      failures++;
      console.log(`FAIL ${label}`);
      for (const p of problems) console.log('   ' + p);
    } else {
      console.log(`PASS ${label}`);
    }
    for (const v of soft) console.log(`   WARN axe ${v.id} (${v.impact}) x${v.nodes.length}: ${v.help}`);
  }

  const goTab = async t => { await page.locator(`[data-tab="${t}"]`).click(); await page.waitForTimeout(450); };
  const closeSheet = async () => { const b = page.locator('.sheet-close'); if (await b.count()) { await b.first().click().catch(() => {}); await page.waitForTimeout(300); } };

  await checkView('today');
  await goTab('money'); await checkView('money');
  await goTab('stats'); await checkView('stats');
  await goTab('settings'); await checkView('settings');

  await goTab('money');
  for (const act of ['open-tx', 'add-expense', 'money-setup', 'safe-info', 'open-history']) {
    const loc = page.locator(`[data-act="${act}"]`);
    if (!(await loc.count())) { console.log(`SKIP sheet ${act} (tombol tidak ada)`); continue; }
    await loc.first().click(); await page.waitForTimeout(400);
    await checkView('sheet ' + act, '#sheet');
    await closeSheet();
  }
  await goTab('today');
  for (const act of ['edit-habit', 'add-habit']) {
    const loc = page.locator(`[data-act="${act}"]`);
    if (!(await loc.count())) { console.log(`SKIP sheet ${act} (tombol tidak ada)`); continue; }
    await loc.first().click(); await page.waitForTimeout(400);
    await checkView('sheet ' + act, '#sheet');
    await closeSheet();
  }

  // Overflow horizontal di lebar kecil.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.waitForTimeout(400);
  const ov = await page.evaluate(() => ({ cw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth }));
  if (ov.sw > ov.cw) { failures++; console.log(`FAIL overflow 320px: scrollWidth ${ov.sw} > clientWidth ${ov.cw}`); }
  else console.log('PASS overflow 320px');
} catch (e) {
  console.error('ERROR', e.message);
  failures++;
} finally {
  await browser.close();
}

console.log(failures ? `\nSELESAI dengan ${failures} tampilan bermasalah` : '\nSELESAI semua tampilan lulus audit a11y');
process.exitCode = failures ? 1 : 0;
