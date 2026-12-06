# CBT Sekolah v2.6.2 — Panduan Pemakaian

Aplikasi ujian online (Computer Based Test) yang servernya berjalan di **satu PC server di sekolah**.
Siswa mengerjakan lewat browser (Chrome/Edge/HP Android) yang tersambung ke **WiFi/LAN sekolah yang sama**.
**Tidak butuh internet**, tidak perlu instal Node.js atau database — cukup satu file `CBT-Sekolah.exe`.

---

## 1. Memasang di PC server

1. Buat folder permanen, misalnya `D:\CBT\`, lalu salin `CBT-Sekolah.exe` ke sana.
   (Jangan di folder Downloads/Desktop — data disimpan di samping file exe.)
2. Klik dua kali `CBT-Sekolah.exe`.
   - **"Windows protected your PC"** (SmartScreen) → klik **More info → Run anyway**. Muncul karena aplikasi belum ditandatangani digital.
   - **Windows Firewall** → centang **Private networks** → **Allow access**. Tanpa ini perangkat siswa tidak bisa terhubung.
3. Jendela hitam menampilkan alamat server, misalnya `http://192.168.1.10:8080`. Browser otomatis membuka panel guru.
4. Login pertama: **admin / admin123** → segera ganti lewat menu akun (nama Anda di pojok kiri bawah → **Akun saya & password**).
   Di menu yang sama ada tombol **Keluar**. Klik **logo sekolah** di pojok kiri atas untuk mengecilkan/membesarkan menu samping.

> ⚠️ Jangan tutup jendela hitam selama ujian. Atur PC server agar **tidak sleep** (Settings → System → Power → Sleep: Never).

### Supaya alamat server tidak berubah-ubah
Alamat seperti `192.168.1.10` diberikan router dan bisa berganti setelah PC dinyalakan ulang.
Minta admin jaringan memberi **IP tetap (DHCP reservation)** untuk PC server, atau atur IP statis di
*Settings → Network → Wi-Fi/Ethernet → Edit IP assignment → Manual*.

### Jalan otomatis saat PC server dinyalakan (opsional)
Tekan `Win + R`, ketik `shell:startup`, Enter → buat **shortcut** `CBT-Sekolah.exe` di folder itu.
Untuk mengganti port, tambahkan di *Target* shortcut: `D:\CBT\CBT-Sekolah.exe 8081`.

---

## 2. Peran pengguna

| Peran | Bisa melakukan |
|---|---|
| **Admin / Operator** | Semua: identitas sekolah, akun pengguna, data siswa, semua ujian, backup & pulihkan, riwayat aktivitas |
| **Guru Mapel** | Membuat ujian & soal **miliknya sendiri**, memantau, reset siswa, unduh nilai, analisis soal, cetak dokumen |
| **Pengawas Ruang** | Membuka/menutup ujian, melihat token, memantau, **+ Waktu**, **Hentikan**, cetak daftar hadir & berita acara. **Tidak bisa** melihat soal/kunci jawaban atau mereset siswa |

Admin membuat akun di menu **Pengguna**. Admin juga bisa memindahkan kepemilikan ujian ke guru lain (menu *Atur* pada ujian).

---

## 3. Persiapan awal (Admin)

1. **Identitas Sekolah** — nama, NPSN, alamat, kota, tahun ajaran, semester, kepala sekolah + NIP, dan **logo**.
   Tampil di halaman login, kartu peserta, daftar hadir, berita acara, dan rekap nilai.
   - Bagian **Kop surat** mengatur kop dokumen cetak: baris instansi 1 & 2 (mis. kementerian dan pusat diklat),
     nama sekolah lengkap, baris alamat, dan **logo kanan**. Logo sekolah di atas menjadi logo kiri.
     Kop dicetak dengan garis ganda di bawahnya; ukuran huruf dikecilkan otomatis agar tiap baris muat satu baris di A4.
   - Lihat hasilnya di **Pratinjau** sebelum menyimpan. Pakai file logo yang tajam (PNG latar transparan/putih),
     bukan potongan dari tangkapan layar.
2. **Pengguna** — buat akun untuk guru dan pengawas.
3. **Data Siswa** — tambah manual atau **Impor CSV/Excel** (kolom `nis ; nama ; kelas ; password`, password boleh kosong).
   Lalu **Cetak kartu login** (bisa per kelas).
