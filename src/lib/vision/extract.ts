/**
 * Menyaring hasil barcode / OCR menjadi KANDIDAT sesuai langkah wizard.
 * Murni logika (tanpa DOM / Node) agar bisa diuji dan dipakai di browser.
 */
export type Expect = "box" | "folder" | "cif" | "name" | "date" | "text" | "none";

export interface Candidate {
  value: string; // nilai yang dikirim ke wizard / diisi ke kolom
  source: "barcode" | "ocr";
  score: number; // 0..100
  note?: string;
}

export interface OcrLine {
  text: string;
  confidence: number; // 0..100
}

export interface Patterns {
  folder: string;
  boxLama: string;
  boxA: string;
  boxB: string;
  cif: string;
}

export interface Extraction {
  candidates: Candidate[];
  /** barcode yang terbaca tetapi tidak cocok dengan langkah ini (mis. barcode folder di langkah box) */
  rejected: string[];
}

const full = (p: string) => new RegExp(`^(?:${p})$`, "i");

// ---------- angka ----------
const CONFUSION: Record<string, string> = { O: "0", o: "0", Q: "0", D: "0", I: "1", i: "1", l: "1", "|": "1", "!": "1", S: "5", s: "5", B: "8", Z: "2", z: "2", g: "9", G: "6" };

/** Perbaiki salah-baca OCR (O->0, l->1, ...) hanya pada token yang sebagian besar angka. */
export function fixDigits(token: string): string {
  const digits = (token.match(/\d/g) ?? []).length;
  const body = token.replace(/[-–—−.\s]/g, "");
  if (!body.length || digits / body.length < 0.5) return token;
  return token.replace(/[A-Za-z|!]/g, (c) => CONFUSION[c] ?? c);
}

const digitsOf = (s: string) => s.replace(/\D/g, "");

export function formatCif(s: string): string | null {
  const d = digitsOf(s);
  return d.length === 9 ? `${d.slice(0, 3)}-${d.slice(3)}` : null;
}

// ---------- tanggal ----------
const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1, feb: 2, februari: 2, pebruari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4,
  mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agus: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, nop: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12,
};

function validDate(d: number, m: number, y: number): string | null {
  if (y < 100) y += y <= 30 ? 2000 : 1900;
  if (y < 1980 || y > 2035 || m < 1 || m > 12 || d < 1) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

export function extractDates(text: string): string[] {
  const out: string[] = [];
  const add = (v: string | null) => v && !out.includes(v) && out.push(v);
  let m: RegExpExecArray | null;
  const num = /(?<!\d)(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4}|\d{2})(?!\d)/g;
  while ((m = num.exec(text))) add(validDate(+m[1], +m[2], +m[3]));
  const dmy = /(?<!\d)(\d{1,2})\s+([A-Za-z]{3,10})\.?,?\s+(\d{4})(?!\d)/g;
  while ((m = dmy.exec(text))) { const mo = MONTHS[m[2].toLowerCase()]; if (mo) add(validDate(+m[1], mo, +m[3])); }
  const mdy = /([A-Za-z]{3,10})\.?\s+(\d{1,2}),?\s+(\d{4})(?!\d)/g;
  while ((m = mdy.exec(text))) { const mo = MONTHS[m[1].toLowerCase()]; if (mo) add(validDate(+m[2], mo, +m[3])); }
  const compact = /(?<!\d)(\d{2})(\d{2})(\d{4})(?!\d)/g;
  while ((m = compact.exec(text))) add(validDate(+m[1], +m[2], +m[3]));
  return out;
}

// ---------- teks / nama ----------
const LABEL = /^\s*(?:nama(?:\s+(?:nasabah|lengkap|customer|pemilik\s+rekening))?|name|customer\s+name|account\s+(?:name|holder)|nama\s*\/\s*name)\s*[:.\-–]*\s*/i;

export function cleanLine(raw: string): string {
  return raw.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
}

function nameCandidates(lines: OcrLine[]): Candidate[] {
  const out: Candidate[] = [];
  for (const l of lines) {
    let t = cleanLine(l.text);
    const labelled = LABEL.test(t);
    t = t.replace(LABEL, "");
    t = t.replace(/^[:.\-–\s]+/, "").replace(/[^A-Za-z .,'\-/&]/g, " ").replace(/\s+/g, " ").trim();
    const letters = (t.match(/[A-Za-z]/g) ?? []).length;
    const words = t.split(" ").filter((w) => w.replace(/[^A-Za-z]/g, "").length >= 2);
    const singleName = words.length === 1 && words[0].replace(/[^A-Za-z]/g, "").length >= 3;
    if (letters < (labelled ? 3 : 4) || (!singleName && words.length < 2) || words.length > 8) continue;
    const upper = t.toUpperCase();
    out.push({ value: upper, source: "ocr", score: Math.min(95, 30 + l.confidence * 0.5 + (labelled ? 25 : 0) - (singleName ? 10 : 0)), note: labelled ? "setelah label Nama" : undefined });
  }
  return dedupe(out);
}

function textCandidates(lines: OcrLine[]): Candidate[] {
  const out: Candidate[] = [];
  for (const l of lines) {
    const t = cleanLine(l.text).replace(LABEL, "").replace(/^[:.\-–\s]+/, "").trim();
    if (t.replace(/[^A-Za-z0-9]/g, "").length < 3) continue;
    out.push({ value: t, source: "ocr", score: Math.min(90, 20 + l.confidence * 0.6) });
  }
  return dedupe(out);
}

function dedupe(c: Candidate[]): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const x of c) if (!best.has(x.value) || best.get(x.value)!.score < x.score) best.set(x.value, x);
  return [...best.values()].sort((a, b) => b.score - a.score);
}

