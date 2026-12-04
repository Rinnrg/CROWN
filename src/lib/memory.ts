/**
 * Backend DEMO / TES (tanpa Excel). Meniru sheet Data Entry dengan RUMUS ASLI (kolom E, G, H, I, L, M)
 * sehingga terbukti input hanya mengganti teks di dalam rumus, bukan menimpa rumusnya.
 */
import type { Backend, Cell, CategoryInfo, CellWrite, CifLookup, Check, TextMode } from "./engine";
import { INDIVIDUAL, defaultCategories } from "./engine";

export const CIF_DEMO: Record<string, string> = {
  "018-110973": "MR FAHRUROZI MOHAMMAD",
  "029-629581": "MS SUTJITRO MICHELLE TIFFANY",
};
const CIF_B_DEMO: Record<string, string> = { "555-123456": "PT CONTOH SEJAHTERA" };

const FORMULA_COLS = "EGHILM";
const IND = (r: number) => `OR(AND(F${r}>=1, F${r}<=10), F${r}=15, AND(F${r}>=17, F${r}<=19), AND(F${r}>=22, F${r}<=23), F${r}=32)`;

/** Rumus asli sheet Data Entry (sintaks Inggris, seperti properti `formula` di AppleScript). */
export function defaultFormula(col: string, r: number): string {
  switch (col) {
    case "E":
      return `=IF(G${r}="TIDAK DIGUNAKAN","",IF(M${r}="","Belum Terlabel",IF(M${r}="Label a","Cek Nomor Box A",IF(M${r}="LABEL B","Cek Nomor Box B",IF(M${r}="LABEL C","",IF(M${r}="LABEL d",""))))))`;
    case "G":
      return `=_xlfn.IFNA(VLOOKUP(F${r},REFF!$A$2:$B$45,2,FALSE()),"<--Cek Kembali!")`;
    case "H":
      return `=IF(F${r}="", "", IF(OR(AND(F${r}>=11, F${r}<=14), F${r}=16, AND(F${r}>=20, F${r}<=21), AND(F${r}>=24, F${r}<=25), AND(F${r}>=26, F${r}<=31), AND(F${r}>=33, F${r}<=42), F${r}=43), IF(D${r}="", "KOLOM D BELUM TERISI", D${r}), "INDIVIDUAL"))`;
    case "I":
      return `=IF(H${r}="", "", IFERROR(VLOOKUP(H${r}, CIF!$A:$B, 2, FALSE()), IFERROR(VLOOKUP(H${r}, 'CIF B'!$A:$B, 2, FALSE()), IF(${IND(r)}, "ISI MANUAL", "KOLOM D KOSONG"))))`;
    case "L":
      return `=IF(F${r}="", "", IF(${IND(r)}, "Original", ""))`;
    case "M":
      return `=IF(F${r}="", "", IF(F${r}=43, "Label D", IF(AND(F${r}>=26, F${r}<=42), "Label C", IF(OR(AND(F${r}>=11, F${r}<=14), F${r}=16, AND(F${r}>=20, F${r}<=21), AND(F${r}>=24, F${r}<=25)), "Label B", IF(OR(AND(F${r}>=1, F${r}<=10), F${r}=15, AND(F${r}>=17, F${r}<=19), AND(F${r}>=22, F${r}<=23)), IF(OR(H${r}="", I${r}="ISI MANUAL", I${r}="KOLOM D KOSONG", NOT(ISFORMULA(I${r}))), "Label B", IF(ISNUMBER(MATCH(H${r}, CIF!$A:$A, 0)), "Label A", "Label B")), "Kategori Tidak Valid"))))))`;
    default:
      return "";
  }
}

const unq = (s: string) => s.replace(/""/g, '"');
const LIT = '"((?:[^"]|"")*)"';

