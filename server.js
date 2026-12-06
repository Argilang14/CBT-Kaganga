'use strict';
/*
 * CBT Sekolah — server ujian online untuk jaringan lokal (LAN) sekolah.
 * Tanpa dependensi: hanya modul bawaan Node.js (http, sqlite, crypto).
 */
const _emitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  const msg = typeof w === 'string' ? w : (w && w.message) || '';
  if (/SQLite|single-executable/i.test(msg)) return;
  return _emitWarning.call(process, w, ...rest);
};

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { exec } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const zlib = require('node:zlib');

const VERSI = '2.6.3';
let IS_SEA = false;
try { IS_SEA = require('node:sea').isSea(); } catch { /* bukan SEA */ }

const BASE_DIR = IS_SEA ? path.dirname(process.execPath) : __dirname;
// --data <folder> (dipakai versi installer: C:\ProgramData\CBT Sekolah\data). Tanpa itu, data di samping exe.
const argData = (() => { const i = process.argv.indexOf('--data'); return i > 0 ? process.argv[i + 1] : ''; })();
const DATA_DIR = path.resolve(argData || process.env.CBT_DATA || path.join(BASE_DIR, 'data'));
// --layanan: dijalankan Windows di latar belakang (Task Scheduler), tanpa jendela. Keluaran ditulis ke data/server.log.
const LAYANAN = process.argv.includes('--layanan');
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
const DB_PATH = path.join(DATA_DIR, 'cbt.db');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const argPort = process.argv.slice(1).find((a) => /^\d{2,5}$/.test(a));
const PORT = parseInt(argPort || process.env.PORT || '8080', 10);
const NO_BROWSER = LAYANAN || process.argv.includes('--no-browser');
if (LAYANAN) {
  const LOG = path.join(DATA_DIR, 'server.log');
  const tulisLog = (lvl) => (...a) => {
    try {
      if (fs.existsSync(LOG) && fs.statSync(LOG).size > 2 * 1048576) fs.renameSync(LOG, LOG + '.1');
      const t = new Date().toLocaleString('sv-SE').slice(0, 19);
      fs.appendFileSync(LOG, a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ').split('\n').map((b) => `${t} ${lvl} ${b}`).join('\n') + '\n');
    } catch { /* log tidak boleh menghentikan server */ }
  };
  console.log = tulisLog(' '); console.error = tulisLog('!'); console.warn = tulisLog('!');
  process.on('uncaughtException', (e) => { console.error('Galat tak tertangani:', e); process.exit(1); });
}

const ROLE = { admin: 'Admin / Operator', guru: 'Guru Mapel', pengawas: 'Pengawas Ruang' };

// ---------------------------------------------------------------- database
let db;
const stmtCache = new Map();
function st(sql) {
  let s = stmtCache.get(sql);
  if (!s) { s = db.prepare(sql); stmtCache.set(sql, s); }
  return s;
}
const all = (sql, ...p) => st(sql).all(...p);
const get = (sql, ...p) => st(sql).get(...p);
const run = (sql, ...p) => st(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const kolomAda = (tabel, kolom) => db.prepare(`PRAGMA table_info(${tabel})`).all().some((c) => c.name === kolom);
const tabelAda = (tabel) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tabel);

function bukaDB() {
  db = new DatabaseSync(DB_PATH);
  stmtCache.clear();
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(`
  CREATE TABLE IF NOT EXISTS pengguna (
    id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, nama TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'guru', pass TEXT NOT NULL, aktif INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS pengaturan (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS siswa (
    id INTEGER PRIMARY KEY, nis TEXT UNIQUE NOT NULL, nama TEXT NOT NULL,
    kelas TEXT NOT NULL DEFAULT '', pass TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ujian (
    id INTEGER PRIMARY KEY, judul TEXT NOT NULL, mapel TEXT NOT NULL DEFAULT '',
    kelas TEXT NOT NULL DEFAULT '', durasi INTEGER NOT NULL DEFAULT 60,
    token TEXT NOT NULL DEFAULT '', aktif INTEGER NOT NULL DEFAULT 0,
    acak_soal INTEGER NOT NULL DEFAULT 1, acak_opsi INTEGER NOT NULL DEFAULT 0,
    tampil_nilai INTEGER NOT NULL DEFAULT 1, dibuat INTEGER NOT NULL, pembuat_id INTEGER
  );
  CREATE TABLE IF NOT EXISTS soal (
    id INTEGER PRIMARY KEY, ujian_id INTEGER NOT NULL REFERENCES ujian(id) ON DELETE CASCADE,
    urutan INTEGER NOT NULL DEFAULT 0, pertanyaan TEXT NOT NULL, gambar TEXT NOT NULL DEFAULT '',
    a TEXT NOT NULL DEFAULT '', b TEXT NOT NULL DEFAULT '', c TEXT NOT NULL DEFAULT '',
    d TEXT NOT NULL DEFAULT '', e TEXT NOT NULL DEFAULT '', kunci TEXT NOT NULL DEFAULT 'A'
  );
  CREATE TABLE IF NOT EXISTS peserta (
    id INTEGER PRIMARY KEY, ujian_id INTEGER NOT NULL REFERENCES ujian(id) ON DELETE CASCADE,
    siswa_id INTEGER NOT NULL REFERENCES siswa(id) ON DELETE CASCADE,
    mulai INTEGER NOT NULL, batas INTEGER NOT NULL, selesai INTEGER,
    urutan_soal TEXT NOT NULL, urutan_opsi TEXT NOT NULL DEFAULT '{}',
    jawaban TEXT NOT NULL DEFAULT '{}', ragu TEXT NOT NULL DEFAULT '{}',
    benar INTEGER, nilai REAL, keluar_tab INTEGER NOT NULL DEFAULT 0,
    UNIQUE (ujian_id, siswa_id)
  );
  CREATE TABLE IF NOT EXISTS gambar (
    id INTEGER PRIMARY KEY, kode TEXT UNIQUE NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, dibuat INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sesi (
    token TEXT PRIMARY KEY, role TEXT NOT NULL, uid INTEGER NOT NULL, dibuat INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS aktivitas (
    id INTEGER PRIMARY KEY, waktu INTEGER NOT NULL, pengguna TEXT NOT NULL, aksi TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_soal_ujian ON soal(ujian_id);
  CREATE INDEX IF NOT EXISTS idx_peserta_ujian ON peserta(ujian_id);
  `);
  // --- migrasi dari versi 1
  if (!kolomAda('ujian', 'pembuat_id')) db.exec('ALTER TABLE ujian ADD COLUMN pembuat_id INTEGER');
  if (!kolomAda('soal', 'gambar')) db.exec("ALTER TABLE soal ADD COLUMN gambar TEXT NOT NULL DEFAULT ''");
  // --- migrasi v2.1: soal essay, poin per soal, skor koreksi manual
  if (!kolomAda('soal', 'tipe')) db.exec("ALTER TABLE soal ADD COLUMN tipe TEXT NOT NULL DEFAULT 'pg'");
  if (!kolomAda('soal', 'poin')) db.exec('ALTER TABLE soal ADD COLUMN poin REAL NOT NULL DEFAULT 1');
  if (!kolomAda('soal', 'pedoman')) db.exec("ALTER TABLE soal ADD COLUMN pedoman TEXT NOT NULL DEFAULT ''");
  if (!kolomAda('peserta', 'skor')) db.exec("ALTER TABLE peserta ADD COLUMN skor TEXT NOT NULL DEFAULT '{}'");
  // --- migrasi v2.2: Safe Exam Browser per ujian
  if (!kolomAda('ujian', 'seb_mode')) {
    db.exec(`ALTER TABLE ujian ADD COLUMN seb_mode INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE ujian ADD COLUMN seb_pass TEXT NOT NULL DEFAULT '';
      ALTER TABLE ujian ADD COLUMN seb_keluar INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE ujian ADD COLUMN seb_kunci TEXT NOT NULL DEFAULT '';
      ALTER TABLE ujian ADD COLUMN seb_config_key TEXT NOT NULL DEFAULT '';`);
  }
  if (!kolomAda('sesi', 'seb')) db.exec("ALTER TABLE sesi ADD COLUMN seb TEXT NOT NULL DEFAULT ''");
  // --- migrasi v2.6.3: password masuk SEB (file .seb terenkripsi; kosong = tanpa password)
  if (!kolomAda('ujian', 'seb_pass_masuk')) db.exec("ALTER TABLE ujian ADD COLUMN seb_pass_masuk TEXT NOT NULL DEFAULT ''");
  // seb_buka: 'siswa' = siswa membuka SEB dari akunnya; 'guru' = hanya dari file .seb yang disiapkan guru/pengawas
  if (!kolomAda('ujian', 'seb_buka')) db.exec("ALTER TABLE ujian ADD COLUMN seb_buka TEXT NOT NULL DEFAULT 'siswa'");
  // --- migrasi v2.6.1: jadwal ujian
  if (!kolomAda('ujian', 'jadwal_mulai')) {
    db.exec(`ALTER TABLE ujian ADD COLUMN jadwal_mulai INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE ujian ADD COLUMN jadwal_selesai INTEGER NOT NULL DEFAULT 0;`);
  }
  // --- migrasi v2.6.1: batas keluar tab (0 = tidak dibatasi), lalu kunci atau kumpulkan otomatis
  if (!kolomAda('ujian', 'batas_keluar')) {
    db.exec(`ALTER TABLE ujian ADD COLUMN batas_keluar INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE ujian ADD COLUMN aksi_keluar TEXT NOT NULL DEFAULT 'kunci';`);
  }
  if (!kolomAda('peserta', 'terkunci')) {
    db.exec(`ALTER TABLE peserta ADD COLUMN terkunci INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE peserta ADD COLUMN keluar_terakhir INTEGER NOT NULL DEFAULT 0;`);
  }
  // --- migrasi v2.6.2: data kelas (dihubungkan ke siswa dan ujian lewat nama kelas)
  if (!tabelAda('kelas')) {
    db.exec(`CREATE TABLE kelas (id INTEGER PRIMARY KEY, nama TEXT UNIQUE NOT NULL COLLATE NOCASE,
      tingkat TEXT NOT NULL DEFAULT '', wali TEXT NOT NULL DEFAULT '')`);
    const nama = new Set(all("SELECT DISTINCT kelas FROM siswa WHERE kelas <> ''").map((r) => r.kelas.trim()));
    for (const u of all("SELECT kelas FROM ujian WHERE kelas <> ''")) u.kelas.split(',').map((x) => x.trim()).filter(Boolean).forEach((k) => nama.add(k));
    for (const k of nama) run('INSERT OR IGNORE INTO kelas (nama, tingkat) VALUES (?, ?)', k, (k.match(/^\d+|^[XVI]+(?=\b|[^A-Z])/i) || [''])[0].toUpperCase());
  }
  // --- migrasi v2.6.2: koreksi pilihan ganda (kunci tambahan yang juga dianggap benar, soal bonus)
  if (!kolomAda('soal', 'kunci_alt')) {
    db.exec(`ALTER TABLE soal ADD COLUMN kunci_alt TEXT NOT NULL DEFAULT '';
      ALTER TABLE soal ADD COLUMN bonus INTEGER NOT NULL DEFAULT 0;`);
  }
  if (tabelAda('admin')) {
    tx(() => {
      db.exec(`INSERT OR IGNORE INTO pengguna (username, nama, role, pass)
               SELECT username, 'Administrator', 'admin', pass FROM admin`);
      db.exec("DELETE FROM sesi WHERE role = 'admin'");
      db.exec('DROP TABLE admin');
    });
  }
  if (!get('SELECT id FROM pengguna LIMIT 1')) {
    run("INSERT INTO pengguna (username, nama, role, pass) VALUES ('admin', 'Administrator', 'admin', ?)", hashPass('admin123'));
  }
  run('DELETE FROM sesi WHERE dibuat < ?', Date.now() - 86400_000);
}

function hashPass(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(p), salt, 32).toString('hex');
}
function cekPass(p, h) {
  const [salt, key] = String(h).split(':');
  if (!salt || !key) return false;
  const a = crypto.scryptSync(String(p), salt, 32);
  const b = Buffer.from(key, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function acakKata(n = 6) {
  const huruf = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(n)) s += huruf[b % huruf.length];
  return s;
}
function acak(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

bukaDB();

if (process.argv.includes('--reset-admin')) {
  const a = get("SELECT id FROM pengguna WHERE role = 'admin' ORDER BY id LIMIT 1");
  if (a) run("UPDATE pengguna SET username = 'admin', pass = ?, aktif = 1 WHERE id = ?", hashPass('admin123'), a.id);
  else run("INSERT INTO pengguna (username, nama, role, pass) VALUES ('admin', 'Administrator', 'admin', ?)", hashPass('admin123'));
  run("DELETE FROM sesi WHERE role = 'staf'");
  if (process.argv.includes('--keluar')) { console.log('  Login admin direset ke admin / admin123.'); db.close(); process.exit(0); } // dipakai layanan.ps1 -Aksi reset-admin
  console.log('\n  Login admin direset ke  admin / admin123  — segera ganti setelah masuk.\n');
}

// ---------------------------------------------------------------- pengaturan & aktivitas
// kop_*: isi kop surat cetakan (baris instansi di atas nama sekolah, nama lengkap, baris alamat); logo2 = logo kanan kop.
const IDENTITAS = ['nama_sekolah', 'npsn', 'alamat', 'kota', 'tahun_ajaran', 'semester', 'kepala_sekolah', 'nip_kepala', 'logo', 'domain',
  'kop_baris1', 'kop_baris2', 'kop_nama', 'kop_alamat', 'logo2'];
function identitas() {
  const o = Object.fromEntries(IDENTITAS.map((k) => [k, '']));
  for (const r of all('SELECT key, value FROM pengaturan')) if (r.key in o) o[r.key] = r.value;
  if (!o.nama_sekolah) o.nama_sekolah = 'Nama Sekolah';
  o.logo_url = o.logo ? `/gambar/${o.logo}` : '';
  o.logo2_url = o.logo2 ? `/gambar/${o.logo2}` : '';
  return o;
}
function catat(ctx, aksi) {
  const siapa = ctx.user ? `${ctx.user.nama || ctx.user.username} (${ctx.user.username})` : 'sistem';
  run('INSERT INTO aktivitas (waktu, pengguna, aksi) VALUES (?, ?, ?)', Date.now(), siapa, aksi);
}

// ---------------------------------------------------------------- penilaian
const OPSI = ['A', 'B', 'C', 'D', 'E'];
const bulat2 = (x) => Math.round(x * 100) / 100;
const poinSoal = (s) => (s.poin > 0 ? s.poin : 1);
// Nilai = poin yang diperoleh / total poin × 100.
// Pilihan ganda dinilai otomatis; essay memakai skor dari guru (essay kosong otomatis 0).
// Jawaban PG benar bila sama dengan kunci atau salah satu kunci tambahan. Soal bonus: semua siswa mendapat poinnya.
function benarPG(s, jawab) {
  if (s.bonus) return true;
  return !!jawab && (jawab === s.kunci || String(s.kunci_alt || '').includes(jawab));
}
function hitungNilai(p) {
  const soal = all('SELECT id, tipe, kunci, kunci_alt, bonus, poin FROM soal WHERE ujian_id = ?', p.ujian_id);
  const jaw = JSON.parse(p.jawaban || '{}');
  const skor = JSON.parse(p.skor || '{}');
  let benar = 0, dapat = 0, totalPoin = 0, belum = 0;
  for (const s of soal) {
    const poin = poinSoal(s);
    totalPoin += poin;
    if (s.tipe === 'essay') {
      if (skor[s.id] != null) {
        const k = Math.max(0, Math.min(poin, Number(skor[s.id]) || 0));
        dapat += k;
        if (k >= poin) benar++;
      } else if (String(jaw[s.id] || '').trim()) belum++;
    } else if (benarPG(s, jaw[s.id])) { benar++; dapat += poin; }
  }
  const nilai = totalPoin ? bulat2((dapat / totalPoin) * 100) : 0;
  return { benar, nilai, total: soal.length, dapat: bulat2(dapat), total_poin: bulat2(totalPoin), belum_dikoreksi: belum };
}
function selesaikan(p, waktu = Math.min(Date.now(), p.batas)) {
  const { benar, nilai } = hitungNilai(p);
  run('UPDATE peserta SET selesai = ?, benar = ?, nilai = ? WHERE id = ? AND selesai IS NULL', waktu, benar, nilai, p.id);
  return get('SELECT * FROM peserta WHERE id = ?', p.id);
}
// ---------------------------------------------------------------- Safe Exam Browser (SEB)
// seb_mode: 0 = tidak wajib, 1 = wajib + cek Config Key (ketat), 2 = wajib, cukup terdeteksi SEB (dasar).
// File .seb dibuat server (plist XML tanpa enkripsi). Config Key dihitung dengan algoritma resmi SEB:
// pengaturan tanpa originatorVersion → JSON dengan kunci terurut (tanpa beda huruf besar/kecil) → SHA-256.
// SEB mengirim header X-SafeExamBrowser-ConfigKeyHash = SHA-256(URL lengkap + Config Key).
const SEB_KELUAR = '/seb/keluar';
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
function sebPengaturan(u, host, https = false) {
  const base = `${https ? 'https' : 'http'}://${host}`;
  const o = {
    originatorVersion: `CBT-Sekolah_${VERSI}`,
    startURL: `${base}/?ujian=${u.id}`,
    sebConfigPurpose: 0,           // 0 = memulai ujian
    sendBrowserExamKey: true,      // kirim header Config Key / Browser Exam Key
    allowQuit: true,
    browserViewMode: 1,            // layar penuh
    showReloadButton: true,
    showTime: true,
    allowSpellCheck: false,
  };
  if (u.seb_pass) o.hashedQuitPassword = sha256(u.seb_pass);
  if (u.seb_keluar) { o.quitURL = base + SEB_KELUAR; o.quitURLConfirm = false; }
  return o;
}
function sebJSON(v) {
  if (Array.isArray(v)) return '[' + v.map(sebJSON).join(',') + ']';
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).sort((a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + sebJSON(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}
function sebConfigKey(o) { const c = { ...o }; delete c.originatorVersion; return sha256(sebJSON(c)); }
function sebPlist(o) {
  const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const nilai = (v) => typeof v === 'boolean' ? (v ? '<true/>' : '<false/>')
    : Number.isInteger(v) ? `<integer>${v}</integer>` : `<string>${x(v)}</string>`;
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
    + '<plist version="1.0">\n<dict>\n'
    + Object.keys(o).map((k) => `  <key>${x(k)}</key>\n  ${nilai(o[k])}\n`).join('')
    + '</dict>\n</plist>\n';
}
// File .seb berpassword, format resmi SEB: gzip( "pswd" + RNCryptor( gzip(plist XML) ) ).
// RNCryptor versi 2 seperti yang ditulis SEB untuk Windows: [2, 1] + salt enkripsi (8) + salt HMAC (8) + IV (16)
// + AES-256-CBC + HMAC-SHA256 atas semua byte sebelumnya. Kunci dari PBKDF2-SHA1, 10.000 putaran.
function rncEnkripsi(data, password, versi = 2, garam = {}) {
  const sE = garam.enc || crypto.randomBytes(8), sH = garam.hmac || crypto.randomBytes(8), iv = garam.iv || crypto.randomBytes(16);
  const kE = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), sE, 10000, 32, 'sha1');
  const kH = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), sH, 10000, 32, 'sha1');
  const c = crypto.createCipheriv('aes-256-cbc', kE, iv);
  const isi = Buffer.concat([Buffer.from([versi, 1]), sE, sH, iv, c.update(data), c.final()]);
  return Buffer.concat([isi, crypto.createHmac('sha256', kH).update(isi).digest()]);
}
function sebFile(u, host, https) {
  const xml = sebPlist(sebPengaturan(u, host, https));
  if (!u.seb_pass_masuk) return xml;
  const terenkripsi = rncEnkripsi(zlib.gzipSync(Buffer.from(xml, 'utf8')), u.seb_pass_masuk);
  return zlib.gzipSync(Buffer.concat([Buffer.from('pswd', 'latin1'), terenkripsi]));
}
const hostAman = (h) => /^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(String(h || '')) ? String(h) : '';
// Periksa header SEB pada sebuah permintaan. Hasil: { d: SEB terdeteksi, u: [id ujian yang Config Key-nya cocok] }
function sebPeriksa(req) {
  const ua = String(req.headers['user-agent'] || '');
  const ckh = String(req.headers['x-safeexambrowser-configkeyhash'] || '').trim().toLowerCase();
  const rh = req.headers['x-safeexambrowser-requesthash'];
  const hasil = { d: /\bSEB\//i.test(ua) || !!ckh || !!rh ? 1 : 0, u: [] };
  const host = hostAman(req.headers.host);
  const https = infoKlien(req).https;
  if (ckh && host) {
    const url = `${https ? 'https' : 'http'}://${host}${req.url}`;
    for (const u of all('SELECT * FROM ujian WHERE seb_mode > 0')) {
      const kunci = [sebConfigKey(sebPengaturan(u, host, https)),
        ...String(u.seb_config_key || '').split(/[\s,;]+/).filter((k) => /^[a-f0-9]{64}$/i.test(k)).map((k) => k.toLowerCase())];
      if (kunci.some((k) => sha256(url + k) === ckh)) hasil.u.push(u.id);
    }
  }
  return hasil;
}
// Catat hasil pemeriksaan ke sesi siswa (digabung, tidak pernah diturunkan dalam satu sesi).
function sebCatat(sesi, req) {
  if (!sesi || sesi.role !== 'siswa') return;
  const baru = sebPeriksa(req);
  if (!baru.d && !baru.u.length) return;
  const lama = JSON.parse(sesi.seb || '{}');
  const gabung = { d: lama.d || baru.d ? 1 : 0, u: [...new Set([...(lama.u || []), ...baru.u])] };
  const s = JSON.stringify(gabung);
  if (s !== sesi.seb) { run('UPDATE sesi SET seb = ? WHERE token = ?', s, sesi.token); sesi.seb = s; }
}
function sebLolos(sesi, u) {
  if (!u.seb_mode) return true;
  const s = JSON.parse((sesi && sesi.seb) || '{}');
  return u.seb_mode === 2 ? !!s.d : (s.u || []).includes(u.id);
}
function cekSEB(ctx, u) {
  if (sebLolos(ctx.sesi, u)) return;
  const s = JSON.parse(ctx.sesi.seb || '{}');
  if (u.seb_buka === 'guru') fail(403, s.d
    ? 'Safe Exam Browser yang terbuka bukan untuk ujian ini. Minta pengawas membuka file .seb ujian ini.'
    : 'Ujian ini dikerjakan di Safe Exam Browser yang dibukakan pengawas. Tunggu arahan pengawas.');
  fail(403, s.d
    ? 'Safe Exam Browser terdeteksi, tetapi pengaturannya bukan untuk ujian ini. Tutup SEB, lalu buka ujian lewat tombol "Buka di Safe Exam Browser".'
    : 'Ujian ini wajib dikerjakan di aplikasi Safe Exam Browser. Tekan tombol "Buka di Safe Exam Browser" di daftar ujian.');
}

// ---------------------------------------------------------------- jadwal ujian
// jadwal_mulai/jadwal_selesai (ms, 0 = tanpa jadwal). Ujian berjadwal terbuka otomatis di dalam rentang
// jadwal selama saklar "aktif" menyala; pengawas tetap bisa menutupnya kapan saja.
function adaJadwal(u) { return !!(u.jadwal_mulai && u.jadwal_selesai); }
function fasePerJadwal(u, now = Date.now()) {
  if (!adaJadwal(u)) return null;
  return now < u.jadwal_mulai ? 'akan' : now >= u.jadwal_selesai ? 'lewat' : 'berlangsung';
}
function ujianTerbuka(u, now = Date.now()) {
  if (!u.aktif) return false;
  const f = fasePerJadwal(u, now);
  return f === null || f === 'berlangsung';
}
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function waktuID(ms) {
  const d = new Date(ms), z = (n) => String(n).padStart(2, '0');
  return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()} pukul ${z(d.getHours())}.${z(d.getMinutes())}`;
}

const GRACE_MS = 10_000;
function cekWaktuHabis(p) {
  if (p && p.selesai == null && Date.now() > p.batas + GRACE_MS) return selesaikan(p);
  return p;
}
setInterval(() => {
  try { for (const p of all('SELECT * FROM peserta WHERE selesai IS NULL AND batas < ?', Date.now() - GRACE_MS)) selesaikan(p); }
  catch (e) { console.error(e); }
}, 30_000).unref();

// ---------------------------------------------------------------- backup
function stempel() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}
function buatBackup(jenis) {
  const nama = `${jenis}_${stempel()}.db`;
  const file = path.join(BACKUP_DIR, nama);
  db.prepare('VACUUM INTO ?').run(file);
  return nama;
}
function daftarBackup() {
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).map((f) => {
    const s = fs.statSync(path.join(BACKUP_DIR, f));
    return { nama: f, ukuran: s.size, waktu: s.mtimeMs };
  }).sort((a, b) => b.waktu - a.waktu);
}
function backupOtomatis() {
  try {
    const hariIni = stempel().slice(0, 10);
    const ada = daftarBackup().filter((b) => b.nama.startsWith('otomatis_'));
    if (!ada.some((b) => b.nama.startsWith(`otomatis_${hariIni}`))) buatBackup('otomatis');
    for (const b of daftarBackup().filter((x) => x.nama.startsWith('otomatis_')).slice(14)) fs.rmSync(path.join(BACKUP_DIR, b.nama), { force: true });
  } catch (e) { console.error('Backup otomatis gagal:', e.message); }
}
setInterval(backupOtomatis, 60 * 60_000).unref();
function pulihkan(buf) {
  if (buf.length < 100 || buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\0') throw new HttpErr(400, 'File bukan backup CBT Sekolah (.db)');
  const tmp = path.join(DATA_DIR, 'pulihkan-sementara.db');
  fs.writeFileSync(tmp, buf);
  try {
    const t = new DatabaseSync(tmp, { readOnly: true });
    const n = t.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name IN ('siswa','ujian','soal','peserta')").get().n;
    const cek = t.prepare('PRAGMA quick_check').get();
    t.close();
    if (n !== 4) throw new HttpErr(400, 'File ini bukan backup CBT Sekolah');
    if (Object.values(cek)[0] !== 'ok') throw new HttpErr(400, 'File backup rusak');
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e instanceof HttpErr ? e : new HttpErr(400, 'File backup tidak bisa dibaca');
  }
  const cadangan = buatBackup('sebelum-pulihkan');
  db.close();
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + ext, { force: true });
  fs.renameSync(tmp, DB_PATH);
  bukaDB();
  return cadangan;
}

// ---------------------------------------------------------------- gambar
const MIME_GAMBAR = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
function jenisGambar(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.subarray(0, 3).toString('latin1') === 'GIF') return 'gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}
function simpanGambar(dataUrl) {
  const m = /^data:[^;]+;base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!m) fail(400, 'Data gambar tidak valid');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 3 * 1024 * 1024) fail(400, 'Ukuran gambar maksimal 3 MB');
  const j = jenisGambar(buf);
  if (!j) fail(400, 'Format gambar harus PNG, JPG, GIF, atau WEBP');
  const kode = crypto.randomBytes(10).toString('hex') + '.' + j;
  run('INSERT INTO gambar (kode, mime, data, dibuat) VALUES (?, ?, ?, ?)', kode, MIME_GAMBAR[j], buf, Date.now());
  return kode;
}
function bersihkanGambar() {
  // hapus gambar yang tidak dipakai soal/logo dan sudah berumur > 1 hari
  run(`DELETE FROM gambar WHERE dibuat < ? AND kode NOT IN (SELECT gambar FROM soal WHERE gambar <> '')
    AND kode NOT IN (SELECT value FROM pengaturan WHERE key IN ('logo', 'logo2'))`, Date.now() - 86400_000);
}

// ---------------------------------------------------------------- CSV
function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';'
    : (firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}
function csvCell(v, sep) {
  const s = v == null ? '' : String(v);
  return /["\n\r]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// ---------------------------------------------------------------- HTTP util
class HttpErr extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpErr(code, msg); };

function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpErr(413, 'Data terlalu besar')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJSON(req) {
  const raw = (await readRaw(req, 15 * 1024 * 1024)).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new HttpErr(400, 'JSON tidak valid'); }
}
function sendJSON(res, code, obj, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
}

// pembatasan percobaan login (per alamat IP)
const gagalLogin = new Map();
function cekBatasLogin(ip) {
  const g = gagalLogin.get(ip);
  if (g && g.n >= 8 && Date.now() - g.t < 60_000) fail(429, 'Terlalu banyak percobaan salah. Tunggu 1 menit.');
}
function catatGagal(ip) {
  const g = gagalLogin.get(ip);
  if (!g || Date.now() - g.t > 60_000) gagalLogin.set(ip, { n: 1, t: Date.now() });
  else { g.n++; g.t = Date.now(); }
}

// ---------------------------------------------------------------- aset statis
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const EMBEDDED = globalThis.__CBT_ASSETS__ || null; // diisi saat build .exe
function aset(nama) {
  if (EMBEDDED) return EMBEDDED[nama] ?? null;
  try { return fs.readFileSync(path.join(__dirname, 'public', nama), 'utf8'); } catch { return null; }
}
const HALAMAN = { '/': 'index.html', '/admin': 'admin.html', '/siswa': 'siswa.html', '/style.css': 'style.css', '/common.js': 'common.js', '/favicon.svg': 'favicon.svg' };

// ---------------------------------------------------------------- rute
// role rute: null = publik, 'siswa', 'staf' (semua pegawai), 'kelola' (admin & guru), 'admin'
const routes = [];
const route = (method, pattern, role, handler) => routes.push({ method, pattern, role, handler });
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : fail(400, 'ID tidak valid'); };
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const teks = (v, max = 200) => String(v ?? '').trim().slice(0, max);

// ---------------------------------------------------------------- di balik Cloudflare Tunnel
// cloudflared berjalan di PC server ini, jadi permintaan dari internet datang dari 127.0.0.1.
// Header dari Cloudflare (IP asli, https) HANYA dipercaya bila datang dari loopback,
// supaya siswa di jaringan sekolah tidak bisa memalsukannya.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
function infoKlien(req) {
  const asal = req.socket.remoteAddress || '';
  const cfIp = req.headers['cf-connecting-ip'], xff = req.headers['x-forwarded-for'];
  if (!LOOPBACK.has(asal) || !(cfIp || xff)) return { ip: asal, https: false, proxy: false };
  const ip = String(cfIp || String(xff).split(',')[0]).trim() || asal;
  let https = String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  try { if (!https && req.headers['cf-visitor']) https = JSON.parse(req.headers['cf-visitor']).scheme === 'https'; } catch { /* abaikan */ }
  return { ip, https, proxy: true };
}

function buatSesi(ctx, role, uid) {
  const token = crypto.randomBytes(24).toString('hex');
  run('INSERT INTO sesi (token, role, uid, dibuat) VALUES (?, ?, ?, ?)', token, role, uid, Date.now());
  const secure = infoKlien(ctx.req).https ? '; Secure' : '';
  ctx.res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secure}`);
}

