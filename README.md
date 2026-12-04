# Scan Indexing (Next.js)

Upload file `.xlsb` di komputer, lihat data Excel-nya, lalu scan folder/box/CIF memakai **kamera HP**.
Setiap dokumen yang selesai langsung ditulis ke sheet **Data Entry** di Excel yang terbuka
(rumus G, H, I, L, M tetap hidup, format file tidak berubah).

## Menjalankan (Mac atau Windows + Microsoft Excel desktop + Node.js 20.9+)

```bash
npm install
npm run dev
```

1. **Mac:** jalankan `npm run selftest` sekali untuk menguji tulis/baca; saat pertama kali macOS meminta izin mengontrol Excel, pilih **Izinkan**.
   **Windows:** gunakan Windows dengan Microsoft Excel desktop terpasang dan jalankan perintah dari akun Windows yang sama dengan Excel.
   Akses Excel dilakukan melalui PowerShell/COM; tidak perlu memasang paket tambahan.
2. Buka alamat laptop yang dicetak di Terminal (di Mac juga bisa `https://localhost:3000/?k=...`). Peringatan sertifikat -> **Lanjutkan**.
3. **Upload file .xlsb** -> otomatis terbuka di Excel, datanya tampil di tabel (diperbarui otomatis). Pairing HP juga bisa dilakukan sebelum workbook dibuka.
4. Tekan **Scan** (atau **QR & kode HP** jika workbook belum dibuka) -> muncul QR halaman HP. Scan QR dengan kamera HP (Wi-Fi yang sama).
5. Di web laptop tekan **Buat kode** -> muncul **kode 6 digit** (sekali pakai, berlaku 10 menit). Di HP hanya ada kolom input kode: ketik kode itu -> **Hubungkan**.
6. Di HP: **Scan untuk Input**. (**Cek Kategori Box** = masih maintenance.)

Di tabel web, urutan mengikuti baris Excel: data terlama di atas dan data terbaru di bawah. Baris kosong di antara data tetap ditampilkan; tekan **Input** untuk mengisi baris tersebut. **Hapus** mengosongkan data satu baris dan memulihkan rumus tanpa menggeser baris lain.

Pada Windows, `npm run dev` mengikat server ke alamat LAN yang terdeteksi dan membuat HTTPS melalui Next.js. Izinkan Node.js di Windows Defender Firewall untuk jaringan **Private**; bila diminta di HP, lanjutkan melewati peringatan sertifikat lokal. Pastikan laptop dan HP berada di Wi-Fi yang sama. Excel harus dibuka di PC yang menjalankan server karena PC itu yang menulis workbook.

HP yang sudah terhubung tetap tersambung (tidak perlu kode lagi) sampai laptop menekan **Putuskan semua HP**.
Keamanan: kode salah 5x -> dikunci 60 detik; token HP hanya boleh scan/input (tidak bisa upload, unduh file, atau membuat kode).

Coba tanpa Excel: `npm run demo` (data hanya di memori).

## Scan barcode & baca dokumen lewat kamera / foto

Setiap langkah di HP punya kamera dan tombol **📸 Foto & baca**. Semua proses berjalan **di HP Anda** (foto tidak dikirim ke mana pun);
aset (WASM barcode, mesin OCR, data bahasa) disalin ke `public/` otomatis saat `npm install` (skrip `scripts/copy-assets.mjs`).

| Langkah | Yang dibaca | Cara |
|---|---|---|
| Box Lama / Box A / Box B | barcode 8 digit (mis. `02342023`) | pratinjau langsung membaca otomatis; barcode miring/kecil: **Foto & baca** |
| No. Folder | barcode 10 digit (mis. `0006963362`) | sama |
| No. CIF | barcode, atau teks `ddd-dddddd` pada formulir | foto -> OCR -> ketuk kandidat |
| Nama customer / Asal unit / Periode | teks pada dokumen | foto -> OCR -> ketuk baris yang benar (bisa diedit dulu) |
| Tanggal | tanggal pada dokumen (`15/03/2024`, `15 Maret 2024`, ...) | foto -> OCR -> ketuk tanggal (baris berlabel "Tanggal" diutamakan, "Dicetak" diturunkan) |

