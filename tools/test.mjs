/* Dev-only functional smoke test over CDP. Run: node .impeccable/tools/test.mjs */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const BASE = 'http://127.0.0.1:8123/';
const PROFILE = path.join(process.env.TEMP, 'fokus-test-profile');

const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    await wait(150);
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
const js = async expression => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description));
  return r.result.value;
};
const state = () => js(`JSON.parse(localStorage.getItem('fokus.v1')||'{}')`);
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok, extra }); console.log(ok ? 'PASS' : 'FAIL', name, extra); };

await send('Page.navigate', { url: BASE });
await wait(800);
await js(`localStorage.clear(); location.reload()`);
await wait(1400);

check('onboarding terbuka', await js(`!!document.querySelector('#sheet .onboard')`));

await js(`document.querySelector('#onb-name').value='Tes'`);
await js(`document.querySelector('[data-act="onb-next"]').click()`);
await wait(350);
check('step 2 tampil', await js(`!!document.querySelector('#onb-balance')`));

await js(`document.querySelector('#onb-balance').value='1000000'; document.querySelector('#onb-income').value='5000000'; document.querySelector('#onb-savings').value='0'`);
await js(`document.querySelector('[data-act="onb-next"]').click()`);
await wait(350);
check('step 3 tampil', await js(`!!document.querySelector('[data-act="onb-pick"]')`));

await js(`document.querySelector('[data-act="onb-next"]').click()`);
await wait(600);
let s = await state();
check('onboarding selesai & 3 kebiasaan', s.onboarded === true && s.habits.length === 3, `habits=${s.habits.length}`);
check('preset onboarding bawa durasi', s.habits.find(h => h.title === 'Gerak 5 menit')?.mins === 5, `mins=${s.habits.find(h => h.title === 'Gerak 5 menit')?.mins}`);
check('nama & saldo tersimpan', s.name === 'Tes' && s.finance.balance === 1000000, `name=${s.name} bal=${s.finance.balance}`);

check('label tab laporan', (await js(`document.querySelector('[data-tab="stats"]').textContent.trim()`)) === 'Laporan');
check('header tanpa toggle tema', await js(`!document.querySelector('[data-act="theme-cycle"]') && !!document.querySelector('.datestamp')`));
const dows = await js(`[...document.querySelectorAll('.week .dow')].map(e => e.textContent)`);
check('label hari 3 huruf', dows.length === 7 && dows.every(x => x.length === 3), dows.join(','));
check('legenda strip minggu tampil', await js(`document.querySelectorAll('.week-key span').length === 3`));
const headContrast = await js(`(()=>{const el=document.querySelector('.datestamp');if(!el)return 0;const rgb=c=>(c.match(/[0-9.]+/g)||[]).slice(0,3).map(Number);const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};const fg=rgb(getComputedStyle(el).color);const bg=rgb(getComputedStyle(document.body).backgroundColor);const a=lum(fg),b=lum(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()`);
check('kontras teks header >= 4.5', headContrast >= 4.5, Number(headContrast).toFixed(2));
check('baris kebiasaan tanpa tombol sampah', await js(`!document.querySelector('.habit-del') && !!document.querySelector('.habit-edit')`));

// "Satu hal dulu" can be swiped / switched, so a habit's own timer is reachable
const focusNav = await js(`(()=>{const t=document.querySelector('.focus-card h3')?.textContent||'';return {title:t,dots:document.querySelectorAll('.focus-dot').length,steps:document.querySelectorAll('.focus-step').length,count:document.querySelector('.focus-top .mono')?.textContent||''}})()`);
check('satu hal bisa dipilih', focusNav.dots === 3 && focusNav.steps === 2 && /1\/3/.test(focusNav.count), JSON.stringify(focusNav));

