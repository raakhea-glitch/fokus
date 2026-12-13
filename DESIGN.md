# DESIGN.md — Fokus

## Dunia

**Struk kasir termal + cap karet di meja yang redup.** Kebiasaan dicentang seperti
cap di kartu loyalitas: tinta oranye, sedikit miring, bunyi "press". Uang tampil
sebagai struk: angka besar, garis putus-putus, meter blok. Tidak ada gradien
dekoratif, tidak ada glassmorphism, tidak ada ilustrasi 3D.

Produk ini *Operate*, bukan *Persuade*: yang menang adalah keterbacaan, jarak
sentuh, dan satu aksi yang jelas.

## Tipografi

| Peran | Font | Pemakaian |
|---|---|---|
| Display | Bricolage Grotesque 700 | wordmark, judul blok, judul fokus, angka timer |
| UI | Gantari 400/700 | teks, label, tombol, isi form |
| Angka | JetBrains Mono 400/700 | tanggal, label eyebrow, semua nominal, meter |

Semua self-hosted (`assets/fonts/`, woff2, `font-display:swap`, unicode-range
latin + latin-ext). Tidak ada request font eksternal.

Aturan: nominal uang selalu mono + `font-variant-numeric: tabular-nums`; jangan
pernah menaruh angka rupiah di font display.

## Warna (light)

| Token | Nilai | Catatan |
|---|---|---|
| `--paper` | `#e9ebe2` | hijau-abu netral, bukan krem default |
| `--paper-2` | `#f4f5ee` | permukaan kartu/struk |
| `--ink` | `#16170f` | teks utama |
| `--ink-2` | `#43443a` | teks sekunder (AA) |
| `--ink-3` | `#5a5a4c` | meta, label, placeholder (AA) |
| `--rule` | `#d3d5c7` | garis rambut |
| `--rule-strong` | `#b5b7a6` | border tombol ghost, garis putus |
| `--accent` | `#c9350f` | cap, aksi utama, peringatan |
| `--accent-ink` | `#fff8f3` | teks di atas accent |

Dark: kertas `#14150f`, permukaan `#1b1c15`, tinta `#f1ede0`, accent `#ff6b3d`.
Tema `auto` mengikuti `prefers-color-scheme`; pilihan tersimpan di state.

Oranye hanya untuk tiga hal: aksi utama, cap selesai, dan angka yang lewat
jatah. Tidak dipakai sebagai dekorasi.

## Bentuk & spasi

- Kolom app: maks **452px**, tinggi `100dvh − 48px`, radius **26px**, border 1px.
- Padding view **22px**; jarak antar-blok 22–28px.
- Kartu & tombol radius **12px**; chip dan tombol kecil **9px**.
- Target sentuh minimal **44px** (tombol utama 52px, ikon 44px).
- Latar meja: titik-titik `radial-gradient` 22px, opasitas 0.55, hanya di desktop.
- Struk memakai `border:1px solid` + bayangan 1px, bukan drop shadow tebal.

## Komponen kunci

- **Week strip** — 7 hari dengan label 3 huruf (Min/Sen/Sel/Rab/Kam/Jum/Sab),
  jadi tidak ada "S" ganda; hari penuh = lingkaran tinta miring −5°; sebagian =
  setengah terisi; hari ini = cincin `accent-soft`. Legenda "Semua / Sebagian /
  Hari ini" tampil di bawah strip.
- **Focus card** — "Satu hal dulu": satu kebiasaan yang belum selesai + tombol
  cap + tombol "Coba N menit" sesuai durasi kebiasaan. Hanya satu, tidak pernah
  daftar. Kalau ada beberapa yang belum selesai, kartu bisa digeser kiri/kanan
  (atau pakai panah dan titik di bawahnya) untuk memilih yang mana dulu; posisi
  "2/3" tampil di kanan atas dan pilihan disimpan sampai ganti hari. Saat
  digeser, kartu mengikuti jari dengan redaman halus; geseran pendek kembali ke
  tengah, geseran jauh atau kibasan cepat berpindah kartu. Tinggi kartu
  dianimasikan saat pindah ke habit yang punya/tidak punya timer, supaya daftar
  kebiasaan di bawahnya tidak melompat. Kebiasaan tanpa timer tetap tidak
  menampilkan tombol timer. Kalau kemarin terlewat,
  kalimat pendamping berubah jadi "Kemarin terlewat. Hari ini mulai lagi." —
  tanpa warna peringatan dan tanpa menyalahkan.