// akses ujian: 'kelola' = admin / guru pemilik; 'pantau' = juga pengawas
function aksesUjian(ctx, id, mode) {
  const u = get('SELECT * FROM ujian WHERE id = ?', num(id)) || fail(404, 'Ujian tidak ditemukan');
  const r = ctx.user.role;
  if (r === 'admin') return u;
  if (r === 'guru' && u.pembuat_id === ctx.user.id) return u;
  if (mode === 'pantau' && r === 'pengawas') return u;
  fail(403, 'Anda tidak berwenang atas ujian ini');
}
function aksesPeserta(ctx, id, mode) {
  const p = get('SELECT * FROM peserta WHERE id = ?', num(id)) || fail(404, 'Peserta tidak ditemukan');
  const u = aksesUjian(ctx, p.ujian_id, mode);
  const s = get('SELECT nama FROM siswa WHERE id = ?', p.siswa_id);
  return { p, u, nama: s ? s.nama : '?' };
}

// --- publik
route('GET', /^\/api\/identitas$/, null, async () => {
  const i = identitas();
  return { nama_sekolah: i.nama_sekolah, alamat: i.alamat, kota: i.kota, npsn: i.npsn, tahun_ajaran: i.tahun_ajaran,
    semester: i.semester, kepala_sekolah: i.kepala_sekolah, nip_kepala: i.nip_kepala, logo_url: i.logo_url, versi: VERSI,
    kop_baris1: i.kop_baris1, kop_baris2: i.kop_baris2, kop_nama: i.kop_nama, kop_alamat: i.kop_alamat, logo2_url: i.logo2_url };
});

