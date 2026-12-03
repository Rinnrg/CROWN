// Menguji pembacaan barcode (foto ASLI label folder & box) dan OCR (formulir sintetis) end-to-end di Node.
import assert from "node:assert/strict";
import fs from "node:fs";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { loadConfig } from "../src/lib/config";
import { BARCODE_FORMATS, sweepBarcodes, type Raster, type Reader } from "../src/lib/vision/barcode";
import { describeRejected, extractDates, extractFor, fixDigits, type OcrLine } from "../src/lib/vision/extract";

const patterns = { ...loadConfig().patterns };
const MAXDIM = 3200;

const read: Reader = (r: Raster) =>
  readBarcodes({ data: r.data, width: r.width, height: r.height, colorSpace: "srgb" } as ImageData, {
    formats: [...BARCODE_FORMATS], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 4,
  });

/** Raster di Node memakai sharp (di browser: canvas) — logika sapuan sama. */
const rasterOf = (file: string) => async (angle: number): Promise<Raster> => {
  let img = sharp(file).rotate();
  const meta = await img.metadata();
  const scale = Math.min(1, MAXDIM / Math.max(meta.width!, meta.height!));
  img = img.resize({ width: Math.round(meta.width! * scale), height: Math.round(meta.height! * scale), fit: "fill" });
  if (angle) img = sharp(await img.png().toBuffer()).rotate(angle, { background: "#ffffff" });
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
};

async function main() {
  await prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync("node_modules/zxing-wasm/dist/reader/zxing_reader.wasm").buffer as ArrayBuffer }, fireImmediately: true });
  const sweep = (file: string) => sweepBarcodes(rasterOf(file), read);

  // ===== 1. barcode FOLDER (foto asli, label miring ~45°) =====
  const folder = await sweep("tests/fixtures/label-folder.jpg");
  assert.equal(folder[0]?.text, "0006963362", "barcode folder terbaca");
  assert.equal(folder[0].format, "Code128"); assert.notEqual(folder[0].angle, 0, "perlu diputar (label miring)");
  let ex = extractFor("folder", { barcodes: [folder[0].text], lines: [] }, patterns);
  assert.deepEqual(ex.candidates.map((c) => [c.value, c.source]), [["0006963362", "barcode"]]);
  ex = extractFor("box", { barcodes: [folder[0].text], lines: [] }, patterns); // salah langkah
  assert.equal(ex.candidates.length, 0); assert.deepEqual(ex.rejected, ["0006963362"]);
  assert.match(describeRejected("box", ex.rejected), /10 karakter.*8 digit/);

  // ===== 2. barcode BOX (foto asli layar HP, moiré, miring ~15°) =====
  const box = await sweep("tests/fixtures/label-box.jpg");
  assert.equal(box[0]?.text, "02342023", "barcode box terbaca"); assert.equal(box[0].format, "Code128");
  ex = extractFor("box", { barcodes: [box[0].text], lines: [] }, patterns);
  assert.deepEqual(ex.candidates.map((c) => c.value), ["02342023"]);
  ex = extractFor("folder", { barcodes: [box[0].text], lines: [] }, patterns);
  assert.equal(ex.candidates.length, 0); assert.match(describeRejected("folder", ex.rejected), /8 karakter.*10 digit/);

  // ===== 3. foto lengkap asli (bila tersedia di mesin ini) =====
  const U = "/mnt/user-data/uploads/";
  if (fs.existsSync(U + "WhatsApp_Image_2026-12-02_at_21_45_06__1_.jpeg")) {
    assert.equal((await sweep(U + "WhatsApp_Image_2026-12-02_at_21_45_06__1_.jpeg"))[0]?.text, "0006963362");
    assert.equal((await sweep(U + "WhatsApp_Image_2026-12-02_at_21_45_06.jpeg"))[0]?.text, "02342023");
  }

  // ===== 4. tanpa barcode -> tidak mengarang =====
  const blank = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#f0f0f0" } }).png().toBuffer();
  fs.writeFileSync("/tmp/blank.png", blank);
  assert.deepEqual(await sweepBarcodes(rasterOf("/tmp/blank.png"), read, { angles: [0, 45, 90] }), []);

  // ===== 5. OCR formulir sintetis -> kandidat CIF / nama / tanggal =====
  const worker = await createWorker("eng", 1, { langPath: "node_modules/@tesseract.js-data/eng/4.0.0_best_int", gzip: true, cacheMethod: "none" });
  const r = await worker.recognize("tests/fixtures/form-sample.jpg", {}, { text: true, blocks: true });
  await worker.terminate();
  const lines: OcrLine[] = [];
  for (const b of r.data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) if (l.text.trim()) lines.push({ text: l.text.trim(), confidence: l.confidence });
  assert.ok(lines.length >= 6, "OCR membaca banyak baris");
  const cif = extractFor("cif", { barcodes: [], lines }, patterns).candidates;
  assert.equal(cif[0]?.value, "123-456789", "CIF dari teks: " + JSON.stringify(cif));
  const name = extractFor("name", { barcodes: [], lines }, patterns).candidates;
  assert.equal(name[0]?.value, "SITI RAHAYU WIDODO", "nama teratas: " + JSON.stringify(name.slice(0, 3)));
  const date = extractFor("date", { barcodes: [], lines }, patterns).candidates.map((c) => c.value);
  assert.equal(date[0], "15/03/2024", "tanggal berlabel di atas tanggal cetak: " + JSON.stringify(date));
  assert.ok(date.includes("03/12/2026"), "tanggal cetak tetap muncul sebagai opsi bawah");

  // ===== 6. unit: perbaikan salah-baca OCR & format tanggal =====
  assert.equal(fixDigits("O18-11O973"), "018-110973"); assert.equal(fixDigits("HALO"), "HALO");
  const c2 = extractFor("cif", { barcodes: [], lines: [{ text: "CIF : O18-11O973", confidence: 80 }] }, patterns).candidates;
  assert.equal(c2[0]?.value, "018-110973");
  const spacedCif = extractFor("cif", { barcodes: [], lines: [{ text: "Customer Number (CIF): O18 11O973", confidence: 80 }] }, patterns).candidates;
  assert.equal(spacedCif[0]?.value, "018-110973", "CIF tulisan tangan dengan pemisah spasi");
  assert.equal(extractFor("cif", { barcodes: ["018110973"], lines: [] }, patterns).candidates[0].value, "018-110973", "barcode 9 digit -> 3-6");
  const singleName = extractFor("name", { barcodes: [], lines: [{ text: "Nama: Budi", confidence: 55 }] }, patterns).candidates;
  assert.equal(singleName[0]?.value, "BUDI", "nama satu kata tetap ditawarkan sebagai kandidat");
  const ds = extractDates("Tgl 5 Jan 2020 dan March 15, 2024 serta 05.01.20 / 15032024 / 31/02/2024");
  assert.ok(ds.includes("05/01/2020") && ds.includes("15/03/2024") && !ds.some((d) => d.startsWith("31/02")), JSON.stringify(ds));
  console.log("vision OK · folder", folder[0].text, `(@${folder[0].angle}°)`, "· box", box[0].text, `(@${box[0].angle}°)`, "· OCR:", cif[0].value, name[0].value, date[0]);
}
main().catch((e) => { console.error(e); process.exit(1); });
