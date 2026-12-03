// UJI BROWSER (opsional): memakai Chromium sungguhan untuk memeriksa pairing + wizard lewat FOTO barcode/OCR.
// Persiapan (di luar dependensi proyek):  npm i --no-save puppeteer-core @sparticuz/chromium
// Jalankan server demo:  SCAN_KEY=e2ekey SCAN_BACKEND=demo PORT=3555 npm start   lalu:  node tests/browser/e2e-camera.mjs
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
const BASE=process.env.BASE||'http://localhost:3556', KEY=process.env.KEY||'e2ekey';
const api = async (action, body={}, headers={'X-Key':KEY}) => (await fetch(BASE+'/api/action',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({action,...body})})).json();
async function session(video, label, fn) {
  await fetch(BASE+'/api/upload?name=T.xlsb&fresh=1',{method:'POST',headers:{'X-Key':KEY},body:new Uint8Array(2000)});
  const { code } = await api('pair_create');
  const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), headless: 'shell',
    args: [...chromium.args, '--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+video] });
  const page = await b.newPage(); await page.setViewport({width:420,height:900});
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  const waitText=(s,ms=30000)=>page.waitForFunction(t=>document.body.innerText.includes(t),{timeout:ms},s);
  await page.goto(BASE+'/phone',{waitUntil:'networkidle0'});
  await page.type('input',code); await page.locator('::-p-text(Hubungkan)').click(); await waitText('Scan untuk Input');
  await page.locator('::-p-text(Scan untuk Input)').click(); await waitText('No. Box Lama');
  console.log('--',label); await fn(page,waitText); console.log('   error browser:', errs.length?errs:'tidak ada'); await b.close();
}
// 1) kamera menayangkan label BOX (8 digit) di langkah Box Lama -> otomatis terbaca & lanjut
await session('/tmp/cam_box.y4m','pratinjau kamera: label box', async (page,waitText)=>{
  await page.locator('::-p-text(Nyalakan kamera)').click();
  await waitText('Kategori Dokumen',20000); console.log('   barcode box terbaca LANGSUNG dari pratinjau -> lanjut ke Kategori');
  const s=await api('state',{client:'phone'}); console.log('   server: box lama =', (await api('state')).wizard.summary.find(x=>x[0]==='Box Lama')?.[1]);
});
// 2) kamera menayangkan label FOLDER (10 digit) di langkah Box Lama -> ditolak dengan alasan jelas
await session('/tmp/cam_folder_straight.y4m','pratinjau kamera: label folder di langkah box (salah langkah)', async (page,waitText)=>{
  await page.locator('::-p-text(Nyalakan kamera)').click();
  await waitText('langkah ini butuh 8 digit',20000);
  const msg=await page.evaluate(()=>[...document.querySelectorAll('.note.warn')].map(e=>e.textContent).join(' | '));
  console.log('   pesan:',msg); const st=await api('state'); console.log('   tidak terkirim ke server, langkah tetap:', st.wizard.step);
});