export class MemoryBackend implements Backend {
  name = "";
  c = new Map<string, Cell>(); // sel konstanta (input)
  f = new Map<string, string>(); // rumus yang sudah diubah dari bawaan
  overwrites: string[] = []; // sel berumus yang ditimpa nilai (harus tetap kosong)
  saved = 0;
  lookupEnabled = true;
  constructor(public readonly lastRowNo = 404) {}
  get connected() {
    return !!this.name;
  }
  reset(name: string) {
    this.name = name;
    this.c.clear();
    this.f.clear();
    this.overwrites = [];
    for (let r = 5; r <= this.lastRowNo; r++) this.c.set(`B${r}`, r - 4);
    this.c.set("A5", "Dwi Prasetyo U");
    this.c.set("C5", "0001234567");
    this.c.set("D5", "00571772");
    this.c.set("F5", 1);
  }
  private g(a: string): Cell {
    return this.c.get(a) ?? null;
  }
  private formulaText(col: string, r: number) {
    return this.f.get(`${col}${r}`) ?? defaultFormula(col, r);
  }
  async lastRow() {
    return this.lastRowNo;
  }
  async colValues(col: string, r1: number, r2: number) {
    const out: Cell[] = [];
    for (let r = r1; r <= r2; r++) out.push((await this.getRow(r))[col]);
    return out;
  }
  async readRows(r1: number, r2: number) {
    const out: Cell[][] = [];
    for (let r = r1; r <= r2; r++) out.push(Object.values(await this.getRow(r)));
    return out;
  }
  async getRow(row: number) {
    const r: Record<string, Cell> = {};
    for (const c of "ABCDEFGHIJKLM") r[c] = this.g(`${c}${row}`);
    const Fv = this.g(`F${row}`);
    const n = Fv === null ? null : Number(Fv);
    const cat = n ? defaultCategories()[n] : null;
    if (n === null || !cat) {
      return { ...r, E: "Belum Terlabel", G: "<--Cek Kembali!", H: "", I: "", L: "", M: "" };
    }
    const individual = INDIVIDUAL.has(n);
    r.G = `Kategori ${n}`;
    // H
    if (individual) r.H = unq(new RegExp(`, ${LIT}\\)\\)$`).exec(this.formulaText("H", row))?.[1] ?? "");
    else r.H = (r.D as string | null) || "KOLOM D BELUM TERISI";
    // I
    const Hs = String(r.H);
    const found = CIF_DEMO[Hs] ?? CIF_B_DEMO[Hs] ?? null;
    const lits = new RegExp(`${LIT}, ${LIT}\\)\\)\\)\\)$`).exec(this.formulaText("I", row));
    r.I = this.c.has(`I${row}`) ? this.g(`I${row}`) : found ?? (lits ? unq(individual ? lits[1] : lits[2]) : "");
    // L
    r.L = individual ? unq(new RegExp(`${LIT}, ""\\)\\)$`).exec(this.formulaText("L", row))?.[1] ?? "") : "";
    // M
    const lab = cat.label;
    r.M = n === 32 ? "Label C" : lab === "A / B" ? (Hs === "" || r.I === "ISI MANUAL" || r.I === "KOLOM D KOSONG" ? "Label B" : Hs in CIF_DEMO ? "Label A" : "Label B") : `Label ${lab}`;
    // E
    const ef = this.formulaText("E", row);
    const pick = (key: string) => unq(new RegExp(`"${key}",${LIT}`).exec(ef)?.[1] ?? "");
    r.E = r.M === "Label A" ? pick("Label a") : r.M === "Label B" ? pick("LABEL B") : "";
    return r;
  }
  async rowFormulas(row: number) {
    return Object.fromEntries(await Promise.all("ABCDEFGHIJKLM".split("").map(async (col) => [col, await this.formula(`${col}${row}`)])));
  }
  async formulaRows(r1: number, r2: number) {
    return Promise.all(Array.from({ length: Math.max(0, r2 - r1 + 1) }, (_, index) =>
      Promise.all("ABCDEFGHIJKLM".split("").map((col) => this.formula(`${col}${r1 + index}`))),
    ));
  }
  async formula(a: string) {
    const col = a[0];
    const row = Number(a.slice(1));
    if (FORMULA_COLS.includes(col) && this.c.has(a)) return String(this.g(a) ?? "");
    if (FORMULA_COLS.includes(col) && row >= 5 && row <= this.lastRowNo) return this.formulaText(col, row);
    const v = this.g(a);
    return v === null ? "" : String(v);
  }
  async setFormula(a: string, f: string) {
    const col = a[0];
    const row = Number(a.slice(1));
    if (FORMULA_COLS.includes(col) && row >= 5 && row <= this.lastRowNo) {
      this.c.delete(a);
      if (f === defaultFormula(col, row)) this.f.delete(a);
      else this.f.set(a, f);
      return;
    }
    if (f === "") this.c.delete(a);
    else this.c.set(a, /^-?\d+(\.\d+)?$/.test(f) && !/^0\d/.test(f) ? Number(f) : f);
  }
  async set(a: string, v: string | number, _t?: TextMode) {
    if (FORMULA_COLS.includes(a[0]) && Number(a.slice(1)) >= 5) this.overwrites.push(a); // menimpa rumus = pelanggaran
    this.c.set(a, v);
  }
  async writeBatch(writes: CellWrite[]) {
    for (const write of writes) {
      if (write.mode === "formula") await this.setFormula(write.addr, String(write.value));
      else await this.set(write.addr, write.value, write.text);
    }
  }
  async recalc() {}
  async goto() {}
  async save() {
    this.saved++;
  }
  async categories(): Promise<Record<number, CategoryInfo>> {
    const out = defaultCategories();
    const names: Record<number, string> = { 1: "1.Pembukaan Rekening Tabungan dan Giro / Account Opening CAS", 11: "11.Transaksi Reksadana / Mutual Fund Transaction", 26: "26.Collection Agensi / Collection Agency", 43: "43. Out of Sorting Scope - [Review to Destroy]" };
    for (const [k, v] of Object.entries(names)) out[Number(k)].name = v;
    return out;
  }
  async diagnose(): Promise<Check[]> {
    return [
      { status: "warn", label: "Mode demo", detail: "Tanpa Excel: data hanya di memori.", fix: "Jalankan di Mac dengan Microsoft Excel untuk menulis ke file .xlsb." },
      { status: this.connected ? "ok" : "warn", label: "Workbook demo", detail: this.name || "belum ada" },
    ];
  }
  async lookupCif(cif: string): Promise<CifLookup | null> {
    if (!this.lookupEnabled) return null;
    return { inCif: cif in CIF_DEMO, name: CIF_DEMO[cif] ?? CIF_B_DEMO[cif] ?? null };
  }
}