// --- auth
route('POST', /^\/api\/login$/, null, async (ctx) => {
  const ip = infoKlien(ctx.req).ip;
  cekBatasLogin(ip);
  const { role, username, password } = await ctx.body();
  const u = teks(username, 100);
  if (role === 'staf' || role === 'admin') {
    const a = get('SELECT * FROM pengguna WHERE username = ? COLLATE NOCASE', u);
    if (!a || !cekPass(password || '', a.pass)) { catatGagal(ip); fail(401, 'Username atau password salah'); }
    if (!a.aktif) fail(403, 'Akun ini dinonaktifkan. Hubungi admin.');
    buatSesi(ctx, 'staf', a.id);
    gagalLogin.delete(ip);
    return { ok: true, redirect: '/admin' };
  }
  const s = get('SELECT * FROM siswa WHERE nis = ?', u);
  if (!s || String(password || '') !== s.pass) { catatGagal(ip); fail(401, 'NIS atau password salah'); }
  run("DELETE FROM sesi WHERE role = 'siswa' AND uid = ?", s.id); // satu siswa = satu perangkat
  buatSesi(ctx, 'siswa', s.id);
  gagalLogin.delete(ip);
  return { ok: true, redirect: '/siswa' };
});
route('POST', /^\/api\/logout$/, null, async (ctx) => {
  if (ctx.sesi) run('DELETE FROM sesi WHERE token = ?', ctx.sesi.token);
  ctx.res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  return { ok: true };
});
route('GET', /^\/api\/me$/, null, async (ctx) => {
  if (!ctx.sesi) return { role: null };
  if (ctx.sesi.role === 'staf') {
    const a = get('SELECT id, username, nama, role FROM pengguna WHERE id = ? AND aktif = 1', ctx.sesi.uid);
    return a ? { role: 'staf', user: { ...a, role_nama: ROLE[a.role] } } : { role: null };
  }
  const s = get('SELECT id, nis, nama, kelas FROM siswa WHERE id = ?', ctx.sesi.uid);
  return s ? { role: 'siswa', user: s, di_seb: !!JSON.parse(ctx.sesi.seb || '{}').d } : { role: null };
});
route('POST', /^\/api\/staf\/password$/, 'staf', async (ctx) => {
  const { lama, baru } = await ctx.body();
  const a = get('SELECT * FROM pengguna WHERE id = ?', ctx.user.id);
  if (!cekPass(lama || '', a.pass)) fail(400, 'Password lama salah');
  if (String(baru || '').length < 6) fail(400, 'Password baru minimal 6 karakter');
  run('UPDATE pengguna SET pass = ? WHERE id = ?', hashPass(baru), a.id);
  run("DELETE FROM sesi WHERE role = 'staf' AND uid = ? AND token <> ?", a.id, ctx.sesi.token);
  catat(ctx, 'Mengganti password sendiri');
  return { ok: true };
});

// --- info server
const ADAPTOR_VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Tailscale|ZeroTier|Hamachi|docker|Loopback|Bluetooth|vpn|tun|tap/i;
function alamatLAN() {
  const out = [];
  for (const [nama, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue;
      out.push({ nama, ip: i.address, virtual: ADAPTOR_VIRTUAL.test(nama) });
    }
  }
  return out.sort((a, b) => a.virtual - b.virtual);
}
// Agenda beranda: ujian yang berjalan atau terjadwal hari ini, ujian 7 hari ke depan, dan essay yang menunggu koreksi.
route('GET', /^\/api\/staf\/agenda$/, 'staf', async (ctx) => {
  const now = Date.now();
  const awal = new Date(now); awal.setHours(0, 0, 0, 0);
  const akhir = awal.getTime() + 86400000, pekan = awal.getTime() + 8 * 86400000;
  const filter = ctx.user.role === 'guru' ? 'WHERE u.pembuat_id = ' + ctx.user.id : '';
  const list = all(`SELECT u.id, u.judul, u.mapel, u.kelas, u.durasi, u.token, u.aktif, u.jadwal_mulai, u.jadwal_selesai, u.pembuat_id,
      (SELECT COUNT(*) FROM soal s WHERE s.ujian_id = u.id) jml_soal,
      (SELECT COUNT(*) FROM peserta p WHERE p.ujian_id = u.id AND p.selesai IS NULL) jml_sedang,
      (SELECT COUNT(*) FROM peserta p WHERE p.ujian_id = u.id AND p.selesai IS NOT NULL) jml_selesai,
      (SELECT COUNT(*) FROM soal s WHERE s.ujian_id = u.id AND s.tipe = 'essay') jml_essay
    FROM ujian u ${filter} ORDER BY u.id DESC`);
  const bentuk = (u) => ({ id: u.id, judul: u.judul, mapel: u.mapel, kelas: u.kelas, durasi: u.durasi, token: u.token, aktif: u.aktif,
    jadwal_mulai: u.jadwal_mulai || null, jadwal_selesai: u.jadwal_selesai || null, fase: fasePerJadwal(u, now), terbuka: ujianTerbuka(u, now),
    jml_soal: u.jml_soal, jml_sedang: u.jml_sedang, jml_selesai: u.jml_selesai });
  const hariIni = list.filter((u) => ujianTerbuka(u, now) || u.jml_sedang
    || (adaJadwal(u) && u.jadwal_mulai < akhir && u.jadwal_selesai > awal.getTime()));
  hariIni.sort((a, b) => (a.jadwal_mulai || 0) - (b.jadwal_mulai || 0));
  const berikutnya = list.filter((u) => adaJadwal(u) && u.jadwal_mulai >= akhir && u.jadwal_mulai < pekan)
    .sort((a, b) => a.jadwal_mulai - b.jadwal_mulai).slice(0, 5);
  const koreksi = [];
  for (const u of list) {
    if (!u.jml_essay || !u.jml_selesai) continue;
    if (ctx.user.role === 'pengawas' || (ctx.user.role === 'guru' && u.pembuat_id !== ctx.user.id)) continue;
    let n = 0;
    for (const p of all('SELECT * FROM peserta WHERE ujian_id = ? AND selesai IS NOT NULL', u.id)) n += hitungNilai(p).belum_dikoreksi || 0;
    if (n) koreksi.push({ id: u.id, judul: u.judul, jumlah: n });
  }
  return { sekarang: now, hari_ini: hariIni.map(bentuk), berikutnya: berikutnya.map(bentuk), koreksi };
});
route('GET', /^\/api\/staf\/info$/, 'staf', async (ctx) => {
  const milik = ctx.user.role === 'guru' ? ' WHERE pembuat_id = ' + ctx.user.id : '';
  return {
    port: PORT, versi: VERSI,
    alamat: alamatLAN().map((x) => ({ ...x, url: `http://${x.ip}${PORT === 80 ? '' : ':' + PORT}` })),
    domain: identitas().domain,
    data_dir: DATA_DIR,
    jumlah: {
      siswa: get('SELECT COUNT(*) n FROM siswa').n,
      ujian: get('SELECT COUNT(*) n FROM ujian' + milik).n,
      ujian_aktif: all('SELECT aktif, jadwal_mulai, jadwal_selesai FROM ujian' + milik).filter((u) => ujianTerbuka(u)).length,
      sedang: get('SELECT COUNT(*) n FROM peserta WHERE selesai IS NULL').n,
    },
  };
});
// ---------------------------------------------------------------- pembaruan aplikasi (GitHub Releases)
// Server memeriksa rilis terbaru di GitHub. Admin bisa mengunduh dan memasangnya dari panel:
// exe baru diunduh, dicek SHA-256, data di-backup, exe lama diganti, lalu server menyala ulang sendiri.
const UPDATE_REPO = process.env.CBT_UPDATE_REPO || 'Argilang14/CBT-Kaganga';
const UPDATE_API = process.env.CBT_UPDATE_API || `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
const UPD = { dicek: 0, rilis: null, galat: null, proses: null };
const angkaVersi = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
function lebihBaru(a, b) {
  const x = angkaVersi(a), y = angkaVersi(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
const siswaSedangUjian = () => get('SELECT COUNT(*) n FROM peserta WHERE selesai IS NULL AND batas > ?', Date.now()).n;
async function cekUpdate(paksa = false) {
  if (!paksa && UPD.dicek && Date.now() - UPD.dicek < 6 * 3600_000) return UPD;
  try {
    const r = await fetch(UPDATE_API, { headers: { 'User-Agent': 'CBT-Sekolah-updater', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) throw new Error('Belum ada rilis di GitHub');
    if (!r.ok) throw new Error(`GitHub menjawab ${r.status}`);
    const j = await r.json();
    const aset = (re) => (j.assets || []).find((a) => re.test(a.name));
    // rilis juga berisi CBT-Sekolah-Setup.exe (installer): yang dipasang di sini hanya CBT-Sekolah.exe
    const exe = aset(/^CBT-Sekolah\.exe$/i), sha = aset(/^CBT-Sekolah\.exe\.sha256$/i);
    UPD.rilis = {
      versi: String(j.tag_name || '').replace(/^v/i, ''), judul: j.name || j.tag_name, catatan: String(j.body || '').slice(0, 6000),
      tanggal: j.published_at, url: j.html_url,
      exe: exe ? { url: exe.browser_download_url, ukuran: exe.size } : null, sha: sha ? { url: sha.browser_download_url } : null,
    };
    UPD.galat = null;
  } catch (e) {
    UPD.galat = e.name === 'TimeoutError' || /fetch failed|ENOTFOUND|ECONN|EAI_AGAIN/i.test(e.message + (e.cause?.code || ''))
      ? 'Tidak bisa terhubung ke GitHub. Periksa koneksi internet PC server.' : e.message;
  }
  UPD.dicek = Date.now();
  return UPD;
}
function statusUpdate() {
  const r = UPD.rilis;
  return {
    versi: VERSI, repo: UPDATE_REPO, dicek: UPD.dicek, galat: UPD.galat, proses: UPD.proses,
    rilis: r, ada_baru: !!(r && lebihBaru(r.versi, VERSI)),
    bisa_pasang: IS_SEA && process.platform === 'win32', siswa_ujian: siswaSedangUjian(),
  };
}
route('GET', /^\/api\/admin\/update$/, 'admin', async (ctx) => {
  await cekUpdate(ctx.url.searchParams.get('cek') === '1');
  return statusUpdate();
});
route('POST', /^\/api\/admin\/update\/pasang$/, 'admin', async (ctx) => {
  if (UPD.proses && !UPD.proses.galat) fail(409, 'Pembaruan sedang berjalan');
  if (!(IS_SEA && process.platform === 'win32')) fail(400, 'Pembaruan otomatis hanya bisa dari CBT-Sekolah.exe di Windows');
  await cekUpdate(true);
  const r = UPD.rilis;
  if (!r) fail(400, UPD.galat || 'Belum ada rilis');
  if (!lebihBaru(r.versi, VERSI)) fail(400, `Versi ${VERSI} sudah yang terbaru`);
  if (!r.exe || !r.sha) fail(400, 'Rilis ini tidak berisi CBT-Sekolah.exe dan file .sha256');
  const n = siswaSedangUjian();
  if (n) fail(409, `${n} siswa sedang mengerjakan ujian. Pasang pembaruan setelah ujian selesai.`);
  UPD.proses = { tahap: 'unduh', persen: 0, versi: r.versi, galat: null };
  catat(ctx, `Memulai pembaruan aplikasi dari v${VERSI} ke v${r.versi}`);
  pasangUpdate(r).catch((e) => {
    UPD.proses = { ...UPD.proses, galat: e.message };
    console.error('Pembaruan gagal:', e.message);
    catat({}, `Pembaruan ke v${r.versi} gagal: ${e.message}`);
  });
  return { ok: true };
});
async function pasangUpdate(r) {
  const exe = process.execPath;
  const baru = path.join(BASE_DIR, 'CBT-Sekolah.baru.exe');
  const lama = exe.replace(/\.exe$/i, '') + '.lama.exe';
  // 1. unduh exe sambil menghitung SHA-256
  const res = await fetch(r.exe.url, { headers: { 'User-Agent': 'CBT-Sekolah-updater' }, signal: AbortSignal.timeout(30 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`Gagal mengunduh (${res.status})`);
  const total = Number(res.headers.get('content-length')) || r.exe.ukuran || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(baru);
  let didapat = 0, awal = null;
  try {
    for await (const chunk of res.body) {
      if (!awal) awal = Buffer.from(chunk.subarray(0, 2));
      hash.update(chunk); didapat += chunk.length;
      if (!out.write(chunk)) await new Promise((ok) => out.once('drain', ok));
      if (total) UPD.proses.persen = Math.min(99, Math.floor((didapat / total) * 100));
    }
    await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
  } catch (e) { out.destroy(); fs.rmSync(baru, { force: true }); throw new Error('Unduhan terputus: ' + e.message); }
  // 2. cocokkan dengan file .sha256 dari rilis
  UPD.proses.tahap = 'periksa';
  const shaTeks = await (await fetch(r.sha.url, { headers: { 'User-Agent': 'CBT-Sekolah-updater' }, signal: AbortSignal.timeout(60_000) })).text();
  const shaRilis = (/\b[a-f0-9]{64}\b/i.exec(shaTeks) || [])[0];
  const shaFile = hash.digest('hex');
  if (!shaRilis || shaRilis.toLowerCase() !== shaFile || !awal || awal.toString('latin1') !== 'MZ' || (total && didapat !== total)) {
    fs.rmSync(baru, { force: true });
    throw new Error('File unduhan rusak atau tidak cocok dengan rilis. Pembaruan dibatalkan, aplikasi lama tetap dipakai.');
  }
  // 3. backup data, lalu tukar exe (Windows mengizinkan exe yang sedang berjalan diganti namanya)
  UPD.proses.tahap = 'pasang';
  const cadangan = buatBackup('sebelum-update');
  fs.rmSync(lama, { force: true });
  fs.renameSync(exe, lama);
  try { fs.renameSync(baru, exe); } catch (e) { fs.renameSync(lama, exe); throw new Error('Gagal mengganti file exe: ' + e.message); }
  catat({}, `Aplikasi diperbarui ke v${r.versi} (backup: ${cadangan}). Server menyala ulang.`);
  // 4. nyalakan exe baru di jendela baru, lalu tutup yang ini
  UPD.proses = { ...UPD.proses, tahap: 'mulai-ulang', persen: 100 };
  setTimeout(() => mulaiUlang(exe), 1500);
}
function mulaiUlang(exe) {
  if (LAYANAN) {
    console.log('Pembaruan terpasang. Layanan dinyalakan ulang oleh Task Scheduler...');
    server.close();
    try { db.close(); } catch { /* abaikan */ }
    require('node:child_process').spawn('cmd.exe', ['/d', '/s', '/c', '"ping -n 4 127.0.0.1 >nul & schtasks /Run /TN "CBT Sekolah""'], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    setTimeout(() => process.exit(0), 300);
    return;
  }
  const arg = process.argv.slice(1).filter((a) => a !== exe && a !== process.execPath && a !== '--setelah-update' && a !== '--no-browser' && !/^\d{2,5}$/.test(a));
  const perintah = `start "CBT Sekolah" "${exe}" ${PORT} --no-browser --setelah-update ${arg.map((a) => `"${a.replace(/"/g, '')}"`).join(' ')}`;
  console.log('\n  Pembaruan terpasang. Menyalakan ulang server...');
  server.close();
  try { db.close(); } catch { /* abaikan */ }
  require('node:child_process').spawn('cmd.exe', ['/d', '/s', '/c', `"${perintah}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: true, cwd: BASE_DIR }).unref();
  setTimeout(() => process.exit(0), 300);
}
// setelah menyala ulang: hapus exe lama, dan cek rilis di latar belakang
setTimeout(() => {
  try {
    if (IS_SEA) fs.rmSync(process.execPath.replace(/\.exe$/i, '') + '.lama.exe', { force: true, maxRetries: 5, retryDelay: 1000 });
    if (!UPD.proses) fs.rmSync(path.join(BASE_DIR, 'CBT-Sekolah.baru.exe'), { force: true });
  } catch { /* dicoba lagi saat menyala berikutnya */ }
  cekUpdate().catch(() => {});
}, 5000).unref();
setInterval(() => cekUpdate().catch(() => {}), 6 * 3600_000).unref();