OCR CIF dan nama memperbesar serta meningkatkan kontras foto, lalu mencoba pembacaan baris dan blok. Tulisan tangan yang jelas dapat terbaca, tetapi hasilnya tetap perlu diperiksa sebelum dipilih; tulisan sambung atau foto buram tidak dijamin terbaca akurat.

- **Menyesuaikan bentuk:** foto dibaca pada resolusi penuh dan diputar bertahap (0°, ±15° … ±75°, 90°) sampai barcode terbaca; pratinjau langsung juga bergantian memutar sudut. Barcode 8 digit pada langkah *folder* (atau sebaliknya) **ditolak** dengan pesan jelas, tidak dikirim.
- **Barcode** hasil baca langsung dipakai; hasil **OCR** selalu diisikan ke kolom lebih dulu supaya diperiksa (OCR bisa salah baca).
- Tombol **🖼 Foto dari kamera HP / galeri** memakai aplikasi kamera bawaan (resolusi penuh, autofokus) — paling andal di iPhone untuk barcode kecil.
- Label box/folder Crown Records Management berbentuk Code 128; box baru A dan B juga 8 digit (pola di `scan.config.json`).

## Rumus Excel dipertahankan (kecuali nama dikoreksi)

Secara default, input tidak menimpa rumus. Yang diganti hanya **teks di dalam tanda kutip** pada rumus yang sudah ada:

| Kolom | Teks dalam rumus | Diganti dengan |
|---|---|---|
| E (Box A/B) | `"Cek Nomor Box A"` / `"Cek Nomor Box B"` | nomor Box Baru A / B (yang diisi saja; Label A/B tetap dipilih rumus) |
| H (Detail 2, individual) | `"INDIVIDUAL"` | nomor CIF / Customer / Rekening. Rumus nama (I) lalu mencari sendiri ke sheet **CIF** & **CIF B** |
| I (Nama) | `"ISI MANUAL"` (individual) / `"KOLOM D KOSONG"` (bulk) | nama manual bila CIF tidak ditemukan; jika hasil lookup CIF dikoreksi, nama koreksi ditulis langsung ke sel |
| L (Ori/Copy) | `"Original"` | `"Copy"` bila dipilih Copy |

Kolom yang memang input murni (A, C, D, F, J) ditulis langsung. Nama hasil lookup tetap memakai rumus jika tidak dikoreksi. Bila rumus sudah pernah diubah / bukan template standar:
kolom H menggagalkan input (tidak ada yang tertulis, aman), kolom lain hanya memberi peringatan. **Undo** mengembalikan rumus persis seperti semula, termasuk setelah nama dikoreksi.

## Memastikan upload terbuka & HP tersambung

1. Di web laptop tekan **Cek koneksi Excel**. Pemeriksaan bertahap: Excel terbuka -> izin Automation -> workbook terhubung -> sheet *Data Entry* -> sheet *REFF* (43 kategori) -> baris kosong -> perhitungan otomatis -> pencarian nama CIF.
   Setiap langkah gagal disertai petunjuk perbaikan. Pemeriksaan ini juga jalan otomatis bila upload gagal dibuka.
2. Bila Excel tidak mau membuka file yang diupload (mis. ada dialog izin di layar Mac), file tetap tersimpan di folder `uploads/`
   (lokasinya ditampilkan di pesan). Buka file itu manual di Excel, lalu tekan **Pakai file yang sudah terbuka**.
3. HP tidak bisa membuka halaman? Pastikan satu Wi-Fi, lalu coba alamat alternatif yang tampil di panel Scan.
   (Mode dev Next.js 16 memblokir akses `/_next/*` dari alamat LAN; ini sudah diizinkan lewat `allowedDevOrigins` di `next.config.mjs`.
   Untuk alamat tak biasa: `ALLOWED_DEV_ORIGINS=alamat1,alamat2 npm run dev`.)

