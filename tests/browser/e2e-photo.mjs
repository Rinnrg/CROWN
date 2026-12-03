// UJI BROWSER (opsional): memakai Chromium sungguhan untuk memeriksa pairing + wizard lewat FOTO barcode/OCR.
// Persiapan (di luar dependensi proyek):  npm i --no-save puppeteer-core @sparticuz/chromium
// Jalankan server demo:  SCAN_KEY=e2ekey SCAN_BACKEND=demo PORT=3555 npm start   lalu:  node tests/browser/e2e-photo.mjs
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
const BASE=process.env.BASE||'http://localhost:3555', KEY=process.env.KEY||'e2ekey', FX=new URL('../fixtures/', import.meta.url).pathname;
const api = async (action, body={}, headers={'X-Key':KEY}) => (await fetch(BASE+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({action,...body})})).json();
// siapkan: upload file (demo), buat kode pairing
await fetch(BASE+'/api/upload?name=T.xlsb&fresh=1',{method:'POST',headers:{'X-Key':KEY},body:new Uint8Array(2000)});
const { code } = await api('pair_create');
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: 'shell' });
const page = await b.newPage(); await page.setViewport({width:420,height:900});
const errors=[]; page.on('pageerror',e=>errors.push('pageerror: '+e.message)); page.on('console',m=>{ if(m.type()==='error') errors.push('console: '+m.text().slice(0,200)); });
const t0=Date.now(); const lap=(m)=>console.log(`[${((Date.now()-t0)/1000).toFixed(1)}s] ${m}`);
const text = async () => page.evaluate(()=>document.body.innerText);
const waitText = async (s, ms=60000) => { await page.waitForFunction(t=>document.body.innerText.includes(t), {timeout:ms}, s); };
const clickText = async (s) => { await page.locator(`::-p-text(${s})`).click(); };
async function photo(file) {
  const [ch] = await Promise.all([page.waitForFileChooser({timeout:15000}), clickText('Foto dari kamera HP')]);
  await ch.accept([FX+file]);
}
await page.goto(BASE+'/phone',{waitUntil:'networkidle0'});
await waitText('Masukkan kode'); lap('layar kode tampil (HP hanya input kode)');
await page.type('input', code); await clickText('Hubungkan'); await waitText('Scan untuk Input'); lap('pairing berhasil -> menu');
await clickText('Scan untuk Input'); await waitText('No. Box Lama'); lap('wizard mulai: Box Lama');
// 1) Box lama: foto label box
await photo('label-box.jpg'); await waitText('No. Box Baru A'.length?'Kategori Dokumen':'', 90000); lap('Box Lama terbaca dari FOTO barcode -> Kategori');
await clickText('Pembukaan Rekening'); await waitText('No. Box Baru A'); lap('kategori 1 -> Box Baru A');
await photo('label-box.jpg'); await waitText('No. Box Baru B'); lap('Box A dari foto');
await photo('label-box.jpg'); await waitText('No. CIF'); lap('Box B dari foto -> CIF');
// 2) CIF dari formulir (OCR)
await photo('form-sample.jpg'); await waitText('123-456789', 120000); lap('OCR: kandidat CIF tampil');
await page.locator('::-p-text(123-456789)').click();
await page.waitForFunction(()=>[...document.querySelectorAll('input')].some(i=>i.value==='123-456789')); lap('CIF diisikan ke kolom untuk diperiksa');
await clickText('Simpan'); await waitText('Nama Customer'); lap('CIF disimpan -> Nama');
// 3) Nama dari formulir (OCR)
await photo('form-sample.jpg'); await waitText('SITI RAHAYU WIDODO', 120000); lap('OCR: kandidat nama tampil');
await page.locator('::-p-text(SITI RAHAYU WIDODO)').click(); await clickText('Simpan nama'); await waitText('Tanggal Dokumen'); lap('nama disimpan -> Tanggal');
// 4) Tanggal dari formulir (OCR)
await photo('form-sample.jpg'); await waitText('15/03/2024', 120000);
const dateCands = await page.evaluate(()=>[...document.querySelectorAll('.item span:first-child')].map(e=>e.textContent));
lap('kandidat tanggal: '+dateCands.join(' | '));
await page.locator('::-p-text(15/03/2024)').click(); await clickText('Simpan tanggal'); await waitText('No. Folder'); lap('tanggal disimpan -> Folder');
// 5) Folder dari foto barcode miring
await photo('label-folder.jpg'); await waitText('tersimpan di Excel', 90000); lap('folder dari FOTO barcode miring -> TERSIMPAN');
console.log('\nlayar akhir:\n'+(await text()).split('\n').filter(Boolean).slice(0,24).join(' | '));
const t = await api('table'); console.log('\nTABEL EXCEL (demo):', JSON.stringify(t.rows.map(r=>({baris:r.row,folder:r.folder,box:r.box,kat:r.kategori,cif:r.cif,nama:r.nama,tgl:r.tanggal,label:r.label}))));
console.log('error browser:', errors.length? errors : 'tidak ada');
await b.close();