4. **Data Kelas** — daftar kelas beserta tingkat, wali kelas, jumlah siswa, dan ujian yang terhubung.
   Kelas lama otomatis diambil dari data siswa. Kelas yang belum ada dibuat otomatis saat impor siswa.
   Ganti nama kelas → nama di data siswa dan ujian ikut berubah. **Pindahkan siswa** memindahkan
   seluruh isi kelas (misalnya saat naik kelas). Kelas hanya bisa dihapus bila sudah kosong.

## 4. Membuat ujian (Guru)

- **Ujian & Soal → + Buat ujian**: judul, mapel, kelas (centang kelas dari Data Kelas; **Semua kelas** = semua siswa boleh ikut), durasi, token,
  acak soal/opsi, tampilkan nilai ke siswa.
- **Soal pilihan ganda A–E** atau **Essay**: tambah satu per satu (bisa **pakai gambar**, otomatis diperkecil agar ringan).
  Setiap soal punya **poin** sendiri (bawaan 1). Untuk essay bisa diisi **pedoman jawaban** yang hanya dilihat guru.
- **Impor CSV/Excel** dengan kolom `pertanyaan ; a ; b ; c ; d ; e ; kunci ; poin ; pedoman`.
  Untuk essay, kolom kunci diisi `ESSAY` dan kolom a–e dikosongkan. Kolom poin boleh kosong (= 1 poin).
- **Cara menghitung nilai**: poin yang diperoleh ÷ total poin semua soal × 100.
  Contoh: 20 soal PG × 2 poin + 2 essay × 10 poin = 60 poin. Siswa mendapat 45 poin → nilai 75.
- **Salin ujian** (di menu *Atur*) untuk memakai ulang soal tahun lalu atau membuat versi kelas lain.
- **Jadwal ujian** (di menu *Atur*, bagian *Jadwal ujian*): centang **Buka dan tutup otomatis sesuai jadwal**, lalu isi
  waktu dibuka dan ditutup. Ujian terbuka sendiri pada waktunya dan tertutup sendiri di akhir jadwal.
  - Sebelum jadwal, siswa melihat kartu ujian **Terjadwal** dengan hitung mundur; halaman memuat ulang sendiri saat ujian terbuka.
  - Waktu mengerjakan tidak melewati akhir jadwal. Contoh: jadwal 07.30–09.00, durasi 60 menit, siswa mulai 08.15 → waktunya 45 menit.
  - Setelah jadwal lewat, siswa yang belum mulai tidak bisa mulai lagi. Siswa yang sedang mengerjakan tetap bisa menyelesaikan sisa waktunya.
  - Pengawas tetap bisa menahan ujian dengan mematikan saklar, dan siswa tetap butuh token.
  - *Salin ujian* tidak ikut menyalin jadwal.

## 5. Saat ujian berlangsung (Pengawas)

1. Buka ujian → centang **Dibuka**.
2. Tulis di papan: **alamat server** dan **token**.
3. Siswa: buka alamat → login NIS & password → masukkan token → **Mulai**.
4. Tab **Pantau & Hasil** (diperbarui tiap 5 detik): status, jumlah terjawab, sisa waktu, dan **berapa kali siswa keluar dari halaman ujian**.
   - Setiap kali siswa pindah tab atau aplikasi, saat kembali ia melihat layar peringatan berisi jumlah keluarnya dan harus menekan **Kembali mengerjakan**.
   - Siswa yang baru keluar (2 menit terakhir) atau dikunci ditandai merah dan dinaikkan ke atas daftar.
   - Guru bisa memasang **batas keluar** di *Atur → Siswa keluar dari halaman ujian*: setelah sekian kali, ujian siswa **dikunci** atau **dikumpulkan otomatis**.
     Ujian yang dikunci dibuka pengawas dengan tombol **Buka kunci** di Pantau. Waktu tetap berjalan selama terkunci, jadi tambah waktu bila perlu.
     Setelah kunci dibuka, keluar sekali lagi langsung mengunci kembali. Kejadian kunci dan kumpul otomatis tercatat di Riwayat Aktivitas.
   Tombol **Peta jawaban** menampilkan kotak warna per siswa dan per nomor soal: biru = sudah dijawab (saat masih mengerjakan), hijau = benar, merah = salah, oranye = benar sebagian, kuning = essay belum dikoreksi, garis putus = kosong. Baris paling bawah menunjukkan persen siswa yang benar di tiap soal. Benar/salah baru terlihat setelah siswa mengumpulkan.
   Di layar siswa, nomor soal tampil sebagai kotak seperti ANBK (biru = dijawab, kuning = ragu-ragu), dan siswa bisa memperbesar huruf soal dengan tombol A+.