await js(`document.querySelectorAll('.focus-dot')[1].click()`);
await wait(350);
const pickedFocus = await js(`(()=>{const b=document.querySelector('.focus-card [data-act="open-timer"]');return {title:document.querySelector('.focus-card h3')?.textContent||'',timer:b?b.dataset.mins:null,count:document.querySelector('.focus-top .mono')?.textContent||''}})()`);
check('pilih kebiasaan kedua lewat titik', pickedFocus.title === 'Gerak 5 menit' && pickedFocus.timer === '5' && /2\/3/.test(pickedFocus.count), JSON.stringify(pickedFocus));
s = await state();
check('pilihan satu hal tersimpan', !!s.focusPick?.id && s.focusPick.id === await js(`document.querySelector('.focus-dot[aria-current="true"]')?.dataset.id`), JSON.stringify(s.focusPick));

await js(`(()=>{const card=document.querySelector('.focus-card');const r=card.getBoundingClientRect();const y=r.top+24;card.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.left+r.width-24,clientY:y,pointerId:7,pointerType:'touch'}));document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.left+24,clientY:y,pointerId:7,pointerType:'touch'}));})()`);
await wait(350);
const swiped = await js(`(()=>{const b=document.querySelector('.focus-card [data-act="open-timer"]');return {title:document.querySelector('.focus-card h3')?.textContent||'',timer:b?b.dataset.mins:null}})()`);
check('geser ke kebiasaan berikutnya', swiped.title === 'Tidur sebelum 23.00' && swiped.timer === null, JSON.stringify(swiped));

const morph = await js(`(()=>{const before=document.querySelector('.focus-card').offsetHeight;document.querySelectorAll('.focus-dot')[1].click();const c=document.querySelector('.focus-card');return {before,locked:parseFloat(c.style.height)||0,trans:c.style.transition||''}})()`);
check('tinggi kartu dianimasikan saat timer muncul', Math.abs(morph.locked - morph.before) < 2 && /height/.test(morph.trans), JSON.stringify(morph));
await wait(420);
const grown = await js(`document.querySelector('.focus-card').offsetHeight`);
check('kartu membesar halus untuk habit bertimer', grown > morph.before, `${morph.before}->${grown}`);

await js(`document.querySelectorAll('.focus-dot')[0].click()`);
await wait(350);
check('balik ke kebiasaan pertama', await js(`document.querySelector('.focus-card h3')?.textContent === 'Minum air' && !document.querySelector('.focus-card [data-act="open-timer"]')`));

await js(`(()=>{const card=document.querySelector('.focus-card');const r=card.getBoundingClientRect();const y=r.top+30;window.__sx=r.left+140;window.__sy=y;card.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:window.__sx,clientY:y,pointerId:8,pointerType:'touch'}));document.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:window.__sx-14,clientY:y,pointerId:8,pointerType:'touch',cancelable:true}));})()`);
await wait(80);
const dragFollow = await js(`({t:document.querySelector('.focus-card').style.transform,drag:document.querySelector('.focus-card').classList.contains('dragging')})`);
check('kartu mengikuti geseran jari', /translateX/.test(dragFollow.t) && dragFollow.drag, JSON.stringify(dragFollow));
await js(`document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:window.__sx-14,clientY:window.__sy,pointerId:8,pointerType:'touch'}))`);
await wait(80);
check('geseran pendek balik ke tengah', await js(`!document.querySelector('.focus-card').style.transform && !document.querySelector('.focus-card').classList.contains('dragging')`));

await js(`document.querySelector('[data-tab="money"]').click()`);
await wait(300);
check('uang aman tampil', /Rp\s?[\d.]+/.test(await js(`document.querySelector('.receipt-total').textContent`)));
const chipBtn = await js(`(()=>{const b=document.querySelector('.head-actions .text-btn');if(!b)return null;const s=getComputedStyle(b);return {bw:s.borderTopWidth,br:s.borderTopLeftRadius,bg:s.backgroundColor}})()`);
check('Riwayat & Atur uang tampil seperti tombol', !!chipBtn && chipBtn.bw === '1px' && chipBtn.br !== '0px' && chipBtn.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(chipBtn));