// Data kelas. Siswa dan ujian terhubung ke kelas lewat namanya (ujian.kelas = daftar nama kelas dipisah koma).
const daftarKelasUjian = (u) => String(u.kelas || '').split(',').map((x) => x.trim()).filter(Boolean);
function semuaKelas() {
  const jml = new Map(all("SELECT kelas, COUNT(*) n FROM siswa WHERE kelas <> '' GROUP BY kelas").map((r) => [r.kelas.toLowerCase(), r.n]));
  return all('SELECT id, nama, tingkat, wali FROM kelas ORDER BY tingkat, nama')
    .map((k) => ({ ...k, kelas: k.nama, jumlah: jml.get(k.nama.toLowerCase()) || 0 }));
}
function pastikanKelas(nama) { // dipakai saat simpan/impor siswa: kelas baru otomatis ditambahkan
  nama = teks(nama, 40);
  if (nama && !get('SELECT 1 FROM kelas WHERE nama = ?', nama))
    run('INSERT INTO kelas (nama, tingkat) VALUES (?, ?)', nama, (nama.match(/^\d+/) || [''])[0]);
  return nama ? get('SELECT nama FROM kelas WHERE nama = ?', nama).nama : '';
}
route('GET', /^\/api\/staf\/kelas$/, 'staf', async () => semuaKelas());
route('GET', /^\/api\/admin\/kelas$/, 'admin', async () => {
  const ujian = all('SELECT id, judul, mapel, kelas, aktif, jadwal_mulai, jadwal_selesai FROM ujian ORDER BY dibuat DESC');
  return {
    kelas: semuaKelas().map((k) => ({ ...k,
      ujian: ujian.filter((u) => daftarKelasUjian(u).some((x) => x.toLowerCase() === k.nama.toLowerCase()))
        .map((u) => ({ id: u.id, judul: u.judul, mapel: u.mapel, terbuka: ujianTerbuka(u) })) })),
    ujian_semua_kelas: ujian.filter((u) => !daftarKelasUjian(u).length).map((u) => ({ id: u.id, judul: u.judul })),
    siswa_tanpa_kelas: get("SELECT COUNT(*) n FROM siswa WHERE kelas = ''").n,
  };
});
route('POST', /^\/api\/admin\/kelas$/, 'admin', async (ctx) => {
  const b = await ctx.body();
  const nama = teks(b.nama, 40), tingkat = teks(b.tingkat, 20), wali = teks(b.wali, 120);
  if (!nama) fail(400, 'Nama kelas wajib diisi');
  if (nama.includes(',')) fail(400, 'Nama kelas tidak boleh memakai koma');
  const dup = get('SELECT id FROM kelas WHERE nama = ?', nama);
  if (!b.id) {
    if (dup) fail(400, `Kelas ${nama} sudah ada`);
    run('INSERT INTO kelas (nama, tingkat, wali) VALUES (?, ?, ?)', nama, tingkat, wali);
    catat(ctx, `Menambah kelas ${nama}`);
    return { ok: true };
  }
  const k = get('SELECT * FROM kelas WHERE id = ?', num(b.id)) || fail(404, 'Kelas tidak ditemukan');
  if (dup && dup.id !== k.id) fail(400, `Kelas ${nama} sudah ada`);
  tx(() => {
    run('UPDATE kelas SET nama = ?, tingkat = ?, wali = ? WHERE id = ?', nama, tingkat, wali, k.id);
    if (k.nama !== nama) { // ganti nama: ikut ubah siswa dan daftar kelas di ujian
      run('UPDATE siswa SET kelas = ? WHERE kelas = ? COLLATE NOCASE', nama, k.nama);
      for (const u of all("SELECT id, kelas FROM ujian WHERE kelas <> ''")) {
        const lama = daftarKelasUjian(u), baru = lama.map((x) => x.toLowerCase() === k.nama.toLowerCase() ? nama : x);
        if (baru.join(',') !== lama.join(',')) run('UPDATE ujian SET kelas = ? WHERE id = ?', baru.join(', '), u.id);
      }
    }
  });
  catat(ctx, k.nama !== nama ? `Mengganti nama kelas ${k.nama} menjadi ${nama}` : `Mengubah data kelas ${nama}`);
  return { ok: true };
});
route('POST', /^\/api\/admin\/kelas\/(\d+)\/pindah$/, 'admin', async (ctx) => {
  const k = get('SELECT * FROM kelas WHERE id = ?', num(ctx.m[1])) || fail(404, 'Kelas tidak ditemukan');
  const { ke } = await ctx.body();
  const tujuan = get('SELECT nama FROM kelas WHERE id = ?', num(ke)) || fail(400, 'Pilih kelas tujuan');
  if (tujuan.nama === k.nama) fail(400, 'Kelas tujuan sama dengan kelas asal');
  const n = run('UPDATE siswa SET kelas = ? WHERE kelas = ? COLLATE NOCASE', tujuan.nama, k.nama).changes;
  catat(ctx, `Memindahkan ${n} siswa dari kelas ${k.nama} ke ${tujuan.nama}`);
  return { ok: true, jumlah: Number(n) };
});
route('DELETE', /^\/api\/admin\/kelas\/(\d+)$/, 'admin', async (ctx) => {
  const k = get('SELECT * FROM kelas WHERE id = ?', num(ctx.m[1])) || fail(404, 'Kelas tidak ditemukan');
  const n = get('SELECT COUNT(*) n FROM siswa WHERE kelas = ? COLLATE NOCASE', k.nama).n;
  if (n) fail(400, `Kelas ${k.nama} masih berisi ${n} siswa. Pindahkan siswanya dulu.`);
  tx(() => {
    run('DELETE FROM kelas WHERE id = ?', k.id);
    for (const u of all("SELECT id, kelas FROM ujian WHERE kelas <> ''")) {
      const lama = daftarKelasUjian(u), baru = lama.filter((x) => x.toLowerCase() !== k.nama.toLowerCase());
      if (baru.length !== lama.length) run('UPDATE ujian SET kelas = ? WHERE id = ?', baru.join(', '), u.id);
    }
  });
  catat(ctx, `Menghapus kelas ${k.nama}`);
  return { ok: true };
});