## Urutan input di HP

Mengikuti sheet **REFF** (kolom C = label box, kolom D = Individual/Bulk):

| Langkah | Keterangan |
|---|---|
| 1. No. Box Lama | scan / input manual; ada tombol "Pakai lagi" |
| 2. Kategori | daftar dari REFF (cari / ketik nomor) |
| 3. Box Baru | `A / B` (kat. 1–10, 15, 17–19, 22, 23): scan A lalu B · `B` (kat. 11–14, 16, 20, 21, 24, 25): pilih B yang pernah diinput atau scan baru · `C` / `D`: tidak ada kolom E |
| 4. Individual | No. CIF/Customer/Rekening (`018-110973`) -> Nama (terisi dari sheet CIF / CIF B bila ditemukan, bisa dikoreksi; wajib diketik bila tidak ditemukan) -> Tanggal (`ddmmyyyy`). **Tidak ada**: CIF = `NA`, Nama = `NA` bila tidak ditemukan, Tanggal = `-` |
| 4. Bulk | Asal Departemen/Unit -> Periode dokumen (bisa dilewati) |
| 5. Original/Copy | otomatis **Original** untuk kategori Individual (tanpa pilihan); tombol "Ubah ke Copy" di langkah terakhir. Untuk memaksa pilihan di kategori tertentu: `askOriCopyCategories` di `scan.config.json` |
| 6. No. Folder | **langkah terakhir**; saat discan, seluruh data masuk ke Excel sekaligus |

Setiap langkah punya tombol **Input manual** (CIF otomatis berformat 3 digit-6 digit). Ada **Kembali**, **Batal**, dan **Batalkan** (undo input terakhir).
"Mulai dari No. 1": baris contoh (baris 5) dikosongkan **hanya** jika itu satu-satunya baris yang terisi.

## Deploy ke website

Deploy repository ini ke Vercel seperti aplikasi Next.js biasa (build command `npm run build`). Build Vercel yang dikirim sudah berhasil; baris `Deploying outputs...` berarti Vercel mulai menerbitkan hasil build. Vercel menjadi antarmuka, tetapi tidak dapat mengakses Excel lokal. Untuk memakai Excel lokal dari website Vercel, setiap laptop yang akan menulis workbook harus menjalankan **agent lokal** (server aplikasi ini) bersama Excel desktop. Workbook tetap di laptop; browser berkomunikasi langsung dengan agent, bukan mengunggah workbook ke API Vercel.

### Pasang agent di laptop yang memakai Excel

Cara termudah adalah memasang agent otomatis satu kali menggunakan installer Mac/Windows di bawah. Langkah manual berikut hanya diperlukan bila Anda tidak memakai installer otomatis.

1. Pastikan Node.js 20.9+, Microsoft Excel desktop, dan dependensi proyek tersedia di laptop. Jalankan `npm install`.
2. Buat `.env.local` di folder proyek dan isi origin **production** website Vercel, persis sama dengan alamat browser:

   ```env
   SCAN_ALLOWED_ORIGINS=https://nama-project-anda.vercel.app
   ```

   Jika memakai domain sendiri, gunakan domain itu. Beberapa origin dipisahkan koma. Restart server setelah mengubah file ini.
3. Jalankan `npm run dev` pada laptop tersebut. Biarkan terminal dan Excel tetap terbuka. Izinkan Node.js pada Windows Firewall untuk jaringan **Private**.
4. Di website Vercel pada Mac yang sama, alamat agent adalah `https://localhost:3000`; pada Windows gunakan alamat IP yang dicetak agent. Launcher otomatis mengisi alamat dan key. Jika menghubungkan manual, isi alamat tersebut dan key dari `.scan_key`, lalu tekan **Hubungkan**. Alamat dan key disimpan di browser laptop itu saja.
5. Pertama kali, buka endpoint agent langsung pada laptop dan HP untuk menyetujui sertifikat HTTPS. Di Mac, laptop memakai `https://localhost:3000/api/action`, sedangkan QR HP memakai nama Bonjour stabil `https://<nama-Mac>.local:3000/phone`; Windows memakai alamat IP agent. QR membuka halaman scanner langsung dari agent lokal agar tidak bergantung pada koneksi lintas-origin dari Vercel. Laptop dan HP harus berada di jaringan yang sama. Jika mengganti atau memperbarui agent, hentikan server lama (Ctrl+C) atau restart laptop agar agent otomatis memulai versi baru dan membuat ulang sertifikat.