await js(`document.querySelector('[data-act="safe-info"]').click()`);
await wait(350);
const safeSheet = await js(`({ title: document.querySelector('#sheet-title')?.textContent || '', text: document.querySelector('#sheet')?.innerText || '' })`);
check('rincian uang aman kebuka', /Cara hitung uang aman/.test(safeSheet.title) && /Saldo sekarang/.test(safeSheet.text) && /÷/.test(safeSheet.text), safeSheet.title);
check('rincian sebut pemasukan sebagai info', /Pemasukan bulan ini|Belum ada pemasukan/.test(safeSheet.text) && /bukan tambahan|sisa bulan lalu/.test(safeSheet.text));
await js(`document.querySelector('#sheet .sheet-close')?.click()`);
await wait(250);

const strip = await js(`(()=>{const m=document.querySelector('.meter.days');return m?{past:m.querySelectorAll('i.past').length,today:m.querySelectorAll('i.today').length,left:m.querySelectorAll('i.left').length,total:m.querySelectorAll('i').length,label:m.getAttribute('aria-label')||''}:null})()`);
const dim = await js(`(()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth()+1,0).getDate()})()`);
const dayNum = await js(`new Date().getDate()`);
check('strip hari punya lewat/hari ini/sisa', !!strip && strip.today === 1 && strip.past === dayNum - 1 && strip.left === dim - dayNum && strip.total === dim, JSON.stringify(strip));
check('strip hari punya label tanggal', /tanggal/.test(strip?.label || ''), strip?.label);

const quick = await js(`[...document.querySelectorAll('[data-act="quick-cat"]')].map(b => b.dataset.cat)`);
check('kategori cepat tampil', quick.length === 4, quick.join(','));
await js(`document.querySelector('[data-act="quick-cat"][data-cat="Transport"]').click()`);
await wait(300);
check('kategori cepat memilih kategori', await js(`document.querySelector('input[name="cat"]').value === 'Transport' && /Catat pengeluaran/.test(document.querySelector('#sheet-title')?.textContent || '')`));
await js(`document.querySelector('.sheet-close')?.click()`);
await wait(250);

await js(`document.querySelector('[data-act="add-expense"]').click()`);
await wait(300);
await js(`document.querySelector('#exp-amount').value='25000'`);
await js(`document.querySelector('form[data-form="expense"]').requestSubmit()`);
await wait(500);
s = await state();
check('pengeluaran tersimpan + saldo turun', s.finance.tx.length === 1 && s.finance.balance === 975000, `tx=${s.finance.tx.length} bal=${s.finance.balance}`);

