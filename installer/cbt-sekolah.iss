; Installer CBT Sekolah (Inno Setup 6).
; Buat dulu dist\CBT-Sekolah.exe dengan "node build.js", lalu:
;   ISCC.exe /DVersi=2.7.0 installer\cbt-sekolah.iss
; Hasil: dist\CBT-Sekolah-Setup.exe
;
; Yang dilakukan installer:
;  - memasang aplikasi ke C:\Program Files\CBT Sekolah
;  - menyimpan data di C:\ProgramData\CBT Sekolah\data (tidak ikut terhapus saat uninstall)
;  - mendaftarkan server sebagai tugas latar belakang Windows (akun SYSTEM) yang menyala
;    otomatis saat komputer hidup, sebelum ada yang login, dan dinyalakan lagi bila mati
;  - membuka firewall untuk komputer siswa, dan membuat shortcut "Panel Guru CBT Sekolah"

#ifndef Versi
  #define Versi "0.0.0"
#endif
#define Nama "CBT Sekolah"

[Setup]
AppId={{6B3F2C1A-8E4D-4C59-9A7B-2D0E5F1C3B84}
AppName={#Nama}
AppVersion={#Versi}
AppVerName={#Nama} {#Versi}
AppPublisher=CBT Kaganga
AppPublisherURL=https://github.com/Argilang14/CBT-Kaganga
DefaultDirName={autopf}\{#Nama}
DefaultGroupName={#Nama}
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=CBT-Sekolah-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\CBT-Sekolah.exe
UninstallDisplayName={#Nama}
VersionInfoVersion={#Versi}
CloseApplications=no
RestartApplications=no

[Languages]
Name: "id"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel2=Program ini akan memasang [name/ver] di komputer server sekolah.%n%nServer CBT akan berjalan otomatis di latar belakang setiap kali komputer dinyalakan, tanpa perlu membuka jendela apa pun.%n%nBila CBT versi portable sedang terbuka, biarkan saja: installer bisa menyalin datanya.
FinishedLabel=[name] sudah terpasang dan servernya sudah berjalan.%n%nPanel guru bisa dibuka dari shortcut "Panel Guru CBT Sekolah" di desktop atau Start Menu.

[CustomMessages]
id.TugasDesktop=Buat shortcut Panel Guru di desktop
id.TugasGrup=Shortcut:
id.BukaPanel=Buka Panel Guru sekarang

[Tasks]
Name: "desktopicon"; Description: "{cm:TugasDesktop}"; GroupDescription: "{cm:TugasGrup}"

[Dirs]
Name: "{commonappdata}\{#Nama}\data"; Flags: uninsneveruninstall

[Files]
Source: "..\dist\CBT-Sekolah.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "layanan.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\PANDUAN.md"; DestDir: "{app}"; Flags: ignoreversion

[INI]
Filename: "{app}\Panel Guru CBT Sekolah.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:{code:AmbilPort}/admin"
Filename: "{app}\Panel Guru CBT Sekolah.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\CBT-Sekolah.exe"
Filename: "{app}\Panel Guru CBT Sekolah.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"

[Icons]
Name: "{group}\Panel Guru CBT Sekolah"; Filename: "{app}\Panel Guru CBT Sekolah.url"; IconFilename: "{app}\CBT-Sekolah.exe"
Name: "{group}\Folder Data CBT"; Filename: "{commonappdata}\{#Nama}\data"
Name: "{group}\Hapus CBT Sekolah"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Panel Guru CBT Sekolah"; Filename: "{app}\Panel Guru CBT Sekolah.url"; IconFilename: "{app}\CBT-Sekolah.exe"; Tasks: desktopicon

[Run]
Filename: "http://localhost:{code:AmbilPort}/admin"; Description: "{cm:BukaPanel}"; Flags: shellexec postinstall nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\layanan.ps1"" -Aksi lepas"; Flags: runhidden waituntilterminated; RunOnceId: "LepasLayanan"

[UninstallDelete]
Type: files; Name: "{app}\Panel Guru CBT Sekolah.url"
Type: files; Name: "{app}\CBT-Sekolah.lama.exe"
Type: files; Name: "{app}\CBT-Sekolah.baru.exe"

[Code]
var
  HalPort: TInputQueryWizardPage;
  HalAdaPortable: TInputOptionWizardPage;
  HalPortable: TInputDirWizardPage;

function FolderData: String;
begin
  Result := ExpandConstant('{commonappdata}\{#Nama}\data');
end;

function AmbilPort(Param: String): String;
begin
  Result := Trim(HalPort.Values[0]);
end;

procedure InitializeWizard;
begin
  HalPort := CreateInputQueryPage(wpSelectDir, 'Port server',
    'Nomor port yang dipakai server CBT di komputer ini.',
    'Siswa membuka CBT di alamat http://IP-komputer-ini:PORT. Biarkan 8080 bila tidak ada program lain yang memakainya. ' +
    'Bila komputer ini juga menjalankan aplikasi lain (misalnya e-Rapor), pilih port yang berbeda dari aplikasi itu, misalnya 8099.');
  HalPort.Add('Port (1024 - 65535):', False);
  // bisa juga diisi dari baris perintah:  CBT-Sekolah-Setup.exe /PORT=8099
  HalPort.Values[0] := ExpandConstant('{param:PORT|' + GetPreviousData('Port', '8080') + '}');

  HalAdaPortable := CreateInputOptionPage(HalPort.ID, 'Data dari CBT versi portable',
    'Apakah sebelumnya sekolah sudah memakai CBT-Sekolah.exe tanpa installer?',
    'Data lama (siswa, soal, nilai) bisa disalin ke ' + FolderData + '. Folder lama tidak diubah.', True, False);
  HalAdaPortable.Add('Belum, ini pertama kali memakai CBT');
  HalAdaPortable.Add('Sudah, salin data dari CBT versi portable');
  HalAdaPortable.SelectedValueIndex := 0;

  HalPortable := CreateInputDirPage(HalAdaPortable.ID, 'Data dari CBT versi portable',
    'Pilih folder CBT versi portable.',
    'Pilih folder tempat CBT-Sekolah.exe versi lama berada (folder yang berisi folder "data"). ' +
    'CBT versi portable akan ditutup saat datanya disalin, jadi jangan lakukan ini ketika ujian berlangsung.', False, '');
  HalPortable.Add('Folder CBT versi portable:');
  HalPortable.Values[0] := 'C:';
  // baris perintah:  CBT-Sekolah-Setup.exe /PORTABLE="D:\CBT"  (salin data dari versi portable)
  if ExpandConstant('{param:PORTABLE|}') <> '' then begin
    HalAdaPortable.SelectedValueIndex := 1;
    HalPortable.Values[0] := ExpandConstant('{param:PORTABLE|}');
  end;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Port', AmbilPort(''));
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  // halaman pindah data hanya muncul bila folder data layanan masih kosong
  Result := ((PageID = HalAdaPortable.ID) or (PageID = HalPortable.ID)) and FileExists(FolderData + '\cbt.db');
  if (PageID = HalPortable.ID) and (HalAdaPortable.SelectedValueIndex <> 1) then Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  P: Integer;
  D: String;
begin
  Result := True;
  if CurPageID = HalPort.ID then begin
    P := StrToIntDef(AmbilPort(''), 0);
    if (P < 1024) or (P > 65535) then begin
      MsgBox('Isi port dengan angka antara 1024 dan 65535, misalnya 8080.', mbError, MB_OK);
      Result := False;
    end;
  end;
  if CurPageID = HalPortable.ID then begin
    D := Trim(HalPortable.Values[0]);
    if not FileExists(AddBackslash(D) + 'data\cbt.db') then begin
      MsgBox('Di folder itu tidak ada data CBT (data\cbt.db). Pilih folder tempat CBT-Sekolah.exe versi lama, atau kembali dan pilih "Belum".', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

// menjalankan layanan.ps1 dan mengembalikan kode keluarnya; keluaran disimpan di Pesan
function JalankanLayanan(Skrip, Argumen: String; var Pesan: AnsiString): Integer;
var
  BerkasLog: String;
begin
  BerkasLog := ExpandConstant('{tmp}\layanan-log.txt');
  DeleteFile(BerkasLog);
  if not Exec(ExpandConstant('{cmd}'), '/c powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + Skrip + '" ' + Argumen + ' > "' + BerkasLog + '" 2>&1',
    '', SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
  Pesan := '';
  LoadStringFromFile(BerkasLog, Pesan);
  Log(Pesan);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Pesan: AnsiString;
begin
  Result := '';
  // hentikan server yang terpasang (pembaruan) supaya file exe bisa diganti
  if FileExists(AddBackslash(WizardDirValue) + 'CBT-Sekolah.exe') then begin
    ExtractTemporaryFile('layanan.ps1');
    JalankanLayanan(ExpandConstant('{tmp}\layanan.ps1'), '-Aksi henti -Folder "' + WizardDirValue + '"', Pesan);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Kode: Integer;
  Pesan: AnsiString;
  Skrip, D: String;
begin
  if CurStep <> ssPostInstall then exit;
  Skrip := ExpandConstant('{app}\layanan.ps1');
  D := Trim(HalPortable.Values[0]);
  if (HalAdaPortable.SelectedValueIndex = 1) and not FileExists(FolderData + '\cbt.db') then begin
    WizardForm.StatusLabel.Caption := 'Menyalin data dari CBT versi portable...';
    Kode := JalankanLayanan(Skrip, '-Aksi salin-data -Dari "' + RemoveBackslashUnlessRoot(D) + '"', Pesan);
    if Kode <> 0 then
      MsgBox('Data dari CBT versi portable gagal disalin:' + #13#10#13#10 + Pesan + #13#10 +
        'Data bisa dipindahkan nanti lewat menu Backup & Pulihkan di panel guru.', mbError, MB_OK);
  end;
  WizardForm.StatusLabel.Caption := 'Menyalakan server CBT...';
  Kode := JalankanLayanan(Skrip, '-Aksi pasang -Port ' + AmbilPort(''), Pesan);
  if Kode = 2 then
    MsgBox(Pesan, mbInformation, MB_OK)
  else if Kode <> 0 then
    MsgBox('Server CBT gagal didaftarkan sebagai layanan:' + #13#10#13#10 + Pesan, mbError, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
    MsgBox('CBT Sekolah sudah dihapus. Data ujian, siswa, dan backup TIDAK dihapus dan masih ada di:' + #13#10 +
      ExpandConstant('{commonappdata}\{#Nama}\data') + #13#10#13#10 +
      'Bila memasang CBT Sekolah lagi, data itu langsung dipakai kembali.', mbInformation, MB_OK);
end;