// --- admin: identitas sekolah
route('GET', /^\/api\/admin\/identitas$/, 'admin', async () => identitas());
route('POST', /^\/api\/admin\/identitas$/, 'admin', async (ctx) => {
  const b = await ctx.body();
  tx(() => {
    for (const k of IDENTITAS) {
      if (k === 'logo' || k === 'logo2') continue;
      if (k === 'domain' && k in b) {
        // "https://ujian.sekolah.sch.id/" → "ujian.sekolah.sch.id"
        const d = String(b.domain || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/\/.*$/, '');
        if (d && (!hostAman(d) || !d.includes('.'))) fail(400, 'Alamat domain tidak valid. Contoh: ujian.namasekolah.sch.id');
        run('INSERT INTO pengaturan (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, d);
        continue;
      }
      if (k in b) run('INSERT INTO pengaturan (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, teks(b[k], 300));
    }
    if (b.logo_data) run("INSERT INTO pengaturan (key, value) VALUES ('logo', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", simpanGambar(b.logo_data));
    if (b.hapus_logo) run("DELETE FROM pengaturan WHERE key = 'logo'");
    if (b.logo2_data) run("INSERT INTO pengaturan (key, value) VALUES ('logo2', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", simpanGambar(b.logo2_data));
    if (b.hapus_logo2) run("DELETE FROM pengaturan WHERE key = 'logo2'");
  });
  catat(ctx, 'Memperbarui identitas sekolah');
  return { ok: true };
});

// --- admin: pengguna (guru/staf)
route('GET', /^\/api\/admin\/pengguna$/, 'admin', async () => all(`
  SELECT p.id, p.username, p.nama, p.role, p.aktif, (SELECT COUNT(*) FROM ujian u WHERE u.pembuat_id = p.id) jml_ujian
  FROM pengguna p ORDER BY p.role, p.nama`));
route('POST', /^\/api\/admin\/pengguna$/, 'admin', async (ctx) => {
  const b = await ctx.body();
  const username = teks(b.username, 60), nama = teks(b.nama, 120), role = String(b.role || '');
  if (!/^[A-Za-z0-9._-]{3,}$/.test(username)) fail(400, 'Username minimal 3 karakter (huruf, angka, titik, minus)');
  if (!nama) fail(400, 'Nama wajib diisi');
  if (!ROLE[role]) fail(400, 'Peran tidak valid');
  const aktif = 'aktif' in b ? bool(b.aktif) : 1;
  const dup = get('SELECT id FROM pengguna WHERE username = ? COLLATE NOCASE', username);
  const pass = String(b.password || '');
  if (pass && pass.length < 6) fail(400, 'Password minimal 6 karakter');
  if (b.id) {
    const id = num(b.id);
    if (dup && dup.id !== id) fail(400, 'Username sudah dipakai');
    const lama = get('SELECT * FROM pengguna WHERE id = ?', id) || fail(404, 'Pengguna tidak ditemukan');
    if (lama.role === 'admin' && (role !== 'admin' || !aktif) &&
      get("SELECT COUNT(*) n FROM pengguna WHERE role = 'admin' AND aktif = 1 AND id <> ?", id).n === 0) fail(400, 'Harus ada minimal satu admin aktif');
    run('UPDATE pengguna SET username = ?, nama = ?, role = ?, aktif = ? WHERE id = ?', username, nama, role, aktif, id);
    if (pass) run('UPDATE pengguna SET pass = ? WHERE id = ?', hashPass(pass), id);
    if (pass || !aktif || role !== lama.role) run("DELETE FROM sesi WHERE role = 'staf' AND uid = ? AND token <> ?", id, ctx.sesi.token);
    catat(ctx, `Mengubah akun ${username} (${ROLE[role]})${pass ? ', reset password' : ''}${aktif ? '' : ', nonaktif'}`);
  } else {
    if (dup) fail(400, 'Username sudah dipakai');
    if (!pass) fail(400, 'Password wajib diisi untuk akun baru');
    run('INSERT INTO pengguna (username, nama, role, pass, aktif) VALUES (?, ?, ?, ?, ?)', username, nama, role, hashPass(pass), aktif);
    catat(ctx, `Membuat akun ${username} (${ROLE[role]})`);
  }
  return { ok: true };
});
route('DELETE', /^\/api\/admin\/pengguna\/(\d+)$/, 'admin', async (ctx) => {
  const id = num(ctx.m[1]);
  if (id === ctx.user.id) fail(400, 'Tidak bisa menghapus akun sendiri');
  const p = get('SELECT * FROM pengguna WHERE id = ?', id) || fail(404, 'Pengguna tidak ditemukan');
  if (p.role === 'admin' && get("SELECT COUNT(*) n FROM pengguna WHERE role = 'admin' AND aktif = 1 AND id <> ?", id).n === 0) fail(400, 'Harus ada minimal satu admin aktif');
  tx(() => {
    run('UPDATE ujian SET pembuat_id = NULL WHERE pembuat_id = ?', id);
    run("DELETE FROM sesi WHERE role = 'staf' AND uid = ?", id);
    run('DELETE FROM pengguna WHERE id = ?', id);
  });
  catat(ctx, `Menghapus akun ${p.username}`);
  return { ok: true };
});

// --- admin: siswa
route('GET', /^\/api\/admin\/siswa$/, 'admin', async () =>
  all('SELECT id, nis, nama, kelas, pass FROM siswa ORDER BY kelas, nama'));
route('POST', /^\/api\/admin\/siswa$/, 'admin', async (ctx) => {
  const b = await ctx.body();
  const nis = teks(b.nis, 40), nama = teks(b.nama, 120), pass = teks(b.pass, 60) || acakKata();
  if (!nis || !nama) fail(400, 'NIS dan nama wajib diisi');
  if (String(b.kelas || '').includes(',')) fail(400, 'Nama kelas tidak boleh memakai koma');
  const kelas = pastikanKelas(b.kelas);
  const dup = get('SELECT id FROM siswa WHERE nis = ?', nis);
  if (b.id) {
    if (dup && dup.id !== num(b.id)) fail(400, 'NIS sudah dipakai siswa lain');
    run('UPDATE siswa SET nis = ?, nama = ?, kelas = ?, pass = ? WHERE id = ?', nis, nama, kelas, pass, num(b.id));
  } else {
    if (dup) fail(400, 'NIS sudah terdaftar');
    run('INSERT INTO siswa (nis, nama, kelas, pass) VALUES (?, ?, ?, ?)', nis, nama, kelas, pass);
  }
  return { ok: true };
});
route('DELETE', /^\/api\/admin\/siswa\/(\d+)$/, 'admin', async (ctx) => {
  const id = num(ctx.m[1]);
  const s = get('SELECT nama, nis FROM siswa WHERE id = ?', id);
  tx(() => { run("DELETE FROM sesi WHERE role = 'siswa' AND uid = ?", id); run('DELETE FROM siswa WHERE id = ?', id); });
  if (s) catat(ctx, `Menghapus siswa ${s.nama} (${s.nis})`);
  return { ok: true };
});
route('POST', /^\/api\/admin\/siswa\/hapus-semua$/, 'admin', async (ctx) => {
  const n = get('SELECT COUNT(*) n FROM siswa').n;
  const cadangan = buatBackup('sebelum-hapus-siswa');
  tx(() => { run("DELETE FROM sesi WHERE role = 'siswa'"); run('DELETE FROM siswa'); });
  catat(ctx, `Menghapus semua siswa (${n}); backup: ${cadangan}`);
  return { ok: true };
});
route('POST', /^\/api\/admin\/siswa\/import$/, 'admin', async (ctx) => {
  const { csv } = await ctx.body();
  let rows = parseCSV(csv);
  if (rows.length && /nis/i.test(rows[0][0] || '')) rows = rows.slice(1);
  let tambah = 0, ubah = 0; const gagal = [];
  tx(() => {
    rows.forEach((r, i) => {
      const [nis, nama, kelasMentah = '', pass = ''] = r;
      if (!nis || !nama) { gagal.push(`Baris ${i + 1}: NIS/nama kosong`); return; }
      if (kelasMentah.includes(',')) { gagal.push(`Baris ${i + 1}: nama kelas memakai koma`); return; }
      const kelas = pastikanKelas(kelasMentah);
      const ada = get('SELECT id, pass FROM siswa WHERE nis = ?', nis);
      if (ada) { run('UPDATE siswa SET nama = ?, kelas = ?, pass = ? WHERE id = ?', nama, kelas, pass || ada.pass, ada.id); ubah++; }
      else { run('INSERT INTO siswa (nis, nama, kelas, pass) VALUES (?, ?, ?, ?)', nis, nama, kelas, pass || acakKata()); tambah++; }
    });
  });
  catat(ctx, `Impor siswa: ${tambah} baru, ${ubah} diperbarui`);
  return { ok: true, tambah, ubah, gagal };
});

// --- ujian
route('GET', /^\/api\/staf\/ujian$/, 'staf', async (ctx) => {
  const filter = ctx.user.role === 'guru' ? 'WHERE u.pembuat_id = ' + ctx.user.id : '';
  const list = all(`
    SELECT u.*, g.nama pembuat_nama,
      (SELECT COUNT(*) FROM soal s WHERE s.ujian_id = u.id) jml_soal,
      (SELECT COUNT(*) FROM peserta p WHERE p.ujian_id = u.id) jml_peserta,
      (SELECT COUNT(*) FROM peserta p WHERE p.ujian_id = u.id AND p.selesai IS NULL) jml_sedang
    FROM ujian u LEFT JOIN pengguna g ON g.id = u.pembuat_id ${filter} ORDER BY u.id DESC`);
  const now = Date.now();
  return list.map((u) => ({ ...u, terbuka: ujianTerbuka(u, now), fase: fasePerJadwal(u, now), sekarang: now,
    boleh_kelola: ctx.user.role === 'admin' || u.pembuat_id === ctx.user.id }));
});
route('GET', /^\/api\/staf\/ujian\/(\d+)$/, 'staf', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'pantau');
  const g = u.pembuat_id ? get('SELECT nama FROM pengguna WHERE id = ?', u.pembuat_id) : null;
  // Alamat file .seb untuk tiap alamat jaringan server (dipakai di komputer siswa).
  const fileSEB = (host, https) => ({ host, https, unduh: `/seb/${u.id}-${u.seb_kunci}.seb?host=${encodeURIComponent(host)}${https ? '&https=1' : ''}` });
  const domain = identitas().domain;
  const seb_file = !u.seb_mode ? [] : [
    ...(domain ? [{ nama: 'domain', virtual: false, ...fileSEB(domain, true) }] : []),
    ...alamatLAN().map((x) => ({ ...x, ...fileSEB(`${x.ip}${PORT === 80 ? '' : ':' + PORT}`, false) })),
  ];
  return { ...u, seb_file, terbuka: ujianTerbuka(u), fase: fasePerJadwal(u), pembuat_nama: g ? g.nama : '', boleh_kelola: ctx.user.role === 'admin' || u.pembuat_id === ctx.user.id };
});
route('GET', /^\/api\/staf\/guru$/, 'admin', async () =>
  all("SELECT id, nama, username FROM pengguna WHERE role IN ('guru','admin') AND aktif = 1 ORDER BY nama"));
route('POST', /^\/api\/staf\/ujian$/, 'kelola', async (ctx) => {
  const b = await ctx.body();
  const judul = teks(b.judul);
  if (!judul) fail(400, 'Judul ujian wajib diisi');
  const durasi = Math.max(1, Math.min(600, parseInt(b.durasi, 10) || 60));
  const token = teks(b.token, 20).toUpperCase() || acakKata(6);
  let pembuat = ctx.user.id;
  if (ctx.user.role === 'admin' && b.pembuat_id) pembuat = num(b.pembuat_id);
  // Safe Exam Browser
  const sebMode = [0, 1, 2].includes(Number(b.seb_mode)) ? Number(b.seb_mode) : 0;
  let sebPass = teks(b.seb_pass, 40);
  if (sebMode && !sebPass) sebPass = String(crypto.randomInt(100000, 1000000)); // password keluar SEB dibuat otomatis
  const sebPassMasuk = sebMode ? teks(b.seb_pass_masuk, 40) : '';
  const sebBuka = b.seb_buka === 'guru' ? 'guru' : 'siswa';
  const sebKeluar = 'seb_keluar' in b ? bool(b.seb_keluar) : 1;
  const sebConfigKey = String(b.seb_config_key || '').split(/[\s,;]+/).filter((k) => /^[a-f0-9]{64}$/i.test(k)).join('\n');
  // Jadwal: keduanya diisi, atau keduanya kosong.
  const jm = Math.max(0, Math.round(Number(b.jadwal_mulai) || 0)), js = Math.max(0, Math.round(Number(b.jadwal_selesai) || 0));
  if (!!jm !== !!js) fail(400, 'Isi waktu mulai dan waktu selesai jadwal, atau kosongkan keduanya');
  if (jm && js <= jm) fail(400, 'Waktu selesai jadwal harus setelah waktu mulai');
  if (jm && js - jm < 60000) fail(400, 'Rentang jadwal minimal 1 menit');
  // Batas keluar tab: 0 = hanya dicatat; 1–20 = setelah sekian kali, ujian siswa dikunci atau dikumpulkan.
  const batasKeluar = Math.max(0, Math.min(20, parseInt(b.batas_keluar, 10) || 0));
  const aksiKeluar = b.aksi_keluar === 'kumpul' ? 'kumpul' : 'kunci';
  const kelasUjian = String(b.kelas || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) =>
    (get('SELECT nama FROM kelas WHERE nama = ?', x) || fail(400, `Kelas ${x} belum ada di Data Kelas`)).nama);
  const v = [judul, teks(b.mapel), [...new Set(kelasUjian)].join(', '), durasi, token, bool(b.aktif), bool(b.acak_soal), bool(b.acak_opsi), bool(b.tampil_nilai),
    sebMode, sebPass, sebKeluar, sebConfigKey, jm, js, batasKeluar, aksiKeluar, sebPassMasuk, sebBuka];
  const ketJadwal = jm ? `jadwal ${waktuID(jm)} s.d. ${waktuID(js)}` : 'tanpa jadwal';
  if (b.id) {
    const u = aksesUjian(ctx, b.id, 'kelola');
    if (ctx.user.role !== 'admin') pembuat = u.pembuat_id;
    run(`UPDATE ujian SET judul=?, mapel=?, kelas=?, durasi=?, token=?, aktif=?, acak_soal=?, acak_opsi=?, tampil_nilai=?,
      seb_mode=?, seb_pass=?, seb_keluar=?, seb_config_key=?, jadwal_mulai=?, jadwal_selesai=?, batas_keluar=?, aksi_keluar=?, seb_pass_masuk=?, seb_buka=?, pembuat_id=?, seb_kunci=CASE WHEN seb_kunci='' OR ? THEN ? ELSE seb_kunci END WHERE id=?`,
    ...v, pembuat, sebBuka === 'guru' && u.seb_buka !== 'guru' ? 1 : 0, acakKata(10).toLowerCase(), u.id);
    catat(ctx, `Mengubah pengaturan ujian "${judul}"`);
    if (u.jadwal_mulai !== jm || u.jadwal_selesai !== js) catat(ctx, `Mengatur ujian "${judul}": ${ketJadwal}`);
    if (u.seb_mode !== sebMode) catat(ctx, `${sebMode ? 'Mewajibkan' : 'Tidak lagi mewajibkan'} Safe Exam Browser untuk ujian "${judul}"`);
    // Beralih ke "hanya dari file guru": alamat file .seb diganti agar tautan yang pernah diterima siswa tidak berlaku lagi.
    if (sebMode && u.seb_buka !== sebBuka) catat(ctx, `SEB ujian "${judul}" ${sebBuka === 'guru' ? 'hanya dibuka dari file .seb guru/pengawas' : 'boleh dibuka siswa dari akunnya'}`);
    if (sebMode && u.seb_pass_masuk !== sebPassMasuk) catat(ctx, `${sebPassMasuk ? (u.seb_pass_masuk ? 'Mengganti' : 'Memasang') : 'Menghapus'} password masuk SEB ujian "${judul}"`);
    return { ok: true, id: u.id };
  }
  const r = run(`INSERT INTO ujian (judul, mapel, kelas, durasi, token, aktif, acak_soal, acak_opsi, tampil_nilai,
    seb_mode, seb_pass, seb_keluar, seb_config_key, jadwal_mulai, jadwal_selesai, batas_keluar, aksi_keluar, seb_pass_masuk, seb_buka, pembuat_id, dibuat, seb_kunci) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ...v, pembuat, Date.now(), acakKata(10).toLowerCase());
  catat(ctx, `Membuat ujian "${judul}"` + (jm ? ` (${ketJadwal})` : ''));
  return { ok: true, id: Number(r.lastInsertRowid) };
});
route('POST', /^\/api\/staf\/ujian\/(\d+)\/aktif$/, 'staf', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'pantau');
  const { aktif } = await ctx.body();
  if (bool(aktif) && !get('SELECT COUNT(*) n FROM soal WHERE ujian_id = ?', u.id).n) fail(400, 'Ujian belum punya soal');
  run('UPDATE ujian SET aktif = ? WHERE id = ?', bool(aktif), u.id);
  catat(ctx, `${bool(aktif) ? 'Membuka' : 'Menutup'} ujian "${u.judul}"`);
  return { ok: true };
});
route('POST', /^\/api\/staf\/ujian\/(\d+)\/token-baru$/, 'staf', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'pantau');
  const token = acakKata(6);
  run('UPDATE ujian SET token = ? WHERE id = ?', token, u.id);
  catat(ctx, `Mengganti token ujian "${u.judul}"`);
  return { ok: true, token };
});
route('POST', /^\/api\/staf\/ujian\/(\d+)\/salin$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const id = tx(() => {
    const r = run(`INSERT INTO ujian (judul, mapel, kelas, durasi, token, aktif, acak_soal, acak_opsi, tampil_nilai, pembuat_id, dibuat,
        seb_mode, seb_pass, seb_keluar, seb_config_key, seb_kunci, batas_keluar, aksi_keluar, seb_pass_masuk, seb_buka) VALUES (?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      u.judul + ' (salinan)', u.mapel, u.kelas, u.durasi, acakKata(6), u.acak_soal, u.acak_opsi, u.tampil_nilai, ctx.user.role === 'admin' ? u.pembuat_id : ctx.user.id, Date.now(),
      u.seb_mode, u.seb_pass, u.seb_keluar, '', acakKata(10).toLowerCase(), u.batas_keluar, u.aksi_keluar, u.seb_pass_masuk, u.seb_buka);
    const baru = Number(r.lastInsertRowid);
    run(`INSERT INTO soal (ujian_id, urutan, pertanyaan, gambar, a, b, c, d, e, kunci, kunci_alt, bonus, tipe, poin, pedoman)
         SELECT ?, urutan, pertanyaan, gambar, a, b, c, d, e, kunci, kunci_alt, bonus, tipe, poin, pedoman FROM soal WHERE ujian_id = ?`, baru, u.id);
    return baru;
  });
  catat(ctx, `Menyalin ujian "${u.judul}"`);
  return { ok: true, id };
});
route('DELETE', /^\/api\/staf\/ujian\/(\d+)$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const cadangan = get('SELECT COUNT(*) n FROM peserta WHERE ujian_id = ?', u.id).n ? buatBackup('sebelum-hapus-ujian') : null;
  run('DELETE FROM ujian WHERE id = ?', u.id);
  catat(ctx, `Menghapus ujian "${u.judul}"${cadangan ? '; backup: ' + cadangan : ''}`);
  return { ok: true };
});