#### Agent otomatis saat login (Mac dan Windows)

Untuk menghindari menjalankan launcher setiap kali, pasang agent otomatis satu kali:

- **Mac:** klik dua kali `Install-Scan-Indexing.command`, masukkan origin Vercel, lalu biarkan setup selesai. Ini mendaftarkan LaunchAgent untuk pengguna Mac saat ini.
- **Windows:** klik dua kali `Install-Scan-Indexing.vbs`, masukkan origin Vercel, lalu biarkan setup selesai. Ini mendaftarkan task tersembunyi saat pengguna Windows saat ini login.

Setelah pemasangan, agent berjalan di latar belakang setiap kali Anda login dan membuka Vercel dengan alamat agent serta key laptop tersebut. Biarkan folder proyek tetap di lokasi pemasangan; bila dipindah atau Node.js diperbarui, jalankan installer lagi. Log tersedia di `data/agent.log`.

Untuk menghapus mulai otomatis, jalankan `Uninstall-Scan-Indexing.command` (Mac) atau `Uninstall-Scan-Indexing.vbs` (Windows). Uninstaller menghentikan agent otomatis, tetapi tidak menghapus `.scan_key`, workbook, atau isi `data/`.

Jika tidak ingin agent berjalan otomatis, launcher manual tetap tersedia: `Start-Scan-Indexing.command` (Mac) atau `Start-Scan-Indexing.vbs` (Windows). Pada Windows, `Stop-Scan-Indexing.vbs` menghentikan launcher manual.

Pada kedua sistem, key dibawa dalam fragmen URL (tidak dikirim ke Vercel) dan dihapus dari address bar setelah disimpan lokal di browser. Jangan salin file `.scan_key` ke laptop lain jika tiap laptop perlu key berbeda. Membuka link Vercel saja tidak menjalankan agent; agent harus aktif selama Excel dipakai.

Installer menggantikan kebutuhan menjalankan `npm run dev` atau launcher secara manual setiap sesi, tetapi agent tetap berjalan di laptop sepanjang Excel digunakan. Node.js, Excel desktop, jaringan yang mengizinkan koneksi LAN, serta persetujuan sertifikat lokal tetap diperlukan.

Setiap laptop punya agent, workbook, dan daftar pairing sendiri. Perlu jalankan agent di laptop pemilik workbook yang ingin dipakai. Browser modern dapat meminta izin akses jaringan lokal saat website Vercel berkomunikasi dengan agent.

Vercel tetap dapat men-deploy frontend dengan `npm run build`; build yang sukses hanya berarti aplikasi berhasil dikompilasi, bukan berarti Vercel dapat mengontrol Excel lokal.

```bash
# Mac / Linux
export SCAN_KEY="isi-kunci-panjang-dan-acak"
npm run build && npm start

# Windows PowerShell
$env:SCAN_KEY = "isi-kunci-panjang-dan-acak"
npm run build
npm start
```

- Untuk kamera HP di jaringan lokal, gunakan `npm run dev` agar server memakai HTTPS. `npm start` adalah HTTP produksi.
- Bila perlu akses HTTPS dari internet, arahkan Cloudflare Tunnel / Tailscale Funnel ke `http://localhost:3000`.
- Pakai **Cloudflare Access** / Tailscale ACL bila diakses di luar jaringan kantor; data ini sensitif.
- **Vercel/Netlify tanpa agent lokal tidak bisa mengontrol Excel**: serverless tidak memiliki Excel desktop dan disk lokalnya tidak persisten. Mode Excel melalui Vercel memerlukan agent lokal seperti langkah di atas.
- Laptop memakai **kunci admin** (`SCAN_KEY` / `.scan_key`, otomatis ikut di alamat yang dibuka `npm run dev`); HP memakai **kode pairing** dari web laptop. API menolak permintaan tanpa salah satunya.

