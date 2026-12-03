// Menyalin aset visi (WASM barcode, mesin OCR, data bahasa) dari node_modules ke public/ agar dilayani
// dari server sendiri (tanpa CDN / internet). Dijalankan otomatis setelah `npm install` dan oleh `npm run dev`.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const nm = (...p) => path.join(root, "node_modules", ...p);
const pub = (...p) => path.join(root, "public", ...p);

const files = [
  [nm("zxing-wasm", "dist", "reader", "zxing_reader.wasm"), pub("zxing", "zxing_reader.wasm")],
  [nm("tesseract.js", "dist", "tesseract.min.js"), pub("ocr", "tesseract.min.js")],
  [nm("tesseract.js", "dist", "worker.min.js"), pub("ocr", "worker.min.js")],
  [nm("tesseract.js-core", "tesseract-core-relaxedsimd-lstm.wasm.js"), pub("ocr", "core", "tesseract-core-relaxedsimd-lstm.wasm.js")],
  [nm("tesseract.js-core", "tesseract-core-simd-lstm.wasm.js"), pub("ocr", "core", "tesseract-core-simd-lstm.wasm.js")],
  [nm("tesseract.js-core", "tesseract-core-lstm.wasm.js"), pub("ocr", "core", "tesseract-core-lstm.wasm.js")],
  [nm("@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"), pub("ocr", "lang", "eng.traineddata.gz")],
];

let copied = 0;
let missing = 0;
for (const [src, dst] of files) {
  if (!fs.existsSync(src)) {
    console.warn(`[aset] tidak ditemukan: ${path.relative(root, src)}`);
    missing++;
    continue;
  }
  if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) continue;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}
console.log(`[aset] ${copied} berkas disalin, ${files.length - copied - missing} sudah ada${missing ? `, ${missing} HILANG (jalankan npm install)` : ""}.`);
if (missing) process.exitCode = 0;