// --- soal
route('GET', /^\/api\/staf\/ujian\/(\d+)\/soal$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  return all('SELECT * FROM soal WHERE ujian_id = ? ORDER BY urutan, id', u.id);
});
function validasiSoal(b) {
  const tipe = String(b.tipe || '').toLowerCase() === 'essay' ? 'essay' : 'pg';
  const poinMentah = String(b.poin ?? '').trim().replace(',', '.');
  const poin = poinMentah === '' ? 1 : Number(poinMentah);
  if (!Number.isFinite(poin) || poin <= 0 || poin > 100) fail(400, 'Poin soal harus angka lebih dari 0 dan paling besar 100');
  const s = {
    tipe, poin: bulat2(poin), pedoman: '',
    pertanyaan: teks(b.pertanyaan, 5000),
    a: teks(b.a, 1000), b: teks(b.b, 1000), c: teks(b.c, 1000), d: teks(b.d, 1000), e: teks(b.e, 1000),
    kunci: teks(b.kunci, 1).toUpperCase(),
  };
  if (!s.pertanyaan) fail(400, 'Pertanyaan wajib diisi');
  if (tipe === 'essay') {
    Object.assign(s, { a: '', b: '', c: '', d: '', e: '', kunci: '', pedoman: teks(b.pedoman, 5000) });
    return s;
  }
  if (!s.a || !s.b) fail(400, 'Minimal opsi A dan B harus diisi');
  if (!OPSI.includes(s.kunci)) fail(400, 'Kunci jawaban harus A–E');
  if (!s[s.kunci.toLowerCase()]) fail(400, `Opsi ${s.kunci} (kunci jawaban) masih kosong`);
  return s;
}
route('POST', /^\/api\/staf\/ujian\/(\d+)\/soal$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const b = await ctx.body();
  const s = validasiSoal(b);
  let gambar = String(b.gambar || '');
  if (b.gambar_data) gambar = simpanGambar(b.gambar_data);
  if (gambar && !get('SELECT 1 FROM gambar WHERE kode = ?', gambar)) gambar = '';
  if (b.id) {
    const lama = get('SELECT kunci, tipe, poin FROM soal WHERE id = ? AND ujian_id = ?', num(b.id), u.id) || fail(404, 'Soal tidak ditemukan');
    run('UPDATE soal SET pertanyaan=?, gambar=?, a=?, b=?, c=?, d=?, e=?, kunci=?, tipe=?, poin=?, pedoman=? WHERE id=?',
      s.pertanyaan, gambar, s.a, s.b, s.c, s.d, s.e, s.kunci, s.tipe, s.poin, s.pedoman, num(b.id));
    if (lama.tipe === 'pg' && s.tipe === 'pg' && lama.kunci !== s.kunci) catat(ctx, `Mengubah kunci jawaban soal #${b.id} pada "${u.judul}" (${lama.kunci} → ${s.kunci})`);
    if (lama.tipe !== s.tipe) catat(ctx, `Mengubah soal #${b.id} pada "${u.judul}" menjadi ${s.tipe === 'essay' ? 'essay' : 'pilihan ganda'}`);
    if (lama.poin !== s.poin) catat(ctx, `Mengubah poin soal #${b.id} pada "${u.judul}" (${lama.poin} → ${s.poin})`);
  } else {
    const max = get('SELECT COALESCE(MAX(urutan), 0) m FROM soal WHERE ujian_id = ?', u.id).m;
    run('INSERT INTO soal (ujian_id, urutan, pertanyaan, gambar, a, b, c, d, e, kunci, tipe, poin, pedoman) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      u.id, max + 1, s.pertanyaan, gambar, s.a, s.b, s.c, s.d, s.e, s.kunci, s.tipe, s.poin, s.pedoman);
  }
  return { ok: true };
});
route('DELETE', /^\/api\/staf\/soal\/(\d+)$/, 'kelola', async (ctx) => {
  const s = get('SELECT * FROM soal WHERE id = ?', num(ctx.m[1])) || fail(404, 'Soal tidak ditemukan');
  aksesUjian(ctx, s.ujian_id, 'kelola');
  run('DELETE FROM soal WHERE id = ?', s.id);
  return { ok: true };
});
// Koreksi pilihan ganda setelah ujian: ganti kunci, terima jawaban lain sebagai benar, atau jadikan soal bonus.
// Nilai semua siswa yang sudah selesai langsung dihitung ulang.
route('POST', /^\/api\/staf\/soal\/(\d+)\/koreksi-pg$/, 'kelola', async (ctx) => {
  const s = get('SELECT * FROM soal WHERE id = ?', num(ctx.m[1])) || fail(404, 'Soal tidak ditemukan');
  const u = aksesUjian(ctx, s.ujian_id, 'kelola');
  if (s.tipe !== 'pg') fail(400, 'Hanya untuk soal pilihan ganda');
  const b = await ctx.body();
  const kunci = String(b.kunci || '').toUpperCase();
  if (!OPSI.includes(kunci) || !s[kunci.toLowerCase()]) fail(400, 'Pilih kunci jawaban dari opsi yang terisi');
  const alt = [...new Set(String(b.kunci_alt || '').toUpperCase().split(''))]
    .filter((x) => OPSI.includes(x) && x !== kunci && s[x.toLowerCase()]).sort().join('');
  const bonus = b.bonus ? 1 : 0;
  const no = get('SELECT COUNT(*) n FROM soal WHERE ujian_id = ? AND (urutan < ? OR (urutan = ? AND id <= ?))', u.id, s.urutan, s.urutan, s.id).n;
  const lamaNilai = new Map(all('SELECT id, nilai FROM peserta WHERE ujian_id = ? AND selesai IS NOT NULL', u.id).map((p) => [p.id, p.nilai]));
  let berubah = 0;
  tx(() => {
    run('UPDATE soal SET kunci = ?, kunci_alt = ?, bonus = ? WHERE id = ?', kunci, alt, bonus, s.id);
    for (const p of all('SELECT * FROM peserta WHERE ujian_id = ? AND selesai IS NOT NULL', u.id)) {
      const h = hitungNilai(p);
      if (h.nilai !== lamaNilai.get(p.id)) berubah++;
      run('UPDATE peserta SET benar = ?, nilai = ? WHERE id = ?', h.benar, h.nilai, p.id);
    }
  });
  const ket = [];
  if (s.kunci !== kunci) ket.push(`kunci ${s.kunci} → ${kunci}`);
  if ((s.kunci_alt || '') !== alt) ket.push(alt ? `jawaban ${alt.split('').join(', ')} juga benar` : 'tanpa jawaban tambahan');
  if (!!s.bonus !== !!bonus) ket.push(bonus ? 'dijadikan soal bonus' : 'bukan soal bonus lagi');
  if (ket.length) catat(ctx, `Koreksi PG soal no. ${no} pada "${u.judul}": ${ket.join(', ')}; nilai ${berubah} siswa berubah`);
  return { ok: true, berubah };
});
route('POST', /^\/api\/staf\/ujian\/(\d+)\/soal\/import$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const { csv } = await ctx.body();
  let rows = parseCSV(csv);
  if (rows.length && /pertanyaan|soal/i.test(rows[0][0] || '')) rows = rows.slice(1);
  let tambah = 0; const gagal = [];
  tx(() => {
    let urut = get('SELECT COALESCE(MAX(urutan), 0) m FROM soal WHERE ujian_id = ?', u.id).m;
    rows.forEach((r, i) => {
      try {
        const [pertanyaan, a, b, c, d, e, kunci, poin, pedoman] = r;
        const tipe = /^\s*essay\s*$/i.test(kunci || '') ? 'essay' : 'pg';
        const s = validasiSoal({ pertanyaan, a, b, c, d, e, kunci, poin, pedoman, tipe });
        run('INSERT INTO soal (ujian_id, urutan, pertanyaan, a, b, c, d, e, kunci, tipe, poin, pedoman) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          u.id, ++urut, s.pertanyaan, s.a, s.b, s.c, s.d, s.e, s.kunci, s.tipe, s.poin, s.pedoman);
        tambah++;
      } catch (e) { gagal.push(`Baris ${i + 1}: ${e.message}`); }
    });
  });
  catat(ctx, `Impor ${tambah} soal ke "${u.judul}"`);
  return { ok: true, tambah, gagal };
});

