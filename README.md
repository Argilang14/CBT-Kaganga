# CBT Kaganga — Ujian Online di Server Sekolah

Aplikasi ujian berbasis komputer (CBT) yang berjalan di **satu PC server di sekolah**. Siswa mengerjakan ujian lewat browser di komputer lab atau HP yang tersambung ke WiFi/LAN sekolah. Ujian tidak membutuhkan internet, dan tidak perlu memasang Node.js atau database: cukup satu file `CBT-Sekolah.exe`.

[**Unduh versi terbaru**](https://github.com/Argilang14/CBT-Kaganga/releases/latest) · [Panduan lengkap](PANDUAN.md)

## Fitur

**Untuk siswa**
- Lembar ujian bergaya ANBK: kotak nomor soal (biru = dijawab, kuning = ragu-ragu), tombol perbesar huruf, dan timer.
- Jawaban tersimpan setiap klik. Jika WiFi putus, penyimpanan dicoba lagi otomatis; siswa bisa login ulang dan melanjutkan.
- Berjalan di Chrome/Edge komputer lab dan HP Android murah.

**Untuk guru**
- Soal pilihan ganda A–E dan essay, dengan gambar dan poin per soal. Impor soal dari Excel/CSV.
- Jadwal ujian: ujian terbuka dan tertutup otomatis sesuai jadwal, siswa melihat hitung mundur, dan waktu mengerjakan tidak melewati akhir jadwal.
- Koreksi essay per soal: Benar, Salah, atau skor sendiri, dengan pedoman jawaban.
- Nilai = poin diperoleh ÷ total poin × 100. Unduh nilai ke Excel, analisis butir soal, dan rekap cetak.

**Untuk pengawas**
- Buka/tutup ujian dengan token, pantau siswa tiap 5 detik, tambah waktu, hentikan, dan catatan siswa yang keluar dari halaman ujian.
- **Peta jawaban**: kotak warna per siswa dan per soal, dengan persen benar tiap soal.
- Cetak daftar hadir dan berita acara dengan kop sekolah.

**Untuk admin**
- Peran admin, guru mapel, dan pengawas ruang. Data siswa dari Excel dan cetak kartu login.
- Backup otomatis harian, pulihkan dari file, dan riwayat aktivitas.
- Wajib **Safe Exam Browser** per ujian, dengan file `.seb` dan password keluar yang diatur guru.
- Bisa dibuka dari luar sekolah lewat domain sendiri memakai **Cloudflare Tunnel**.
- **Pembaruan dari panel**: server mendeteksi rilis baru di repo ini dan memasangnya sendiri.

## Memasang di sekolah

1. Unduh `CBT-Sekolah.exe` dari [Releases](https://github.com/Argilang14/CBT-Kaganga/releases/latest).
2. Simpan di folder tetap, misalnya `D:\CBT\` (data disimpan di folder `data` di sebelah exe).
3. Klik dua kali. Jika muncul SmartScreen, pilih **More info → Run anyway**. Izinkan Windows Firewall untuk **Private networks**.
4. Buka alamat yang tampil di jendela server, misalnya `http://192.168.1.10:8080/admin`.
5. Login pertama `admin` / `admin123`, lalu **segera ganti password** di menu Akun Saya.

Siswa membuka alamat yang sama di browser, lalu login dengan NIS dan password dari kartu login. Langkah lengkap ada di [PANDUAN.md](PANDUAN.md).

**Kebutuhan:** Windows 10/11 64-bit untuk PC server. Siswa cukup memakai browser modern di jaringan yang sama.

## Memperbarui aplikasi

Mulai v2.6.0, admin bisa memperbarui dari menu **Pembaruan Aplikasi**. Server mengunduh exe baru, mencocokkan kode SHA-256, membackup data, lalu menyala ulang sendiri. Pembaruan ditolak selama ada siswa yang sedang ujian.

Versi sebelum 2.6.0 diperbarui manual: tutup server, ganti `CBT-Sekolah.exe`, dan biarkan folder `data` di tempatnya.

## Pengembangan

```bash
npm install
node server.js 8080      # jalankan tanpa build (Node.js 24)
node build.js            # buat dist/CBT-Sekolah.exe
```

| Bagian | Isi |
|---|---|
| `server.js` | Server HTTP, API, dan database SQLite bawaan `node:sqlite`. Tanpa dependensi luar. |
| `public/` | Halaman login, lembar ujian siswa, dan panel guru (HTML, CSS, JS biasa, semua aset offline). |
| `build.js` | Menggabungkan server dan halaman menjadi satu exe (Node Single Executable Application). |
| `.github/workflows/rilis.yml` | Membuat exe dan menerbitkan rilis saat tag versi di-push. |

### Menerbitkan versi baru

1. Ubah `const VERSI` di `server.js` dan `version` di `package.json`, misalnya `2.7.0`. Commit dan push.
2. Buat tag yang sama: `git tag v2.7.0` lalu `git push origin v2.7.0`.
3. GitHub Actions membangun exe dan menerbitkan rilis berisi `CBT-Sekolah.exe`, `CBT-Sekolah.exe.sha256`, dan `PANDUAN.md`. Rilis dibatalkan jika tag tidak sama dengan `VERSI`.
4. Server sekolah melihat versi baru saat dinyalakan, tiap 6 jam, atau saat admin menekan **Periksa sekarang**.

Siapa pun yang bisa push tag ke repo ini bisa mengirim pembaruan ke semua sekolah. Lindungi akun GitHub dengan verifikasi dua langkah.

## Data dan privasi

Semua data siswa, soal, dan nilai tersimpan di PC server sekolah (`data/cbt.db`), tidak dikirim ke mana pun. Internet hanya dipakai saat memeriksa dan mengunduh pembaruan. Folder `data/` sengaja tidak dimasukkan ke repo ini.
