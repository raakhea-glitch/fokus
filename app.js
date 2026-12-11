/* Fokus — offline habit stamp card + money ledger.
   No dependencies. State in localStorage. */

(() => {
  'use strict';

  const LS_KEY = 'fokus.v1';
  const VERSION = '1.0.0';
  const $ = (s, r = document) => r.querySelector(s);

  const ICONS = ['drop', 'bolt', 'moon', 'book', 'pill', 'sparkle'];
  const PRESETS = [
    { title: 'Minum air', icon: 'drop' },
    { title: 'Gerak 5 menit', icon: 'bolt' },
    { title: 'Tidur sebelum 23.00', icon: 'moon' },
    { title: 'Baca 5 menit', icon: 'book' },
    { title: 'Minum obat', icon: 'pill' },
    { title: 'Rapikan 5 menit', icon: 'sparkle' }
  ];
  const CATS = ['Makan', 'Transport', 'Jajan', 'Belanja', 'Tagihan', 'Lain'];

  const pad2 = n => String(n).padStart(2, '0');
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  const timeKey = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const daysInMonth = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : String(Date.now()).slice(-6) + Math.random().toString(16).slice(2, 5));
  const digits = v => String(v || '').replace(/\D/g, '');

  const DOW = ['M', 'S', 'S', 'R', 'K', 'J', 'S'];
  const numFmt = new Intl.NumberFormat('id-ID');
  const money = n => 'Rp ' + numFmt.format(Math.round(Number(n) || 0));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- state ---------------- */

  function defaults() {
    return {
      v: 1,
      onboarded: false,
      name: '',
      theme: 'auto',
      habits: [],
      finance: { balance: 0, income: 0, savingsTarget: 0, bills: [], tx: [] },
      reminder: { on: false, time: '20:00', last: null }
    };
  }

  function normalize(s) {
    const d = defaults();
    const out = Object.assign({}, d, s || {});
    out.finance = Object.assign({}, d.finance, (s && s.finance) || {});
    out.habits = Array.isArray(out.habits) ? out.habits : [];
    out.finance.bills = Array.isArray(out.finance.bills) ? out.finance.bills : [];
    out.finance.tx = Array.isArray(out.finance.tx) ? out.finance.tx : [];
    out.reminder = Object.assign({}, d.reminder, (s && s.reminder) || {});
    out.theme = ['auto', 'light', 'dark'].includes(out.theme) ? out.theme : 'auto';
    return out;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { console.warn('state read failed', e); }
    return defaults();
  }

  let state = loadState();
  let tab = 'today';
  let justDone = null;
  let sheetLocked = false;
  let sheetCleanup = [];
  let activeTimer = null;
  let deferredPrompt = null;
  const onb = { step: 1, name: '', balance: '', income: '', savings: '', picks: new Set() };

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { console.warn('state write failed', e); toast('Penyimpanan penuh — coba ekspor lalu hapus data lama.'); }
  }

  /* ---------------- helpers ---------------- */

  function streak(h) {
    let n = 0, gaps = 0, missed = false;
    let d = h.log && h.log[dateKey()] ? new Date() : addDays(new Date(), -1);
    for (let i = 0; i < 400; i++) {
      const k = dateKey(d);
      if (h.log && h.log[k]) { n++; missed = false; }
      else {
        if (missed) break;
        missed = true;
        if (n > 0) gaps++;
      }
      d = addDays(d, -1);
    }
    return { n, gaps };
  }

  function moneyStats() {
    const f = state.finance;
    const now = new Date();
    const mk = monthKey(now), tk = dateKey(now);
    const left = daysInMonth(now) - now.getDate() + 1;
    const billsOpen = f.bills.filter(b => b.paidMonth !== mk);
    const billsDue = billsOpen.reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const saved = f.tx.filter(t => t.type === 'out' && t.cat === 'Tabungan' && String(t.date).startsWith(mk)).reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const savedOwed = Math.max(0, (Number(f.savingsTarget) || 0) - saved);
    const safe = Math.max(0, ((Number(f.balance) || 0) - billsDue - savedOwed) / left);
    const spentToday = f.tx.filter(t => t.date === tk && t.type === 'out' && t.cat !== 'Tabungan').reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const inMonth = f.tx.filter(t => String(t.date).startsWith(mk) && t.type === 'in').reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const outMonth = f.tx.filter(t => String(t.date).startsWith(mk) && t.type === 'out').reduce((a, t) => a + (Number(t.amount) || 0), 0);
    return { safe, left, billsDue, savedOwed, spentToday, leftToday: safe - spentToday, inMonth, outMonth, mk, tk, billsOpen, saved };
  }

  function effectiveDark() {
    if (state.theme === 'dark') return true;
    if (state.theme === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    const meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (meta) meta.content = effectiveDark() ? '#14150f' : '#e9ebe2';
  }

  function vibrate(ms = 14) { if (navigator.vibrate) navigator.vibrate(ms); }

  /* ---------------- topbar ---------------- */

  function renderTopbar() {
    const now = new Date();
    const label = now.toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'short' });
    const dark = effectiveDark();
    $('#topbar').innerHTML = `
      <h1 class="wordmark">Fokus<span>.</span></h1>
      <div class="topbar-meta">
        <div class="datestamp">${esc(label)}<br>${esc(state.name ? 'Hai, ' + state.name : 'Satu hal dulu')}</div>
        <button class="icon-btn" data-act="theme-cycle" aria-label="${dark ? 'Pakai tema terang' : 'Pakai tema gelap'}">
          <svg class="ico"><use href="#i-${dark ? 'sun' : 'moon'}"></use></svg>
        </button>
      </div>`;
  }

  /* ---------------- today ---------------- */

  function weekStrip() {
    const now = new Date();
    const today = dateKey(now);
    let out = `<div class="week" role="list" aria-label="Tujuh hari terakhir">`;
    for (let i = 6; i >= 0; i--) {
      const d = addDays(now, -i);
      const k = dateKey(d);
      const hs = state.habits.filter(h => (h.createdAt || '0000-00-00') <= k);
      const dn = hs.filter(h => h.log && h.log[k]).length;
      const st = hs.length === 0 ? 'none' : dn === hs.length ? 'done' : dn > 0 ? 'part' : 'none';
      out += `<div class="week-day" role="listitem" data-state="${st}" data-today="${k === today ? 1 : 0}" title="${dn}/${hs.length} selesai">
        <span class="dow">${DOW[d.getDay()]}</span>
        <span class="dot">${d.getDate()}</span>
      </div>`;
    }
    return out + `</div>`;
  }

  function habitRow(h) {
    const tk = dateKey();
    const on = !!(h.log && h.log[tk]);
    const s = streak(h);
    const meta = s.n ? `${s.n} hari berturut` : 'Mulai hari ini';
    return `<li class="habit-li">
      <button class="habit" data-act="toggle-habit" data-id="${h.id}" aria-pressed="${on}">
        <span class="stamp"><svg class="ico"><use href="#i-${esc(h.icon || 'sparkle')}"></use></svg></span>
        <span class="habit-main">
          <span class="habit-name">${esc(h.title)}</span>
          <span class="habit-meta">${meta}</span>
        </span>
      </button>
      <button class="habit-del" data-act="del-habit" data-id="${h.id}" aria-label="Hapus ${esc(h.title)}">
        <svg class="ico sm"><use href="#i-trash"></use></svg>
      </button>
    </li>`;
  }

  function focusCard(h) {
    const s = streak(h);
    return `<section class="focus-card">
      <div class="focus-top">
        <p class="eyebrow" style="margin:0">Satu hal dulu</p>
        <span class="mono small muted">${s.n ? s.n + ' hari' : 'awal'}</span>
      </div>
      <h3>${esc(h.title)}</h3>
      <p>Cuma ini. Sisanya nanti, kalau sempat.</p>
      <div class="focus-actions">
        <button class="btn primary" data-act="toggle-habit" data-id="${h.id}">
          <svg class="ico sm"><use href="#i-check"></use></svg>Tandai selesai
        </button>
        <button class="btn ghost" data-act="open-timer" data-title="${esc(h.title)}">
          <svg class="ico sm"><use href="#i-timer"></use></svg>2 menit
        </button>
      </div>
    </section>`;
  }

  function renderToday() {
    const now = new Date();
    const tk = dateKey(now);
    const habits = state.habits;
    const total = habits.length;
    const done = habits.filter(h => h.log && h.log[tk]).length;
    const focus = habits.find(h => !(h.log && h.log[tk]));
    const yk = dateKey(addDays(now, -1));
    const existed = habits.filter(h => (h.createdAt || '') <= yk);
    const missed = existed.length > 0 && existed.every(h => !(h.log && h.log[yk]));

    return `
      ${weekStrip()}
      ${total === 0
        ? `<div class="note" style="margin-bottom:20px">
             <strong>Belum ada kebiasaan.</strong>
             Mulai satu yang paling gampang. Dua menit juga boleh.
             <div style="margin-top:14px"><button class="btn sm primary" data-act="add-habit">
               <svg class="ico sm"><use href="#i-plus"></use></svg>Bikin satu
             </button></div>
           </div>`
        : focus ? focusCard(focus)
        : `<section class="done-card">
             <div class="big-check"><svg class="ico"><use href="#i-check"></use></svg></div>
             <h2 class="block-title" style="margin:0 0 4px">Hari ini beres.</h2>
             <p class="small muted" style="margin:0">${done} dari ${total} selesai. Tutup app-nya, hidup sedikit di luar layar.</p>
           </section>`}
      ${missed ? `<div class="note" style="margin-bottom:20px">
        <strong>Kemarin bolong.</strong> Nggak apa-apa. Hari ini mulai lagi — satu centang cukup.
      </div>` : ''}
      <section>
        <div class="section-head">
          <h2 class="block-title">Kebiasaan</h2>
          <button class="text-btn" data-act="add-habit"><svg class="ico sm"><use href="#i-plus"></use></svg>Tambah</button>
        </div>
        ${total
          ? `<ul class="list">${habits.map(habitRow).join('')}</ul>`
          : `<p class="small muted">Daftar masih kosong. Nggak masalah — satu saja dulu.</p>`}
        ${total ? `<p class="hint">${done}/${total} selesai hari ini. Nggak harus semua.</p>` : ''}
      </section>`;
  }

  /* ---------------- money ---------------- */

  function renderMoney() {
    const m = moneyStats();
    const f = state.finance;
    const pct = m.safe > 0 ? Math.min(1, m.spentToday / m.safe) : (m.spentToday > 0 ? 1 : 0);
    const over = m.spentToday > m.safe;
    const segs = 20;
    const on = Math.round(pct * segs);
    let meter = '';
    for (let i = 0; i < segs; i++) meter += `<i class="${over ? 'over' : i < on ? 'on' : ''}"></i>`;

    const txToday = f.tx.filter(t => t.date === dateKey()).slice(0, 12);
    const emptyMoney = !state.finance.balance && !state.finance.income;

    return `
      <section class="receipt" aria-label="Ringkasan uang hari ini">
        <div class="receipt-head"><span>Struk hari ini</span><span>${esc(shortDate(new Date()))}</span></div>
        <p class="receipt-label">Uang aman hari ini</p>
        <p class="receipt-total"><span class="cur">Rp</span>${numFmt.format(Math.round(m.safe))}</p>
        <p class="receipt-sub">buat ${m.left} hari lagi · tagihan &amp; tabungan sudah disisihkan</p>
        <div class="dashed"></div>
        <div class="meter" role="img" aria-label="Terpakai ${Math.round(pct * 100)} persen dari jatah hari ini">${meter}</div>
        <div class="receipt-line ${over ? 'warn' : ''}">
          <span class="k">${over ? 'Lewat jatah' : 'Sisa jatah hari ini'}</span>
          <span class="v">${over ? '-' + money(Math.abs(m.leftToday)) : money(Math.max(0, m.leftToday))}</span>
        </div>
        <div class="receipt-line"><span class="k">Sudah keluar hari ini</span><span class="v">${money(m.spentToday)}</span></div>
        <div class="dashed"></div>
        <div class="receipt-line"><span class="k">Masuk bulan ini</span><span class="v">${money(m.inMonth)}</span></div>
        <div class="receipt-line"><span class="k">Keluar bulan ini</span><span class="v">${money(m.outMonth)}</span></div>
        ${m.billsDue > 0 ? `<div class="receipt-line"><span class="k">Tagihan belum dibayar</span><span class="v">${money(m.billsDue)}</span></div>` : ''}
        ${m.savedOwed > 0 ? `<div class="receipt-line"><span class="k">Tabungan belum disisihkan</span><span class="v">${money(m.savedOwed)}</span></div>` : ''}
      </section>

      ${emptyMoney ? `<div class="note" style="margin-bottom:16px">
        <strong>Angkanya masih nol.</strong> Isi saldo dan pemasukan biar angka "aman" ini masuk akal.
        <div style="margin-top:14px"><button class="btn sm primary" data-act="money-setup">Atur uang</button></div>
      </div>` : ''}

      <div class="btn-row" style="margin-bottom:10px">
        <button class="btn primary" data-act="add-expense"><svg class="ico sm"><use href="#i-plus"></use></svg>Catat keluar</button>
        <button class="btn ghost" data-act="add-income">Uang masuk</button>
      </div>
      <p class="hint" style="margin:0 0 6px">Dua tap. Nggak perlu rapi.</p>

      <section class="section">
        <div class="section-head">
          <h2 class="block-title">Hari ini</h2>
          <button class="text-btn" data-act="money-setup">Atur uang</button>
        </div>
        ${txToday.length
          ? `<ul class="day-list">${txToday.map(t => `
              <li>
                <span class="tx-time">${esc(t.time || '--:--')}</span>
                <span class="tx-cat"><b>${esc(t.cat)}</b>${t.note ? `<span>${esc(t.note)}</span>` : ''}</span>
                <span class="tx-amt ${t.type === 'in' ? 'in' : 'out'}">${t.type === 'in' ? '+' : '-'}${money(t.amount)}</span>
              </li>`).join('')}</ul>`
          : `<p class="small muted">Belum ada catatan hari ini. Kalau ada yang keluar, catat sekarang — 5 detik.</p>`}
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="block-title">Tagihan</h2>
          <button class="text-btn" data-act="add-bill"><svg class="ico sm"><use href="#i-plus"></use></svg>Tambah</button>
        </div>
        ${f.bills.length
          ? f.bills.map(billRow).join('')
          : `<p class="small muted">Listrik, air, langganan. Catat biar nggak kaget di akhir bulan.</p>`}
      </section>
    `;
  }

  function shortDate(d) {
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }

  function billRow(b) {
    const paid = b.paidMonth === monthKey();
    const soon = !paid && ((Number(b.dueDay) || 1) - new Date().getDate()) <= 3;
    return `<div class="bill ${paid ? 'paid' : ''}">
      <div class="bill-main">
        <b>${esc(b.label)}${paid ? '' : `<span class="due ${soon ? 'soon' : ''}">tgl ${Number(b.dueDay) || 1}</span>`}</b>
        <span>${paid ? 'Sudah dibayar bulan ini' : 'Belum dibayar'}</span>
      </div>
      <div class="bill-amt">${money(b.amount)}</div>
      ${paid
        ? `<button class="icon-btn" data-act="unpay-bill" data-id="${b.id}" aria-label="Batalkan pembayaran ${esc(b.label)}"><svg class="ico sm"><use href="#i-chevron-left"></use></svg></button>`
        : `<button class="btn sm" data-act="pay-bill" data-id="${b.id}">Bayar</button>`}
    </div>`;
  }

  /* ---------------- settings ---------------- */

  function renderSettings() {
    const r = state.reminder;
    return `
      <p class="eyebrow">Profil</p>
      <div class="field">
        <label for="set-name">Nama panggilan</label>
        <input id="set-name" class="input" value="${esc(state.name)}" placeholder="Buat sapaan di atas" autocomplete="off">
        <p class="hint">Cuma disimpan di HP ini.</p>
      </div>

      <section class="section">
        <p class="eyebrow">Pengingat</p>
        <div class="setting">
          <div class="setting-main"><b>Pengingat harian</b><span>Muncul saat app dibuka, bukan alarm latar.</span></div>
          <button class="switch" role="switch" aria-checked="${!!r.on}" data-act="toggle-reminder" aria-label="Pengingat harian"></button>
        </div>
        ${r.on ? `<div class="field" style="margin-top:14px">
          <label for="set-time">Jam pengingat</label>
          <input id="set-time" type="time" class="input mono" value="${esc(r.time || '20:00')}">
        </div>` : ''}
      </section>

      <section class="section">
        <p class="eyebrow">Tampilan</p>
        <div class="setting">
          <div class="setting-main"><b>Tema</b><span>Auto ikut HP.</span></div>
          <div class="seg" role="group" aria-label="Tema">
            ${['auto', 'light', 'dark'].map(t => `<button data-act="set-theme" data-theme="${t}" aria-pressed="${state.theme === t}">${t === 'auto' ? 'Auto' : t === 'light' ? 'Terang' : 'Gelap'}</button>`).join('')}
          </div>
        </div>
      </section>

      <section class="section">
        <p class="eyebrow">Data</p>
        <p class="small muted" style="margin:0 0 12px">Semua ada di HP ini. Ekspor sesekali biar aman.</p>
        <div class="btn-row">
          <button class="btn ghost" data-act="export"><svg class="ico sm"><use href="#i-download"></use></svg>Ekspor</button>
          <button class="btn ghost" data-act="import"><svg class="ico sm"><use href="#i-upload"></use></svg>Impor</button>
        </div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn danger" data-act="reset"><svg class="ico sm"><use href="#i-trash"></use></svg>Mulai dari nol</button>
        </div>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </section>

      <section class="section">
        <p class="eyebrow">App</p>
        <div class="setting">
          <div class="setting-main"><b>Install ke HP</b><span>${deferredPrompt ? 'Siap dipasang sekarang.' : 'Chrome Android → menu ⋮ → Install app.'}</span></div>
          ${deferredPrompt ? `<button class="btn sm" data-act="install">Install</button>` : ''}
        </div>
        <div class="setting">
          <div class="setting-main"><b>Fokus v${VERSION}</b><span>Offline. Tanpa akun. Tanpa iklan.</span></div>
        </div>
        <p class="hint" style="margin-top:12px">Kalau kamu lewat jatah hari ini, besok reset. Nggak usah balas dendam.</p>
      </section>`;
  }

  /* ---------------- render ---------------- */

  function render() {
    applyTheme();
    renderTopbar();
    const view = $('#view');
    const scroll = view.scrollTop;
    view.innerHTML = tab === 'today' ? renderToday() : tab === 'money' ? renderMoney() : renderSettings();
    document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
    view.scrollTop = scroll;
    if (justDone) {
      const btn = view.querySelector(`[data-act="toggle-habit"][data-id="${justDone}"]`);
      if (btn) {
        btn.classList.add('just-done');
        setTimeout(() => { btn.classList.remove('just-done'); justDone = null; }, 520);
      } else { justDone = null; }
    }
  }

  /* ---------------- sheet ---------------- */

  const sheetWrap = $('#sheet-wrap');
  const sheetEl = $('#sheet');

  let lastFocus = null;

  function openSheet(html, opts = {}) {
    sheetLocked = !!opts.locked;
    lastFocus = document.activeElement;
    sheetEl.innerHTML = html;
    sheetWrap.hidden = false;
    document.body.style.overflow = 'hidden';
    if (sheetEl.querySelector('#sheet-title')) sheetEl.removeAttribute('aria-label');
    else sheetEl.setAttribute('aria-label', 'Fokus');
    const focusTarget = sheetEl.querySelector('[autofocus]') || sheetEl.querySelector('input,select,textarea,button');
    if (focusTarget) setTimeout(() => focusTarget.focus({ preventScroll: true }), 40);
  }

  function closeSheet() {
    sheetCleanup.forEach(fn => { try { fn(); } catch (e) { /* noop */ } });
    sheetCleanup = [];
    sheetWrap.hidden = true;
    sheetEl.innerHTML = '';
    document.body.style.overflow = '';
    sheetLocked = false;
    if (activeTimer) { clearInterval(activeTimer.int); activeTimer = null; }
    if (lastFocus && document.contains(lastFocus)) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
    lastFocus = null;
  }

  function sheetHead(title, sub) {
    return `<div class="sheet-head">
      <div><h2 id="sheet-title">${esc(title)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div>
      ${sheetLocked ? '' : `<button class="sheet-close" data-close aria-label="Tutup"><svg class="ico sm"><use href="#i-x"></use></svg></button>`}
    </div>`;
  }

  function confirmSheet(title, body, yesLabel, onYes) {
    openSheet(`${sheetHead(title)}<p class="small muted" style="margin:0 0 18px">${esc(body)}</p>
      <div class="btn-row">
        <button class="btn ghost" data-close>Batal</button>
        <button class="btn primary" id="confirm-yes">${esc(yesLabel)}</button>
      </div>`);
    $('#confirm-yes').addEventListener('click', () => { closeSheet(); onYes(); }, { once: true });
  }

  /* ---------------- sheets: habits ---------------- */

  function openHabitSheet() {
    const icons = ICONS.map(i => `<button type="button" class="chip" data-act="pick-icon" data-icon="${i}" aria-pressed="${i === 'sparkle'}" aria-label="${i}"><svg class="ico"><use href="#i-${i}"></use></svg></button>`).join('');
    const presets = PRESETS.map(p => `<button type="button" class="chip" data-act="habit-preset" data-title="${esc(p.title)}" data-icon="${p.icon}">${esc(p.title)}</button>`).join('');
    openSheet(`
      ${sheetHead('Kebiasaan baru', 'Kecil aja. Yang bisa kamu ulang.')}
      <form data-form="habit">
        <div class="field">
          <label for="habit-name">Namanya</label>
          <input id="habit-name" name="title" class="input" placeholder="Minum air" maxlength="44" autocomplete="off" autofocus required>
        </div>
        <p class="label">Ikon</p>
        <input type="hidden" name="icon" value="sparkle">
        <div class="chips" style="margin-bottom:14px">${icons}</div>
        <p class="label">Atau pilih cepat</p>
        <div class="chips" style="margin-bottom:18px">${presets}</div>
        <button class="btn primary block" type="submit"><svg class="ico sm"><use href="#i-plus"></use></svg>Simpan</button>
      </form>`);
  }

  /* ---------------- sheets: money ---------------- */

  function openExpenseSheet() {
    openSheet(`
      ${sheetHead('Catat pengeluaran', 'Angka dulu, detail belakangan.')}
      <form data-form="expense">
        <div class="amount-field">
          <span class="cur">Rp</span>
          <input id="exp-amount" name="amount" inputmode="numeric" placeholder="0" autocomplete="off" autofocus required>
        </div>
        <input type="hidden" name="cat" value="Makan">
        <p class="label">Buat apa</p>
        <div class="chips" style="margin-bottom:14px">
          ${CATS.map(c => `<button type="button" class="chip" data-act="pick-cat" data-cat="${c}" aria-pressed="${c === 'Makan'}">${c}</button>`).join('')}
        </div>
        <div class="chips" style="margin-bottom:14px">
          ${[10000, 20000, 50000].map(v => `<button type="button" class="chip mono" data-act="quick-amt" data-amt="${v}">+${numFmt.format(v)}</button>`).join('')}
        </div>
        <div class="field">
          <label for="exp-note">Catatan (opsional)</label>
          <input id="exp-note" name="note" class="input" placeholder="Nasi padang" maxlength="60" autocomplete="off">
        </div>
        <button class="btn primary block" type="submit">Simpan</button>
      </form>`);
  }

  function openIncomeSheet() {
    openSheet(`
      ${sheetHead('Uang masuk', 'Gaji, transfer, jualan.')}
      <form data-form="income">
        <div class="amount-field">
          <span class="cur">Rp</span>
          <input id="inc-amount" name="amount" inputmode="numeric" placeholder="0" autocomplete="off" autofocus required>
        </div>
        <div class="field">
          <label for="inc-note">Dari mana (opsional)</label>
          <input id="inc-note" name="note" class="input" placeholder="Gaji bulan ini" maxlength="60" autocomplete="off">
        </div>
        <button class="btn primary block" type="submit">Tambah ke saldo</button>
      </form>`);
  }

  function openMoneySetup() {
    const f = state.finance;
    openSheet(`
      ${sheetHead('Atur uang', 'Angka kasar juga cukup.')}
      <form data-form="money">
        <div class="field"><label for="m-balance">Saldo saat ini</label>
          <input id="m-balance" name="balance" class="input mono" inputmode="numeric" value="${Number(f.balance) || 0}"></div>
        <div class="field"><label for="m-income">Pemasukan per bulan</label>
          <input id="m-income" name="income" class="input mono" inputmode="numeric" value="${Number(f.income) || 0}"></div>
        <div class="field"><label for="m-saving">Sisihkan tabungan per bulan</label>
          <input id="m-saving" name="savings" class="input mono" inputmode="numeric" value="${Number(f.savingsTarget) || 0}">
          <p class="hint">Dikurangkan dari "uang aman" biar nggak kepakai jajan.</p>
        </div>
        <button class="btn primary block" type="submit">Simpan</button>
      </form>`);
  }

  function openBillSheet() {
    openSheet(`
      ${sheetHead('Tagihan baru', 'Yang rutin tiap bulan.')}
      <form data-form="bill">
        <div class="field"><label for="b-label">Nama tagihan</label>
          <input id="b-label" name="label" class="input" placeholder="Listrik" maxlength="40" autocomplete="off" autofocus required></div>
        <div class="field"><label for="b-amount">Jumlah</label>
          <input id="b-amount" name="amount" class="input mono" inputmode="numeric" placeholder="0" required></div>
        <div class="field"><label for="b-due">Tanggal jatuh tempo</label>
          <input id="b-due" name="dueDay" class="input mono" type="number" min="1" max="31" value="25" required></div>
        <button class="btn primary block" type="submit">Tambah tagihan</button>
      </form>`);
  }

  /* ---------------- sheets: timer ---------------- */

  function openTimer(title) {
    openSheet(`
      ${sheetHead('Dua menit aja', title || 'Satu langkah kecil')}
      <p class="timer-out mono" id="timer-out" style="font-family:var(--display);font-size:72px;font-weight:700;letter-spacing:-.05em;margin:6px 0 2px;font-variant-numeric:tabular-nums">2:00</p>
      <p class="small muted" style="margin:0 0 18px">Nggak harus selesai. Cuma mulai.</p>
      <div class="btn-row">
        <button class="btn ghost" data-act="timer-toggle" id="timer-toggle">Jeda</button>
        <button class="btn primary" data-act="timer-done">Udah, cukup</button>
      </div>`);
    activeTimer = { left: 120, running: true, int: 0 };
    const out = $('#timer-out');
    const paint = () => { out.textContent = `${Math.floor(activeTimer.left / 60)}:${pad2(activeTimer.left % 60)}`; };
    paint();
    activeTimer.int = setInterval(() => {
      if (!activeTimer || !activeTimer.running) return;
      activeTimer.left -= 1;
      if (activeTimer.left <= 0) {
        activeTimer.left = 0; activeTimer.running = false;
        paint(); clearInterval(activeTimer.int);
        out.style.color = 'var(--accent)';
        out.textContent = '0:00';
        toast('Waktu habis. Gimana, lanjut atau berhenti?');
        const btn = $('#timer-toggle'); if (btn) btn.textContent = 'Lanjut 2 menit';
        return;
      }
      paint();
    }, 1000);
  }

  /* ---------------- onboarding ---------------- */

  function startOnboard() {
    onb.step = 1;
    onb.name = '';
    onb.balance = '';
    onb.income = '';
    onb.savings = '';
    onb.picks = new Set(['Minum air', 'Gerak 5 menit', 'Tidur sebelum 23.00']);
    renderOnboard();
  }

  function onboardSteps() {
    return `<div class="steps" aria-hidden="true">${[1, 2, 3].map(i => `<i class="${i <= onb.step ? 'on' : ''}"></i>`).join('')}</div>`;
  }

  function renderOnboard() {
    let body = '';
    if (onb.step === 1) {
      body = `
        <p class="onboard-quote">Halo. Ini ruang kecil buat otak yang penuh.</p>
        <p class="onboard-copy">Satu layar: kebiasaan hari ini dan uang aman hari ini. Nggak ada streak yang bikin bersalah.</p>
        <div class="field"><label for="onb-name">Mau dipanggil siapa?</label>
          <input id="onb-name" class="input" value="${esc(onb.name)}" placeholder="Nama atau panggilan" autocomplete="off" autofocus></div>`;
    } else if (onb.step === 2) {
      body = `
        <p class="onboard-quote">Uang kamu sekarang.</p>
        <p class="onboard-copy">Angka kasar juga cukup. Bisa diubah kapan saja di tab Atur.</p>
        <div class="field"><label for="onb-balance">Saldo saat ini (Rp)</label>
          <input id="onb-balance" class="input mono" inputmode="numeric" value="${esc(onb.balance)}" placeholder="0"></div>
        <div class="row">
          <div class="field"><label for="onb-income">Pemasukan/bulan</label>
            <input id="onb-income" class="input mono" inputmode="numeric" value="${esc(onb.income)}" placeholder="0"></div>
          <div class="field"><label for="onb-savings">Sisihkan tabungan</label>
            <input id="onb-savings" class="input mono" inputmode="numeric" value="${esc(onb.savings)}" placeholder="0"></div>
        </div>`;
    } else {
      body = `
        <p class="onboard-quote">Mulai dari yang paling gampang.</p>
        <p class="onboard-copy">Pilih satu sampai tiga. Bisa ditambah nanti.</p>
        <div class="chips">${PRESETS.map(p => `
          <button type="button" class="chip" data-act="onb-pick" data-title="${esc(p.title)}" aria-pressed="${onb.picks.has(p.title)}">
            <svg class="ico"><use href="#i-${p.icon}"></use></svg>${esc(p.title)}
          </button>`).join('')}</div>`;
    }
    openSheet(`
      <div class="onboard">
        ${onboardSteps()}
        ${body}
        <div class="skip-row">
          <button class="text-btn" data-act="onb-back" ${onb.step === 1 ? 'hidden' : ''}>Kembali</button>
          <div style="display:flex;gap:10px">
            <button class="text-btn" data-act="onb-skip">Lewati</button>
            <button class="btn primary" data-act="onb-next">${onb.step === 3 ? 'Mulai' : 'Lanjut'}</button>
          </div>
        </div>
      </div>`, { locked: true });
  }

  function collectOnboard() {
    const n = $('#onb-name'), b = $('#onb-balance'), i = $('#onb-income'), s = $('#onb-savings');
    if (n) onb.name = n.value.trim();
    if (b) onb.balance = digits(b.value);
    if (i) onb.income = digits(i.value);
    if (s) onb.savings = digits(s.value);
  }

  function finishOnboard(skip) {
    state.onboarded = true;
    if (!skip) {
      state.name = onb.name;
      state.finance.balance = Number(onb.balance || 0);
      state.finance.income = Number(onb.income || 0);
      state.finance.savingsTarget = Number(onb.savings || 0);
      const today = dateKey();
      onb.picks.forEach(title => {
        const p = PRESETS.find(x => x.title === title);
        if (!p) return;
        state.habits.push({ id: uid(), title: p.title, icon: p.icon, createdAt: today, log: {} });
      });
    }
    save();
    closeSheet();
    tab = 'today';
    render();
  }

  /* ---------------- actions ---------------- */

  function toggleHabit(id) {
    const h = state.habits.find(x => x.id === id);
    if (!h) return;
    const tk = dateKey();
    h.log = h.log || {};
    if (h.log[tk]) { delete h.log[tk]; justDone = null; }
    else { h.log[tk] = true; justDone = id; vibrate(16); }
    save();
    render();
    const done = state.habits.filter(x => x.log && x.log[tk]).length;
    if (done === state.habits.length && state.habits.length > 0) toast('Semua beres. Nggak harus lebih.');
  }

  function addExpense(form) {
    const amount = Number(digits(form.elements.amount.value));
    if (!amount) { form.elements.amount.focus(); return; }
    const tk = dateKey();
    state.finance.tx.unshift({ id: uid(), date: tk, time: timeKey(), type: 'out', cat: form.elements.cat.value || 'Lain', amount, note: form.elements.note.value.trim() });
    state.finance.balance = (Number(state.finance.balance) || 0) - amount;
    save(); closeSheet(); render(); vibrate();
    toast(`${money(amount)} tercatat.`);
  }

  function addIncome(form) {
    const amount = Number(digits(form.elements.amount.value));
    if (!amount) { form.elements.amount.focus(); return; }
    state.finance.tx.unshift({ id: uid(), date: dateKey(), time: timeKey(), type: 'in', cat: 'Masuk', amount, note: form.elements.note.value.trim() });
    state.finance.balance = (Number(state.finance.balance) || 0) + amount;
    save(); closeSheet(); render(); vibrate();
    toast(`+${money(amount)} masuk.`);
  }

  /* ---------------- toast ---------------- */

  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------------- events ---------------- */

  document.addEventListener('click', ev => {
    const closeEl = ev.target.closest('[data-close]');
    if (closeEl) { if (!sheetLocked) closeSheet(); return; }

    const tabBtn = ev.target.closest('[data-tab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tab;
      const v = $('#view'); v.scrollTop = 0;
      render();
      return;
    }

    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;

    switch (act) {
      case 'theme-cycle': {
        state.theme = effectiveDark() ? 'light' : 'dark';
        save(); render();
        break;
      }
      case 'set-theme': {
        state.theme = el.dataset.theme;
        save(); render();
        break;
      }
      case 'add-habit': openHabitSheet(); break;
      case 'del-habit': {
        const h = state.habits.find(x => x.id === id);
        if (!h) break;
        confirmSheet('Hapus kebiasaan?', `"${h.title}" dan riwayatnya akan hilang.`, 'Hapus', () => {
          state.habits = state.habits.filter(x => x.id !== id);
          save(); render(); toast('Dihapus.');
        });
        break;
      }
      case 'toggle-habit': toggleHabit(id); break;
      case 'open-timer': openTimer(el.dataset.title || ''); break;
      case 'timer-toggle': {
        if (!activeTimer) break;
        if (activeTimer.left <= 0) {
          activeTimer.left = 120; activeTimer.running = true;
          clearInterval(activeTimer.int);
          activeTimer.int = setInterval(() => {
            if (!activeTimer || !activeTimer.running) return;
            activeTimer.left -= 1;
            const out = $('#timer-out'); if (out) out.textContent = `${Math.floor(activeTimer.left / 60)}:${pad2(activeTimer.left % 60)}`;
            if (activeTimer.left <= 0) { clearInterval(activeTimer.int); }
          }, 1000);
          el.textContent = 'Jeda';
          const out = $('#timer-out'); if (out) out.style.color = '';
          break;
        }
        activeTimer.running = !activeTimer.running;
        el.textContent = activeTimer.running ? 'Jeda' : 'Lanjut';
        break;
      }
      case 'timer-done': closeSheet(); toast('Dua menitnya kehitung. Nggak harus sempurna.'); break;
      case 'pick-icon': {
        const hidden = $('input[name="icon"]');
        if (hidden) hidden.value = el.dataset.icon;
        el.closest('.chips').querySelectorAll('[data-act="pick-icon"]').forEach(b => b.setAttribute('aria-pressed', b === el ? 'true' : 'false'));
        break;
      }
      case 'habit-preset': {
        const name = $('input[name="title"]');
        if (name) name.value = el.dataset.title;
        const hidden = $('input[name="icon"]');
        if (hidden) hidden.value = el.dataset.icon;
        sheetEl.querySelectorAll('[data-act="pick-icon"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.icon === el.dataset.icon ? 'true' : 'false'));
        break;
      }
      case 'pick-cat': {
        const hidden = $('input[name="cat"]');
        if (hidden) hidden.value = el.dataset.cat;
        el.closest('.chips').querySelectorAll('[data-act="pick-cat"]').forEach(b => b.setAttribute('aria-pressed', b === el ? 'true' : 'false'));
        break;
      }
      case 'quick-amt': {
        const input = $('#exp-amount');
        if (input) input.value = Number(digits(input.value)) + Number(el.dataset.amt);
        break;
      }
      case 'add-expense': openExpenseSheet(); break;
      case 'add-income': openIncomeSheet(); break;
      case 'money-setup': openMoneySetup(); break;
      case 'add-bill': openBillSheet(); break;
      case 'pay-bill': {
        const b = state.finance.bills.find(x => x.id === id);
        if (!b) break;
        confirmSheet('Bayar tagihan?', `${b.label} ${money(b.amount)} akan dicatat sebagai pengeluaran dan saldo dikurangi.`, 'Ya, sudah bayar', () => {
          b.paidMonth = monthKey();
          state.finance.tx.unshift({ id: uid(), date: dateKey(), time: timeKey(), type: 'out', cat: 'Tagihan', amount: Number(b.amount) || 0, note: b.label });
          state.finance.balance = (Number(state.finance.balance) || 0) - (Number(b.amount) || 0);
          save(); render(); toast('Tagihan dibayar.');
        });
        break;
      }
      case 'unpay-bill': {
        const b = state.finance.bills.find(x => x.id === id);
        if (!b) break;
        delete b.paidMonth;
        save(); render();
        toast('Ditandai belum dibayar. Catatan pengeluarannya tetap ada.');
        break;
      }
      case 'toggle-reminder': {
        if (!state.reminder.on) {
          if (!('Notification' in window)) { toast('Browser ini nggak dukung notifikasi.'); break; }
          Notification.requestPermission().then(p => {
            if (p === 'granted') { state.reminder.on = true; save(); render(); toast('Pengingat nyala.'); }
            else toast('Izin notifikasi ditolak. Masih bisa pakai app-nya.');
          });
        } else { state.reminder.on = false; save(); render(); }
        break;
      }
      case 'export': exportData(); break;
      case 'import': { const f = $('#import-file'); if (f) f.click(); break; }
      case 'reset': {
        confirmSheet('Mulai dari nol?', 'Semua kebiasaan, catatan uang, dan pengaturan di HP ini akan dihapus. Ekspor dulu kalau ragu.', 'Hapus semua', () => {
          localStorage.removeItem(LS_KEY);
          state = defaults();
          closeSheet(); save(); tab = 'today'; startOnboard(); render();
        });
        break;
      }
      case 'install': {
        if (!deferredPrompt) break;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.finally(() => { deferredPrompt = null; render(); });
        break;
      }
      case 'onb-pick': {
        const t = el.dataset.title;
        if (onb.picks.has(t)) onb.picks.delete(t); else onb.picks.add(t);
        el.setAttribute('aria-pressed', onb.picks.has(t) ? 'true' : 'false');
        break;
      }
      case 'onb-back': collectOnboard(); onb.step = Math.max(1, onb.step - 1); renderOnboard(); break;
      case 'onb-next': {
        collectOnboard();
        if (onb.step < 3) { onb.step += 1; renderOnboard(); }
        else finishOnboard(false);
        break;
      }
      case 'onb-skip': collectOnboard(); finishOnboard(true); break;
      default: break;
    }
  });

  document.addEventListener('submit', ev => {
    const form = ev.target.closest('form[data-form]');
    if (!form) return;
    ev.preventDefault();
    const kind = form.dataset.form;
    if (kind === 'habit') {
      const title = form.elements.title.value.trim();
      if (!title) { form.elements.title.focus(); return; }
      state.habits.push({ id: uid(), title, icon: form.elements.icon.value || 'sparkle', createdAt: dateKey(), log: {} });
      save(); closeSheet(); render(); toast('Kebiasaan ditambah.');
    } else if (kind === 'expense') { addExpense(form); }
    else if (kind === 'income') { addIncome(form); }
    else if (kind === 'money') {
      state.finance.balance = Number(digits(form.elements.balance.value) || 0);
      state.finance.income = Number(digits(form.elements.income.value) || 0);
      state.finance.savingsTarget = Number(digits(form.elements.savings.value) || 0);
      save(); closeSheet(); render(); toast('Uang diatur.');
    } else if (kind === 'bill') {
      const label = form.elements.label.value.trim();
      const amount = Number(digits(form.elements.amount.value) || 0);
      const dueDay = Math.min(31, Math.max(1, Number(form.elements.dueDay.value) || 1));
      if (!label) { form.elements.label.focus(); return; }
      state.finance.bills.push({ id: uid(), label, amount, dueDay });
      save(); closeSheet(); render(); toast('Tagihan ditambah.');
    }
  });

  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.id === 'set-name') { state.name = t.value.trim(); save(); render(); }
    if (t.id === 'set-time') { state.reminder.time = t.value || '20:00'; state.reminder.last = null; save(); }
    if (t.id === 'import-file' && t.files && t.files[0]) {
      const file = t.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.habits)) throw new Error('format');
          confirmSheet('Impor data?', 'Data di HP ini akan diganti dengan isi file. Pastikan sudah diekspor dulu.', 'Ya, impor', () => {
            state = normalize(parsed); state.onboarded = true; save(); render(); toast('Data diimpor.');
          });
        } catch (e) { toast('File-nya nggak kebaca. Pastikan hasil ekspor Fokus.'); }
      };
      reader.readAsText(file);
      t.value = '';
    }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && !sheetWrap.hidden && !sheetLocked) { closeSheet(); return; }
    if (ev.key !== 'Tab' || sheetWrap.hidden) return;
    const nodes = [...sheetEl.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')].filter(n => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fokus-backup-${dateKey()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast('File backup diunduh.');
  }

  /* ---------------- reminders, install, boot ---------------- */

  function maybeRemind() {
    const r = state.reminder;
    if (!r.on || !state.onboarded) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const [hh, mm] = String(r.time || '20:00').split(':').map(Number);
    const due = new Date(); due.setHours(hh || 20, mm || 0, 0, 0);
    if (now < due) return;
    const tk = dateKey(now);
    if (r.last === tk) return;
    const undone = state.habits.filter(h => !(h.log && h.log[tk])).length;
    if (!undone) return;
    try {
      new Notification('Fokus', { body: `${undone} hal kecil belum dicentang. Satu dulu, nggak usah semua.`, icon: 'icons/icon-192.png', tag: 'fokus-harian' });
      r.last = tk; save();
    } catch (e) { /* notification can fail silently */ }
  }

  window.addEventListener('beforeinstallprompt', ev => {
    ev.preventDefault();
    deferredPrompt = ev;
    if (tab === 'settings') render();
  });

  window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('Fokus terpasang di HP.'); });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', () => { if (state.theme === 'auto') { renderTopbar(); } });
  }

  // midnight rollover: refresh the day without reloading
  let lastDay = dateKey();
  setInterval(() => {
    const k = dateKey();
    if (k !== lastDay) { lastDay = k; render(); }
    maybeRemind();
  }, 30000);

  applyTheme();
  const urlTab = new URLSearchParams(location.search).get('tab');
  if (['today', 'money', 'settings'].includes(urlTab)) tab = urlTab;
  render();
  if (!state.onboarded) startOnboard();
  maybeRemind();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell still works after first visit */ });
    });
  }
})();
