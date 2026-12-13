# Fokus

Kartu kebiasaan + catatan uang harian, dalam satu PWA kecil. Offline, tanpa akun,
tanpa server. Dibuat untuk satu orang dengan ADHD: satu layar, satu hal, satu angka.

- **Hari ini** — satu kebiasaan fokus, cap satu tap, week strip yang memaafkan
  dengan label Sen/Sel/Rab dan legenda. Cap memberi getar pendek + animasi.
  Kalau kemarin terlewat, muncul "Kemarin terlewat, hari ini mulai lagi" tanpa
  badge merah. Kartu fokus bisa **digeser** (atau pakai panah/titik) untuk
  memilih kebiasaan lain lebih dulu — kartu mengikuti jari, geseran pendek
  kembali sendiri, dan geseran jauh berpindah dengan mulus. Tinggi kartu juga
  dianimasikan, jadi daftar di bawah tidak melompat saat pindah antara habit
  bertimer dan tanpa timer. Jadi timer kebiasaan kedua tetap bisa dipakai tanpa
  harus mencentang yang pertama. Timer itu opsional: kebiasaan
  seperti "Minum air" atau "Minum obat" cukup satu centang tanpa menit,
  sementara "Baca 5 menit" tetap punya timer. Pilih Tanpa timer / 2 / 5 / 10 /
  15 menit, atau ketik "Rapikan kamar 5 menit" di nama biar otomatis 5 menit.
  Pencil di baris kebiasaan membuka ubah/hapus.
- **Uang** — angka "uang aman hari ini" yang bisa diketuk untuk rincian
  (saldo − tagihan − tabungan) ÷ sisa hari, strip hari bulan ini, catat
  keluar/masuk, tagihan bulanan. Kategori cepat (Makan/Transport/Jajan/Belanja)
  membuka form dengan kategori sudah terpilih; dua tap tetap. Ketuk transaksi
  atau tagihan untuk ubah/hapus; tombol **Riwayat** membuka catatan lama.
- **Laporan** — laporan bulan ini: total keluar, grafik 14 hari, ke mana uang pergi,
  arus masuk/keluar, dan progres tabungan. Di atasnya ada ringkasan 7 hari
  terakhir yang singkat dan positif (centang, hari ada progres, disisihkan).
  Kalau 14 hari masih nol, hari tertinggi tampil "–", bukan Rp 1.
- **Atur** — nama, pengingat, tema (deskripsi ikut pilihan), ekspor/impor, install,
  dan pintasan **widget ringkas** (`?view=widget`).

## Jalankan di komputer

Butuh Python (atau server statis apa pun).

```powershell
cd "$env:USERPROFILE\Projects\fokus"
python -m http.server 8123
```

Buka <http://localhost:8123>. Service worker butuh `localhost` atau HTTPS —
membuka `index.html` langsung lewat `file://` tetap jalan, tapi tanpa offline cache.

## Install di HP Android (Chrome)

1. Buka situsnya di Chrome — harus lewat HTTPS (mis. hasil deploy) atau
   `localhost` lewat port-forward USB.
2. Menu **⋮ → Install app** (atau tombol **Install** di tab **Atur** kalau muncul).
3. Ikon Fokus masuk ke home screen; app terbuka tanpa address bar.
4. Setelah dibuka sekali, app tetap jalan tanpa internet.
5. Untuk **widget ringkas**, buka **Atur → Widget ringkas**, lalu Chrome
   **⋮ → Tambahkan ke layar utama**. Android belum mendukung widget OS asli
   untuk PWA; pintasan ini membuka tampilan satu hal + uang aman tanpa tab.

> Pengingat harian hanya muncul saat app dibuka setelah jam yang dipilih —
> bukan alarm latar. Ini disengaja: tidak ada server, tidak ada push.

## Deploy ke Vercel

1. Buka <https://vercel.com/new>, pilih repo GitHub ini.
2. Framework Preset: **Other**. Build Command dan Output Directory dibiarkan kosong.
3. **Deploy**. Situs statis langsung tersaji dari root repo; `vercel.json` mengatur
   header service worker dan cache font.
4. Buka URL `https://…vercel.app` di Chrome Android, lalu **⋮ → Install app**.

## Data

- Semua data di `localStorage` HP ini, kunci `fokus.v1`.
- **Atur → Ekspor** menghasilkan `fokus-backup-YYYY-MM-DD.json`.
- **Atur → Impor** mengganti data yang ada (konfirmasi dulu).
- **Mulai dari nol** menghapus semuanya lewat dua konfirmasi, lalu membuka onboarding lagi.

## Isi folder

| Path | Isi |
|---|---|
| `index.html` | Shell, sprite ikon SVG, kontainer tab/sheet/toast |
| `app.css` | Semua token, layout, komponen |
| `app.js` | State, streak, matematika uang, analitik, render, aksi, sheet, timer |
| `manifest.webmanifest` | Metadata install + shortcut |
| `sw.js` | Cache-first app shell, versi `fokus-v1.1.8` |
| `vercel.json` | Header cache untuk SW/manifest/font, clean URLs |
| `icons/` | 192, 512, maskable 512, apple-touch 180 |
| `assets/fonts/` | Bricolage Grotesque, Gantari, JetBrains Mono (self-hosted) |
| `PRODUCT.md` | Kebenaran produk, audiens, batasan |
| `DESIGN.md` | Sistem visual dan keputusan desain |
| `tools/` | Alat dev: screenshot, tes fungsional, tes offline |

## Tes (dev)

```powershell
node --check app.js
node --check sw.js
node tools/test.mjs      # 81 cek alur utama (termasuk edit/hapus, analitik, timer, geser kartu, reset)
node tools/offline.mjs   # manifest, SW, cache, reload offline
node tools/shoot.mjs     # screenshot ke tools/review
```

Tes memakai Chrome headless lewat DevTools Protocol; server `8123` harus hidup.
