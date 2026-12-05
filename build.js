// Membuat dist/CBT-Sekolah.exe (Node.js Single Executable Application).
// Jalankan:  npm install   lalu   npm run build
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const EXE = path.join(DIST, process.platform === 'win32' ? 'CBT-Sekolah.exe' : 'cbt-sekolah');
fs.mkdirSync(DIST, { recursive: true });

// 1. gabungkan server + halaman web menjadi satu file JS
const assets = {};
for (const f of fs.readdirSync(path.join(ROOT, 'public'))) assets[f] = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const bundle = `'use strict';\nglobalThis.__CBT_ASSETS__ = ${JSON.stringify(assets)};\n${server}`;
fs.writeFileSync(path.join(DIST, 'bundle.js'), bundle);
console.log('✓ bundle.js', (bundle.length / 1024).toFixed(0), 'KB');

// 2. buat blob SEA
const cfg = { main: 'dist/bundle.js', output: 'dist/sea-prep.blob', disableExperimentalSEAWarning: true, useCodeCache: false };
fs.writeFileSync(path.join(DIST, 'sea-config.json'), JSON.stringify(cfg, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', path.join(DIST, 'sea-config.json')], { cwd: ROOT, stdio: 'inherit' });

// 3. salin node.exe lalu suntikkan blob
fs.copyFileSync(process.execPath, EXE);
const postject = path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js');
if (!fs.existsSync(postject)) { console.error('postject belum terpasang. Jalankan: npm install'); process.exit(1); }
execFileSync(process.execPath, [postject, EXE, 'NODE_SEA_BLOB', path.join(DIST, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });

fs.rmSync(path.join(DIST, 'sea-prep.blob'));
fs.rmSync(path.join(DIST, 'sea-config.json'));
console.log('✓ Selesai:', EXE, (fs.statSync(EXE).size / 1048576).toFixed(1), 'MB');