5. Tab **Cetak Dokumen**: **Daftar hadir** dan **Berita acara** (per kelas, dengan kop sekolah).
6. **Beranda** menampilkan **Ujian hari ini**: ujian yang berlangsung dan terjadwal, jumlah siswa yang mengerjakan, token,
   essay yang menunggu koreksi, dan ujian 7 hari ke depan. Di atasnya ada ringkasan angka dan tombol **aksi cepat**
   (Buat ujian, Tambah siswa, Cetak kartu login, Backup data; isinya menyesuaikan peran).
   Menu **Ujian** diberi titik hijau saat ada ujian berlangsung dan angka jumlah essay yang menunggu koreksi.
7. Panel guru bisa dipakai dari HP: menu ada di bawah layar (Beranda, Ujian, Siswa, **Lainnya**), dan di tab Pantau
   setiap siswa tampil sebagai kartu dengan tombol **Waktu** (tambah waktu) dan **Hentikan**.

Perlindungan untuk siswa: jawaban tersimpan setiap klik (otomatis mencoba lagi jika WiFi putus), bisa login ulang
dan melanjutkan jika HP/browser mati, dikumpulkan otomatis saat waktu habis, satu akun hanya aktif di satu perangkat.

## 6. Setelah ujian (Guru)

- **Koreksi → Pilihan ganda** — tabel tiap soal: kunci, % benar, dan jumlah siswa per pilihan
  (soal dengan benar di bawah 30% ditandai). Tekan **Koreksi** untuk mengganti kunci, menambah pilihan
  lain yang **juga benar**, atau menjadikan soal **bonus** (semua siswa dapat poin). Nilai semua siswa
  langsung dihitung ulang dan perubahan tercatat di Riwayat Aktivitas.
- **Koreksi → Essay** — pilih nomor soal, lalu untuk tiap siswa tekan **Benar** (poin penuh), **Salah** (0),
  atau ketik skor sendiri untuk jawaban yang sebagian benar. Tersimpan langsung, tidak perlu tombol simpan.
  Essay yang tidak dijawab otomatis 0. **Siswa baru melihat nilainya setelah semua essay-nya dikoreksi**;
  di tab Pantau tertulis berapa essay yang belum dikoreksi.
- **Unduh nilai (Excel/CSV)** — nilai 0–100, poin, jumlah benar, waktu, catatan keluar tab.
- **Analisis Soal** — persentase benar tiap butir (Mudah/Sedang/Sulit) dan sebaran pilihan A–E.
  Soal yang hampir semua siswa salah → periksa kunci jawabannya. Jika kunci diperbaiki, **nilai dihitung ulang otomatis**.
- **Cetak rekap nilai** — per kelas dengan kop sekolah, rata-rata kelas, tanda tangan guru & kepala sekolah.

---

## 6a. Safe Exam Browser (SEB)

Safe Exam Browser adalah aplikasi gratis (safeexambrowser.org) yang mengunci komputer selama ujian:
layar penuh, tidak bisa pindah aplikasi, tidak bisa membuka situs lain, dan tidak bisa ditutup tanpa password.

**Menyiapkan (sekali saja):** pasang aplikasi Safe Exam Browser untuk Windows di setiap komputer lab.
Unduh dari situs resminya, safeexambrowser.org.

**Mewajibkan SEB untuk satu ujian (Guru):** buka ujian → **Pengaturan** → bagian *Safe Exam Browser*:

| Pilihan | Artinya |
|---|---|
| Tidak | Ujian boleh dikerjakan di Chrome/Edge biasa (seperti sebelumnya). |
| **Wajib, dan pengaturan SEB dicek** (disarankan) | Hanya SEB yang membuka ujian lewat file .seb dari server ini yang diterima. Browser yang menyamar sebagai SEB ditolak. |
| Wajib, cukup terdeteksi SEB | Cadangan bila cara pertama bermasalah di versi SEB tertentu. Lebih longgar. |

