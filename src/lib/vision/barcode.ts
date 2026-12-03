/**
 * Pencarian barcode pada foto: resolusi penuh + putaran sudut bertahap, berhenti begitu ketemu.
 * (Uji pada foto asli: label folder miring 45° dan label box miring 15° hanya terbaca dengan cara ini.)
 * Bebas DOM/Node: raster & pembaca disuntikkan.
 */
export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface BarcodeHit {
  text: string;
  format: string;
  angle: number;
}

export type RasterFn = (angle: number) => Promise<Raster>;
export type Reader = (r: Raster) => Promise<{ text: string; format: string; isValid?: boolean }[]>;

/** Urutan sudut: lurus dulu, lalu makin miring (kiri & kanan). */
export const SWEEP_ANGLES = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90];

export async function sweepBarcodes(
  raster: RasterFn,
  read: Reader,
  opts: { angles?: number[]; onProgress?: (angle: number, index: number, total: number) => void; shouldStop?: () => boolean; stopAtFirst?: boolean } = {},
): Promise<BarcodeHit[]> {
  const angles = opts.angles ?? SWEEP_ANGLES;
  const hits: BarcodeHit[] = [];
  for (let i = 0; i < angles.length; i++) {
    if (opts.shouldStop?.()) break;
    opts.onProgress?.(angles[i], i, angles.length);
    const res = await read(await raster(angles[i]));
    for (const r of res) {
      if (r.isValid === false || !r.text) continue;
      if (!hits.some((h) => h.text === r.text)) hits.push({ text: r.text, format: r.format, angle: angles[i] });
    }
    if (hits.length && (opts.stopAtFirst ?? true)) break;
  }
  return hits;
}

/** Format yang dicoba: label Crown memakai Code 128; lainnya jaga-jaga. */
export const BARCODE_FORMATS = ["Code128", "Code39", "ITF", "Code93", "Codabar", "EAN13", "EAN8", "UPCA", "QRCode", "DataMatrix"] as const;