- **Baris kebiasaan** — cap satu tap, lalu pencil kecil 44px di kanan untuk
  membuka sheet ubah (nama, ikon, timer) dan hapus. Tidak ada ikon sampah
  permanen di baris; hapus selalu lewat konfirmasi. Meta menampilkan streak,
  "Kemarin terlewat · mulai lagi", atau "Balik lagi" setelah jeda.
- **Timer** — opsional. Pilihan Tanpa timer / 2/5/10/15 menit saat membuat
  kebiasaan; kebiasaan non-waktu (minum air, minum obat, tidur) memakai tanpa
  timer dan tidak menampilkan tombol timer. Angka di judul ("Baca 10 menit")
  ikut terbaca. Timer besar mono, tombol jeda/ulang memakai durasi yang sama.
- **Stamp** — lingkaran 44px; selesai = isi accent, ikon `accent-ink`, rotasi −7°,
  animasi `press` 420ms.
- **Receipt** — label "Uang aman hari ini", total mono `clamp(32px,10vw,40px)`
  yang bisa diketuk untuk sheet rincian (saldo − tagihan − tabungan) ÷ sisa hari;
  strip hari bulan ini dengan tiga keadaan (lewat, hari ini, sisa) plus legenda,
  garis putus, rincian saldo/masuk/keluar/tagihan/tabungan.
- **Kategori cepat** — di bawah aksi Uang, empat chip kategori yang paling sering
  dipakai membuka form pengeluaran dengan kategori sudah terpilih. Tetap dua tap:
  kategori lalu simpan; angka tetap autofocus.
- **Laporan** — struk bulan ini + grafik batang 14 hari (hari ini accent), track
  kategori, arus masuk/keluar, meter tabungan, satu "catatan pola". Di atasnya
  **ringkasan 7 hari**: satu kalimat positif + tiga angka (centang, hari ada
  progres, disisihkan), bergaya struk dengan garis putus. Bila semua
  pengeluaran 14 hari nol, label hari tertinggi tampil "–", bukan nilai skala.
  Kartu tetap bergaya kertas & garis, bukan kartu dashboard generik.
- **Baris bisa diubah** — transaksi dan tagihan dibuka dari barisnya sendiri;
  sheet sama dengan form tambah, tombol hapus di bawah memakai konfirmasi sheet.
- **Riwayat** — sheet daftar catatan (tanggal + waktu) supaya transaksi lama tetap
  bisa diubah, bukan cuma yang hari ini.
- **Sheet** — bottom sheet, scrim, focus trap, `Escape` menutup kecuali onboarding.
- **Toast** — satu baris, 2.6s, `role=status`.

## Gerak

- Easing utama `cubic-bezier(.16,1,.3,1)` (expo-out). Tidak ada bounce.
- Masuk view: `rise` 260ms, translateY 8px, bertahap 30ms per anak.
- Cap: keyframe `press` (1.22 → 0.92 → 0.95) + rotasi; hanya saat baru selesai.
- Semua transisi ≤ 300ms; `prefers-reduced-motion` mematikan animasi dan transisi.

## Suara (copy)

- Bahasa Indonesia, "kamu", kalimat pendek, tanpa mamah/anda.
- Tidak pernah menyalahkan: "Kemarin bolong. Nggak apa-apa."
- Setelah selesai: "Semua beres. Nggak harus lebih."
- Lewat jatah: "Jatah hari ini lewat Rp X. Besok reset, nggak usah balas dendam."
- Angka selalu diberi konteks: "buat 21 hari lagi", bukan hanya nominal.

## Aksesibilitas

- Kontras teks ≥ 4.5:1 (placeholder ikut `--ink-3`, bukan abu bawaan browser).
- `:focus-visible` outline 2px accent, offset 3px.
- `aria-pressed` pada kebiasaan & chip; `aria-current="page"` pada tab;
  `role="dialog"` + `aria-modal` pada sheet; focus trap + restore.
- Ikon dekoratif `aria-hidden`; tombol ubah/hapus punya `aria-label` berisi nama.
- Tema hanya diubah dari **Atur**; header tidak punya tombol tema yang bisa
  disalahartikan sebagai toggle global.
- Tidak ada status yang hanya dibedakan warna: selesai juga pakai ikon + coret.

## Yang sengaja tidak ada

- Streak yang bisa "putus" total atau badge merah menunggak.
- Dashboard generik, budget per amplop, grafik gradien dekoratif, angka tanpa konteks.
- Login, sinkronisasi, notifikasi push, pelacakan/telemetri.