- **Password keluar SEB**: dipegang pengawas untuk menutup SEB sebelum waktunya. Kosongkan agar dibuat otomatis (6 angka).
  Password tampil di halaman ujian untuk guru dan pengawas.
- **Siswa bisa keluar dari SEB sendiri setelah mengumpulkan**: muncul tombol *Selesai, tutup Safe Exam Browser*
  di halaman hasil. Menekannya juga otomatis logout. Bila dimatikan, SEB hanya bisa ditutup dengan password.

**Cara siswa masuk ke ujian SEB** (pilih salah satu):
1. Siswa login di browser biasa → di kartu ujian ada tombol **Buka di Safe Exam Browser** → SEB terbuka di halaman login
   → login lagi → masukkan token → Mulai.
2. Guru menekan **Unduh .seb** di halaman ujian, salin file ke komputer siswa (flashdisk/folder bersama),
   siswa dobel klik file itu.

Bila siswa mencoba mengerjakan di browser biasa, ujian tidak bisa dimulai dan muncul pesan untuk membuka SEB.

> Uji dulu di satu komputer lab sebelum ujian sungguhan. Bila SEB terbuka tetapi muncul pesan
> "pengaturannya bukan untuk ujian ini", pastikan file .seb diunduh dari alamat server yang dipakai siswa
> (misalnya 192.168.1.10:8080, bukan localhost). Bila tetap gagal, pakai pilihan *Wajib, cukup terdeteksi SEB*.

## 6b. Membuka server lewat domain (Cloudflare Tunnel)

Bila domain sekolah dikelola di Cloudflare, server CBT di PC sekolah bisa dibuka dari internet lewat alamat seperti
`https://ujian.namasekolah.sch.id`. Tidak perlu IP publik, tidak perlu membuka port router, dan alamatnya otomatis https.
Cocok untuk **ujian online dari rumah**, **ujian susulan**, dan **guru yang membuat soal dari rumah**.

> **Ujian di sekolah sebaiknya tetap lewat alamat lokal** (yang tertulis besar di Beranda). Lewat domain, setiap jawaban
> berjalan lewat internet: bila internet sekolah putus atau lambat, ujian ikut terganggu.

### Sebelum mulai
- PC server sudah menjalankan CBT Sekolah dari folder tetap (bagian 1), dengan **port tetap**, misalnya `8099`.
  Port ini harus sama persis dengan yang diisi di Cloudflare nanti.
- Bila di PC yang sama sudah ada aplikasi lain (misalnya e-Rapor), pakai **port yang berbeda** untuk CBT.
  Cek port yang sudah terpakai di PowerShell: `netstat -ano | findstr LISTENING`.
- PC server tidak boleh sleep (Settings → System → Power → Sleep: **Never**) dan CBT jalan otomatis saat PC menyala.

### Pilih jalur yang sesuai

**A. Di PC server sudah ada tunnel Cloudflare** (misalnya untuk e-Rapor) → cukup tambah satu hostname.
1. Dasbor Cloudflare → **Zero Trust** → **Networks** → **Tunnels**. Pilih tunnel yang sudah dipakai PC itu → **Configure**
   (atau **Edit**).
2. Buka tab **Public Hostname** (di dasbor baru bernama **Published application routes**) → **Add a public hostname**
   (atau **Add a published application route**).
3. Isi:
   - **Subdomain**: `ujian`
   - **Domain**: domain sekolah
   - **Path**: kosongkan
   - **Service Type**: `HTTP` (bukan HTTPS)
   - **URL**: `localhost:8099`
4. **Save**. Cloudflare membuat catatan DNS `ujian` secara otomatis.
5. **Jangan** menjalankan perintah `cloudflared service install` lagi, dan **jangan** mengubah atau menghapus hostname
   lain di tunnel itu. Aplikasi lain (e-Rapor) tetap berjalan seperti biasa.

> **Mengapa subdomain baru tidak mengganggu aplikasi lain?** Setiap hostname adalah aturan tersendiri:
> `rapor.namasekolah.sch.id` tetap diteruskan ke e-Rapor, `ujian.namasekolah.sch.id` diteruskan ke CBT
> (`localhost:8099`), dan catatan DNS-nya juga terpisah. Yang **bisa** mengganggu aplikasi lain hanyalah:
> 1. membuat tunnel **baru** lalu menjalankan `service install` di PC yang sama, karena satu PC hanya menjalankan satu
>    layanan cloudflared, sehingga tunnel lama bisa tergantikan;
> 2. mengubah atau menghapus hostname aplikasi lain;
> 3. memakai port yang sama dengan aplikasi lain.

