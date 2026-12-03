/**
 * Visi di browser HP: baca barcode (ZXing WASM, + BarcodeDetector bila ada) dan OCR (Tesseract WASM).
 * Semua aset dilayani dari server sendiri (/zxing, /ocr) — foto TIDAK dikirim ke mana pun.
 * Logika sapuan sudut & penyaring kandidat sama dengan yang diuji di Node (tests/vision.test.ts).
 */
import { BARCODE_FORMATS, SWEEP_ANGLES, sweepBarcodes, type BarcodeHit, type Raster } from "./barcode";
import { extractFor, type Expect, type Extraction, type OcrLine, type Patterns } from "./extract";

export type Source = { el: CanvasImageSource; width: number; height: number };

// ---------- ZXing ----------
let zx: Promise<typeof import("zxing-wasm/reader")> | null = null;
function zxing() {
  zx ??= import("zxing-wasm/reader").then((m) => {
    m.setZXingModuleOverrides({ locateFile: (p: string, prefix: string) => (p.endsWith(".wasm") ? `/zxing/${p}` : prefix + p) });
    return m;
  });
  return zx;
}

async function readZX(r: Raster, fast = false) {
  const m = await zxing();
  const img = new ImageData(new Uint8ClampedArray(r.data), r.width, r.height);
  return m.readBarcodes(img, { formats: [...BARCODE_FORMATS], tryHarder: true, tryRotate: true, tryInvert: !fast, tryDownscale: true, maxNumberOfSymbols: 4 });
}

// ---------- raster ----------
function canvas2d(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  return { c, ctx };
}

/** Gambar sumber diputar `angle` derajat di atas latar putih, dibatasi `maxDim` piksel (resolusi PENUH selama muat). */
export function rasterOf(src: Source, angle: number, maxDim = 3200): Raster {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const bw = src.width * cos + src.height * sin;
  const bh = src.width * sin + src.height * cos;
  const scale = Math.min(1, maxDim / Math.max(bw, bh));
  const cw = Math.max(1, Math.round(bw * scale));
  const ch = Math.max(1, Math.round(bh * scale));
  const { ctx } = canvas2d(cw, ch);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, cw, ch);
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate(rad);
  ctx.scale(scale, scale);
  ctx.drawImage(src.el, -src.width / 2, -src.height / 2);
  return { data: ctx.getImageData(0, 0, cw, ch).data, width: cw, height: ch };
}

/** Decode Blob foto (EXIF orientasi diikuti browser). */
export async function loadImage(blob: Blob): Promise<{ src: Source; url: string }> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { src: { el: img, width: img.naturalWidth, height: img.naturalHeight }, url };
}

// ---------- barcode ----------
type BD = { detect(el: CanvasImageSource): Promise<{ rawValue: string; format: string }[]> };
let nativeBD: BD | null | undefined;
function native(): BD | null {
  if (nativeBD !== undefined) return nativeBD;
  try {
    const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BD }).BarcodeDetector;
    nativeBD = Ctor ? new Ctor({ formats: ["code_128", "code_39", "code_93", "itf", "codabar", "ean_13", "ean_8", "upc_a", "qr_code", "data_matrix"] }) : null;
  } catch {
    nativeBD = null;
  }
  return nativeBD;
}

/** Sudut yang dicoba bergiliran pada pratinjau langsung (satu sudut per pembacaan; ~3 detik untuk satu putaran penuh). */
export const LIVE_ANGLES = [0, 15, -15, 0, 30, -30, 0, 45, -45];

/** Pembacaan pratinjau langsung: satu sudut per pembacaan (BarcodeDetector bawaan dipakai bila ada). */
export async function readLive(video: HTMLVideoElement, angle = 0, region?: { x: number; y: number; width: number; height: number }): Promise<string[]> {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return [];
  let source: Source = { el: video, width: w, height: h };
  if (region) {
    const vw = video.clientWidth || w;
    const vh = video.clientHeight || h;
    const scale = Math.max(vw / w, vh / h);
    const visibleWidth = vw / scale;
    const visibleHeight = vh / scale;
    const sx = (w - visibleWidth) / 2 + region.x * visibleWidth;
    const sy = (h - visibleHeight) / 2 + region.y * visibleHeight;
    const sw = region.width * visibleWidth;
    const sh = region.height * visibleHeight;
    const { c, ctx } = canvas2d(Math.max(1, Math.round(sw)), Math.max(1, Math.round(sh)));
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
    source = { el: c, width: c.width, height: c.height };
  }
  const nb = region ? null : native();
  if (nb) {
    try {
      const r = await nb.detect(video);
      if (r.length) return r.map((x) => x.rawValue);
    } catch {
      /* lanjut ke ZXing */
    }
  }
  const r = await readZX(rasterOf(source, angle, 1600), false);
  return r.filter((x) => x.isValid !== false && x.text).map((x) => x.text);
}