// ---------- utama ----------
export function extractFor(expect: Expect, input: { barcodes: string[]; lines: OcrLine[] }, patterns: Patterns, ambiguousBox = false): Extraction {
  const barcodes = [...new Set(input.barcodes.map((b) => b.trim()).filter(Boolean))];
  const fullText = input.lines.map((l) => l.text).join("\n");
  const cands: Candidate[] = [];
  const rejected: string[] = [];

  const fromBarcodes = (ok: (s: string) => string | null) => {
    for (const b of barcodes) {
      const v = ok(b);
      if (v) cands.push({ value: v, source: "barcode", score: 100 });
      else rejected.push(b);
    }
  };

  switch (expect) {
    case "box": {
      const re = full(patterns.boxLama);
      fromBarcodes((b) => (re.test(b) ? b : null));
      for (const m of fullText.matchAll(/(?<![\d])\d{8}(?!\d)/g)) cands.push({ value: m[0], source: "ocr", score: 45, note: "angka di label (OCR)" });
      break;
    }
    case "folder": {
      const re = full(patterns.folder);
      fromBarcodes((b) => (re.test(b) ? b : null));
      for (const m of fullText.matchAll(/(?<![\d])\d{10}(?!\d)/g)) cands.push({ value: m[0], source: "ocr", score: 45, note: "angka di label (OCR)" });
      break;
    }
    case "cif": {
      fromBarcodes((b) => formatCif(b));
      for (const l of input.lines) {
        const labelled = /\b(?:cif|customer|rekening|account)\b/i.test(l.text);
        for (const m of l.text.matchAll(/(?<![A-Za-z0-9])([0-9OQDIl|!SBZg]{3})\s*[-–—−.]?\s*([0-9OQDIl|!SBZg]{6})(?![A-Za-z0-9])/gi)) {
          const value = formatCif(fixDigits(m[0]));
          if (value) cands.push({ value, source: "ocr", score: Math.min(95, 70 + l.confidence * 0.1 + (labelled ? 15 : 0)), note: labelled ? "baris berlabel CIF/customer" : undefined });
        }
      }
      for (const m of fullText.matchAll(/(?<![A-Za-z0-9])([0-9OQDIl|!SBZg]{3})\s*[-–—−.]?\s*([0-9OQDIl|!SBZg]{6})(?![A-Za-z0-9])/gi)) {
        const value = formatCif(fixDigits(m[0]));
        if (value) cands.push({ value, source: "ocr", score: 65 });
      }
      break;
    }
    case "date": {
      // per baris: baris berlabel "Tanggal/Tgl/Date" diutamakan, baris "Dicetak/Printed" diturunkan
      for (const l of input.lines) {
        const bonus = /tanggal|tgl|date|dated/i.test(l.text) ? 20 : 0;
        const malus = /cetak|print|download|unduh/i.test(l.text) ? 35 : 0;
        for (const d of extractDates(l.text)) cands.push({ value: d, source: "ocr", score: 60 + bonus - malus, note: malus ? "tanggal cetak?" : bonus ? "baris berlabel tanggal" : undefined });
      }
      for (const d of extractDates(fullText)) cands.push({ value: d, source: "ocr", score: 50 }); // tanggal yang terpecah antar baris
      break;
    }
    case "name":
      cands.push(...nameCandidates(input.lines));
      break;
    case "text":
      cands.push(...textCandidates(input.lines));
      break;
    default:
      break;
  }
  void ambiguousBox;
  return { candidates: dedupe(cands), rejected: [...new Set(rejected)] };
}

/** Penjelasan singkat mengapa barcode ditolak pada langkah ini. */
export function describeRejected(expect: Expect, rejected: string[]): string {
  if (!rejected.length) return "";
  const want = expect === "box" ? "8 digit (barcode box)" : expect === "folder" ? "10 digit (barcode folder)" : expect === "cif" ? "3 digit - 6 digit" : "";
  return `Terbaca ${rejected.map((r) => `${r} (${r.length} karakter)`).join(", ")}, tetapi langkah ini butuh ${want}.`;
}