**B. Belum ada tunnel di PC server** → buat tunnel baru.
1. Dasbor Cloudflare → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → pilih **Cloudflared**.
   Beri nama, misalnya `cbt-sekolah` → **Save tunnel**.
2. Pilih sistem operasi **Windows**. Salin perintah yang ditampilkan, bentuknya `cloudflared.exe service install eyJ...`.
   Jalankan di **Command Prompt (Run as administrator)** pada PC server.
   Teks `eyJ...` adalah kunci rahasia tunnel: jangan dibagikan atau ditempel di grup.
3. Tunggu sampai status connector di dasbor menjadi **Connected** / **Healthy** → **Next**.
4. Isi hostname seperti langkah A3, lalu **Save**.

### Setelah tunnel jalan
1. Di CBT Sekolah: **Identitas Sekolah → Alamat domain**, isi `ujian.namasekolah.sch.id` (tanpa `https://`). Simpan.
   Alamat domain lalu ikut tampil di Beranda panel guru.
2. Coba buka alamatnya dari HP yang memakai **kuota**, bukan WiFi sekolah.
3. Ganti password admin dan guru dengan yang kuat. Halaman login sekarang bisa dibuka siapa saja di internet.
4. Sebelum ujian online sungguhan, lakukan uji coba singkat dengan beberapa siswa dari rumah.

### Bila tidak bisa dibuka

| Yang muncul | Artinya | Yang dilakukan |
|---|---|---|
| **Error 1033** | Tunnel tidak tersambung ke PC server | Di PC server buka `services.msc` → **Cloudflared agent** → **Start**, Startup type **Automatic**. Pastikan PC menyala dan ada internet. |
| **Error 502 / Bad gateway** | Tunnel tersambung, tetapi CBT tidak menjawab | Pastikan jendela CBT terbuka dan port di Cloudflare sama dengan port CBT. Type harus `HTTP`, bukan `HTTPS`. |
| **DNS_PROBE / situs tidak ditemukan** | Catatan DNS belum ada atau belum menyebar | Cek **DNS → Records**: harus ada `ujian` bertipe CNAME ke `….cfargotunnel.com`, ikon awan oranye (Proxied). Tunggu beberapa menit. |
| Halaman terbuka tapi tidak bisa login | Cookie/https | Pastikan dibuka dengan `https://`, lalu muat ulang halaman. |