/** Sapuan sudut pada foto. `angles` diatur sesuai langkah (box/folder: penuh; CIF: lurus & tegak). */
export async function findBarcodes(src: Source, angles: number[] = SWEEP_ANGLES, onProgress?: (angle: number, i: number, n: number) => void, shouldStop?: () => boolean): Promise<BarcodeHit[]> {
  const nb = native();
  if (nb) {
    try {
      const r = await nb.detect(src.el);
      if (r.length) return r.map((x) => ({ text: x.rawValue, format: x.format, angle: 0 }));
    } catch {
      /* lanjut ke ZXing */
    }
  }
  return sweepBarcodes(async (a) => rasterOf(src, a), (r) => readZX(r), { angles, onProgress, shouldStop });
}

// ---------- OCR ----------
type TWorker = { recognize(img: HTMLCanvasElement, o: object, out: object): Promise<{ data: { blocks?: { paragraphs?: { lines?: { text: string; confidence: number }[] }[] }[] } }>; terminate(): Promise<void> };
let ocr: Promise<TWorker> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error(`Gagal memuat ${src} (jalankan npm install agar aset OCR tersalin)`));
    document.head.appendChild(s);
  });
}

function getOcr(): Promise<TWorker> {
  ocr ??= (async () => {
    const base = location.origin;
    if (!(window as unknown as { Tesseract?: unknown }).Tesseract) await loadScript(`${base}/ocr/tesseract.min.js`);
    const T = (window as unknown as { Tesseract: { createWorker(l: string, o: number, opt: object): Promise<TWorker> } }).Tesseract;
    return T.createWorker("eng", 1, { workerPath: `${base}/ocr/worker.min.js`, corePath: `${base}/ocr/core`, langPath: `${base}/ocr/lang`, gzip: true, cacheMethod: "none" });
  })().catch((e) => {
    ocr = null;
    throw e;
  });
  return ocr;
}

export async function ocrLines(src: Source, maxDim = 2600, pageMode: "line" | "block" = "block"): Promise<OcrLine[]> {
  const worker = await getOcr();
  const scale = Math.min(3, maxDim / Math.max(src.width, src.height), Math.max(1, 360 / src.height));
  const { c, ctx } = canvas2d(Math.round(src.width * scale), Math.round(src.height * scale));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.el, 0, 0, c.width, c.height);
  const image = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < image.data.length; i += 4) {
    const gray = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
    const contrast = Math.max(0, Math.min(255, (gray - 128) * 1.3 + 128));
    image.data[i] = contrast;
    image.data[i + 1] = contrast;
    image.data[i + 2] = contrast;
  }
  ctx.putImageData(image, 0, 0);
  const r = await worker.recognize(c, { tessedit_pageseg_mode: pageMode === "line" ? "7" : "6" }, { text: true, blocks: true });
  const lines: OcrLine[] = [];
  for (const b of r.data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) if (l.text.trim()) lines.push({ text: l.text.trim(), confidence: l.confidence });
  return lines;
}

// ---------- alur satu foto ----------
export interface PhotoResult {
  extraction: Extraction;
  hits: BarcodeHit[];
  lines: OcrLine[];
  usedOcr: boolean;
}

/**
 * Foto -> kandidat. Barcode lebih dulu (cepat & akurat); OCR hanya bila barcode tidak ada/tidak cocok,
 * atau langkahnya memang butuh teks (CIF, nama, tanggal, asal unit, periode).
 */
export async function processPhoto(src: Source, expect: Expect, patterns: Patterns, onStatus: (s: string) => void, shouldStop?: () => boolean): Promise<PhotoResult> {
  let hits: BarcodeHit[] = [];
  let lines: OcrLine[] = [];
  const wantsBarcode = expect === "box" || expect === "folder" || expect === "cif";
  const textOnly = expect === "name" || expect === "date" || expect === "text";
  if (wantsBarcode) {
    const angles = expect === "cif" ? [0, 90] : SWEEP_ANGLES;
    hits = await findBarcodes(src, angles, (a, i, n) => onStatus(`Mencari barcode… sudut ${a}° (${i + 1}/${n})`), shouldStop);
  }
  let extraction = extractFor(expect, { barcodes: hits.map((h) => h.text), lines }, patterns);
  const done = wantsBarcode && extraction.candidates.some((c) => c.source === "barcode");
  let usedOcr = false;
  if (!done && (textOnly || wantsBarcode) && !shouldStop?.()) {
    const modes: ("line" | "block")[] = expect === "cif" || expect === "name" ? ["line", "block"] : ["block"];
    for (let i = 0; i < modes.length && !shouldStop?.(); i++) {
      onStatus(i === 0 ? "Membaca teks pada foto (OCR)…" : "Mencoba mode baca teks alternatif…");
      lines.push(...await ocrLines(src, 2600, modes[i]));
    }
    usedOcr = true;
    extraction = extractFor(expect, { barcodes: hits.map((h) => h.text), lines }, patterns);
  }
  return { extraction, hits, lines, usedOcr };
}