await js(`document.querySelector('[data-tab="today"]').click()`);
await wait(250);
await js(`document.querySelector('[data-act="add-habit"]').click()`);
await wait(300);
const defaultMins = await js(`document.querySelector('input[name="mins"]').value`);
check('habit baru default tanpa timer', defaultMins === '0' && await js(`!!document.querySelector('[data-act="habit-mins"][data-mins="0"][aria-pressed="true"]')`), `mins=${defaultMins}`);
await js(`[...document.querySelectorAll('[data-act="habit-preset"]')].find(b => b.textContent.includes('Minum air')).click()`);
await wait(150);
check('preset non-waktu tanpa menit', await js(`document.querySelector('input[name="mins"]').value === '0'`), await js(`document.querySelector('input[name="mins"]').value`));
await js(`[...document.querySelectorAll('[data-act="habit-preset"]')].find(b => b.textContent.includes('Rapikan kamar')).click()`);
await wait(200);
const presetMins = await js(`document.querySelector('input[name="mins"]').value`);
check('preset bawa durasi 5 menit', presetMins === '5', `mins=${presetMins}`);
await js(`(()=>{const i=document.querySelector('#habit-name'); i.value='Jalan 10 menit'; i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await wait(200);
const typedMins = await js(`document.querySelector('input[name="mins"]').value`);
check('durasi ikut angka di nama', typedMins === '10', `mins=${typedMins}`);
await js(`document.querySelector('form[data-form="habit"]').requestSubmit()`);
await wait(400);
s = await state();
check('tambah kebiasaan', s.habits.length === 4, `habits=${s.habits.length}`);
check('kebiasaan baru simpan durasi', s.habits[3].mins === 10, `mins=${s.habits[3].mins}`);
const lastMeta = await js(`[...document.querySelectorAll('.habit-meta')].at(-1)?.textContent || ''`);
check('meta kebiasaan informatif', /0\/7 hari terakhir/.test(lastMeta) && /10 menit/.test(lastMeta), lastMeta);

await js(`Object.defineProperty(navigator, 'vibrate', { value: p => { window.__haptic = p; }, configurable: true })`);
await js(`document.querySelector('[data-act="toggle-habit"]').click()`);
await wait(120);
check('haptic + animasi saat selesai', await js(`!!window.__haptic && !!document.querySelector('.habit.just-done, .done-card.fresh')`), await js(`String(window.__haptic)`));
await wait(320);
s = await state();
const tk = await js(`(()=>{const d=new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())})()`);
check('centang kebiasaan', !!s.habits[0].log[tk], JSON.stringify(s.habits[0].log));

for (const hid of s.habits.slice(1, 3).map(h => h.id)) {
  await js(`document.querySelector('.habit[data-id="${hid}"]').click()`);
  await wait(300);
}
const focusTimer = await js(`(()=>{const b=document.querySelector('.focus-card [data-act="open-timer"]');return b?{mins:b.dataset.mins,text:b.textContent.trim()}:null})()`);
check('fokus pakai durasi 10 menit', focusTimer?.mins === '10' && focusTimer.text.includes('10 menit') && /Coba/.test(focusTimer.text), JSON.stringify(focusTimer));
await js(`document.querySelector('.focus-card [data-act="open-timer"]').click()`);
await wait(350);
const timer = await js(`({out:document.querySelector('#timer-out')?.textContent, head:document.querySelector('#sheet-title')?.textContent})`);
check('timer mulai dari 10 menit', /^(10:00|9:59)$/.test(timer.out || '') && timer.head.includes('10 menit aja'), JSON.stringify(timer));
await js(`document.querySelector('.sheet-close')?.click()`);
await wait(250);

await js(`location.reload()`);
await wait(1200);
s = await state();
check('data bertahan setelah reload', s.habits.length === 4 && s.finance.balance === 975000, `habits=${s.habits.length}`);

// a missed yesterday gets a gentle recovery line, not a red warning
await js(`(()=>{const s=JSON.parse(localStorage.getItem('fokus.v1'));
  const d=new Date();d.setDate(d.getDate()-2);const p=n=>String(n).padStart(2,'0');
  const k=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
  s.habits[0].log={[k]:true};
  localStorage.setItem('fokus.v1',JSON.stringify(s));location.reload()})()`);
await wait(1300);
const recoverCopy = await js(`document.querySelector('.focus-card p.recover')?.textContent || ''`);
check('pesan pemulihan setelah streak putus', /Kemarin terlewat/.test(recoverCopy) && /mulai lagi/i.test(recoverCopy), recoverCopy);
await js(`Object.defineProperty(navigator, 'vibrate', { value: p => { window.__haptic = p; }, configurable: true })`);
await js(`document.querySelector('.focus-card [data-act="toggle-habit"]').click()`);
await wait(350);
check('toast balik lagi setelah jeda', /Balik lagi/.test(await js(`document.querySelector('#toast')?.textContent || ''`)), await js(`document.querySelector('#toast')?.textContent || ''`));

// streak + safe-to-spend math sanity
const safe = await js(`(()=>{const s=JSON.parse(localStorage.getItem('fokus.v1'));const d=new Date();const dim=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();const left=dim-d.getDate()+1;return Math.max(0,(s.finance.balance-0-Math.max(0,s.finance.savingsTarget))/left)})()`);
check('safe-to-spend masuk akal', safe > 0 && safe < 975000, `safe=${Math.round(safe)}`);

// bill flow
await js(`document.querySelector('[data-tab="money"]').click()`);
await wait(250);
await js(`document.querySelector('[data-act="add-bill"]').click()`);
await wait(300);
await js(`document.querySelector('#b-label').value='Listrik'; document.querySelector('#b-amount').value='100000'; document.querySelector('#b-due').value='20'`);
await js(`document.querySelector('form[data-form="bill"]').requestSubmit()`);
await wait(450);
s = await state();
check('tambah tagihan', s.finance.bills.length === 1, `bills=${s.finance.bills.length}`);

await js(`document.querySelector('[data-act="pay-bill"]').click()`);
await wait(350);
check('konfirmasi bayar tampil', await js(`!!document.querySelector('#confirm-yes')`));
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('bayar tagihan: saldo turun & tercatat', s.finance.balance === 875000 && s.finance.tx.some(t => t.cat === 'Tagihan' && t.amount === 100000), `bal=${s.finance.balance} tx=${s.finance.tx.length}`);
check('tagihan ditandai lunas', s.finance.bills[0].paidMonth === tk.slice(0, 7), String(s.finance.bills[0].paidMonth));

// history sheet + deleting a bill payment unmarks the bill
await js(`document.querySelector('[data-act="open-history"]').click()`);
await wait(400);
check('riwayat catatan tampil', await js(`document.querySelectorAll('#sheet [data-act="open-tx"]').length === 2`));
await js(`[...document.querySelectorAll('#sheet [data-act="open-tx"]')].find(b => b.textContent.includes('Tagihan')).click()`);
await wait(350);
await js(`document.querySelector('[data-act="del-tx"]').click()`);
await wait(300);
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('hapus bayar tagihan membatalkan lunas', s.finance.balance === 975000 && !s.finance.bills[0].paidMonth, `bal=${s.finance.balance} paid=${s.finance.bills[0].paidMonth}`);

await js(`document.querySelector('[data-act="pay-bill"]').click()`);
await wait(350);
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('bayar ulang tagihan', s.finance.balance === 875000 && s.finance.tx.length === 2 && !!s.finance.bills[0].paidMonth, `bal=${s.finance.balance} paid=${s.finance.bills[0].paidMonth}`);

// theme persistence
await js(`document.querySelector('[data-tab="settings"]').click()`);
await wait(250);
await js(`document.querySelector('[data-act="set-theme"][data-theme="dark"]').click()`);
await wait(300);
await js(`location.reload()`);
await wait(1200);
s = await state();
const theme = await js(`document.documentElement.dataset.theme`);
check('tema tersimpan setelah reload', s.theme === 'dark' && theme === 'dark', `${s.theme}/${theme}`);
const themeText = () => js(`[...document.querySelectorAll('.setting-main')].find(el => el.querySelector('b')?.textContent === 'Tema')?.querySelector('span')?.textContent || ''`);
const darkNote = await themeText();
check('deskripsi tema ikut gelap', /Selalu gelap/.test(darkNote), darkNote);
await js(`document.querySelector('[data-act="set-theme"][data-theme="light"]').click()`);
await wait(250);
const lightNote = await themeText();
check('deskripsi tema ikut terang', /Selalu terang/.test(lightNote), lightNote);
await js(`document.querySelector('[data-act="set-theme"][data-theme="auto"]').click()`);
await wait(250);
const autoNote = await themeText();
check('deskripsi tema ikut auto', /Ikut HP/.test(autoNote) && /(gelap|terang)/.test(autoNote), autoNote);
check('pintasan widget ada di Atur', await js(`!!document.querySelector('[data-act="open-widget"]')`));

// edit & delete transaction
await js(`document.querySelector('[data-tab="money"]').click()`);
await wait(300);
await js(`[...document.querySelectorAll('[data-act="open-tx"]')].find(b => b.textContent.includes('Makan')).click()`);
await wait(350);
check('sheet ubah transaksi tampil', await js(`!!document.querySelector('form[data-form="tx"]')`));
await js(`document.querySelector('#tx-amount').value='40000'`);
await js(`document.querySelector('form[data-form="tx"]').requestSubmit()`);
await wait(450);
s = await state();
check('ubah transaksi & saldo menyesuaikan', s.finance.balance === 860000 && s.finance.tx.find(t => t.cat === 'Makan').amount === 40000, `bal=${s.finance.balance}`);

await js(`[...document.querySelectorAll('[data-act="open-tx"]')].find(b => b.textContent.includes('Makan')).click()`);
await wait(350);
await js(`document.querySelector('[data-act="del-tx"]').click()`);
await wait(300);
check('konfirmasi hapus transaksi tampil', await js(`!!document.querySelector('#confirm-yes')`));
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('hapus transaksi & saldo kembali', s.finance.balance === 900000 && !s.finance.tx.some(t => t.cat === 'Makan'), `bal=${s.finance.balance} tx=${s.finance.tx.length}`);

// edit & delete bill
await js(`document.querySelector('[data-act="open-bill"]').click()`);
await wait(350);
await js(`document.querySelector('#b-amount').value='120000'`);
await js(`document.querySelector('form[data-form="bill"]').requestSubmit()`);
await wait(450);
s = await state();
check('ubah tagihan tersimpan', s.finance.bills[0].amount === 120000, `amt=${s.finance.bills[0].amount}`);

await js(`document.querySelector('[data-act="open-bill"]').click()`);
await wait(350);
await js(`document.querySelector('[data-act="del-bill"]').click()`);
await wait(300);
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('hapus tagihan', s.finance.bills.length === 0, `bills=${s.finance.bills.length}`);

// analytics view
await js(`document.querySelector('[data-tab="stats"]').click()`);
await wait(500);
check('tab analitik tampil', await js(`document.querySelectorAll('.stats-card').length >= 4 && !!document.querySelector('.receipt-total')`), await js(`document.querySelectorAll('.stats-card').length + ' kartu'`));
const weekText = await js(`document.querySelector('.week-card')?.innerText || ''`);
check('ringkasan mingguan singkat tampil', /Minggu ini/i.test(weekText) && await js(`document.querySelectorAll('.week-stats div').length === 3`), weekText.replace(/\n/g, ' | '));

// zero spending must not leak the chart scale minimum into the label
await js(`(()=>{const s=JSON.parse(localStorage.getItem('fokus.v1'));s.finance.tx=[];s.finance.balance=500000;s.finance.bills=[];s.finance.savingsTarget=0;localStorage.setItem('fokus.v1',JSON.stringify(s));})()`);
await send('Page.navigate', { url: BASE + '?tab=stats' });
await wait(1200);
const zeroHint = await js(`[...document.querySelectorAll('.stats-card .hint')].map(e => e.textContent).join(' | ')`);
check('hari tertinggi nol tampil –', /hari tertinggi\s+–/.test(zeroHint), zeroHint);

// shortcut URL + tab sync
await send('Page.navigate', { url: BASE + '?tab=stats' });
await wait(1200);
check('shortcut analitik membuka tab', await js(`document.querySelector('[data-tab="stats"]')?.getAttribute('aria-current') === 'page'`));
await js(`document.querySelector('[data-tab="today"]').click()`);
await wait(300);
check('URL ikut tab aktif', await js(`!new URLSearchParams(location.search).get('tab')`));

// widget-style shortcut: one habit + safe money, no tabs
await send('Page.navigate', { url: BASE + '?view=widget' });
await wait(1200);
check('widget tampil tanpa tab', await js(`!!document.querySelector('.widget') && getComputedStyle(document.querySelector('.topbar')).display === 'none' && getComputedStyle(document.querySelector('.tabs')).display === 'none' && /Uang aman hari ini/i.test(document.querySelector('.widget').innerText)`));
const widgetHabit = await js(`document.querySelector('.widget [data-act="toggle-habit"]')?.dataset.id || ''`);
await js(`Object.defineProperty(navigator, 'vibrate', { value: p => { window.__haptic = p; }, configurable: true })`);
await js(`document.querySelector('.widget [data-act="toggle-habit"]').click()`);
await wait(350);
s = await state();
check('widget bisa centang satu hal', !!widgetHabit && !!(s.habits.find(h => h.id === widgetHabit)?.log || {})[tk], `id=${widgetHabit}`);
await js(`document.querySelector('[data-act="widget-open"]').click()`);
await wait(400);
check('buka fokus dari widget', await js(`!new URLSearchParams(location.search).get('view') && getComputedStyle(document.querySelector('.tabs')).display !== 'none' && !!document.querySelector('.focus-card, .done-card')`));

// habit edit/delete lives behind the pencil menu, not a permanent trash icon
await js(`document.querySelector('[data-tab="today"]').click()`);
await wait(300);
await js(`document.querySelector('.habit-edit').click()`);
await wait(350);
check('menu ubah kebiasaan tampil', /Ubah kebiasaan/.test(await js(`document.querySelector('#sheet-title')?.textContent || ''`)) && await js(`!!document.querySelector('form[data-form="habit"] input[name="id"]')`));
await js(`(()=>{const i=document.querySelector('#habit-name');i.value='Minum air 5 menit';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
await wait(200);
await js(`document.querySelector('form[data-form="habit"]').requestSubmit()`);
await wait(450);
s = await state();
check('ubah kebiasaan tersimpan', s.habits[0].title === 'Minum air 5 menit' && s.habits[0].mins === 5, `title=${s.habits[0].title} mins=${s.habits[0].mins}`);
await js(`document.querySelector('.habit-edit').click()`);
await wait(350);
await js(`[...document.querySelectorAll('[data-act="habit-mins"]')].find(b => b.dataset.mins === '0').click()`);
await wait(150);
check('chip tanpa timer bisa dipilih', await js(`!!document.querySelector('[data-act="habit-mins"][data-mins="0"][aria-pressed="true"]')`));
await js(`document.querySelector('form[data-form="habit"]').requestSubmit()`);
await wait(450);
s = await state();
check('kebiasaan tanpa timer tersimpan', s.habits[0].mins === 0, `mins=${s.habits[0].mins}`);
const noTimerMeta = await js(`document.querySelector('.habit-meta')?.textContent || ''`);
check('meta tanpa menit untuk habit non-waktu', !/menit/.test(noTimerMeta), noTimerMeta);
await js(`document.querySelector('.habit-edit').click()`);
await wait(350);
await js(`document.querySelector('[data-act="del-habit"]').click()`);
await wait(300);
check('hapus kebiasaan minta konfirmasi', await js(`!!document.querySelector('#confirm-yes')`));
await js(`document.querySelector('#confirm-yes').click()`);
await wait(450);
s = await state();
check('hapus kebiasaan dari menu ubah', s.habits.length === 3, `habits=${s.habits.length}`);

// reset is two-step and data survives the first confirmation
await js(`document.querySelector('[data-tab="settings"]').click()`);
await wait(300);
await js(`document.querySelector('[data-act="reset"]').click()`);
await wait(300);
check('reset konfirmasi langkah 1', /Mulai dari nol/.test(await js(`document.querySelector('#sheet-title')?.textContent || ''`)));
await js(`document.querySelector('#confirm-yes').click()`);
await wait(350);
const stillThere = await state();
check('reset konfirmasi langkah 2', /Hapus semuanya/.test(await js(`document.querySelector('#sheet-title')?.textContent || ''`)) && stillThere.finance.balance === 500000, `bal=${stillThere.finance.balance}`);
await js(`document.querySelector('#confirm-yes').click()`);
await wait(500);
s = await state();
check('reset selesai & onboarding lagi', s.onboarded === false && s.habits.length === 0 && s.finance.balance === 0 && await js(`!!document.querySelector('#sheet .onboard')`), `onboarded=${s.onboarded} habits=${s.habits.length}`);

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} tes lulus`);
ws.close(); chrome.kill();
process.exit(failed.length ? 1 : 0);
