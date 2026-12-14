/* Fokus — offline habit stamp card + money ledger.
   No dependencies. State in localStorage. */

(() => {
  'use strict';

  const LS_KEY = 'fokus.v1';
  const VERSION = '1.1.11';
  const $ = (s, r = document) => r.querySelector(s);

  const ICONS = ['drop', 'bolt', 'moon', 'book', 'pill', 'sparkle'];
  const PRESETS = [
    { title: 'Minum air', icon: 'drop', mins: 0 },
    { title: 'Gerak 5 menit', icon: 'bolt', mins: 5 },
    { title: 'Tidur sebelum 23.00', icon: 'moon', mins: 0 },
    { title: 'Baca 5 menit', icon: 'book', mins: 5 },
    { title: 'Minum obat', icon: 'pill', mins: 0 },
    { title: 'Rapikan kamar 5 menit', icon: 'sparkle', mins: 5 }
  ];
  const CATS = ['Makan', 'Transport', 'Jajan', 'Belanja', 'Tagihan', 'Tabungan', 'Lain'];

  const pad2 = n => String(n).padStart(2, '0');
  const clampMins = n => Math.min(60, Math.max(1, Math.round(Number(n) || 2)));
  const titleMins = title => {
    const m = String(title || '').match(/(\d{1,2})\s*menit\b/i);
    return m ? clampMins(m[1]) : null;
  };
  const habitMins = h => {
    if (h && h.mins === 0) return 0;
    const n = Number(h && h.mins);
    return n >= 1 ? clampMins(n) : (titleMins(h && h.title) || 2);
  };
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  const timeKey = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const daysInMonth = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : String(Date.now()).slice(-6) + Math.random().toString(16).slice(2, 5));
  const digits = v => String(v || '').replace(/\D/g, '');

  const DOW = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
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
      focusPick: null,
      habits: [],
      finance: { balance: 0, income: 0, savingsTarget: 0, bills: [], tx: [], lastCat: 'Makan' },
      reminder: { on: false, time: '20:00', last: null }
    };
  }

  function normalize(s) {
    const d = defaults();
    const out = Object.assign({}, d, s || {});
    out.finance = Object.assign({}, d.finance, (s && s.finance) || {});
    const sane = arr => (Array.isArray(arr) ? arr : []).filter(x => x && typeof x === 'object' && !Array.isArray(x));
    out.habits = sane(out.habits);
    out.finance.bills = sane(out.finance.bills);
    out.finance.tx = sane(out.finance.tx);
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
  let widgetMode = new URLSearchParams(location.search).get('view') === 'widget';
  let justDone = null;
  let focusMove = '';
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

  function weekDone(h) {
    let n = 0;
    for (let i = 0; i < 7; i++) {
      if (h.log && h.log[dateKey(addDays(new Date(), -i))]) n++;
    }
    return n;
  }

  function missedYesterday(h) {
    const now = new Date();
    const today = dateKey(now);
    const y = dateKey(addDays(now, -1));
    if (!h.log || h.log[today] || h.log[y]) return false;
    return Object.keys(h.log).some(k => k < y);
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
    const outMonth = f.tx.filter(t => String(t.date).startsWith(mk) && t.type === 'out' && t.cat !== 'Tabungan').reduce((a, t) => a + (Number(t.amount) || 0), 0);
    return { safe, left, billsDue, savedOwed, spentToday, leftToday: safe - spentToday, inMonth, outMonth, mk, tk, billsOpen, saved };
  }

  function analytics() {
    const f = state.finance;
    const now = new Date();
    const mk = monthKey(now);
    const pmk = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const sum = arr => arr.reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const spend = f.tx.filter(t => t.type === 'out' && t.cat !== 'Tabungan');
    const spendMonth = spend.filter(t => String(t.date).startsWith(mk));
    const monthSpend = sum(spendMonth);
    const prevSpend = sum(spend.filter(t => String(t.date).startsWith(pmk)));
    const monthIn = sum(f.tx.filter(t => t.type === 'in' && String(t.date).startsWith(mk)));
    const savedMonth = sum(f.tx.filter(t => t.type === 'out' && t.cat === 'Tabungan' && String(t.date).startsWith(mk)));
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = addDays(now, -i);
      const k = dateKey(d);
      days.push({ k, d, amount: sum(spend.filter(t => t.date === k)) });
    }
    const peakDay = Math.max(0, ...days.map(d => d.amount));
    const maxDay = Math.max(1, peakDay);
    const total14 = sum(days.map(d => ({ amount: d.amount })));
    const cats = {};
    spendMonth.forEach(t => { cats[t.cat] = (cats[t.cat] || 0) + (Number(t.amount) || 0); });
    const catList = Object.entries(cats)
      .map(([name, amount]) => ({ name, amount, pct: monthSpend ? amount / monthSpend : 0 }))
      .sort((a, b) => b.amount - a.amount);
    const target = Number(f.savingsTarget) || 0;
    const savingsPct = target > 0 ? Math.min(1, savedMonth / target) : null;
    const avgDay = monthSpend / Math.max(1, now.getDate());
    const loggedDays = new Set(spendMonth.map(t => t.date)).size;
    const net = monthIn - monthSpend - savedMonth;
    const insight = buildInsight({ hasAny: f.tx.length > 0, monthSpend, top: catList[0] || null, avgDay, savedMonth, savingsPct });
    return { monthSpend, prevSpend, monthIn, savedMonth, days, maxDay, peakDay, total14, catList, avgDay, loggedDays, net, savingsPct, target, insight, count: spendMonth.length };
  }

  function buildInsight(a) {
    if (!a.hasAny) return 'Belum ada catatan. Mulai dari satu pengeluaran, nanti polanya muncul di sini.';
    if (!a.monthSpend && !a.savedMonth) return 'Bulan ini belum ada pengeluaran. Struknya masih bersih.';
    const bits = [];
    if (a.top) bits.push(`${a.top.name} paling banyak bulan ini: ${Math.round(a.top.pct * 100)}% dari pengeluaran.`);
    if (a.avgDay >= 1) bits.push(`Rata-rata ${money(a.avgDay)} per hari.`);
    if (a.savingsPct !== null && a.savedMonth > 0) bits.push(`Tabungan sudah ${Math.round(a.savingsPct * 100)}% dari target.`);
    return bits.slice(0, 2).join(' ');
  }

  function quickCats() {
    const counts = {};
    state.finance.tx.forEach(t => {
      if (t.type !== 'out' || t.cat === 'Tabungan') return;
      counts[t.cat] = (counts[t.cat] || 0) + 1;
    });
    return CATS.filter(c => c !== 'Tabungan')
      .map((c, i) => ({ c, i, n: counts[c] || 0 }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .slice(0, 4)
      .map(x => x.c);
  }

  function weekly() {
    const now = new Date();
    const f = state.finance;
    const today = dateKey(now);
    const start = dateKey(addDays(now, -6));
    const prevStart = dateKey(addDays(now, -13));
    const prevEnd = dateKey(addDays(now, -7));
    const sum = arr => arr.reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const inRange = (d, a, b) => d >= a && d <= b;
    const spend = f.tx.filter(t => t.type === 'out' && t.cat !== 'Tabungan');
    const spendNow = sum(spend.filter(t => inRange(t.date, start, today)));
    const spendPrev = sum(spend.filter(t => inRange(t.date, prevStart, prevEnd)));
    const savedNow = sum(f.tx.filter(t => t.type === 'out' && t.cat === 'Tabungan' && inRange(t.date, start, today)));
    let habitDone = 0;
    const active = new Set();
    state.habits.forEach(h => {
      Object.keys(h.log || {}).forEach(k => {
        if (inRange(k, start, today)) { habitDone++; active.add(k); }
      });
    });
    return { habitDone, daysActive: active.size, spendNow, spendPrev, savedNow };
  }

  function weekLine(w) {
    if (!w.habitDone && !w.spendNow && !w.savedNow) return 'Minggu ini masih tenang. Nggak ada yang harus dikejar.';
    const bits = [];
    if (w.habitDone) bits.push(`${w.habitDone} centang`);
    if (w.daysActive > 1) bits.push(`${w.daysActive} hari ada progres`);
    if (w.savedNow > 0) bits.push(`${money(w.savedNow)} disisihkan`);
    if (w.spendPrev > 0 && w.spendNow < w.spendPrev && bits.length < 2) {
      bits.push(`pengeluaran turun ${money(w.spendPrev - w.spendNow)}`);
    }
    if (!bits.length) bits.push(`pengeluaran ${money(w.spendNow)}`);
    return bits.slice(0, 2).join(' · ') + '.';
  }

  function weekCard(w) {
    return `<section class="week-card" aria-label="Ringkasan tujuh hari terakhir">
      <div class="week-card-head">
        <div>
          <p class="eyebrow">Minggu ini</p>
          <p class="week-line">${esc(weekLine(w))}</p>
        </div>
        <span class="week-badge">7 hari</span>
      </div>
      <div class="week-stats">
        <div><b>${w.habitDone}</b><span>centang</span></div>
        <div><b>${w.daysActive}</b><span>hari ada progres</span></div>
        <div><b>${money(w.savedNow)}</b><span>disisihkan</span></div>
      </div>
    </section>`;
  }

  function effectiveDark() {
    if (state.theme === 'dark') return true;
    if (state.theme === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function themeNote() {
    if (state.theme === 'dark') return 'Selalu gelap, apa pun setelan HP.';
    if (state.theme === 'light') return 'Selalu terang, apa pun setelan HP.';
    return `Ikut HP — sekarang ${effectiveDark() ? 'gelap' : 'terang'}.`;
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    const meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (meta) meta.content = effectiveDark() ? '#14150f' : '#e9ebe2';
  }

  function vibrate(pattern = 14) {
    if (!navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (e) { /* some browsers block it */ }
  }

  /* ---------------- topbar ---------------- */

  function renderTopbar() {
    const now = new Date();
    const label = now.toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'short' });
    $('#topbar').innerHTML = `
      <h1 class="wordmark">Fokus<span>.</span></h1>
      <div class="topbar-meta">
        <div class="datestamp">${esc(label)}<br>${esc(state.name ? 'Hai, ' + state.name : 'Satu hal dulu')}</div>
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
      const label = hs.length === 0 ? 'belum ada kebiasaan' : `${dn} dari ${hs.length} selesai`;
      out += `<div class="week-day" role="listitem" data-state="${st}" data-today="${k === today ? 1 : 0}" title="${label}" aria-label="${DOW[d.getDay()]} tanggal ${d.getDate()}: ${label}">
        <span class="dow">${DOW[d.getDay()]}</span>
        <span class="dot">${d.getDate()}</span>
      </div>`;
    }
    out += `</div>
      <p class="week-key" aria-hidden="true">
        <span><i class="key-done"></i>Semua</span>
        <span><i class="key-part"></i>Sebagian</span>
        <span><i class="key-today"></i>Hari ini</span>
      </p>`;
    return out;
  }

  function habitRow(h) {
    const tk = dateKey();
    const on = !!(h.log && h.log[tk]);
    const s = streak(h);
    const mins = habitMins(h);
    const wk = weekDone(h);
    const miss = missedYesterday(h);
    const dur = mins ? ` · ${mins} menit` : '';
    const meta = on && s.gaps > 0
      ? `Balik lagi · ${s.n} hari${dur}`
      : miss
        ? `Kemarin terlewat · mulai lagi${dur}`
        : `${s.n ? `${s.n} hari berturut` : `${wk}/7 hari terakhir`}${dur}`;
    return `<li class="habit-li">
      <button class="habit" data-act="toggle-habit" data-id="${h.id}" aria-pressed="${on}">
        <span class="stamp"><svg class="ico"><use href="#i-${esc(h.icon || 'sparkle')}"></use></svg></span>
        <span class="habit-main">
          <span class="habit-name">${esc(h.title)}</span>
          <span class="habit-meta">${meta}</span>
        </span>
      </button>
      <button class="habit-edit" data-act="edit-habit" data-id="${h.id}" aria-label="Ubah ${esc(h.title)}">
        <svg class="ico sm"><use href="#i-edit"></use></svg>
      </button>
    </li>`;
  }

  function focusList() {
    const tk = dateKey();
    return state.habits.filter(h => !(h.log && h.log[tk]));
  }

  function chosenFocus(list) {
    const day = dateKey();
    const pick = state.focusPick;
    if (pick && pick.day === day) {
      const hit = list.find(h => h.id === pick.id);
      if (hit) return hit;
    }
    return list[0] || null;
  }

  function captureCardHeight() {
    const card = $('.focus-card');
    return card ? card.offsetHeight : 0;
  }

  function morphCardHeight(oldH) {
    const card = $('.focus-card');
    if (!card || !oldH) return;
    const newH = card.offsetHeight;
    if (Math.abs(newH - oldH) < 2) return;
    card.style.height = oldH + 'px';
    card.style.overflow = 'hidden';
    card.style.transition = 'height .24s cubic-bezier(.22,1,.36,1)';
    void card.offsetHeight;
    requestAnimationFrame(() => { card.style.height = newH + 'px'; });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      card.style.height = '';
      card.style.overflow = '';
      card.style.transition = '';
      card.removeEventListener('transitionend', finish);
    };
    card.addEventListener('transitionend', finish);
    setTimeout(finish, 340);
  }

  function setFocusPick(id, opts = {}) {
    if (!id) return;
    const list = focusList();
    const from = chosenFocus(list);
    const a = list.findIndex(h => h.id === (from && from.id));
    const b = list.findIndex(h => h.id === id);
    state.focusPick = { day: dateKey(), id };
    save();
    focusMove = opts.dir || (a !== -1 && b !== -1 && a !== b ? (b > a ? 'next' : 'prev') : 'fade');
    const oldH = captureCardHeight();
    render();
    morphCardHeight(oldH);
    focusMove = '';
    if (opts.keep === 'step') {
      const step = $(`.focus-step[data-step="${opts.step > 0 ? 1 : -1}"]`);
      if (step) step.focus({ preventScroll: true });
    } else if (opts.keep === 'dot') {
      const dot = $(`.focus-dot[data-id="${id}"]`);
      if (dot) dot.focus({ preventScroll: true });
    }
  }

  function stepFocus(dir, keep) {
    const list = focusList();
    if (list.length < 2) return;
    const cur = chosenFocus(list);
    const at = Math.max(0, list.indexOf(cur));
    const next = list[(at + (dir > 0 ? 1 : -1) + list.length) % list.length];
    setFocusPick(next.id, { dir: dir > 0 ? 'next' : 'prev', keep, step: dir });
  }

  function focusCard(h, list) {
    const s = streak(h);
    const mins = habitMins(h);
    const wk = weekDone(h);
    const recover = missedYesterday(h);
    const many = list.length > 1;
    const at = Math.max(0, list.findIndex(x => x.id === h.id));
    const nav = many ? `
      <div class="focus-nav">
        <button class="focus-step" data-act="focus-step" data-step="-1" aria-label="Satu hal sebelumnya">
          <svg class="ico sm"><use href="#i-chevron-left"></use></svg>
        </button>
        <div class="focus-dots" role="group" aria-label="Pilih satu hal">
          ${list.map(x => `<button class="focus-dot" data-act="focus-pick" data-id="${x.id}" aria-label="Pilih ${esc(x.title)}" aria-current="${x.id === h.id ? 'true' : 'false'}"><span></span></button>`).join('')}
        </div>
        <button class="focus-step" data-act="focus-step" data-step="1" aria-label="Satu hal berikutnya">
          <svg class="ico sm"><use href="#i-arrow-right"></use></svg>
        </button>
      </div>
      <p class="focus-hint">Geser kartu atau ketuk titik buat pilih yang lain.</p>` : '';
    return `<section class="focus-card"${focusMove ? ` data-move="${focusMove}"` : ''} aria-label="Satu hal dulu: ${esc(h.title)}">
      <div class="focus-top">
        <p class="eyebrow" style="margin:0">Satu hal dulu</p>
        <span class="mono small muted">${many ? `${at + 1}/${list.length} · ` : ''}${s.n ? s.n + ' hari' : wk + '/7 hari'}</span>
      </div>
      <h3>${esc(h.title)}</h3>
      <p${recover ? ' class="recover"' : ''}>${recover ? 'Kemarin terlewat. Hari ini mulai lagi — satu centang cukup.' : 'Cuma ini. Sisanya nanti, kalau sempat.'}</p>
      <div class="focus-actions">
        <button class="btn primary" data-act="toggle-habit" data-id="${h.id}">
          <svg class="ico sm"><use href="#i-check"></use></svg>Tandai selesai
        </button>
        ${mins ? `<button class="btn ghost" data-act="open-timer" data-title="${esc(h.title)}" data-mins="${mins}">
          <svg class="ico sm"><use href="#i-timer"></use></svg>Coba ${mins} menit
        </button>` : ''}
      </div>
      ${nav}
    </section>`;
  }

  function renderToday() {
    const now = new Date();
    const tk = dateKey(now);
    const habits = state.habits;
    const total = habits.length;
    const done = habits.filter(h => h.log && h.log[tk]).length;
    const focus = chosenFocus(focusList());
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
        : focus ? focusCard(focus, focusList())
        : `<section class="done-card${justDone ? ' fresh' : ''}">
             <div class="big-check"><svg class="ico"><use href="#i-check"></use></svg></div>
             <h2 class="block-title" style="margin:0 0 4px">Hari ini beres.</h2>
             <p class="small muted" style="margin:0">${done} dari ${total} selesai. Tutup app-nya, hidup sedikit di luar layar.</p>
           </section>`}
      ${missed ? `<div class="note" style="margin-bottom:20px">
        <strong>Kemarin terlewat.</strong> Nggak apa-apa. Hari ini mulai lagi — satu centang cukup.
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

  function txRow(t, withDate = false) {
    const day = new Date(t.date + 'T00:00:00');
    const when = withDate
      ? `${esc(shortDate(day))}<span>${esc(t.time || '--:--')}</span>`
      : esc(t.time || '--:--');
    return `<li>
      <button class="tx-row" data-act="open-tx" data-id="${t.id}" aria-label="Ubah ${esc(t.cat)} ${money(t.amount)}${withDate ? ', ' + esc(shortDate(day)) : ''}">
        <span class="tx-time${withDate ? ' wide' : ''}">${when}</span>
        <span class="tx-cat"><b>${esc(t.cat)}</b>${t.note ? `<span>${esc(t.note)}</span>` : ''}</span>
        <span class="tx-amt ${t.type === 'in' ? 'in' : 'out'}">${t.type === 'in' ? '+' : '-'}${money(t.amount)}</span>
        <svg class="ico xs tx-edit" aria-hidden="true"><use href="#i-edit"></use></svg>
      </button>
    </li>`;
  }

  function renderMoney() {
    const m = moneyStats();
    const f = state.finance;
    const now = new Date();
    const dim = daysInMonth(now);
    const todayNum = now.getDate();
    const pct = m.safe > 0 ? Math.min(1, m.spentToday / m.safe) : (m.spentToday > 0 ? 1 : 0);
    const over = m.spentToday > m.safe;
    const dayStrip = Array.from({ length: dim }, (_, i) => {
      const day = i + 1;
      const st = day < todayNum ? 'past' : day === todayNum ? 'today' : 'left';
      return `<i class="${st}"></i>`;
    }).join('');

    const txToday = f.tx.filter(t => t.date === dateKey()).slice(0, 12);
    const emptyMoney = !state.finance.balance && !state.finance.income;

    return `
      <section class="receipt" aria-label="Ringkasan uang hari ini">
        <div class="receipt-head"><span>Struk hari ini</span><span>${esc(shortDate(new Date()))}</span></div>
        <p class="receipt-label">Uang aman hari ini</p>
        <button class="safe-total" data-act="safe-info" aria-label="Uang aman hari ini ${money(m.safe)}. Ketuk untuk melihat cara hitungnya.">
          <span class="receipt-total"><span class="cur">Rp</span>${numFmt.format(Math.round(m.safe))}</span>
          <span class="safe-total-hint">Lihat rinciannya <svg class="ico"><use href="#i-arrow-right"></use></svg></span>
        </button>
        <p class="receipt-sub">buat ${m.left} hari lagi · tagihan &amp; tabungan sudah disisihkan</p>
        <div class="dashed"></div>
        <div class="meter days" role="img" aria-label="Hari ini tanggal ${todayNum} dari ${dim}. ${todayNum - 1} hari lewat, ${dim - todayNum} hari lagi.">${dayStrip}</div>
        <p class="day-key" aria-hidden="true"><span><i class="past"></i>lewat</span><span><i class="today"></i>hari ini</span><span><i class="left"></i>sisa</span></p>
        <div class="receipt-line ${over ? 'warn' : ''}">
          <span class="k">${over ? 'Lewat jatah' : 'Sisa jatah hari ini'}</span>
          <span class="v">${over ? '-' + money(Math.abs(m.leftToday)) : money(Math.max(0, m.leftToday))}</span>
        </div>
        <div class="receipt-line"><span class="k">Sudah keluar hari ini</span><span class="v">${money(m.spentToday)}</span></div>
        <div class="receipt-line"><span class="k">Jatah hari ini terpakai</span><span class="v">${Math.round(pct * 100)}%</span></div>
        <div class="dashed"></div>
        <div class="receipt-line"><span class="k">Saldo sekarang</span><span class="v">${money(f.balance)}</span></div>
        ${m.billsDue > 0 ? `<div class="receipt-line"><span class="k">Tagihan belum dibayar</span><span class="v">−${money(m.billsDue)}</span></div>` : ''}
        ${m.savedOwed > 0 ? `<div class="receipt-line"><span class="k">Tabungan belum disisihkan</span><span class="v">−${money(m.savedOwed)}</span></div>` : ''}
        <div class="dashed"></div>
        <div class="receipt-line"><span class="k">Masuk bulan ini</span><span class="v">${money(m.inMonth)}</span></div>
        <div class="receipt-line"><span class="k">Keluar bulan ini</span><span class="v">${money(m.outMonth)}</span></div>
        ${m.saved > 0 ? `<div class="receipt-line"><span class="k">Disisihkan bulan ini</span><span class="v">${money(m.saved)}</span></div>` : ''}
      </section>

      ${emptyMoney ? `<div class="note" style="margin-bottom:16px">
        <strong>Angkanya masih nol.</strong> Isi saldo dan pemasukan biar angka "aman" ini masuk akal.
        <div style="margin-top:14px"><button class="btn sm primary" data-act="money-setup">Atur uang</button></div>
      </div>` : ''}

      <div class="btn-row" style="margin-bottom:10px">
        <button class="btn primary" data-act="add-expense"><svg class="ico sm"><use href="#i-plus"></use></svg>Catat keluar</button>
        <button class="btn ghost" data-act="add-income">Uang masuk</button>
      </div>
      <div class="quick-row" role="group" aria-label="Kategori cepat">
        <span class="quick-label">Cepat</span>
        ${quickCats().map(c => `<button class="chip quick" data-act="quick-cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <p class="hint" style="margin:8px 0 6px">Dua tap: pilih kategori, isi angka, simpan. Nggak perlu rapi.</p>

      <section class="section">
        <div class="section-head">
          <h2 class="block-title">Hari ini</h2>
          <div class="head-actions">
            <button class="text-btn" data-act="open-history">Riwayat</button>
            <button class="text-btn" data-act="money-setup">Atur uang</button>
          </div>
        </div>
        ${txToday.length
          ? `<ul class="day-list">${txToday.map(t => txRow(t)).join('')}</ul>`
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

  /* ---------------- analytics ---------------- */

  function renderStats() {
    const a = analytics();
    const f = state.finance;
    const w = weekly();
    if (!f.tx.length && !f.balance) {
      return `${weekCard(w)}<div class="note" style="margin:20px 0 16px">
        <strong>Belum ada pola.</strong>
        Analitik muncul setelah ada beberapa catatan uang. Mulai dari satu pengeluaran hari ini.
        <div class="btn-row" style="margin-top:14px">
          <button class="btn sm primary" data-act="add-expense">Catat keluar</button>
          <button class="btn sm ghost" data-act="money-setup">Atur uang</button>
        </div>
      </div>`;
    }

    const now = new Date();
    const tk = dateKey(now);
    const todayAmt = a.days.find(d => d.k === tk)?.amount || 0;
    const maxCat = a.catList[0]?.amount || 1;
    const flowMax = Math.max(a.monthIn, a.monthSpend, a.savedMonth, 1);
    const monthLabel = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const compare = a.prevSpend > 0
      ? `Bulan lalu ${money(a.prevSpend)}.`
      : 'Belum ada data bulan lalu untuk dibandingkan.';
    const segs = 14;
    const savedOn = a.savingsPct === null ? 0 : Math.round(a.savingsPct * segs);

    const bars = a.days.map(d => {
      const h = d.amount ? Math.max(5, Math.round(d.amount / a.maxDay * 100)) : 2;
      return `<div class="bar-col${d.k === tk ? ' today' : ''}" title="${esc(shortDate(d.d))}: ${money(d.amount)}"><i style="height:${h}%"></i></div>`;
    }).join('');

    const barLabels = a.days.map(d => `<span class="${d.k === tk ? 'today' : ''}">${d.d.getDate()}</span>`).join('');

    const cats = a.catList.length
      ? a.catList.slice(0, 6).map((c, i) => `
          <div class="cat-item${i === 0 ? ' top' : ''}">
            <div class="cat-top">
              <b>${esc(c.name)}</b>
              <span><span class="cat-pct">${Math.round(c.pct * 100)}%</span><span class="mono">${money(c.amount)}</span></span>
            </div>
            <div class="cat-track"><i style="width:${Math.max(2, Math.round(c.amount / maxCat * 100))}%"></i></div>
          </div>`).join('')
      : `<p class="small muted" style="margin:0">Belum ada pengeluaran bulan ini.</p>`;

    return `
      ${weekCard(w)}
      <section class="receipt" aria-label="Ringkasan analitik bulan ini">
        <div class="receipt-head"><span>Laporan bulan ini</span><span>${esc(monthLabel)}</span></div>
        <p class="receipt-label">Keluar bulan ini</p>
        <p class="receipt-total"><span class="cur">Rp</span>${numFmt.format(Math.round(a.monthSpend))}</p>
        <p class="receipt-sub">${esc(compare)}</p>
        <div class="dashed"></div>
        <div class="receipt-line"><span class="k">Rata-rata per hari</span><span class="v">${money(a.avgDay)}</span></div>
        <div class="receipt-line"><span class="k">Hari ada catatan</span><span class="v">${a.loggedDays} hari</span></div>
        <div class="receipt-line"><span class="k">Catatan keluar</span><span class="v">${a.count}</span></div>
      </section>

      <section class="stats-card">
        <div class="stats-head">
          <h2>14 hari terakhir</h2>
          <span class="mono small muted">${money(a.total14)}</span>
        </div>
        <div class="bars" role="img" aria-label="Grafik pengeluaran 14 hari terakhir">${bars}</div>
        <div class="bar-labels" aria-hidden="true">${barLabels}</div>
        <p class="hint">Hari ini ${money(todayAmt)} · hari tertinggi ${a.peakDay > 0 ? money(a.peakDay) : '–'}</p>
      </section>

      <section class="stats-card">
        <div class="stats-head">
          <h2>Ke mana uang pergi</h2>
          <span class="mono small muted">${a.monthSpend ? Math.round((a.catList[0]?.pct || 0) * 100) + '% teratas' : 'kosong'}</span>
        </div>
        ${cats}
      </section>

      <section class="stats-card">
        <div class="stats-head">
          <h2>Masuk &amp; keluar</h2>
          <span class="mono small muted">bulan ini</span>
        </div>
        <div class="flow">
          <div class="flow-row">
            <span class="flow-k">Masuk</span>
            <div class="flow-track"><i class="in" style="width:${Math.max(2, Math.round(a.monthIn / flowMax * 100))}%"></i></div>
            <span class="flow-v mono">${money(a.monthIn)}</span>
          </div>
          <div class="flow-row">
            <span class="flow-k">Keluar</span>
            <div class="flow-track"><i class="out" style="width:${Math.max(2, Math.round(a.monthSpend / flowMax * 100))}%"></i></div>
            <span class="flow-v mono">${money(a.monthSpend)}</span>
          </div>
          ${a.savedMonth > 0 ? `<div class="flow-row">
            <span class="flow-k">Disisihkan</span>
            <div class="flow-track"><i class="saved" style="width:${Math.max(2, Math.round(a.savedMonth / flowMax * 100))}%"></i></div>
            <span class="flow-v mono">${money(a.savedMonth)}</span>
          </div>` : ''}
        </div>
        <div class="dashed"></div>
        <div class="receipt-line total">
          <span class="k">Selisih bulan ini</span>
          <span class="v">${a.net < 0 ? '-' : '+'}${money(Math.abs(a.net))}</span>
        </div>
        <p class="hint">Masuk - keluar - disisihkan.${!a.monthIn ? ' Catat uang masuk biar lengkap.' : ''}</p>
      </section>

      <section class="stats-card">
        <div class="stats-head">
          <h2>Tabungan</h2>
          <span class="mono small muted">${a.savingsPct === null ? 'belum diatur' : Math.round(a.savingsPct * 100) + '%'}</span>
        </div>
        ${a.target > 0 ? `
          <div class="meter" role="img" aria-label="Tabungan ${Math.round((a.savingsPct || 0) * 100)} persen dari target">${Array.from({ length: segs }, (_, i) => `<i class="${i < savedOn ? 'on' : ''}"></i>`).join('')}</div>
          <div class="receipt-line"><span class="k">Sudah disisihkan</span><span class="v">${money(a.savedMonth)}</span></div>
          <div class="receipt-line"><span class="k">Target bulan ini</span><span class="v">${money(a.target)}</span></div>
        ` : `<p class="small muted" style="margin:0 0 12px">Belum ada target tabungan. Angka ini opsional, tapi membantu "uang aman" tetap aman.</p>
          <button class="btn sm ghost" data-act="money-setup">Atur target tabungan</button>`}
      </section>

      <div class="note insight">
        <strong>Catatan pola</strong>
        ${esc(a.insight)}
      </div>
    `;
  }

  function shortDate(d) {
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }

  function billRow(b) {
    const paid = b.paidMonth === monthKey();
    const soon = !paid && ((Number(b.dueDay) || 1) - new Date().getDate()) <= 3;
    return `<div class="bill ${paid ? 'paid' : ''}">
      <button class="bill-main" data-act="open-bill" data-id="${b.id}" aria-label="Ubah tagihan ${esc(b.label)}">
        <b>${esc(b.label)}${paid ? '' : `<span class="due ${soon ? 'soon' : ''}">tgl ${Number(b.dueDay) || 1}</span>`}</b>
        <span>${paid ? 'Sudah dibayar bulan ini' : 'Belum dibayar'}</span>
      </button>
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
          <div class="setting-main"><b>Tema</b><span>${themeNote()}</span></div>
          <div class="seg" role="group" aria-label="Tema">
            ${['auto', 'light', 'dark'].map(t => `<button data-act="set-theme" data-theme="${t}" aria-pressed="${state.theme === t}">${t === 'auto' ? 'Auto' : t === 'light' ? 'Terang' : 'Gelap'}</button>`).join('')}
          </div>
        </div>
      </section>

      <section class="section">
        <p class="eyebrow">Layar utama</p>
        <div class="setting">
          <div class="setting-main"><b>Widget ringkas</b><span>Satu hal dulu &amp; uang aman, tanpa buka semua tab.</span></div>
          <button class="btn sm" data-act="open-widget">Buka</button>
        </div>
        <p class="hint">Buka tampilan ini, lalu Chrome ⋮ → Tambahkan ke layar utama. Widget OS asli belum didukung PWA.</p>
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

  /* ---------------- widget view ---------------- */

  function renderWidget() {
    const now = new Date();
    const tk = dateKey(now);
    const total = state.habits.length;
    const done = state.habits.filter(h => h.log && h.log[tk]).length;
    const focus = chosenFocus(focusList());
    const m = moneyStats();
    const s = focus ? streak(focus) : { n: 0 };
    const mins = focus ? habitMins(focus) : 0;
    const recover = focus ? missedYesterday(focus) : false;
    return `<div class="widget">
      <div class="widget-top">
        <span class="wordmark">Fokus<span>.</span></span>
        <span class="widget-date">${esc(shortDate(now))}</span>
      </div>
      <section class="widget-card">
        ${focus ? `
          <h1 class="widget-title">${esc(focus.title)}</h1>
          <p class="widget-meta">${recover ? 'Kemarin terlewat. Hari ini mulai lagi.' : `Satu hal dulu${mins ? ` · ${mins} menit` : ''} · ${s.n ? s.n + ' hari' : 'mulai hari ini'}`}</p>
          <button class="btn primary widget-check" data-act="toggle-habit" data-id="${focus.id}">
            <svg class="ico sm"><use href="#i-check"></use></svg>Tandai selesai
          </button>` : `
          <h1 class="widget-title">${total ? 'Hari ini beres.' : 'Belum ada kebiasaan.'}</h1>
          <p class="widget-meta">${total ? `${done}/${total} selesai. Nggak harus lebih.` : 'Mulai satu, dua menit cukup.'}</p>
          <button class="btn ghost widget-check" data-act="widget-today">
            <svg class="ico sm"><use href="#i-sparkle"></use></svg>${total ? 'Lihat hari ini' : 'Mulai satu'}
          </button>`}
      </section>
      <button class="widget-money" data-act="widget-money" aria-label="Uang aman hari ini ${money(m.safe)}. Buka tab uang.">
        <span class="eyebrow" style="margin:0 0 2px">Uang aman hari ini</span>
        <strong class="widget-amount"><span class="cur">Rp</span>${numFmt.format(Math.round(m.safe))}</strong>
        <span class="widget-foot">Sisa jatah ${money(Math.max(0, m.leftToday))} · ${m.left} hari lagi</span>
      </button>
      <button class="widget-open" data-act="widget-open">Buka Fokus <svg class="ico sm"><use href="#i-arrow-right"></use></svg></button>
    </div>`;
  }

  /* ---------------- render ---------------- */

  function render() {
    applyTheme();
    renderTopbar();
    const view = $('#view');
    const scroll = view.scrollTop;
    document.body.classList.toggle('widget-mode', widgetMode);
    document.title = widgetMode ? 'Fokus — satu hal & uang' : 'Fokus — kebiasaan & uang';
    view.classList.toggle('settings-view', !widgetMode && tab === 'settings');
    view.innerHTML = widgetMode ? renderWidget() : tab === 'today' ? renderToday() : tab === 'money' ? renderMoney() : tab === 'stats' ? renderStats() : renderSettings();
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
    // Timer tidak dimatikan di sini: sheet bisa ditutup, hitungan tetap jalan.
    // Berhenti hanya lewat "Udah, cukup" (timer-done) atau timer baru.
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

  function openSafeSheet() {
    const m = moneyStats();
    const balance = Number(state.finance.balance) || 0;
    const base = Math.max(0, balance - m.billsDue - m.savedOwed);
    const perDay = m.left > 0 ? base / m.left : 0;
    const incomeNote = m.inMonth > 0
      ? `Pemasukan cuma info, bukan tambahan: uang yang kamu catat sudah masuk ke saldo. Saldo ${money(balance)} bisa juga berisi uang awal atau sisa bulan lalu.`
      : `Belum ada pemasukan bulan ini. Angka ini memakai saldo ${money(balance)} yang kamu isi, bisa uang awal atau sisa bulan lalu.`;
    openSheet(`
      ${sheetHead('Cara hitung uang aman', `Dibagi rata untuk ${m.left} hari, termasuk hari ini.`)}
      <div class="calc">
        <div class="receipt-line"><span class="k">Saldo sekarang</span><span class="v">${money(balance)}</span></div>
        <div class="receipt-line"><span class="k">− Tagihan belum dibayar</span><span class="v">${money(m.billsDue)}</span></div>
        <div class="receipt-line"><span class="k">− Tabungan belum disisihkan</span><span class="v">${money(m.savedOwed)}</span></div>
        <div class="dashed"></div>
        <div class="receipt-line total"><span class="k">Sisa buat bulan ini</span><span class="v">${money(base)}</span></div>
        <div class="receipt-line"><span class="k">÷ ${m.left} hari</span><span class="v">${money(perDay)} / hari</span></div>
        <div class="dashed"></div>
        <div class="receipt-line"><span class="k">Masuk bulan ini <span class="calc-tag">info</span></span><span class="v">${money(m.inMonth)}</span></div>
      </div>
      <p class="formula">(saldo − tagihan − tabungan) ÷ sisa hari</p>
      <p class="small muted" style="margin:0 0 16px">${incomeNote}</p>
      <div class="note" style="margin-bottom:18px">
        <strong>Kalau angkanya terasa aneh</strong>
        Cek saldo dan tagihan di “Atur uang”. Tabungan yang belum disisihkan ikut dikurangi.
      </div>
      <div class="btn-row">
        <button class="btn ghost" data-close>Tutup</button>
        <button class="btn primary" data-act="money-setup">Atur uang</button>
      </div>`);
  }

  /* ---------------- sheets: habits ---------------- */

  function minsHint(n) {
    if (!n) return 'Tanpa timer. Cocok buat kebiasaan yang bukan soal waktu.';
    return `Timer ${n} menit. Ketik angkanya di nama, mis. "Baca 10 menit".`;
  }

  function setHabitMins(mins) {
    const n = Number(mins) === 0 ? 0 : clampMins(mins);
    const hidden = sheetEl.querySelector('input[name="mins"]');
    if (hidden) { hidden.value = n; hidden.dataset.set = '1'; }
    sheetEl.querySelectorAll('[data-act="habit-mins"]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.mins) === n ? 'true' : 'false'));
    const hint = sheetEl.querySelector('#habit-mins-hint');
    if (hint) hint.textContent = minsHint(n);
    return n;
  }

  function openHabitSheet(habit) {
    const h = habit || null;
    const isEdit = !!h;
    const icon = h ? (h.icon || 'sparkle') : 'sparkle';
    const mins = h ? habitMins(h) : 0;
    const icons = ICONS.map(i => `<button type="button" class="chip" data-act="pick-icon" data-icon="${i}" aria-pressed="${i === icon}" aria-label="${i}"><svg class="ico"><use href="#i-${i}"></use></svg></button>`).join('');
    const presets = isEdit ? '' : `
      <p class="label">Atau pilih cepat</p>
      <div class="chips" style="margin-bottom:18px">${PRESETS.map(p => `<button type="button" class="chip" data-act="habit-preset" data-title="${esc(p.title)}" data-icon="${p.icon}" data-mins="${p.mins}">${esc(p.title)}</button>`).join('')}</div>`;
    const minsChips = [0, 2, 5, 10, 15].map(m => `<button type="button" class="chip mono" data-act="habit-mins" data-mins="${m}" aria-pressed="${m === mins}">${m ? `${m} menit` : 'Tanpa timer'}</button>`).join('');
    openSheet(`
      ${sheetHead(isEdit ? 'Ubah kebiasaan' : 'Kebiasaan baru', isEdit ? 'Ubah nama, ikon, atau cara hitungnya.' : 'Kecil aja. Yang bisa kamu ulang.')}
      <form data-form="habit">
        ${isEdit ? `<input type="hidden" name="id" value="${esc(h.id)}">` : ''}
        <div class="field">
          <label for="habit-name">Namanya</label>
          <input id="habit-name" name="title" class="input" placeholder="Rapikan kamar 5 menit" maxlength="44" autocomplete="off" autofocus required value="${isEdit ? esc(h.title) : ''}">
        </div>
        <p class="label">Ikon</p>
        <input type="hidden" name="icon" value="${icon}">
        <div class="chips" style="margin-bottom:14px">${icons}</div>
        <p class="label">Timer (kalau perlu)</p>
        <input type="hidden" name="mins" value="${mins}" data-set="1">
        <div class="mins-grid" style="margin-bottom:8px">${minsChips}</div>
        <p class="hint" id="habit-mins-hint">${minsHint(mins)}</p>
        ${presets}
        <button class="btn primary block" type="submit"><svg class="ico sm"><use href="#i-${isEdit ? 'check' : 'plus'}"></use></svg>${isEdit ? 'Simpan perubahan' : 'Simpan'}</button>
        ${isEdit ? `<button class="btn danger block" type="button" data-act="del-habit" data-id="${h.id}" style="margin-top:10px"><svg class="ico sm"><use href="#i-trash"></use></svg>Hapus kebiasaan</button>` : ''}
      </form>`);
  }

  /* ---------------- sheets: money ---------------- */

  function openExpenseSheet(cat) {
    const picked = CATS.includes(cat) ? cat : (CATS.includes(state.finance.lastCat) ? state.finance.lastCat : 'Makan');
    openSheet(`
      ${sheetHead('Catat pengeluaran', 'Angka dulu, detail belakangan.')}
      <form data-form="expense">
        <div class="amount-field">
          <span class="cur">Rp</span>
          <input id="exp-amount" name="amount" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="Nominal" autofocus required>
        </div>
        <input type="hidden" name="cat" value="${esc(picked)}">
        <p class="label">Buat apa</p>
        <div class="chips" style="margin-bottom:14px">
          ${CATS.map(c => `<button type="button" class="chip" data-act="pick-cat" data-cat="${c}" aria-pressed="${c === picked}">${c}</button>`).join('')}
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
          <input id="inc-amount" name="amount" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="Nominal" autofocus required>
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

  function openBillSheet(id) {
    const b = id ? state.finance.bills.find(x => x.id === id) : null;
    openSheet(`
      ${sheetHead(b ? 'Ubah tagihan' : 'Tagihan baru', b ? 'Perubahan berlaku untuk tagihan ini.' : 'Yang rutin tiap bulan.')}
      <form data-form="bill">
        ${b ? `<input type="hidden" name="id" value="${b.id}">` : ''}
        <div class="field"><label for="b-label">Nama tagihan</label>
          <input id="b-label" name="label" class="input" placeholder="Listrik" maxlength="40" autocomplete="off" value="${b ? esc(b.label) : ''}" autofocus required></div>
        <div class="field"><label for="b-amount">Jumlah</label>
          <input id="b-amount" name="amount" class="input mono" inputmode="numeric" placeholder="0" value="${b ? Number(b.amount) || 0 : ''}" required></div>
        <div class="field"><label for="b-due">Tanggal jatuh tempo</label>
          <input id="b-due" name="dueDay" class="input mono" type="number" min="1" max="31" value="${b ? Number(b.dueDay) || 25 : 25}" required></div>
        <button class="btn primary block" type="submit">${b ? 'Simpan perubahan' : 'Tambah tagihan'}</button>
        ${b ? `<button class="btn danger block" type="button" data-act="del-bill" data-id="${b.id}" style="margin-top:10px">Hapus tagihan</button>` : ''}
      </form>`);
  }

  function openTxSheet(id) {
    const t = state.finance.tx.find(x => x.id === id);
    if (!t) return;
    const out = t.type === 'out';
    const day = new Date(t.date + 'T00:00:00');
    openSheet(`
      ${sheetHead(out ? 'Ubah pengeluaran' : 'Ubah uang masuk', `${shortDate(isNaN(day) ? new Date() : day)}${t.time ? ' · ' + t.time : ''}`)}
      <form data-form="tx" novalidate>
        <input type="hidden" name="id" value="${t.id}">
        <div class="amount-field">
          <span class="cur">Rp</span>
          <input id="tx-amount" name="amount" inputmode="numeric" value="${Number(t.amount) || 0}" autocomplete="off" aria-label="Nominal" autofocus required>
        </div>
        ${out
          ? `<input type="hidden" name="cat" value="${esc(t.cat)}">
             <p class="label">Buat apa</p>
             <div class="chips" style="margin-bottom:14px">
               ${CATS.map(c => `<button type="button" class="chip" data-act="pick-cat" data-cat="${c}" aria-pressed="${c === t.cat}">${c}</button>`).join('')}
             </div>`
          : `<input type="hidden" name="cat" value="Masuk">`}
        <div class="field">
          <label for="tx-date">Tanggal</label>
          <input id="tx-date" name="date" type="date" class="input mono" value="${esc(t.date)}" max="${dateKey()}">
        </div>
        <div class="field">
          <label for="tx-note">Catatan (opsional)</label>
          <input id="tx-note" name="note" class="input" value="${esc(t.note || '')}" maxlength="60" autocomplete="off">
        </div>
        <button class="btn primary block" type="submit">Simpan perubahan</button>
        <button class="btn danger block" type="button" data-act="del-tx" data-id="${t.id}" style="margin-top:10px">Hapus catatan</button>
      </form>`);
  }

  function openHistorySheet() {
    const recent = state.finance.tx.slice()
      .sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))))
      .slice(0, 60);
    openSheet(`
      ${sheetHead('Riwayat catatan', 'Ketuk satu untuk ubah atau hapus.')}
      ${recent.length
        ? `<ul class="day-list history-list">${recent.map(t => txRow(t, true)).join('')}</ul>`
        : `<p class="small muted" style="margin:0">Belum ada catatan uang.</p>`}
    `);
  }

  /* ---------------- sheets: timer ---------------- */

  function stopTimer() {
    if (activeTimer) { clearInterval(activeTimer.int); activeTimer = null; }
  }

  function runCountdown(seconds) {
    if (!activeTimer) return;
    activeTimer.left = seconds;
    activeTimer.running = true;
    clearInterval(activeTimer.int);
    const paint = () => {
      const out = $('#timer-out');
      if (!out) return;
      out.textContent = `${Math.floor(activeTimer.left / 60)}:${pad2(activeTimer.left % 60)}`;
    };
    paint();
    activeTimer.int = setInterval(() => {
      if (!activeTimer || !activeTimer.running) return;
      activeTimer.left -= 1;
      if (activeTimer.left <= 0) {
        activeTimer.left = 0;
        activeTimer.running = false;
        clearInterval(activeTimer.int);
        const out = $('#timer-out');
        if (out) { out.style.color = 'var(--accent)'; out.textContent = '0:00'; }
        toast(`Waktu ${activeTimer.mins} menit habis. Gimana, lanjut atau berhenti?`);
        const btn = $('#timer-toggle');
        if (btn) btn.textContent = `Lanjut ${activeTimer.mins} menit`;
        return;
      }
      paint();
    }, 1000);
  }

  function openTimer(title, mins = 2) {
    const n = clampMins(mins);
    const total = n * 60;
    const head = n === 2 ? 'Dua menit aja' : `${n} menit aja`;
    // Sheet sempat ditutup? Lanjutkan hitungan yang sama, jangan mulai ulang.
    const resume = !!(activeTimer && activeTimer.title === (title || '') && activeTimer.mins === n);
    if (!resume) {
      stopTimer();
      activeTimer = { title: title || '', left: total, total, mins: n, running: true, int: 0 };
    }
    const left = activeTimer.left;
    const toggleLabel = left <= 0 ? `Lanjut ${n} menit` : (activeTimer.running ? 'Jeda' : 'Lanjut');
    openSheet(`
      ${sheetHead(head, title || 'Satu langkah kecil')}
      <p class="timer-out mono" id="timer-out" style="font-family:var(--display);font-size:72px;font-weight:700;letter-spacing:-.05em;margin:6px 0 2px;font-variant-numeric:tabular-nums">${Math.floor(left / 60)}:${pad2(left % 60)}</p>
      <p class="small muted" style="margin:0 0 18px">Nggak harus selesai. Cuma mulai.</p>
      <div class="btn-row">
        <button class="btn ghost" data-act="timer-toggle" id="timer-toggle">${toggleLabel}</button>
        <button class="btn primary" data-act="timer-done">Udah, cukup</button>
      </div>`);
    if (!resume) runCountdown(total);
    else if (activeTimer.running) {
      const out = $('#timer-out');
      if (out) out.textContent = `${Math.floor(activeTimer.left / 60)}:${pad2(activeTimer.left % 60)}`;
    }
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
        state.habits.push({ id: uid(), title: p.title, icon: p.icon, mins: p.mins ?? 2, createdAt: today, log: {} });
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
    const wasOn = !!h.log[tk];
    const recover = !wasOn && missedYesterday(h);
    if (wasOn) { delete h.log[tk]; justDone = null; state.focusPick = { day: tk, id: h.id }; }
    else {
      h.log[tk] = true;
      justDone = id;
      if (state.focusPick && state.focusPick.id === id) state.focusPick = null;
    }
    save();
    const done = state.habits.filter(x => x.log && x.log[tk]).length;
    const allDone = state.habits.length > 0 && done === state.habits.length;
    vibrate(wasOn ? 8 : allDone ? [14, 36, 14, 36, 22] : [12, 24, 16]);
    const oldH = captureCardHeight();
    render();
    morphCardHeight(oldH);
    if (allDone) toast('Semua beres. Nggak harus lebih.');
    else if (recover) toast('Balik lagi. Itu yang penting.');
  }

  function addExpense(form) {
    const amount = Number(digits(form.elements.amount.value));
    if (!amount) { form.elements.amount.focus(); return; }
    const tk = dateKey();
    const cat = form.elements.cat.value || 'Makan';
    state.finance.lastCat = cat;
    state.finance.tx.unshift({ id: uid(), date: tk, time: timeKey(), type: 'out', cat, amount, note: form.elements.note.value.trim() });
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

  function goFull(nextTab = 'today') {
    widgetMode = false;
    tab = nextTab;
    try {
      const url = new URL(location.href);
      url.searchParams.delete('view');
      if (nextTab === 'today') url.searchParams.delete('tab');
      else url.searchParams.set('tab', nextTab);
      history.replaceState(null, '', url);
    } catch (e) { /* file:// might block */ }
    const v = $('#view');
    if (v) v.scrollTop = 0;
    render();
  }

  /* ---------------- events ---------------- */

  document.addEventListener('click', ev => {
    const closeEl = ev.target.closest('[data-close]');
    if (closeEl) { if (!sheetLocked) closeSheet(); return; }

    const tabBtn = ev.target.closest('[data-tab]');
    if (tabBtn) {
      tab = tabBtn.dataset.tab;
      widgetMode = false;
      try {
        const url = new URL(location.href);
        url.searchParams.delete('view');
        if (tab === 'today') url.searchParams.delete('tab');
        else url.searchParams.set('tab', tab);
        history.replaceState(null, '', url);
      } catch (e) { /* file:// might block */ }
      const v = $('#view'); v.scrollTop = 0;
      render();
      return;
    }

    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;

    switch (act) {
      case 'set-theme': {
        state.theme = el.dataset.theme;
        save(); render();
        break;
      }
      case 'add-habit': openHabitSheet(); break;
      case 'edit-habit': {
        const h = state.habits.find(x => x.id === id);
        if (h) openHabitSheet(h);
        break;
      }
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
      case 'focus-step': stepFocus(Number(el.dataset.step) || 1, 'step'); break;
      case 'focus-pick': setFocusPick(id, { keep: 'dot' }); break;
      case 'open-timer': {
        const m = Number(el.dataset.mins);
        if (m) openTimer(el.dataset.title || '', m);
        break;
      }
      case 'timer-toggle': {
        if (!activeTimer) break;
        if (activeTimer.left <= 0) {
          runCountdown(activeTimer.total);
          el.textContent = 'Jeda';
          const out = $('#timer-out'); if (out) out.style.color = '';
          break;
        }
        activeTimer.running = !activeTimer.running;
        el.textContent = activeTimer.running ? 'Jeda' : 'Lanjut';
        break;
      }
      case 'timer-done': {
        const mins = activeTimer ? activeTimer.mins : 2;
        stopTimer();
        closeSheet();
        toast(mins === 2 ? 'Dua menitnya kehitung. Nggak harus sempurna.' : `${mins} menitnya kehitung. Nggak harus sempurna.`);
        break;
      }
      case 'pick-icon': {
        const hidden = $('input[name="icon"]');
        if (hidden) hidden.value = el.dataset.icon;
        el.closest('.chips').querySelectorAll('[data-act="pick-icon"]').forEach(b => b.setAttribute('aria-pressed', b === el ? 'true' : 'false'));
        break;
      }
      case 'habit-mins': setHabitMins(el.dataset.mins); break;
      case 'habit-preset': {
        const name = $('input[name="title"]');
        if (name) name.value = el.dataset.title;
        const hidden = $('input[name="icon"]');
        if (hidden) hidden.value = el.dataset.icon;
        setHabitMins(el.dataset.mins);
        sheetEl.scrollTop = 0;
        sheetEl.querySelectorAll('[data-act="pick-icon"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.icon === el.dataset.icon ? 'true' : 'false'));
        break;
      }
      case 'pick-cat': {
        const hidden = $('input[name="cat"]');
        if (hidden) hidden.value = el.dataset.cat;
        el.closest('.chips').querySelectorAll('[data-act="pick-cat"]').forEach(b => b.setAttribute('aria-pressed', b === el ? 'true' : 'false'));
        vibrate(6);
        break;
      }
      case 'quick-amt': {
        const input = $('#exp-amount');
        if (input) input.value = Number(digits(input.value)) + Number(el.dataset.amt);
        vibrate(6);
        break;
      }
      case 'quick-cat': openExpenseSheet(el.dataset.cat); break;
      case 'add-expense': openExpenseSheet(); break;
      case 'add-income': openIncomeSheet(); break;
      case 'money-setup': openMoneySetup(); break;
      case 'open-widget': {
        widgetMode = true;
        try {
          const url = new URL(location.href);
          url.searchParams.set('view', 'widget');
          url.searchParams.delete('tab');
          history.replaceState(null, '', url);
        } catch (e) { /* file:// might block */ }
        $('#view').scrollTop = 0;
        render();
        break;
      }
      case 'widget-open':
      case 'widget-today': goFull('today'); break;
      case 'widget-money': goFull('money'); break;
      case 'add-bill': openBillSheet(); break;
      case 'open-bill': openBillSheet(id); break;
      case 'open-tx': openTxSheet(id); break;
      case 'open-history': openHistorySheet(); break;
      case 'del-tx': {
        const t = state.finance.tx.find(x => x.id === id);
        if (!t) break;
        const month = String(t.date).slice(0, 7);
        const linked = t.billId
          ? state.finance.bills.find(b => b.id === t.billId)
          : (t.cat === 'Tagihan' ? state.finance.bills.find(b => b.label === t.note && b.paidMonth === month) : null);
        const extra = linked ? ` Tagihan "${linked.label}" kembali ditandai belum dibayar.` : '';
        confirmSheet('Hapus catatan?', `${money(t.amount)} (${t.cat}) akan dihapus dan saldo disesuaikan.${extra} Nggak bisa dibatalkan.`, 'Hapus', () => {
          const amt = Number(t.amount) || 0;
          state.finance.balance = (Number(state.finance.balance) || 0) + (t.type === 'in' ? -amt : amt);
          if (linked && linked.paidMonth === month) delete linked.paidMonth;
          state.finance.tx = state.finance.tx.filter(x => x.id !== t.id);
          save(); render(); toast('Catatan dihapus.');
        });
        break;
      }
      case 'del-bill': {
        const b = state.finance.bills.find(x => x.id === id);
        if (!b) break;
        confirmSheet('Hapus tagihan?', `"${b.label}" akan hilang dari daftar. Catatan pembayaran yang sudah ada tetap di riwayat.`, 'Hapus', () => {
          state.finance.bills = state.finance.bills.filter(x => x.id !== b.id);
          save(); render(); toast('Tagihan dihapus.');
        });
        break;
      }
      case 'pay-bill': {
        const b = state.finance.bills.find(x => x.id === id);
        if (!b) break;
        confirmSheet('Bayar tagihan?', `${b.label} ${money(b.amount)} akan dicatat sebagai pengeluaran dan saldo dikurangi.`, 'Ya, sudah bayar', () => {
          b.paidMonth = monthKey();
          state.finance.tx.unshift({ id: uid(), billId: b.id, date: dateKey(), time: timeKey(), type: 'out', cat: 'Tagihan', amount: Number(b.amount) || 0, note: b.label });
          state.finance.balance = (Number(state.finance.balance) || 0) - (Number(b.amount) || 0);
          save(); render(); toast('Tagihan dibayar.');
        });
        break;
      }
      case 'unpay-bill': {
        const b = state.finance.bills.find(x => x.id === id);
        if (!b) break;
        const linked = state.finance.tx.filter(t => t.type === 'out' && (t.billId === b.id || (t.billId == null && t.cat === 'Tagihan' && t.note === b.label && b.paidMonth && String(t.date).startsWith(b.paidMonth))));
        const total = linked.reduce((a, t) => a + (Number(t.amount) || 0), 0);
        const body = linked.length
          ? `"${b.label}" akan ditandai belum dibayar lagi. Catatan pembayaran ${money(total)} dihapus dan saldo dikembalikan.`
          : `"${b.label}" akan ditandai belum dibayar lagi.`;
        confirmSheet('Batalkan pembayaran?', body, 'Ya, batalkan', () => {
          if (linked.length) {
            state.finance.tx = state.finance.tx.filter(t => !linked.includes(t));
            state.finance.balance = (Number(state.finance.balance) || 0) + total;
          }
          delete b.paidMonth;
          save(); render();
          toast(linked.length ? `Pembayaran dibatalkan. ${money(total)} kembali ke saldo.` : 'Ditandai belum dibayar.');
        });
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
      case 'safe-info': openSafeSheet(); break;
      case 'reset': {
        confirmSheet('Mulai dari nol?', 'Semua kebiasaan, catatan uang, dan pengaturan di HP ini akan dihapus. Ekspor dulu kalau ragu.', 'Lanjut', () => {
          confirmSheet('Hapus semuanya?', 'Ini langkah terakhir. Data cuma ada di HP ini dan nggak bisa kembali setelah dihapus.', 'Ya, hapus semua', () => {
            localStorage.removeItem(LS_KEY);
            state = defaults();
            closeSheet(); save(); tab = 'today'; startOnboard(); render();
          });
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

  let focusSwipe = null;
  let focusSwap = false;

  function resetSwipeCard(card, animate) {
    if (!card) return;
    card.classList.remove('dragging');
    if (animate) card.style.transition = 'transform .26s cubic-bezier(.22,1,.36,1), opacity .2s ease';
    card.style.transform = '';
    card.style.opacity = '';
    if (animate) setTimeout(() => { card.style.transition = ''; }, 280);
  }

  document.addEventListener('pointerdown', ev => {
    if (focusSwap) return;
    const card = ev.target.closest && ev.target.closest('.focus-card');
    if (!card || (ev.target.closest && ev.target.closest('button, a, input, select, textarea'))) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    focusSwipe = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, card, dx: 0, dy: 0, axis: null, t: performance.now() };
  }, { passive: true });

  document.addEventListener('pointermove', ev => {
    const s = focusSwipe;
    if (!s || ev.pointerId !== s.id) return;
    s.dx = ev.clientX - s.x;
    s.dy = ev.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(s.dx) < 8 && Math.abs(s.dy) < 8) return;
      s.axis = Math.abs(s.dx) > Math.abs(s.dy) * 1.2 ? 'x' : 'y';
      if (s.axis === 'y') { focusSwipe = null; return; }
      s.card.classList.add('dragging');
    }
    if (ev.cancelable) ev.preventDefault();
    const damp = Math.max(-110, Math.min(110, s.dx * 0.62));
    s.card.style.transform = `translateX(${damp}px)`;
    s.card.style.opacity = String(Math.max(0.55, 1 - Math.abs(damp) / 320));
  }, { passive: false });

  document.addEventListener('pointerup', ev => {
    const s = focusSwipe;
    if (!s || ev.pointerId !== s.id) return;
    focusSwipe = null;
    const dx = ev.clientX - s.x;
    const dy = ev.clientY - s.y;
    const card = s.card;
    const horizontal = Math.abs(dx) > Math.abs(dy) * 1.4;
    const flick = Math.abs(dx) > 24 && performance.now() - s.t < 260;
    const go = horizontal && (Math.abs(dx) > Math.min(64, card.offsetWidth * 0.14) || flick);
    if (!go || focusList().length < 2) { resetSwipeCard(card, true); return; }
    const dir = dx < 0 ? 1 : -1;
    focusSwap = true;
    card.classList.remove('dragging');
    card.style.transition = 'transform .16s ease-in, opacity .16s ease-in';
    card.style.transform = `translateX(${dir * -108}%)`;
    card.style.opacity = '0.2';
    vibrate(5);
    setTimeout(() => {
      focusSwap = false;
      stepFocus(dir);
    }, 150);
  }, { passive: true });

  document.addEventListener('pointercancel', ev => {
    if (!focusSwipe || ev.pointerId !== focusSwipe.id) return;
    const card = focusSwipe.card;
    focusSwipe = null;
    resetSwipeCard(card, true);
  }, { passive: true });

  document.addEventListener('input', ev => {
    if (ev.target.id !== 'habit-name') return;
    const m = titleMins(ev.target.value);
    if (m) setHabitMins(m);
  });

  document.addEventListener('submit', ev => {
    const form = ev.target.closest('form[data-form]');
    if (!form) return;
    ev.preventDefault();
    const kind = form.dataset.form;
    if (kind === 'habit') {
      const title = form.elements.title.value.trim();
      if (!title) { form.elements.title.focus(); return; }
      const minsField = form.elements.mins;
      const readMins = v => Number(v) === 0 ? 0 : clampMins(v);
      const mins = minsField && minsField.dataset.set === '1'
        ? readMins(minsField.value)
        : (titleMins(title) ?? readMins(minsField ? minsField.value : 2));
      const editId = form.elements.id ? form.elements.id.value : '';
      if (editId) {
        const h = state.habits.find(x => x.id === editId);
        if (!h) { closeSheet(); return; }
        h.title = title;
        h.icon = form.elements.icon.value || 'sparkle';
        h.mins = mins;
        save(); closeSheet(); render(); toast('Kebiasaan diperbarui.');
      } else {
        state.habits.push({ id: uid(), title, icon: form.elements.icon.value || 'sparkle', mins, createdAt: dateKey(), log: {} });
        save(); closeSheet(); render(); toast('Kebiasaan ditambah.');
      }
    } else if (kind === 'expense') { addExpense(form); }
    else if (kind === 'income') { addIncome(form); }
    else if (kind === 'tx') {
      const tx = state.finance.tx.find(x => x.id === form.elements.id.value);
      if (!tx) { closeSheet(); return; }
      const amount = Number(digits(form.elements.amount.value));
      if (!amount) { form.elements.amount.focus(); return; }
      const old = Number(tx.amount) || 0;
      const picked = form.elements.date.value;
      if (picked && picked > dateKey()) { toast('Tanggalnya belum boleh lewat hari ini.'); form.elements.date.focus(); return; }
      tx.amount = amount;
      tx.cat = tx.type === 'out' ? (form.elements.cat.value || tx.cat) : 'Masuk';
      tx.note = form.elements.note.value.trim();
      tx.date = picked && picked <= dateKey() ? picked : tx.date;
      state.finance.balance = (Number(state.finance.balance) || 0) + (tx.type === 'in' ? 1 : -1) * (amount - old);
      save(); closeSheet(); render(); toast('Catatan diperbarui.');
    }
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
      const editId = form.elements.id ? form.elements.id.value : '';
      const bill = editId ? state.finance.bills.find(x => x.id === editId) : null;
      if (editId) {
        if (!bill) { closeSheet(); return; }
        bill.label = label; bill.amount = amount; bill.dueDay = dueDay;
        save(); closeSheet(); render(); toast('Tagihan diperbarui.');
      } else {
        state.finance.bills.push({ id: uid(), label, amount, dueDay });
        save(); closeSheet(); render(); toast('Tagihan ditambah.');
      }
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

  let remindBusy = false;
  async function maybeRemind() {
    const r = state.reminder;
    if (!r.on || !state.onboarded || remindBusy) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const [hh, mm] = String(r.time || '20:00').split(':').map(Number);
    const due = new Date(); due.setHours(hh || 20, mm || 0, 0, 0);
    if (now < due) return;
    const tk = dateKey(now);
    if (r.last === tk) return;
    const undone = state.habits.filter(h => !(h.log && h.log[tk])).length;
    if (!undone) return;
    remindBusy = true;
    const payload = {
      body: `${undone} hal kecil belum dicentang. Satu dulu, nggak usah semua.`,
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'fokus-harian',
      data: { url: './?tab=today' }
    };
    let shown = false;
    // Chrome Android hanya mengizinkan notifikasi lewat service worker.
    if ('serviceWorker' in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise(res => setTimeout(() => res(null), 2000))
        ]);
        if (reg && reg.showNotification) { await reg.showNotification('Fokus', payload); shown = true; }
      } catch (e) { /* lanjut ke fallback */ }
    }
    if (!shown) {
      try { new Notification('Fokus', payload); shown = true; } catch (e) { /* notification can fail silently */ }
    }
    remindBusy = false;
    if (shown) { r.last = tk; save(); }
  }

  window.addEventListener('beforeinstallprompt', ev => {
    ev.preventDefault();
    deferredPrompt = ev;
    if (tab === 'settings') render();
  });

  window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('Fokus terpasang di HP.'); });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', () => { if (state.theme === 'auto') { render(); } });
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
  if (['today', 'money', 'stats', 'settings'].includes(urlTab)) tab = urlTab;
  render();
  if (!state.onboarded) startOnboard();
  maybeRemind();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell still works after first visit */ });
    });
  }
})();
