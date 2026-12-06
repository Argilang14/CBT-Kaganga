# Mengatur CBT Sekolah sebagai layanan latar belakang Windows (Task Scheduler, akun SYSTEM).
# Dipanggil oleh installer; bisa juga dijalankan manual dari PowerShell "Run as administrator":
#   powershell -ExecutionPolicy Bypass -File layanan.ps1 -Aksi pasang -Port 8080
#   powershell -ExecutionPolicy Bypass -File layanan.ps1 -Aksi mulai-ulang
#   powershell -ExecutionPolicy Bypass -File layanan.ps1 -Aksi henti
#   powershell -ExecutionPolicy Bypass -File layanan.ps1 -Aksi lepas
#   powershell -ExecutionPolicy Bypass -File layanan.ps1 -Aksi reset-admin   (login admin kembali ke admin / admin123)
# Data ujian ada di C:\ProgramData\CBT Sekolah\data dan TIDAK dihapus oleh skrip ini.
param(
  [ValidateSet('pasang', 'lepas', 'henti', 'mulai', 'mulai-ulang', 'salin-data', 'reset-admin')]
  [string]$Aksi = 'pasang',
  [int]$Port = 8080,
  [string]$Folder = $PSScriptRoot,
  [string]$Dari = ''
)
$ErrorActionPreference = 'Stop'
$Nama = 'CBT Sekolah'
$Exe = Join-Path $Folder 'CBT-Sekolah.exe'
$Data = Join-Path $env:ProgramData 'CBT Sekolah\data'

function Hentikan {
  Stop-ScheduledTask -TaskName $Nama -ErrorAction SilentlyContinue
  # proses yang dinyalakan ulang sesudah pembaruan otomatis bisa berada di luar tugas: hentikan menurut lokasi exe
  Get-Process -Name 'CBT-Sekolah' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and ($_.Path -ieq $Exe) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
  for ($i = 0; $i -lt 20; $i++) {
    if (-not (Get-Process -Name 'CBT-Sekolah' -ErrorAction SilentlyContinue | Where-Object { $_.Path -ieq $Exe })) { break }
    Start-Sleep -Milliseconds 500
  }
}

switch ($Aksi) {
  'pasang' {
    if (-not (Test-Path $Exe)) { throw "Tidak menemukan $Exe" }
    Hentikan
    New-Item -ItemType Directory -Force -Path $Data | Out-Null
    $aksiTugas = New-ScheduledTaskAction -Execute $Exe -Argument "$Port --layanan --data `"$Data`"" -WorkingDirectory $Folder
    # menyala saat komputer hidup (sebelum ada yang login), lalu diperiksa tiap 2 menit:
    # bila server mati karena sebab apa pun, ia dinyalakan lagi (tugas yang masih berjalan tidak digandakan)
    $saatHidup = New-ScheduledTaskTrigger -AtStartup
    $penjaga = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 2)
    $akun = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $atur = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
      -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
    Register-ScheduledTask -TaskName $Nama -Action $aksiTugas -Trigger @($saatHidup, $penjaga) -Principal $akun -Settings $atur `
      -Description 'Server CBT Sekolah. Dipasang oleh installer CBT Sekolah.' -Force | Out-Null
    # izinkan komputer siswa di jaringan sekolah membuka server
    & netsh advfirewall firewall delete rule name="$Nama" | Out-Null
    & netsh advfirewall firewall add rule name="$Nama" dir=in action=allow program="$Exe" enable=yes profile=any | Out-Null
    Start-ScheduledTask -TaskName $Nama
    Write-Output "Layanan '$Nama' terpasang di port $Port. Data: $Data"
    # pastikan server benar-benar menjawab
    for ($i = 0; $i -lt 40; $i++) {
      try { Invoke-WebRequest "http://127.0.0.1:$Port/api/identitas" -UseBasicParsing -TimeoutSec 2 | Out-Null; Write-Output 'Server menjawab.'; exit 0 }
      catch { Start-Sleep -Milliseconds 500 }
    }
    $dengar = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($dengar) {
      $p = Get-Process -Id $dengar.OwningProcess -ErrorAction SilentlyContinue
      Write-Output "PERINGATAN: port $Port sedang dipakai program lain ($($p.ProcessName) $($p.Path)). Tutup program itu (misalnya CBT versi portable); server CBT akan menyala sendiri dalam 2 menit. Atau pasang ulang dengan port lain."
    } else {
      Write-Output "PERINGATAN: server belum menjawab di port $Port. Lihat catatan di $Data\server.log"
    }
    exit 2
  }
  'lepas' {
    Hentikan
    Unregister-ScheduledTask -TaskName $Nama -Confirm:$false -ErrorAction SilentlyContinue
    & netsh advfirewall firewall delete rule name="$Nama" | Out-Null
    Write-Output "Layanan '$Nama' dilepas. Data tetap tersimpan di $Data"
  }
  'henti' { Hentikan; Write-Output 'Server CBT dihentikan.' }
  'mulai' { Start-ScheduledTask -TaskName $Nama; Write-Output 'Server CBT dinyalakan.' }
  'mulai-ulang' { Hentikan; Start-ScheduledTask -TaskName $Nama; Write-Output 'Server CBT dinyalakan ulang.' }
  'reset-admin' {
    Hentikan
    & $Exe --reset-admin --keluar --data $Data | Out-Null
    Start-ScheduledTask -TaskName $Nama
    Write-Output 'Login admin direset ke admin / admin123. Segera ganti password setelah masuk.'
  }
  'salin-data' {
    # menyalin data dari CBT versi portable (folder berisi CBT-Sekolah.exe dan folder data) ke folder data layanan
    $sumber = Join-Path $Dari 'data'
    if (-not (Test-Path (Join-Path $sumber 'cbt.db'))) { throw "Tidak ada data CBT di $sumber" }
    if (Test-Path (Join-Path $Data 'cbt.db')) { Write-Output "Folder data layanan sudah berisi data. Tidak disalin."; break }
    # tutup CBT portable lebih dulu supaya database tersalin utuh
    $exeLama = Join-Path $Dari 'CBT-Sekolah.exe'
    Get-Process -Name 'CBT-Sekolah' -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -and ($_.Path -ieq $exeLama) } | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    New-Item -ItemType Directory -Force -Path $Data | Out-Null
    Copy-Item -Path (Join-Path $sumber '*') -Destination $Data -Recurse -Force
    Write-Output "Data disalin dari $sumber ke $Data (data lama tidak dihapus)."
  }
}
