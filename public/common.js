// Utilitas bersama untuk halaman guru dan siswa.
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(method, url, body) {
  const opt = { method, headers: { 'X-CBT': '1' } };
  if (body instanceof Blob) { opt.headers['Content-Type'] = 'application/octet-stream'; opt.body = body; }
  else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opt); } catch { throw new Error('Tidak terhubung ke server. Periksa jaringan.'); }
  let data = null;
  try { data = await res.json(); } catch { /* bukan JSON */ }
  if (res.status === 401 && !url.includes('/api/login')) { location.href = '/'; throw new Error('Sesi berakhir'); }
  if (!res.ok) throw new Error((data && data.error) || `Kesalahan ${res.status}`);
  return data;
}

function toast(msg, type = '') {
  let box = $('#toast');
  if (!box) { box = document.createElement('div'); box.id = 'toast'; document.body.appendChild(box); }
  const d = document.createElement('div');
  d.className = type; d.textContent = msg;
  box.appendChild(d);
  setTimeout(() => d.remove(), type === 'error' ? 5000 : 2800);
}

// Modal sederhana. Mengembalikan elemen modal; panggil close() untuk menutup.
function modal(html, { wide = false } = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bg);
  const m = bg.firstElementChild;
  m.close = () => bg.remove();
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) m.close(); });
  $$('[data-close]', m).forEach((b) => b.addEventListener('click', () => m.close()));
  const first = $('input, textarea, select', m);
  if (first) setTimeout(() => first.focus(), 30);
  return m;
}

function konfirmasi(judul, pesan, { ok = 'Ya', bahaya = false } = {}) {
  return new Promise((resolve) => {
    const m = modal(`<h2>${esc(judul)}</h2><p class="muted">${pesan}</p>
      <div class="actions"><button class="btn" data-batal>Batal</button>
      <button class="btn ${bahaya ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`);
    $('[data-batal]', m).onclick = () => { m.close(); resolve(false); };
    $('[data-ok]', m).onclick = () => { m.close(); resolve(true); };
    setTimeout(() => $('[data-ok]', m).focus(), 30);
  });
}

function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return o;
}

function waktu(t) {
  return t ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
}

function unduhTeks(nama, isi, tipe = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + isi], { type: tipe + ';charset=utf-8' }));
  a.download = nama;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Identitas sekolah (dipakai login, kop cetak, sidebar)
let _identitas = null;
async function ambilIdentitas() {
  if (!_identitas) _identitas = await api('GET', '/api/identitas').catch(() => ({ nama_sekolah: 'CBT Sekolah' }));
  return _identitas;
}
// Kop surat resmi: logo kiri, baris instansi, nama sekolah, alamat, logo kanan, lalu garis ganda (tebal + tipis).
// Tiap baris diusahakan muat satu baris: ukuran huruf dikecilkan sampai pas, diukur pada lebar cetak A4 (180 mm).
const KOP_HURUF = { 'kop-b1': [14, 9], 'kop-b2': [10, 7], 'kop-nama': [16, 10], 'kop-alamat': [10, 7.5] };
function kopSuratSaja(id) {
  const alamat = id.kop_alamat || [id.alamat, id.kota].filter(Boolean).join(', ') + (id.npsn ? ' · NPSN ' + id.npsn : '');
  const html = `<div class="kop">
    <div class="kop-logo">${id.logo_url ? `<img src="${esc(id.logo_url)}" alt="">` : ''}</div>
    <div class="kop-teks">
      ${id.kop_baris1 ? `<div class="kop-b1">${esc(id.kop_baris1)}</div>` : ''}
      ${id.kop_baris2 ? `<div class="kop-b2">${esc(id.kop_baris2)}</div>` : ''}
      <div class="kop-nama">${esc(id.kop_nama || id.nama_sekolah)}</div>
      ${alamat ? `<div class="kop-alamat">${esc(alamat)}</div>` : ''}</div>
    <div class="kop-logo">${id.logo2_url ? `<img src="${esc(id.logo2_url)}" alt="">` : ''}</div></div>`;
  if (typeof document === 'undefined' || !document.body) return html;
  const ukur = document.createElement('div');
  ukur.className = 'kertas';
  ukur.style.cssText = 'position:absolute;left:-10000px;top:0;width:180mm;padding:0;visibility:hidden';
  ukur.innerHTML = html;
  document.body.appendChild(ukur);
  for (const el of ukur.querySelectorAll('.kop-teks > div')) {
    const [awal, min] = KOP_HURUF[el.className] || [10, 7];
    let pt = awal;
    el.style.whiteSpace = 'nowrap'; el.style.fontSize = pt + 'pt';
    while (el.scrollWidth > el.clientWidth + 1 && pt > min) { pt -= 0.25; el.style.fontSize = pt + 'pt'; }
    if (el.scrollWidth > el.clientWidth + 1) el.style.whiteSpace = ''; // tetap tidak muat: boleh dua baris
  }
  const hasil = ukur.innerHTML;
  ukur.remove();
  return hasil;
}
function kopSurat(id, judul, sub = '') {
  return `${kopSuratSaja(id)}
    <h3 class="kop-judul">${esc(judul)}</h3>${sub ? `<p class="kop-sub">${sub}</p>` : ''}`;
}
function ttd(id, kiri, kanan) {
  const tgl = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const kol = (x, tanggal) => `<div>${tanggal ? esc((id.kota ? id.kota + ', ' : '') + tgl) : '&nbsp;'}<br>${esc(x.jabatan)}<div class="ttd-ruang"></div>
    <b><u>${esc(x.nama || '..................................')}</u></b>${x.nip ? `<br>NIP. ${esc(x.nip)}` : ''}</div>`;
  return `<div class="ttd">${kiri ? kol(kiri, false) : '<div></div>'}${kol(kanan, true)}</div>`;
}
// Tampilkan dokumen siap cetak (A4) dalam dialog.
function cetakDokumen(judul, isi) {
  const m = modal(`<div id="cetak">
    <div class="row spread noprint" style="margin-bottom:1rem"><h2 style="margin:0">${esc(judul)}</h2>
      <div class="row"><button class="btn" data-close>Tutup</button><button class="btn primary" id="print">Cetak</button></div></div>
    <div class="kertas">${isi}</div></div>`, { wide: true });
  $('#print', m).onclick = () => window.print();
  return m;
}
// Kecilkan gambar sebelum diunggah (maks. 1280px) agar database tetap ringan.
function gambarKeDataURL(file, maks = 1280) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return reject(new Error('Pilih file gambar PNG/JPG/GIF/WEBP'));
    if (file.type === 'image/gif') { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; return r.readAsDataURL(file); }
    const img = new Image();
    img.onload = () => {
      const skala = Math.min(1, maks / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * skala); c.height = Math.round(img.height * skala);
      const g = c.getContext('2d');
      if (file.type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.85));
    };
    img.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
    img.src = URL.createObjectURL(file);
  });
}
// Token ditulis per kotak huruf, seperti kolom nama di LJK.
function tokenKotak(t, besar = false) {
  return `<span class="token ${besar ? 'besar' : ''}" aria-label="Token ${esc(t)}">${[...String(t || '')].map((c) => `<i>${esc(c)}</i>`).join('')}</span>`;
}
// Angka gaya Indonesia: 2.5 → "2,5"
function angkaID(n) { return n == null || n === '' ? '–' : String(Math.round(Number(n) * 100) / 100).replace('.', ','); }
function ukuranFile(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.ceil(b / 1024) + ' KB'; }

function bacaFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Gagal membaca file'));
    r.readAsText(file, 'utf-8');
  });
}