## Pengaturan (`scan.config.json`)

`patterns` (regex barcode; `boxA`/`boxB` masih tebakan, hanya memunculkan peringatan bila tidak cocok),
`startRow`, `autosaveEvery`, `uppercaseNames`, `askOriCopyCategories`, `followRowInExcel`.

## Pemecahan masalah

- **"Excel menolak perintah 'xxx' ... (-50)"** (atau kode lain): Excel for Mac tidak menerima salah satu perintah AppleScript. Nama perintah (`xxx`) dan teks error lengkap ada di pesan; kirim pesan itu ke pengembang. Hasil **Cek koneksi Excel** menunjukkan langkah mana yang gagal.

- **HP meminta kode lagi**: sesi HP dicabut atau server baru. Di web laptop tekan **Scan -> Buat kode** dan ketik kodenya di HP.
- **Upload gagal / pesan "Kunci akses kosong/salah"**: halaman dibuka tanpa `?k=...`. Isi kunci di kotak "Kunci akses" (kunci ada di Terminal `npm run dev` atau file `.scan_key`), atau buka alamat lengkap yang dicetak Terminal.

- **Excel tidak merespons**: tekan Esc di Excel (jangan sedang edit sel) / tutup dialog yang terbuka.
- **Dialog izin file** saat membuka .xlsb: klik izinkan di layar Mac.
- **Nama/Label kosong**: Formulas > Calculation Options = *Automatic*.
- **Nama tidak muncul otomatis** setelah CIF: pencarian memakai fungsi `evaluate` Excel; bila `npm run selftest` melaporkan GAGAL pada "evaluate", nama cukup diisi manual (hasil di Excel tetap benar).
- **Kamera tidak muncul**: harus lewat `https://` dan izinkan kamera di Safari.

## Tes

```bash
npm test            # alur wizard, pairing kode, REFF asli, dan pembacaan barcode (foto label asli) + OCR formulir
npm run test:mac    # lapisan Excel for Mac diuji dengan osascript TIRUAN (upload -> buka -> wizard -> tabel -> undo -> error izin)
npm run test:windows # pemilihan backend Windows, adapter PowerShell tiruan, batch tulis & simpan
npm run selftest    # (di Mac, butuh Excel) uji tulis/baca nyata ke workbook kosong sementara
```

Uji browser sungguhan (opsional): lihat `tests/browser/` (pairing + wizard lewat foto, dan pembacaan dari kamera virtual).

## Struktur

```
src/lib/wizard.ts      alur langkah + tulis ke Excel (tes: npm test)
src/lib/excel-mac.ts   backend Excel for Mac (AppleScript)
src/lib/excel-windows.ts backend Excel Windows (PowerShell / COM)
scripts/excel-windows.ps1 operasi Excel COM untuk backend Windows
src/lib/memory.ts      backend demo
src/lib/session.ts     sesi, upload, tabel, antrian operasi
src/lib/vision/       baca barcode (ZXing WASM) + OCR (Tesseract WASM) + penyaring kandidat
src/components/Scanner.tsx  kamera, tombol Foto & baca, daftar kandidat
src/lib/net.ts         pilih alamat LAN yang benar (Wi-Fi en0 diutamakan)
src/lib/pairing.ts     kode pairing HP (6 digit, sekali pakai) + token sesi HP
src/lib/auth.ts        kunci admin (laptop) vs token HP
src/app/page.tsx       layar komputer (upload, tabel, QR)
src/app/phone/page.tsx layar HP (wizard + kamera)
src/app/api/*          action | upload | download
scripts/dev.mjs        npm run dev (HTTPS + kunci + alamat LAN)
```