// --- peserta & hasil
function dataPeserta(ujianId) {
  const rows = all(`
    SELECT p.*, s.nis, s.nama, s.kelas FROM peserta p JOIN siswa s ON s.id = p.siswa_id
    WHERE p.ujian_id = ? ORDER BY s.kelas, s.nama`, ujianId);
  const soalUrut = all('SELECT id, tipe, kunci, kunci_alt, bonus, poin FROM soal WHERE ujian_id = ? ORDER BY urutan, id', ujianId);
  const jmlSoal = soalUrut.length;
  // Peta per soal (urutan asli): b benar, p sebagian, s salah, k kosong, e essay belum dikoreksi,
  // j sudah dijawab (saat masih mengerjakan, benar/salah belum ditampilkan).
  const petaPeserta = (r, selesai) => {
    const jaw = JSON.parse(r.jawaban || '{}'), skor = JSON.parse(r.skor || '{}');
    return soalUrut.map((s) => {
      const isi = String(jaw[s.id] ?? '').trim();
      if (!selesai) return isi ? 'j' : 'k';
      if (s.tipe === 'essay') {
        if (skor[s.id] == null) return isi ? 'e' : 'k';
        const k = Number(skor[s.id]) || 0, poin = poinSoal(s);
        return k >= poin ? 'b' : k > 0 ? 'p' : isi ? 's' : 'k';
      }
      return benarPG(s, isi) ? 'b' : !isi ? 'k' : 's';
    }).join('');
  };
  return rows.map((r) => {
    const upd = cekWaktuHabis(r);
    if (upd !== r) r = { ...r, selesai: upd.selesai, benar: upd.benar, nilai: upd.nilai };
    const jaw = JSON.parse(r.jawaban || '{}');
    let { benar, nilai } = r, h = null;
    if (r.selesai != null) {
      h = hitungNilai(r); // hitung ulang bila kunci, poin, atau skor essay berubah
      if (h.benar !== benar || h.nilai !== nilai) run('UPDATE peserta SET benar=?, nilai=? WHERE id=?', h.benar, h.nilai, r.id);
      benar = h.benar; nilai = h.nilai;
    }
    return {
      id: r.id, nis: r.nis, nama: r.nama, kelas: r.kelas, mulai: r.mulai, batas: r.batas, selesai: r.selesai,
      terjawab: Object.values(jaw).filter((x) => String(x).trim()).length, jml_soal: jmlSoal,
      benar, nilai, dapat: h ? h.dapat : null, total_poin: h ? h.total_poin : null, belum_dikoreksi: h ? h.belum_dikoreksi : 0,
      keluar_tab: r.keluar_tab, keluar_terakhir: r.keluar_terakhir || null, terkunci: !!r.terkunci && r.selesai == null,
      status: r.selesai != null ? 'selesai' : 'mengerjakan',
      peta: petaPeserta(r, r.selesai != null),
    };
  });
}
function siswaBerhak(u) {
  const kelasList = u.kelas.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return all('SELECT id, nis, nama, kelas FROM siswa ORDER BY kelas, nama')
    .filter((s) => !kelasList.length || kelasList.includes(s.kelas.toLowerCase()));
}
route('GET', /^\/api\/staf\/ujian\/(\d+)\/peserta$/, 'staf', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'pantau');
  const peserta = dataPeserta(u.id);
  const sudah = new Set(peserta.map((p) => p.nis));
  const berhak = siswaBerhak(u);
  return { ujian: u, peserta, berhak, belum: berhak.filter((s) => !sudah.has(s.nis)), sekarang: Date.now() };
});
route('POST', /^\/api\/staf\/peserta\/(\d+)\/reset$/, 'kelola', async (ctx) => {
  const { p, u, nama } = aksesPeserta(ctx, ctx.m[1], 'kelola');
  run('DELETE FROM peserta WHERE id = ?', p.id);
  catat(ctx, `Mereset pengerjaan ${nama} pada "${u.judul}"${p.nilai != null ? ` (nilai lama ${p.nilai})` : ''}`);
  return { ok: true };
});
route('POST', /^\/api\/staf\/peserta\/(\d+)\/tambah-waktu$/, 'staf', async (ctx) => {
  const { p, u, nama } = aksesPeserta(ctx, ctx.m[1], 'pantau');
  const { menit } = await ctx.body();
  const m = Math.max(1, Math.min(300, parseInt(menit, 10) || 5));
  run('UPDATE peserta SET batas = ?, selesai = NULL, benar = NULL, nilai = NULL WHERE id = ?', Math.max(p.batas, Date.now()) + m * 60000, p.id);
  catat(ctx, `Menambah waktu ${m} menit untuk ${nama} pada "${u.judul}"`);
  return { ok: true };
});
route('POST', /^\/api\/staf\/peserta\/(\d+)\/buka-kunci$/, 'staf', async (ctx) => {
  const { p, u, nama } = aksesPeserta(ctx, ctx.m[1], 'pantau');
  run('UPDATE peserta SET terkunci = 0 WHERE id = ?', p.id);
  catat(ctx, `Membuka kunci ujian ${nama} pada "${u.judul}" (keluar tab ${p.keluar_tab}×)`);
  return { ok: true };
});
route('POST', /^\/api\/staf\/peserta\/(\d+)\/selesaikan$/, 'staf', async (ctx) => {
  const { p, u, nama } = aksesPeserta(ctx, ctx.m[1], 'pantau');
  if (p.selesai == null) selesaikan(p, Date.now());
  catat(ctx, `Menghentikan ujian ${nama} pada "${u.judul}"`);
  return { ok: true };
});
route('GET', /^\/api\/staf\/ujian\/(\d+)\/export$/, 'staf', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'pantau');
  const sep = ctx.url.searchParams.get('sep') === ',' ? ',' : ';';
  const fmt = (t) => (t ? new Date(t).toLocaleString('id-ID') : '');
  const angka = (x) => (x != null ? String(x).replace('.', sep === ';' ? ',' : '.') : '');
  const lines = [['No', 'NIS', 'Nama', 'Kelas', 'Benar', 'Jumlah Soal', 'Poin', 'Total Poin', 'Nilai', 'Status', 'Mulai', 'Selesai', 'Keluar Tab']];
  dataPeserta(u.id).forEach((p, i) => lines.push([i + 1, p.nis, p.nama, p.kelas, p.benar ?? '', p.jml_soal, angka(p.dapat), angka(p.total_poin),
    angka(p.nilai), p.belum_dikoreksi ? `selesai, ${p.belum_dikoreksi} essay belum dikoreksi` : p.status, fmt(p.mulai), fmt(p.selesai), p.keluar_tab]));
  const csv = '﻿' + lines.map((r) => r.map((c) => csvCell(c, sep)).join(sep)).join('\r\n');
  const nama = `hasil-${u.judul}`.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'hasil';
  ctx.res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nama}.csv"`, 'Cache-Control': 'no-store' });
  ctx.res.end(csv);
});
route('GET', /^\/api\/staf\/ujian\/(\d+)\/analisis$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const soal = all('SELECT id, pertanyaan, kunci, kunci_alt, bonus, tipe, poin, a, b, c, d, e FROM soal WHERE ujian_id = ? ORDER BY urutan, id', u.id);
  const rows = all('SELECT jawaban, skor FROM peserta WHERE ujian_id = ? AND selesai IS NOT NULL', u.id);
  const selesai = rows.map((p) => JSON.parse(p.jawaban));
  const skorList = rows.map((p) => JSON.parse(p.skor || '{}'));
  return {
    jumlah_peserta: selesai.length,
    soal: soal.map((s, i) => {
      if (s.tipe === 'essay') {
        // Rata-rata skor dari jawaban yang sudah dikoreksi (jawaban kosong dihitung 0).
        let jml = 0, n = 0, kosong = 0, belum = 0;
        selesai.forEach((j, idx) => {
          const k = skorList[idx][s.id];
          if (!String(j[s.id] || '').trim()) { kosong++; n++; return; }
          if (k == null) { belum++; return; }
          jml += Math.min(poinSoal(s), Number(k) || 0); n++;
        });
        return { no: i + 1, tipe: 'essay', pertanyaan: s.pertanyaan.slice(0, 120), poin: poinSoal(s), kosong, belum_dikoreksi: belum,
          rata_skor: n ? bulat2(jml / n) : null, persen_benar: n ? Math.round((jml / n / poinSoal(s)) * 100) : null };
      }
      const pilihan = { A: 0, B: 0, C: 0, D: 0, E: 0, kosong: 0 };
      for (const j of selesai) { const x = j[s.id]; if (x && x in pilihan) pilihan[x]++; else pilihan.kosong++; }
      const nBenar = selesai.filter((j) => benarPG(s, j[s.id])).length;
      return { no: i + 1, id: s.id, tipe: 'pg', pertanyaan: s.pertanyaan.slice(0, 120), kunci: s.kunci, kunci_alt: s.kunci_alt, bonus: s.bonus,
        opsi: Object.fromEntries(OPSI.map((x) => [x, String(s[x.toLowerCase()] || '').slice(0, 160)])), poin: poinSoal(s), pilihan,
        persen_benar: selesai.length ? Math.round((nBenar / selesai.length) * 100) : null };
    }),
  };
});

// --- koreksi essay (guru pemilik ujian / admin)
route('GET', /^\/api\/staf\/ujian\/(\d+)\/koreksi$/, 'kelola', async (ctx) => {
  const u = aksesUjian(ctx, ctx.m[1], 'kelola');
  const semua = all('SELECT id, tipe, pertanyaan, gambar, poin, pedoman FROM soal WHERE ujian_id = ? ORDER BY urutan, id', u.id);
  const soal = semua.map((s, i) => ({ ...s, no: i + 1 })).filter((s) => s.tipe === 'essay')
    .map((s) => ({ id: s.id, no: s.no, pertanyaan: s.pertanyaan, gambar: s.gambar ? `/gambar/${s.gambar}` : '', poin: poinSoal(s), pedoman: s.pedoman }));
  const peserta = all(`SELECT p.*, s.nis, s.nama, s.kelas FROM peserta p JOIN siswa s ON s.id = p.siswa_id
    WHERE p.ujian_id = ? AND p.selesai IS NOT NULL ORDER BY s.kelas, s.nama`, u.id).map((p) => {
    const jaw = JSON.parse(p.jawaban || '{}'), skor = JSON.parse(p.skor || '{}');
    const h = hitungNilai(p);
    return {
      id: p.id, nis: p.nis, nama: p.nama, kelas: p.kelas, nilai: h.nilai, dapat: h.dapat, total_poin: h.total_poin, belum_dikoreksi: h.belum_dikoreksi,
      jawaban: Object.fromEntries(soal.map((s) => [s.id, String(jaw[s.id] || '')])),
      skor: Object.fromEntries(soal.filter((s) => skor[s.id] != null).map((s) => [s.id, Number(skor[s.id])])),
    };
  });
  return { soal, peserta };
});
route('POST', /^\/api\/staf\/peserta\/(\d+)\/skor$/, 'kelola', async (ctx) => {
  const { p, u } = aksesPeserta(ctx, ctx.m[1], 'kelola');
  if (p.selesai == null) fail(400, 'Siswa ini masih mengerjakan. Koreksi setelah jawabannya dikumpulkan.');
  const b = await ctx.body();
  const s = get("SELECT id, poin FROM soal WHERE id = ? AND ujian_id = ? AND tipe = 'essay'", num(b.soal_id), u.id) || fail(404, 'Soal essay tidak ditemukan');
  const skor = JSON.parse(p.skor || '{}');
  const mentah = String(b.skor ?? '').trim().replace(',', '.');
  if (mentah === '') delete skor[s.id];
  else {
    const k = Number(mentah);
    if (!Number.isFinite(k) || k < 0 || k > poinSoal(s)) fail(400, `Skor harus antara 0 dan ${poinSoal(s)}`);
    skor[s.id] = bulat2(k);
  }
  run('UPDATE peserta SET skor = ? WHERE id = ?', JSON.stringify(skor), p.id);
  const h = hitungNilai({ ...p, skor: JSON.stringify(skor) });
  run('UPDATE peserta SET benar = ?, nilai = ? WHERE id = ?', h.benar, h.nilai, p.id);
  return { ok: true, nilai: h.nilai, dapat: h.dapat, total_poin: h.total_poin, belum_dikoreksi: h.belum_dikoreksi };
});

// --- admin: backup & aktivitas
route('GET', /^\/api\/admin\/backup$/, 'admin', async () => ({ daftar: daftarBackup(), folder: BACKUP_DIR }));
route('POST', /^\/api\/admin\/backup$/, 'admin', async (ctx) => {
  const nama = buatBackup('manual');
  catat(ctx, `Membuat backup ${nama}`);
  return { ok: true, nama };
});
route('GET', /^\/api\/admin\/backup\/unduh\/([\w.-]+\.db)$/, 'admin', async (ctx) => {
  const file = path.join(BACKUP_DIR, path.basename(ctx.m[1]));
  if (!fs.existsSync(file)) fail(404, 'File backup tidak ditemukan');
  const nama = `cbt-sekolah_${path.basename(file)}`;
  ctx.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${nama}"`, 'Content-Length': fs.statSync(file).size });
  await new Promise((resolve) => fs.createReadStream(file).on('close', resolve).pipe(ctx.res));
});
route('DELETE', /^\/api\/admin\/backup\/([\w.-]+\.db)$/, 'admin', async (ctx) => {
  fs.rmSync(path.join(BACKUP_DIR, path.basename(ctx.m[1])), { force: true });
  catat(ctx, `Menghapus file backup ${ctx.m[1]}`);
  return { ok: true };
});
route('POST', /^\/api\/admin\/pulihkan$/, 'admin', async (ctx) => {
  if (get('SELECT COUNT(*) n FROM peserta WHERE selesai IS NULL').n) fail(400, 'Masih ada siswa yang sedang mengerjakan ujian. Pulihkan setelah ujian selesai.');
  const siapa = ctx.user;
  const buf = await readRaw(ctx.req, 1024 * 1024 * 1024);
  const cadangan = pulihkan(buf);
  run('INSERT INTO aktivitas (waktu, pengguna, aksi) VALUES (?, ?, ?)', Date.now(), `${siapa.nama} (${siapa.username})`,
    `Memulihkan database dari backup; data sebelumnya disimpan di ${cadangan}`);
  return { ok: true, cadangan };
});
route('GET', /^\/api\/admin\/aktivitas$/, 'admin', async () =>
  all('SELECT * FROM aktivitas ORDER BY id DESC LIMIT 300'));

// --- siswa
function siswaBoleh(u, s) {
  const kelasList = u.kelas.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !kelasList.length || kelasList.includes(String(s.kelas).toLowerCase());
}
function siswaIni(ctx) { return get('SELECT * FROM siswa WHERE id = ?', ctx.sesi.uid) || fail(401, 'Sesi tidak valid'); }

