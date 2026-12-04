/**
 * Tipe & helper bersama. Logika alur ada di wizard.ts; akses Excel lewat interface Backend
 * sehingga bisa diuji dengan backend palsu (memory.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./config";

export type Cell = string | number | null;
export type Level = "ok" | "info" | "warn" | "err";
export type TextMode = boolean | "force";

export interface CellWrite {
  addr: string;
  mode: "formula" | "value";
  value: string | number;
  text?: TextMode;
}

/** Info kategori dari sheet REFF: kolom C = label box, kolom D = Individual/Bulk. */
export interface CategoryInfo {
  n: number;
  name: string;
  label: "A / B" | "B" | "C" | "D";
  kind: "individual" | "bulk";
}

export interface CifLookup {
  name: string | null; // nama dari sheet CIF / CIF B (null = tidak ada)
  inCif: boolean; // ada di sheet CIF (=> Label A)
}

export interface Check {
  status: "ok" | "warn" | "fail";
  label: string;
  detail: string;
  fix?: string;
}

export interface Backend {
  readonly name: string;
  readonly connected: boolean;
  lastRow(): Promise<number>;
  colValues(col: string, r1: number, r2: number): Promise<Cell[]>;
  /** Baris r1..r2, kolom A..M. */
  readRows(r1: number, r2: number): Promise<Cell[][]>;
  getRow(row: number): Promise<Record<string, Cell>>;
  rowFormulas(row: number): Promise<Record<string, string>>;
  formulaRows(r1: number, r2: number): Promise<string[][]>;
  formula(addr: string): Promise<string>;
  setFormula(addr: string, f: string): Promise<void>;
  set(addr: string, value: string | number, text?: TextMode): Promise<void>;
  writeBatch(writes: CellWrite[]): Promise<void>;
  recalc(row: number): Promise<void>;
  goto(row: number): Promise<void>;
  save(): Promise<void>;
  categories(): Promise<Record<number, CategoryInfo>>;
  /** Cari CIF di sheet CIF / CIF B. null = pencarian tidak tersedia (nama diisi manual). */
  lookupCif(cif: string): Promise<CifLookup | null>;
  /** Pemeriksaan koneksi bertahap (Excel berjalan, izin, workbook, sheet, REFF, ...). */
  diagnose(): Promise<Check[]>;
}

/** Kategori individual (butuh CIF) - sama dengan rumus kolom L di sheet Data Entry. */
export const INDIVIDUAL = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 17, 18, 19, 22, 23, 32]);

/** Cadangan bila REFF tidak terbaca; aturan sama dengan rumus kolom M. */
export function defaultCategories(): Record<number, CategoryInfo> {
  const out: Record<number, CategoryInfo> = {};
  for (let n = 1; n <= 43; n++) {
    const label: CategoryInfo["label"] =
      n === 43 ? "D" : n >= 26 && n <= 42 ? "C" : [11, 12, 13, 14, 16, 20, 21, 24, 25].includes(n) ? "B" : "A / B";
    out[n] = { n, name: `Kategori ${n}`, label, kind: INDIVIDUAL.has(n) ? "individual" : "bulk" };
  }
  return out;
}

/** Baca REFF!A2:E44 -> info kategori (kolom C = label box, kolom D = Individual/Bulk). Kolom tak terbaca -> aturan cadangan. */
export function parseCategories(rows: Cell[][]): Record<number, CategoryInfo> {
  const out = defaultCategories();
  for (const r of rows) {
    const n = Math.floor(Number(r[0]));
    if (!n || !out[n]) continue;
    const lab = String(r[2] ?? "").replace(/\s+/g, "").toUpperCase(); // "A / B" -> "A/B"
    const kind = String(r[3] ?? "");
    out[n] = {
      n,
      name: String(r[1] ?? out[n].name).trim(),
      label: lab === "A/B" ? "A / B" : lab === "B" || lab === "C" || lab === "D" ? lab : out[n].label,
      kind: /individual/i.test(kind) ? "individual" : /bulk/i.test(kind) ? "bulk" : out[n].kind,
    };
  }
  return out;
}

export function norm(v: Cell | undefined): string {
  if (v === null || v === undefined) return "";
  return typeof v === "number" ? String(v) : v.trim();
}

/** ddmmyyyy, ddmmyy, dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, yyyy-mm-dd -> serial Excel, atau null. */
export function parseDate(input: string): { serial: number; text: string } | null {
  const s = input.trim();
  let d: number, m: number, y: number;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    [y, m, d] = [+r[1], +r[2], +r[3]];
  } else if ((r = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})$/))) {
    [d, m, y] = [+r[1], +r[2], +r[3]];
  } else if (/^\d{8}$/.test(s)) {
    [d, m, y] = [+s.slice(0, 2), +s.slice(2, 4), +s.slice(4)];
  } else if (/^\d{6}$/.test(s)) {
    [d, m, y] = [+s.slice(0, 2), +s.slice(2, 4), +s.slice(4)];
  } else return null;
  if (y < 100) y += y <= 30 ? 2000 : 1900;
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1980 || y > 2035) return null;
  return {
    serial: Math.round((t - Date.UTC(1899, 11, 30)) / 86400000),
    text: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`,
  };
}

export function serialToText(n: number): string {
  const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
  return `${String(dt.getUTCDate()).padStart(2, "0")}/${String(dt.getUTCMonth() + 1).padStart(2, "0")}/${dt.getUTCFullYear()}`;
}

export function writeLog(raw: string, kind: string, row: number | null) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const f = path.join(DATA_DIR, "scan_log.csv");
    const head = fs.existsSync(f) ? "" : "\uFEFFwaktu,input,jenis,baris_excel\n";
    fs.appendFileSync(f, `${head}${new Date().toISOString()},"${raw.replace(/"/g, '""')}",${kind},${row ?? ""}\n`);
  } catch {
    /* log hanya cadangan */
  }
}