### Yang sudah disesuaikan di CBT Sekolah
- Batas salah login dihitung per siswa yang sebenarnya, bukan per tunnel. Satu siswa yang salah password tidak mengunci yang lain.
- Cookie login diberi tanda aman (Secure) bila dibuka lewat https.
- Safe Exam Browser: tombol **Unduh .seb (https://domain)** muncul di halaman ujian, dan pengecekan SEB mode ketat bekerja lewat https.
- Header dari Cloudflare hanya dipercaya bila datang dari `cloudflared` di PC server sendiri, jadi tidak bisa dipalsukan siswa dari jaringan sekolah.

**Keamanan tambahan (opsional):** panel guru bisa dibatasi dengan **Cloudflare Access** (login email) untuk alamat
`ujian.namasekolah.sch.id/admin`, sehingga hanya email guru yang terdaftar yang bisa membuka halaman login guru.

---

## 7. Backup & Pulihkan (Admin)

- **Satu file `.db` berisi seluruh data** (siswa, akun, ujian, soal + gambar, nilai).
- **Otomatis harian** (14 terakhir disimpan) di folder `data\backup\`.
- **Backup pengaman otomatis** dibuat sebelum: menghapus semua siswa, menghapus ujian yang sudah ada nilainya, dan memulihkan.
- **Unduh** backup secara berkala ke flashdisk/Google Drive — jika hardisk PC server rusak, data tetap aman.
- **Pulihkan**: pilih file `.db` → semua data diganti isi backup. Tidak bisa dilakukan saat ada siswa sedang ujian.

**Pindah ke PC server baru:** unduh backup terbaru → pasang exe di PC baru → login admin/admin123 → menu Backup → Pulihkan.

## 8. Riwayat Aktivitas (Admin)

Mencatat siapa melakukan apa: membuka/menutup ujian, mereset siswa, mengubah kunci jawaban, menambah waktu,
menghapus data, mengubah akun, backup/pulihkan.

---

## 8a. Pembaruan Aplikasi (Admin)

Menu **Pembaruan Aplikasi** memeriksa versi terbaru di GitHub (`Argilang14/CBT-Kaganga`, bagian *Releases*).
PC server butuh internet hanya saat memeriksa dan mengunduh; ujian tetap berjalan tanpa internet.

- Server memeriksa sendiri saat dinyalakan dan tiap 6 jam. Jika ada versi baru, Beranda admin menampilkan pemberitahuan.
- Tekan **Pasang vX.Y.Z**. Urutannya: exe baru diunduh, dicocokkan dengan kode SHA-256 dari rilis, data dibackup
  (`sebelum-update_….db` di menu Backup), exe lama diganti, lalu server menyala ulang sendiri di jendela baru. Halaman panel tersambung kembali otomatis.
- Pembaruan **ditolak selama ada siswa yang sedang mengerjakan ujian**. Pasang di luar jam ujian.
- Jika unduhan rusak atau internet putus, pembaruan dibatalkan dan aplikasi lama tetap dipakai.
- Pembaruan manual tetap bisa: unduh `CBT-Sekolah.exe` dari halaman Releases, tutup server, ganti file exe lama (folder `data` tetap).

---

## 9. Masalah umum

| Masalah | Solusi |
|---|---|
| Siswa tidak bisa membuka alamat | Pastikan satu jaringan; izinkan di Firewall (Control Panel → Windows Defender Firewall → Allow an app → CBT-Sekolah → Private). Profil jaringan WiFi harus *Private*. |
| Muncul beberapa alamat | Pakai yang tampil besar di Beranda (Wi-Fi/Ethernet). Alamat VPN/virtual disembunyikan di bawahnya. |
| WiFi memblokir antar-perangkat ("client isolation") | Minta admin jaringan mematikannya, atau pakai access point khusus ujian. |
| "Port sudah dipakai" | Jalankan `CBT-Sekolah.exe 8081`. |
| "Terlalu banyak percobaan salah" | Pengaman login; tunggu 1 menit. |
| Siswa lupa password | Lihat/ubah di **Data Siswa**. Guru lupa password → admin reset di **Pengguna**. |
| Admin lupa password | Tutup server, buka Command Prompt di folder exe: `CBT-Sekolah.exe --reset-admin` → login `admin / admin123`. Data lain aman. |

**Kapasitas:** satu PC biasa sanggup melayani ratusan siswa sekaligus; batasnya biasanya di kekuatan WiFi/access point.

**Pembaruan dari v1:** cukup ganti file exe lama dengan yang baru (folder `data` tetap). Data lama otomatis dipindahkan; akun admin lama tetap berlaku.

---

## Untuk pengembang

- `server.js` — Node.js tanpa dependensi (http + SQLite bawaan `node:sqlite`). `public/` — halaman web (HTML/CSS/JS biasa).
- Jalankan tanpa build: `node server.js [port]` (Node.js ≥ 22.5). Data di `./data`.
- Buat exe: `npm install` lalu `npm run build` → `dist/CBT-Sekolah.exe` (Node Single Executable Application).

### Menerbitkan versi baru (agar sekolah bisa memperbarui dari panel)

1. Ubah `const VERSI` di `server.js` (dan `version` di `package.json`), misalnya `2.7.0`. Commit dan push.
2. Buat tag dengan nomor yang sama lalu push:  `git tag v2.7.0`  →  `git push origin v2.7.0`
3. GitHub Actions (`.github/workflows/rilis.yml`) membuat exe di Windows, menghitung SHA-256, dan menerbitkan rilis
   berisi `CBT-Sekolah.exe`, `CBT-Sekolah.exe.sha256`, dan `PANDUAN.md`. Jika tag tidak sama dengan `VERSI`, rilis dibatalkan.
4. Dalam 6 jam (atau saat admin menekan **Periksa sekarang**), server sekolah melihat versi baru.

Catatan keamanan: siapa pun yang bisa push tag ke repo ini bisa mengirim pembaruan ke semua sekolah. Jaga akun GitHub
dengan verifikasi dua langkah, dan jangan beri akses tulis ke orang lain tanpa perlu.