route('GET', /^\/api\/siswa\/ujian$/, 'siswa', async (ctx) => {
  const s = siswaIni(ctx);
  const daftar = [];
  const now = Date.now();
  for (const u of all('SELECT u.*, (SELECT COUNT(*) FROM soal WHERE ujian_id = u.id) jml_soal FROM ujian u ORDER BY u.id DESC')) {
    const p = cekWaktuHabis(get('SELECT * FROM peserta WHERE ujian_id = ? AND siswa_id = ?', u.id, s.id));
    const fase = fasePerJadwal(u, now);
    // Belum mulai: tampil jika terbuka sekarang, atau terjadwal nanti (terkunci sampai waktunya).
    if (!p && (!u.aktif || !siswaBoleh(u, s) || !u.jml_soal || fase === 'lewat')) continue;
    if (p && !u.aktif && p.selesai == null) continue;
    const menunggu = !!(p && p.selesai != null && hitungNilai(p).belum_dikoreksi);
    daftar.push({
      id: u.id, judul: u.judul, mapel: u.mapel, durasi: u.durasi, jml_soal: u.jml_soal,
      jadwal_mulai: u.jadwal_mulai || null, jadwal_selesai: u.jadwal_selesai || null,
      terjadwal: !p && fase === 'akan', sekarang: now, batas_keluar: u.batas_keluar, aksi_keluar: u.aksi_keluar,
      seb_wajib: !!u.seb_mode, seb_ok: sebLolos(ctx.sesi, u), di_seb: !!JSON.parse(ctx.sesi.seb || '{}').d,
      seb_guru: !!(u.seb_mode && u.seb_buka === 'guru'),
      seb_file: u.seb_mode && u.seb_buka !== 'guru' ? `/seb/${u.id}-${u.seb_kunci}.seb` : '',
      status: !p ? 'belum' : p.selesai == null ? 'mengerjakan' : 'selesai',
      menunggu_koreksi: menunggu,
      nilai: p && p.selesai != null && u.tampil_nilai && !menunggu ? p.nilai : null,
    });
  }
  return daftar;
});
route('POST', /^\/api\/siswa\/ujian\/(\d+)\/mulai$/, 'siswa', async (ctx) => {
  const s = siswaIni(ctx);
  const u = get('SELECT * FROM ujian WHERE id = ?', num(ctx.m[1])) || fail(404, 'Ujian tidak ditemukan');
  const { token } = await ctx.body();
  const p = cekWaktuHabis(get('SELECT * FROM peserta WHERE ujian_id = ? AND siswa_id = ?', u.id, s.id));
  if (p) {
    if (p.selesai != null) fail(400, 'Kamu sudah menyelesaikan ujian ini');
    if (!u.aktif) fail(400, 'Ujian sedang tidak aktif');
    cekSEB(ctx, u);
    return { ok: true };
  }
  const now = Date.now(), fase = fasePerJadwal(u, now);
  if (fase === 'akan') fail(400, `Ujian ini baru bisa dimulai ${waktuID(u.jadwal_mulai)}`);
  if (fase === 'lewat') fail(400, `Jadwal ujian ini sudah berakhir ${waktuID(u.jadwal_selesai)}`);
  if (u.aktif && siswaBoleh(u, s)) cekSEB(ctx, u);
  if (!u.aktif) fail(400, 'Ujian belum dibuka oleh pengawas');
  if (!siswaBoleh(u, s)) fail(403, 'Ujian ini bukan untuk kelasmu');
  if (String(token || '').trim().toUpperCase() !== u.token.toUpperCase()) fail(400, 'Token ujian salah');
  const soal = all('SELECT * FROM soal WHERE ujian_id = ? ORDER BY urutan, id', u.id);
  if (!soal.length) fail(400, 'Ujian belum memiliki soal');
  const urutan = (u.acak_soal ? acak(soal) : soal).map((x) => x.id);
  const opsi = {};
  for (const x of soal) {
    const ada = OPSI.filter((k) => x[k.toLowerCase()]);
    opsi[x.id] = (u.acak_opsi ? acak(ada) : ada).join('');
  }
  // Waktu mengerjakan tidak melewati akhir jadwal: siswa yang datang terlambat mendapat sisa waktu jadwal.
  let batas = now + u.durasi * 60000;
  if (adaJadwal(u)) batas = Math.min(batas, u.jadwal_selesai);
  try {
    run('INSERT INTO peserta (ujian_id, siswa_id, mulai, batas, urutan_soal, urutan_opsi) VALUES (?,?,?,?,?,?)',
      u.id, s.id, now, batas, JSON.stringify(urutan), JSON.stringify(opsi));
  } catch (e) { if (!/UNIQUE/.test(e.message)) throw e; }
  return { ok: true };
});
function pesertaIni(ctx) {
  const s = siswaIni(ctx);
  const u = get('SELECT * FROM ujian WHERE id = ?', num(ctx.m[1])) || fail(404, 'Ujian tidak ditemukan');
  const p = cekWaktuHabis(get('SELECT * FROM peserta WHERE ujian_id = ? AND siswa_id = ?', u.id, s.id));
  if (!p) fail(400, 'Kamu belum memulai ujian ini');
  return { s, u, p };
}
// Nilai baru ditampilkan ke siswa setelah semua essay-nya dikoreksi guru.
function hasilSelesai(u, p) {
  const h = hitungNilai(p);
  const tampil = !!u.tampil_nilai && !h.belum_dikoreksi;
  const adaEssay = !!get("SELECT 1 FROM soal WHERE ujian_id = ? AND tipe = 'essay' LIMIT 1", u.id);
  return { selesai: true, tampil_nilai: !!u.tampil_nilai, menunggu_koreksi: h.belum_dikoreksi > 0, ada_essay: adaEssay,
    seb_keluar: !!(u.seb_mode && u.seb_keluar),
    nilai: tampil ? h.nilai : null, benar: tampil ? h.benar : null, dapat: tampil ? h.dapat : null, total_poin: tampil ? h.total_poin : null };
}
route('GET', /^\/api\/siswa\/ujian\/(\d+)$/, 'siswa', async (ctx) => {
  const { s, u, p } = pesertaIni(ctx);
  if (p.selesai != null) return hasilSelesai(u, p);
  cekSEB(ctx, u);
  const map = new Map(all('SELECT * FROM soal WHERE ujian_id = ?', u.id).map((x) => [x.id, x]));
  const urutOpsi = JSON.parse(p.urutan_opsi || '{}');
  const ids = JSON.parse(p.urutan_soal).filter((id) => map.has(id));
  for (const id of map.keys()) if (!ids.includes(id)) ids.push(id);
  const soal = ids.map((id) => {
    const x = map.get(id);
    if (x.tipe === 'essay') return { id, tipe: 'essay', poin: poinSoal(x), pertanyaan: x.pertanyaan, gambar: x.gambar ? `/gambar/${x.gambar}` : '', opsi: [] };
    const urut = (urutOpsi[id] || OPSI.filter((k) => x[k.toLowerCase()]).join('')).split('');
    return { id, tipe: 'pg', poin: poinSoal(x), pertanyaan: x.pertanyaan, gambar: x.gambar ? `/gambar/${x.gambar}` : '',
      opsi: urut.filter((k) => x[k.toLowerCase()]).map((k) => ({ k, t: x[k.toLowerCase()] })) };
  });
  // Poin hanya ditampilkan bila ada soal essay atau poinnya tidak sama semua.
  const tampilPoin = soal.some((s) => s.tipe === 'essay') || new Set(soal.map((s) => s.poin)).size > 1;
  return {
    selesai: false, tampil_poin: tampilPoin, terkunci: !!p.terkunci,
    keluar: { jumlah: p.keluar_tab, batas: u.batas_keluar, aksi: u.aksi_keluar },
    ujian: { id: u.id, judul: u.judul, mapel: u.mapel, durasi: u.durasi },
    siswa: { nama: s.nama, nis: s.nis, kelas: s.kelas },
    sisa_ms: Math.max(0, p.batas - Date.now()),
    soal, jawaban: JSON.parse(p.jawaban), ragu: JSON.parse(p.ragu),
  };
});
route('POST', /^\/api\/siswa\/ujian\/(\d+)\/jawab$/, 'siswa', async (ctx) => {
  const { u, p } = pesertaIni(ctx);
  if (p.selesai != null) return hasilSelesai(u, p);
  if (Date.now() > p.batas + GRACE_MS) fail(400, 'Waktu ujian sudah habis');
  if (p.terkunci) fail(423, 'Ujianmu dikunci. Minta pengawas membuka kuncinya.');
  cekSEB(ctx, u);
  const b = await ctx.body();
  const soal = get('SELECT id, tipe FROM soal WHERE id = ? AND ujian_id = ?', num(b.soal_id), u.id) || fail(404, 'Soal tidak ditemukan');
  const id = String(soal.id);
  const jaw = JSON.parse(p.jawaban), ragu = JSON.parse(p.ragu), skor = JSON.parse(p.skor || '{}');
  if ('jawaban' in b) {
    if (soal.tipe === 'essay') {
      const t = String(b.jawaban ?? '').slice(0, 10000);
      if (t.trim()) jaw[id] = t; else delete jaw[id];
      delete skor[id]; // jawaban berubah (mis. setelah tambah waktu) → perlu dikoreksi ulang
    } else {
      const j = String(b.jawaban || '').toUpperCase();
      if (j && !OPSI.includes(j)) fail(400, 'Jawaban tidak valid');
      if (j) jaw[id] = j; else delete jaw[id];
    }
  }
  if ('ragu' in b) { if (b.ragu) ragu[id] = 1; else delete ragu[id]; }
  run('UPDATE peserta SET jawaban = ?, ragu = ?, skor = ? WHERE id = ?', JSON.stringify(jaw), JSON.stringify(ragu), JSON.stringify(skor), p.id);
  return { ok: true, sisa_ms: Math.max(0, p.batas - Date.now()) };
});
route('POST', /^\/api\/siswa\/ujian\/(\d+)\/selesai$/, 'siswa', async (ctx) => {
  const { u, p } = pesertaIni(ctx);
  return hasilSelesai(u, p.selesai != null ? p : selesaikan(p));
});
route('POST', /^\/api\/siswa\/ujian\/(\d+)\/keluar-tab$/, 'siswa', async (ctx) => {
  const { s, u, p } = pesertaIni(ctx);
  if (p.selesai != null) return { selesai: true };
  const info = (jumlah, tindakan = null) => ({ jumlah, batas: u.batas_keluar, aksi: u.aksi_keluar, tindakan });
  if (p.terkunci) return info(p.keluar_tab, 'dikunci'); // sudah dikunci: tidak dihitung lagi
  const jumlah = p.keluar_tab + 1;
  run('UPDATE peserta SET keluar_tab = ?, keluar_terakhir = ? WHERE id = ?', jumlah, Date.now(), p.id);
  if (!u.batas_keluar || jumlah < u.batas_keluar) return info(jumlah);
  if (u.aksi_keluar === 'kumpul') {
    selesaikan({ ...p, keluar_tab: jumlah }, Date.now());
    catat({ user: { username: s.nis, nama: s.nama } }, `Ujian "${u.judul}" dikumpulkan otomatis: ${s.nama} keluar dari halaman ujian ${jumlah}×`);
    return info(jumlah, 'dikumpulkan');
  }
  run('UPDATE peserta SET terkunci = 1 WHERE id = ?', p.id);
  catat({ user: { username: s.nis, nama: s.nama } }, `Ujian "${u.judul}" dikunci: ${s.nama} keluar dari halaman ujian ${jumlah}×`);
  return info(jumlah, 'dikunci');
});

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    // --- Safe Exam Browser: file .seb, alamat keluar, dan pemeriksaan header saat halaman siswa dibuka
    const ms = req.method === 'GET' && /^\/seb\/(\d+)-([a-z0-9]{10})\.seb$/.exec(url.pathname);
    if (ms) {
      const u = get('SELECT * FROM ujian WHERE id = ? AND seb_kunci = ? AND seb_mode > 0', Number(ms[1]), ms[2]) || fail(404, 'File SEB tidak ditemukan');
      const hostParam = hostAman(url.searchParams.get('host'));
      const host = hostParam || hostAman(req.headers.host) || fail(400, 'Alamat server tidak valid');
      const https = hostParam ? url.searchParams.get('https') === '1' : infoKlien(req).https;
      const nama = `ujian-${u.id}-${u.judul}`.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
      res.writeHead(200, { 'Content-Type': 'application/seb', 'Content-Disposition': `attachment; filename="${nama}.seb"`, 'Cache-Control': 'no-store' });
      return res.end(sebFile(u, host, https));
    }
    if (req.method === 'GET' && url.pathname === SEB_KELUAR) {
      // SEB menutup diri saat membuka alamat ini (quitURL). Sesi siswa sekaligus di-logout.
      const sid = parseCookies(req.headers.cookie).sid;
      if (sid) run("DELETE FROM sesi WHERE token = ? AND role = 'siswa'", sid);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0', 'Cache-Control': 'no-store' });
      return res.end(`<!DOCTYPE html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Keluar</title><link rel="stylesheet" href="/style.css"><body><div class="card hasil"><h2>Kamu sudah keluar</h2>
        <p class="muted">Jika Safe Exam Browser tidak tertutup sendiri, minta pengawas menutupnya dengan password keluar.</p>
        <a class="btn" href="/">Kembali ke halaman masuk</a></div></body></html>`);
    }
    if (req.method === 'GET' && url.pathname === '/siswa') {
      const sid = parseCookies(req.headers.cookie).sid;
      if (sid) sebCatat(get('SELECT * FROM sesi WHERE token = ?', sid), req);
    }
    if (req.method === 'GET' && HALAMAN[url.pathname]) {
      const nama = HALAMAN[url.pathname];
      const isi = aset(nama);
      if (isi == null) fail(404, 'Tidak ditemukan');
      res.writeHead(200, { 'Content-Type': MIME[path.extname(nama)] || 'text/plain', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'SAMEORIGIN' });
      return res.end(isi);
    }
    const mg = req.method === 'GET' && /^\/gambar\/([a-f0-9]{20}\.(?:png|jpg|gif|webp))$/.exec(url.pathname);
    if (mg) {
      const g = get('SELECT mime, data FROM gambar WHERE kode = ?', mg[1]) || fail(404, 'Gambar tidak ditemukan');
      res.writeHead(200, { 'Content-Type': g.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      return res.end(Buffer.from(g.data));
    }
    if (!url.pathname.startsWith('/api/')) fail(404, 'Halaman tidak ditemukan');
    const cookies = parseCookies(req.headers.cookie);
    const sesi = cookies.sid ? get('SELECT * FROM sesi WHERE token = ?', cookies.sid) : null;
    sebCatat(sesi, req); // bila SEB juga mengirim header pada permintaan API
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = url.pathname.match(r.pattern);
      if (!m) continue;
      let user = null;
      if (sesi && sesi.role === 'staf') user = get('SELECT id, username, nama, role FROM pengguna WHERE id = ? AND aktif = 1', sesi.uid) || null;
      if (r.role) {
        if (!sesi) fail(401, 'Silakan login terlebih dahulu');
        if (r.role === 'siswa') { if (sesi.role !== 'siswa') fail(401, 'Silakan login sebagai siswa'); }
        else {
          if (!user) fail(401, 'Silakan login terlebih dahulu');
          if (r.role === 'admin' && user.role !== 'admin') fail(403, 'Hanya admin yang boleh melakukan ini');
          if (r.role === 'kelola' && user.role === 'pengawas') fail(403, 'Pengawas tidak boleh mengubah ujian atau soal');
        }
      }
      if (req.method !== 'GET' && req.headers['x-cbt'] !== '1') fail(403, 'Permintaan ditolak');
      let cache;
      const ctx = { req, res, url, m, sesi, user, body: () => (cache ??= readJSON(req)) };
      const out = await r.handler(ctx);
      if (out !== undefined) sendJSON(res, 200, out);
      return;
    }
    fail(404, 'Endpoint tidak ditemukan');
  } catch (e) {
    const code = e instanceof HttpErr ? e.code : 500;
    if (code === 500) console.error(e);
    if (!res.headersSent) sendJSON(res, code, { error: code === 500 ? 'Terjadi kesalahan di server' : e.message });
    else res.end();
  }
});

let cobaPort = 0;
server.on('error', (e) => {
  // setelah pembaruan, server lama mungkin belum melepas port: coba lagi sebentar
  if (e.code === 'EADDRINUSE' && process.argv.includes('--setelah-update') && cobaPort++ < 20) {
    setTimeout(() => server.listen(PORT, '0.0.0.0'), 1000);
    return;
  }
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} sudah dipakai program lain.`);
    console.error(`  Jalankan dengan port lain, contoh:  CBT-Sekolah.exe 8081\n`);
  } else console.error(e);
  if (IS_SEA) setTimeout(() => process.exit(1), 15000); else process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  backupOtomatis();
  try { bersihkanGambar(); } catch { /* abaikan */ }
  const garis = '='.repeat(64);
  console.log(garis);
  console.log(`  CBT SEKOLAH v${VERSI} - ${identitas().nama_sekolah}`);
  console.log(garis);
  console.log(`  Halaman guru  : http://localhost:${PORT}/admin`);
  const lan = alamatLAN();
  if (lan.length) {
    console.log('  Alamat untuk siswa (buka di browser komputer/HP siswa):');
    for (const a of lan.filter((x) => !x.virtual)) console.log(`     http://${a.ip}:${PORT}    (${a.nama})`);
    const v = lan.filter((x) => x.virtual);
    if (v.length) console.log(`     (jaringan virtual/VPN, biasanya tidak dipakai: ${v.map((x) => x.ip).join(', ')})`);
  } else console.log('  (Tidak ada jaringan terdeteksi — sambungkan ke WiFi/LAN sekolah)');
  console.log(`  Data   : ${DATA_DIR}`);
  console.log(`  Backup : otomatis harian di ${BACKUP_DIR}`);
  console.log(LAYANAN ? '  Berjalan sebagai layanan Windows (menyala otomatis saat komputer hidup).' : '  Jangan tutup jendela ini selama ujian berlangsung.');
  if (process.argv.includes('--setelah-update')) console.log(`  Pembaruan ke v${VERSI} berhasil dipasang.`);
  console.log(garis);
  if (IS_SEA && !NO_BROWSER && process.platform === 'win32') exec(`start "" "http://localhost:${PORT}/admin"`);
});

function tutup() { console.log('\nMenutup server...'); server.close(); try { db.close(); } catch {} process.exit(0); }
process.on('SIGINT', tutup);
process.on('SIGTERM', tutup);
